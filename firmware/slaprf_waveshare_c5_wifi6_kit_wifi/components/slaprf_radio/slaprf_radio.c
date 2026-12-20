/**
 * slaprf_radio — 2.4 GHz Wi-Fi / ESP-NOW link, USB relay of Hub frames, sweep pacing, and USB
 * config readback for the XIAO ESP32-C5.
 */
#include "slaprf_radio.h"

#include <stdio.h>
#include <string.h>

#include "driver/usb_serial_jtag.h"
#include "esp_event.h"
#include "esp_log.h"
#include "esp_netif.h"
#include "esp_now.h"
#include "esp_rom_sys.h"
#include "esp_timer.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include "nvs.h"
#include "nvs_flash.h"
#include "soc/soc_caps.h"

static const char *TAG = "slaprf_radio";

#define BEACON_MAGIC_0      0xC5
#define BEACON_MAGIC_1      0x5D // Hub -> Spokes sync beacon (5 B: [0xC5,0x5D,seq,group,crc], or 21 B with 8 x uint16_t channels)
#define RX_QUEUE_DEPTH      32
#define ESPNOW_MAX_FRAME    250

typedef struct {
    uint8_t len;
    uint8_t data[ESPNOW_MAX_FRAME];
} rx_item_t;

static const uint8_t BROADCAST_MAC[ESP_NOW_ETH_ALEN] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};

static QueueHandle_t s_rx_queue;
static volatile uint8_t s_hub_group = 1;
static volatile bool s_is_hub;
static volatile int64_t s_last_beacon_us;
static uint8_t s_hub_beacon_mac[6];
static volatile bool s_has_hub_beacon_mac;
static volatile uint8_t s_beacon_spoke_gains[6] = {
    SLAPRF_RF58_DEFAULT_GAIN, SLAPRF_RF58_DEFAULT_GAIN, SLAPRF_RF58_DEFAULT_GAIN,
    SLAPRF_RF58_DEFAULT_GAIN, SLAPRF_RF58_DEFAULT_GAIN, SLAPRF_RF58_DEFAULT_GAIN,
};
static esp_netif_t *s_sta_netif;

static inline uint8_t clean_hub_group(uint8_t g) {
    return (g >= 1U && g <= 3U) ? g : 1U;
}

void slaprf_set_hub_group(uint8_t group) {
    s_hub_group = clean_hub_group(group);
}

void slaprf_set_is_hub(bool is_hub) {
    s_is_hub = is_hub;
}

uint8_t slaprf_hub_group(void) {
    return s_hub_group;
}

uint8_t slaprf_hub_group_channel(uint8_t group) {
    switch (clean_hub_group(group)) {
    case 2:  return 6;
    case 3:  return 11;
    default: return 1;
    }
}

static uint8_t xor8(const uint8_t *data, uint32_t len) {
    uint8_t c = 0;
    for (uint32_t i = 0; i < len; i++) {
        c ^= data[i];
    }
    return c;
}

/* ---- Board ---------------------------------------------------------------------------------- */

void xiao_c5_select_ufl_antenna(void) {
    // TODO(hardware): drive the XIAO ESP32-C5 RF switch GPIO to the U.FL port once confirmed
    // against Seeed's schematic. Until then the board's default antenna path is used.
}

uint16_t xiao_c5_read_battery_mv(void) {
    // TODO(hardware): read the battery divider via ADC oneshot. 0 = unknown to the laptop.
    return 0;
}

/* ---- 2.4 GHz link --------------------------------------------------------------------------- */

/* ---- Link diagnostics: what the last ESP-NOW frames looked like on air ---------------------- */
static volatile int8_t s_rx_rssi;
static volatile uint8_t s_rx_rate;    // rx_ctrl->rate (11b rate code, or L-SIG rate field otherwise)
static volatile uint8_t s_rx_format;  // rx_ctrl->cur_bb_format (frame format: 11b / 11g / HT / HE / LR...)
static volatile uint32_t s_rx_beacons;
static volatile uint32_t s_rx_data;
static const char *s_tx_mode = "default";
static int8_t s_tx_power_qdbm;    // Active max TX power (quarter dBm)
static bool s_link_saved;         // True if rate and/or power came from saved serial-console settings

#define LINK_NVS_NAMESPACE "slaprf_link"
static const char *s_default_rate = "6m";   // Firmware defaults (from main.c), used by LINKRESET
static int8_t s_default_qdbm = 80;
void slaprf_link_settings(int8_t *tx_power_qdbm, bool *saved) {
    if (tx_power_qdbm) *tx_power_qdbm = s_tx_power_qdbm;
    if (saved) *saved = s_link_saved;
}

void slaprf_link_stats(int8_t *rssi, uint8_t *rate, uint8_t *format, uint32_t *beacons, uint32_t *data,
                       const char **tx_mode) {
    if (rssi) *rssi = s_rx_rssi;
    if (rate) *rate = s_rx_rate;
    if (format) *format = s_rx_format;
    if (beacons) *beacons = s_rx_beacons;
    if (data) *data = s_rx_data;
    if (tx_mode) *tx_mode = s_tx_mode;
}

/** Set the PHY mode/rate used for every ESP-NOW frame this board transmits (broadcast peer). */
static bool apply_link_rate(const char *mode) {
    esp_now_rate_config_t cfg = {0};
    // Protocol v4 packs all 6 Spokes into 400 us TDMA slots in Gap 0, which only fits OFDM frames
    // (~0.14 ms at 6 Mbps). Long-range and 1 Mbps DSSS frames (0.7..2.8 ms) would overrun the slots.
    if (strcmp(mode, "lr250") == 0 || strcmp(mode, "lr500") == 0 || strcmp(mode, "1m") == 0) {
        return false;
    }
    if (strcmp(mode, "lr250") == 0) {
        cfg.phymode = WIFI_PHY_MODE_LR; cfg.rate = WIFI_PHY_RATE_LORA_250K;
    } else if (strcmp(mode, "lr500") == 0) {
        cfg.phymode = WIFI_PHY_MODE_LR; cfg.rate = WIFI_PHY_RATE_LORA_500K;
    } else if (strcmp(mode, "1m") == 0) {
        cfg.phymode = WIFI_PHY_MODE_11B; cfg.rate = WIFI_PHY_RATE_1M_L;
    } else if (strcmp(mode, "6m") == 0) {
        cfg.phymode = WIFI_PHY_MODE_11G; cfg.rate = WIFI_PHY_RATE_6M;
    } else if (strcmp(mode, "mcs0") == 0) {
        cfg.phymode = WIFI_PHY_MODE_HT20; cfg.rate = WIFI_PHY_RATE_MCS0_LGI;
    } else {
        return false;
    }
    if (esp_now_set_peer_rate_config(BROADCAST_MAC, &cfg) != ESP_OK) {
        return false;
    }
    static const char *const names[] = {"lr250", "lr500", "1m", "6m", "mcs0"};
    for (size_t i = 0; i < sizeof(names) / sizeof(names[0]); i++) {
        if (strcmp(mode, names[i]) == 0) s_tx_mode = names[i];
    }
    return true;
}

static void nvs_save_str(const char *key, const char *value) {
    nvs_handle_t h;
    if (nvs_open(LINK_NVS_NAMESPACE, NVS_READWRITE, &h) == ESP_OK) {
        nvs_set_str(h, key, value);
        nvs_commit(h);
        nvs_close(h);
    }
}

static void nvs_save_i8(const char *key, int8_t value) {
    nvs_handle_t h;
    if (nvs_open(LINK_NVS_NAMESPACE, NVS_READWRITE, &h) == ESP_OK) {
        nvs_set_i8(h, key, value);
        nvs_commit(h);
        nvs_close(h);
    }
}

bool slaprf_set_link_rate(const char *mode, bool persist) {
    if (!apply_link_rate(mode)) {
        return false;
    }
    if (persist) {
        nvs_save_str("rate", mode);
        s_link_saved = true;
    }
    return true;
}

bool slaprf_set_tx_power_dbm(int dbm, bool persist) {
    if (dbm < 2 || dbm > 20) {
        return false;
    }
    const int8_t qdbm = (int8_t)(dbm * 4);
    if (esp_wifi_set_max_tx_power(qdbm) != ESP_OK) {
        return false;
    }
    s_tx_power_qdbm = qdbm;
    if (persist) {
        nvs_save_i8("txpwr", qdbm);
        s_link_saved = true;
    }
    return true;
}

void slaprf_apply_link_settings(const char *default_rate, int8_t default_tx_power_qdbm) {
    s_default_rate = default_rate;
    s_default_qdbm = default_tx_power_qdbm;
    char rate[8] = {0};
    int8_t qdbm = default_tx_power_qdbm;
    bool saved = false;
    nvs_handle_t h;
    if (nvs_open(LINK_NVS_NAMESPACE, NVS_READONLY, &h) == ESP_OK) {
        size_t len = sizeof(rate);
        if (nvs_get_str(h, "rate", rate, &len) == ESP_OK) saved = true; else rate[0] = 0;
        if (nvs_get_i8(h, "txpwr", &qdbm) == ESP_OK) saved = true; else qdbm = default_tx_power_qdbm;
        nvs_close(h);
    }
    if (rate[0] == 0 || !apply_link_rate(rate)) {
        apply_link_rate(default_rate);
    }
    if (esp_wifi_set_max_tx_power(qdbm) == ESP_OK) {
        s_tx_power_qdbm = qdbm;
    }
    s_link_saved = saved;
    ESP_LOGI(TAG, "link: tx %s, %d qdBm (%s)", s_tx_mode, s_tx_power_qdbm, saved ? "saved settings" : "defaults");
}

void slaprf_reset_link_settings(void) {
    nvs_handle_t h;
    if (nvs_open(LINK_NVS_NAMESPACE, NVS_READWRITE, &h) == ESP_OK) {
        nvs_erase_all(h);
        nvs_commit(h);
        nvs_close(h);
    }
    slaprf_apply_link_settings(s_default_rate, s_default_qdbm);
}

static void espnow_recv_cb(const esp_now_recv_info_t *info, const uint8_t *data, int len) {
    // Reject non-SlapRF ESP-NOW traffic (e.g. ELRS backpacks, WLED remotes, IoT sensors) up front
    // so foreign broadcasts never pollute link stats or fill the RX queue.
    if (len < 4 || len > ESPNOW_MAX_FRAME || data[0] != BEACON_MAGIC_0 ||
        data[1] < 0x5AU || data[1] > 0x61U || xor8(data, (uint32_t)len - 1) != data[len - 1]) {
        return;
    }
    if (data[1] == BEACON_MAGIC_1) {
        if ((len != 5 && len != 21 && len != 27) || data[3] != s_hub_group) {
            return; // Mismatched beacon format or belongs to another Hub group (H1/H2/H3)
        }
        if (s_is_hub) {
            s_rx_beacons++;
            return; // A Hub never overwrites its own channel table from another Hub's beacon
        }
        if (info && info->rx_ctrl) {
            s_rx_rssi = (int8_t)info->rx_ctrl->rssi;
            s_rx_rate = (uint8_t)info->rx_ctrl->rate;
            s_rx_format = (uint8_t)info->rx_ctrl->cur_bb_format;
        }
        s_last_beacon_us = esp_timer_get_time();
        s_rx_beacons++;
        if (info && info->src_addr) {
            memcpy(s_hub_beacon_mac, info->src_addr, 6);
            s_has_hub_beacon_mac = true;
        }
        if (len == 21 || len == 27) {
            uint16_t freqs[8];
            for (int i = 0; i < 8; i++) {
                freqs[i] = (uint16_t)(data[4 + i * 2] | ((uint16_t)data[5 + i * 2] << 8));
            }
            if (len == 21 || freqs[0] != 0xFFFFU) {
                slaprf_diag_set_net_channels(freqs);
            }
        }
        if (len == 27) {
            for (int i = 0; i < 6; i++) {
                s_beacon_spoke_gains[i] = data[20 + i];
            }
        } else {
            for (int i = 0; i < 6; i++) {
                s_beacon_spoke_gains[i] = SLAPRF_RF58_DEFAULT_GAIN;
            }
        }
        return;
    }
    if (info && info->rx_ctrl) {
        s_rx_rssi = (int8_t)info->rx_ctrl->rssi;
        s_rx_rate = (uint8_t)info->rx_ctrl->rate;
        s_rx_format = (uint8_t)info->rx_ctrl->cur_bb_format;
    }
    s_rx_data++;
    rx_item_t item;
    item.len = (uint8_t)len;
    memcpy(item.data, data, (size_t)len);
    xQueueSend(s_rx_queue, &item, 0);
}

void slaprf_lock_wifi_band_2g4_only(void) {
    // Applied in slaprf_init_2g4_radio() once Wi-Fi is started (the API needs a running driver).
}

void slaprf_init_2g4_radio(uint8_t channel, uint8_t long_range, uint8_t tx_power_qdbm) {
    esp_err_t err = nvs_flash_init();
    if (err == ESP_ERR_NVS_NO_FREE_PAGES || err == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_ERROR_CHECK(nvs_flash_erase());
        err = nvs_flash_init();
    }
    ESP_ERROR_CHECK(err);
    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());
    s_rx_queue = xQueueCreate(RX_QUEUE_DEPTH, sizeof(rx_item_t));
    s_sta_netif = esp_netif_create_default_wifi_sta();

    wifi_init_config_t cfg = WIFI_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_wifi_init(&cfg));
    ESP_ERROR_CHECK(esp_wifi_set_storage(WIFI_STORAGE_RAM));
    ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_STA));
    ESP_ERROR_CHECK(esp_wifi_start());
    // Keep the PHY powered between frames: the 5.8 GHz capture engine needs it, and modem sleep
    // would break the TDMA schedule.
    ESP_ERROR_CHECK(esp_wifi_set_ps(WIFI_PS_NONE));

#if SOC_WIFI_SUPPORT_5G
    // Never transmit on 5 GHz: that band carries the pilots' FPV video.
    ESP_ERROR_CHECK(esp_wifi_set_band_mode(WIFI_BAND_MODE_2G_ONLY));
#endif

    uint8_t protocols = WIFI_PROTOCOL_11B | WIFI_PROTOCOL_11G | WIFI_PROTOCOL_11N;
    if (long_range) {
        protocols |= WIFI_PROTOCOL_LR;
    }
    ESP_ERROR_CHECK(esp_wifi_set_protocol(WIFI_IF_STA, protocols));
    ESP_ERROR_CHECK(esp_wifi_set_channel(channel, WIFI_SECOND_CHAN_NONE));
    ESP_ERROR_CHECK(esp_wifi_set_max_tx_power((int8_t)tx_power_qdbm));

    ESP_ERROR_CHECK(esp_now_init());
    ESP_ERROR_CHECK(esp_now_register_recv_cb(espnow_recv_cb));
    esp_now_peer_info_t peer = {0};
    memcpy(peer.peer_addr, BROADCAST_MAC, ESP_NOW_ETH_ALEN);
    peer.channel = 0; // Follow the interface's current channel
    peer.ifidx = WIFI_IF_STA;
    peer.encrypt = false;
    ESP_ERROR_CHECK(esp_now_add_peer(&peer));

    ESP_LOGI(TAG, "2.4 GHz link up: ch %u, %s, %d qdBm", channel, long_range ? "LR+11bgn" : "11bgn",
             tx_power_qdbm);
}

#include "lwip/ip4_addr.h"

static esp_netif_t *s_ap_netif;

/**
 * Wi-Fi Hub: host a 2.4 GHz SoftAP for the bench on the Hub group's fixed channel and run ESP-NOW
 * on the same AP interface.
 *
 * - Pure WIFI_MODE_AP (no idle STA interface), HT20, 2.4 GHz only, no modem sleep.
 * - 11b rates disabled: beacons and management frames go out as ~0.1 ms 6 Mbps OFDM frames, and
 *   clients can never fall back to 1..11 Mbps DSSS (long frames that would overrun TDMA gaps).
 * - No Long Range on the AP interface: LR-only APs refuse normal phones and laptops.
 * - DHCP server offers no router and no DNS, so the bench keeps its own internet route.
 */
void slaprf_init_2g4_radio_ap(uint8_t channel, uint8_t tx_power_qdbm, const char *ssid, const char *pass,
                              uint8_t subnet_octet) {
    esp_err_t err = nvs_flash_init();
    if (err == ESP_ERR_NVS_NO_FREE_PAGES || err == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_ERROR_CHECK(nvs_flash_erase());
        err = nvs_flash_init();
    }
    ESP_ERROR_CHECK(err);
    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());
    s_rx_queue = xQueueCreate(RX_QUEUE_DEPTH, sizeof(rx_item_t));
    s_ap_netif = esp_netif_create_default_wifi_ap();

    // Static 192.168.<subnet_octet>.1/24 with a DHCP server that offers no router / DNS.
    esp_netif_dhcps_stop(s_ap_netif);
    esp_netif_ip_info_t ip = {0};
    IP4_ADDR(&ip.ip, 192, 168, subnet_octet, 1);
    IP4_ADDR(&ip.gw, 0, 0, 0, 0);
    IP4_ADDR(&ip.netmask, 255, 255, 255, 0);
    ESP_ERROR_CHECK(esp_netif_set_ip_info(s_ap_netif, &ip));
    uint8_t no_offer = 0; // dhcps_offer_t: clear OFFER_ROUTER / OFFER_DNS
    esp_netif_dhcps_option(s_ap_netif, ESP_NETIF_OP_SET, ESP_NETIF_ROUTER_SOLICITATION_ADDRESS, &no_offer,
                           sizeof(no_offer));
    esp_netif_dhcps_option(s_ap_netif, ESP_NETIF_OP_SET, ESP_NETIF_DOMAIN_NAME_SERVER, &no_offer,
                           sizeof(no_offer));
    ESP_ERROR_CHECK(esp_netif_dhcps_start(s_ap_netif));

    wifi_init_config_t cfg = WIFI_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_wifi_init(&cfg));
    ESP_ERROR_CHECK(esp_wifi_set_storage(WIFI_STORAGE_RAM));
    ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_AP));

    wifi_config_t ap = {0};
    const size_t ssid_len = strnlen(ssid, sizeof(ap.ap.ssid));
    memcpy(ap.ap.ssid, ssid, ssid_len);
    ap.ap.ssid_len = (uint8_t)ssid_len;
    ap.ap.channel = channel;
    ap.ap.max_connection = 2;
    ap.ap.beacon_interval = 100; // 100 TU: phase steps 2.4 ms per beacon vs the 20 ms superframe (<= 3 in a row lost to sweeps)
    ap.ap.pmf_cfg.required = false;
    const size_t pass_len = pass ? strnlen(pass, sizeof(ap.ap.password)) : 0;
    if (pass_len >= 8) {
        memcpy(ap.ap.password, pass, pass_len);
        ap.ap.authmode = WIFI_AUTH_WPA2_PSK;
    } else {
        ap.ap.authmode = WIFI_AUTH_OPEN;
    }
    ESP_ERROR_CHECK(esp_wifi_set_config(WIFI_IF_AP, &ap));
    // 2.4 GHz-only band mode accepts b, bg, bgn, bgnax or LR protocol sets (never "gn" alone).
    // Use b/g/n: no 11ax (longer HE preambles), no LR (normal clients can't join an LR AP).
    // The 11b *rates* are then removed below, before start, so nothing goes out as 1..11 Mbps DSSS.
    // The C5 is dual-band, so the per-band esp_wifi_set_protocols() is used (works in any band mode).
    wifi_protocols_t protos = {
        .ghz_2g = WIFI_PROTOCOL_11B | WIFI_PROTOCOL_11G | WIFI_PROTOCOL_11N,
        .ghz_5g = WIFI_PROTOCOL_11A, // Never used: band mode is 2.4 GHz only
    };
    esp_err_t e = esp_wifi_set_protocols(WIFI_IF_AP, &protos);
    if (e != ESP_OK) ESP_LOGW(TAG, "AP protocol 11b/g/n: %s", esp_err_to_name(e));
    e = esp_wifi_config_11b_rate(WIFI_IF_AP, true);
    if (e != ESP_OK) ESP_LOGW(TAG, "could not disable 11b rates on the AP: %s", esp_err_to_name(e));
    ESP_ERROR_CHECK(esp_wifi_start());
    ESP_ERROR_CHECK(esp_wifi_set_ps(WIFI_PS_NONE));
#if SOC_WIFI_SUPPORT_5G
    ESP_ERROR_CHECK(esp_wifi_set_band_mode(WIFI_BAND_MODE_2G_ONLY));
#endif
    e = esp_wifi_set_bandwidth(WIFI_IF_AP, WIFI_BW_HT20);
    if (e != ESP_OK) ESP_LOGW(TAG, "AP bandwidth HT20: %s", esp_err_to_name(e));
    ESP_ERROR_CHECK(esp_wifi_set_max_tx_power((int8_t)tx_power_qdbm));

    ESP_ERROR_CHECK(esp_now_init());
    ESP_ERROR_CHECK(esp_now_register_recv_cb(espnow_recv_cb));
    esp_now_peer_info_t peer = {0};
    memcpy(peer.peer_addr, BROADCAST_MAC, ESP_NOW_ETH_ALEN);
    peer.channel = 0;
    peer.ifidx = WIFI_IF_AP;
    peer.encrypt = false;
    ESP_ERROR_CHECK(esp_now_add_peer(&peer));

    ESP_LOGW(TAG, "Wi-Fi Hub AP \"%s\" up: ch %u, 192.168.%u.1, %s, %d qdBm", ssid, channel, subnet_octet,
             pass_len >= 8 ? "WPA2" : "open", tx_power_qdbm);
}

static bool s_sta_mode;
static volatile bool s_sta_connected;
static volatile bool s_sta_got_ip;
static volatile uint8_t s_sta_channel;
static char s_sta_ip[16];
static esp_netif_t *s_sta_netif;

static void sta_wifi_event_handler(void *arg, esp_event_base_t base, int32_t id, void *data) {
    (void)arg;
    if (base == WIFI_EVENT) {
        if (id == WIFI_EVENT_STA_START) {
            esp_wifi_connect();
        } else if (id == WIFI_EVENT_STA_CONNECTED) {
            const wifi_event_sta_connected_t *ev = (const wifi_event_sta_connected_t *)data;
            s_sta_connected = true;
            if (ev) {
                s_sta_channel = ev->channel;
            }
            ESP_LOGW(TAG, "Wi-Fi Hub STA connected (ch %u)", (unsigned)s_sta_channel);
        } else if (id == WIFI_EVENT_STA_DISCONNECTED) {
            const wifi_event_sta_disconnected_t *ev = (const wifi_event_sta_disconnected_t *)data;
            s_sta_connected = false;
            s_sta_got_ip = false;
            s_sta_ip[0] = '\0';
            s_sta_channel = 0;
            ESP_LOGW(TAG, "Wi-Fi Hub STA disconnected (reason %u); reconnecting",
                     ev ? (unsigned)ev->reason : 0U);
            esp_wifi_connect();
        }
    } else if (base == IP_EVENT && id == IP_EVENT_STA_GOT_IP) {
        const ip_event_got_ip_t *ev = (const ip_event_got_ip_t *)data;
        if (ev) {
            snprintf(s_sta_ip, sizeof(s_sta_ip), IPSTR, IP2STR(&ev->ip_info.ip));
        }
        s_sta_got_ip = true;
        ESP_LOGW(TAG, "Wi-Fi Hub STA got IP %s (ch %u)", s_sta_ip, (unsigned)slaprf_wifi_current_channel());
    }
}

void slaprf_init_2g4_radio_sta(uint8_t tx_power_qdbm, const char *ssid, const char *pass, uint32_t wait_ms) {
    s_sta_mode = true;
    s_sta_connected = false;
    s_sta_got_ip = false;
    s_sta_channel = 0;
    s_sta_ip[0] = '\0';

    esp_err_t err = nvs_flash_init();
    if (err == ESP_ERR_NVS_NO_FREE_PAGES || err == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_ERROR_CHECK(nvs_flash_erase());
        err = nvs_flash_init();
    }
    ESP_ERROR_CHECK(err);
    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());
    s_rx_queue = xQueueCreate(RX_QUEUE_DEPTH, sizeof(rx_item_t));
    s_sta_netif = esp_netif_create_default_wifi_sta();

    ESP_ERROR_CHECK(esp_event_handler_register(WIFI_EVENT, ESP_EVENT_ANY_ID, &sta_wifi_event_handler, NULL));
    ESP_ERROR_CHECK(esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, &sta_wifi_event_handler, NULL));

    wifi_init_config_t cfg = WIFI_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_wifi_init(&cfg));
    ESP_ERROR_CHECK(esp_wifi_set_storage(WIFI_STORAGE_RAM));
    ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_STA));

    wifi_config_t sta = {0};
    const size_t ssid_len = ssid ? strnlen(ssid, sizeof(sta.sta.ssid) - 1) : 0;
    memcpy(sta.sta.ssid, ssid, ssid_len);
    const size_t pass_len = pass ? strnlen(pass, sizeof(sta.sta.password) - 1) : 0;
    if (pass_len >= 8) {
        memcpy(sta.sta.password, pass, pass_len);
        sta.sta.threshold.authmode = WIFI_AUTH_WPA2_PSK;
    } else {
        sta.sta.threshold.authmode = WIFI_AUTH_OPEN;
    }
    sta.sta.pmf_cfg.capable = true;
    sta.sta.pmf_cfg.required = false;
    ESP_ERROR_CHECK(esp_wifi_set_config(WIFI_IF_STA, &sta));
    // Match SoftAP mode's 2.4 GHz radio tuning: 11g/n only (no 11ax HE/TWT overhead, no slow 1..11 Mbps
    // 11b DSSS fallback that blows past the 2 ms inter-sweep TX gap in crowded Wi-Fi environments).
    wifi_protocols_t protos = {
        .ghz_2g = WIFI_PROTOCOL_11B | WIFI_PROTOCOL_11G | WIFI_PROTOCOL_11N,
        .ghz_5g = WIFI_PROTOCOL_11A, // Never used: band mode is 2.4 GHz only
    };
    esp_err_t e = esp_wifi_set_protocols(WIFI_IF_STA, &protos);
    if (e != ESP_OK) ESP_LOGW(TAG, "STA protocol 11b/g/n: %s", esp_err_to_name(e));
    e = esp_wifi_config_11b_rate(WIFI_IF_STA, true);
    if (e != ESP_OK) ESP_LOGW(TAG, "could not disable 11b rates on STA: %s", esp_err_to_name(e));

    ESP_ERROR_CHECK(esp_wifi_start());
    ESP_ERROR_CHECK(esp_wifi_set_ps(WIFI_PS_NONE));
#if SOC_WIFI_SUPPORT_5G
    // Force 2.4 GHz only so dual-band SSIDs never roam onto 5 GHz (avoids Raceband self-interference
    // and keeps 2.4 GHz ESP-NOW Spokes compatible).
    ESP_ERROR_CHECK(esp_wifi_set_band_mode(WIFI_BAND_MODE_2G_ONLY));
#endif
    e = esp_wifi_set_bandwidth(WIFI_IF_STA, WIFI_BW_HT20);
    if (e != ESP_OK) ESP_LOGW(TAG, "STA bandwidth HT20: %s", esp_err_to_name(e));
    ESP_ERROR_CHECK(esp_wifi_set_max_tx_power((int8_t)tx_power_qdbm));

    // Give the initial 4-way WPA2 handshake + DHCP a clean window before 5.8 GHz sweeps begin.
    const int64_t deadline_us = esp_timer_get_time() + (int64_t)wait_ms * 1000LL;
    while (!s_sta_got_ip && esp_timer_get_time() < deadline_us) {
        slaprf_diag_service();
        vTaskDelay(pdMS_TO_TICKS(50));
    }

    ESP_ERROR_CHECK(esp_now_init());
    ESP_ERROR_CHECK(esp_now_register_recv_cb(espnow_recv_cb));
    esp_now_peer_info_t peer = {0};
    memcpy(peer.peer_addr, BROADCAST_MAC, ESP_NOW_ETH_ALEN);
    peer.channel = 0; // Track the STA's active 2.4 GHz router channel automatically
    peer.ifidx = WIFI_IF_STA;
    peer.encrypt = false;
    ESP_ERROR_CHECK(esp_now_add_peer(&peer));

    ESP_LOGW(TAG, "Wi-Fi Hub STA \"%s\" %s: ip=%s, ch=%u, %s, %d qdBm",
             ssid ? ssid : "", s_sta_got_ip ? "ready" : "connecting",
             s_sta_ip[0] ? s_sta_ip : "0.0.0.0", (unsigned)slaprf_wifi_current_channel(),
             pass_len >= 8 ? "WPA2" : "open", tx_power_qdbm);
}

bool slaprf_wifi_is_sta_mode(void) {
    return s_sta_mode;
}

bool slaprf_wifi_get_ip_str(char *out, size_t cap) {
    if (!out || cap == 0) return false;
    if (!s_sta_mode) {
        out[0] = '\0';
        return false;
    }
    if (s_sta_ip[0] == '\0') {
        snprintf(out, cap, "0.0.0.0");
        return false;
    }
    snprintf(out, cap, "%s", s_sta_ip);
    return true;
}

uint8_t slaprf_wifi_current_channel(void) {
    uint8_t primary = 0;
    wifi_second_chan_t second = WIFI_SECOND_CHAN_NONE;
    if (esp_wifi_get_channel(&primary, &second) == ESP_OK && primary > 0) {
        return primary;
    }
    return s_sta_channel;
}

int slaprf_ap_station_count(void) {
    if (s_sta_mode) {
        return s_sta_connected ? 1 : 0;
    }
    wifi_sta_list_t list = {0};
    if (esp_wifi_ap_get_sta_list(&list) != ESP_OK) {
        return 0;
    }
    return list.num;
}

int slaprf_ap_station_rssi(void) {
    if (s_sta_mode) {
        if (!s_sta_connected) return 0;
        wifi_ap_record_t ap_info = {0};
        if (esp_wifi_sta_get_ap_info(&ap_info) == ESP_OK) {
            return ap_info.rssi;
        }
        return 0;
    }
    wifi_sta_list_t list = {0};
    if (esp_wifi_ap_get_sta_list(&list) != ESP_OK || list.num == 0) {
        return 0;
    }
    return list.sta[0].rssi;
}

static slaprf_frame_tap_fn s_frame_tap;

void slaprf_set_laptop_frame_tap(slaprf_frame_tap_fn fn) {
    s_frame_tap = fn;
}

/** Hub: relay a frame (Spoke window, HELLO) to the laptop over USB (and the Wi-Fi tap, if any). */
void slaprf_forward_to_laptop(const void *frame, uint32_t len) {
    slaprf_diag_forward_hub_frame(frame, len);
    if (s_frame_tap) {
        s_frame_tap(frame, len);
    }
}

void slaprf_broadcast_hub_sync_beacon(uint8_t seq) {
    const uint8_t grp = s_hub_group;
    uint16_t net_freqs[8] = {0};
    const bool has_chans = slaprf_diag_get_net_channels(net_freqs);
    uint8_t spoke_gains[6];
    if (slaprf_diag_get_spoke_slot_gains(spoke_gains)) {
        uint8_t b[27];
        b[0] = BEACON_MAGIC_0;
        b[1] = BEACON_MAGIC_1;
        b[2] = seq;
        b[3] = grp;
        for (int i = 0; i < 8; i++) {
            const uint16_t f = has_chans ? net_freqs[i] : (i == 0 ? 0xFFFFU : 0U);
            b[4 + i * 2] = (uint8_t)(f & 0xFF);
            b[5 + i * 2] = (uint8_t)((f >> 8) & 0xFF);
        }
        for (int i = 0; i < 6; i++) {
            b[20 + i] = spoke_gains[i];
        }
        b[26] = xor8(b, 26);
        esp_now_send(BROADCAST_MAC, b, sizeof(b));
        return;
    }
    if (has_chans) {
        uint8_t b[21];
        b[0] = BEACON_MAGIC_0;
        b[1] = BEACON_MAGIC_1;
        b[2] = seq;
        b[3] = grp;
        for (int i = 0; i < 8; i++) {
            b[4 + i * 2] = (uint8_t)(net_freqs[i] & 0xFF);
            b[5 + i * 2] = (uint8_t)((net_freqs[i] >> 8) & 0xFF);
        }
        b[20] = xor8(b, 20);
        esp_now_send(BROADCAST_MAC, b, sizeof(b));
        return;
    }
    uint8_t b[5] = {BEACON_MAGIC_0, BEACON_MAGIC_1, seq, grp, 0};
    b[4] = xor8(b, 4);
    esp_now_send(BROADCAST_MAC, b, sizeof(b));
}

void slaprf_spoke_sync_to_hub_channel(void) {
    s_last_beacon_us = 0;
    const uint8_t home_ch = slaprf_hub_group_channel(s_hub_group);
    for (;;) {
        for (uint8_t step = 0; step < 13; step++) {
            const uint8_t ch = (uint8_t)(((step + home_ch - 1U) % 13U) + 1U);
            esp_wifi_set_channel(ch, WIFI_SECOND_CHAN_NONE);
            for (int tick = 0; tick < 6; tick++) { // 6 x 20 ms = 120 ms per channel; services LED & USB
                slaprf_diag_service();
                vTaskDelay(pdMS_TO_TICKS(20));
                if (s_last_beacon_us != 0) {
                    ESP_LOGI(TAG, "Hub H%u found on 2.4 GHz channel %u", (unsigned)s_hub_group, ch);
                    return;
                }
            }
        }
    }
}

uint32_t slaprf_ms_since_hub_beacon(void) {
    const int64_t last_us = s_last_beacon_us;
    if (last_us == 0) {
        return UINT32_MAX;
    }
    const int64_t diff_us = esp_timer_get_time() - last_us;
    return diff_us > 0 ? (uint32_t)(diff_us / 1000) : 0;
}

bool slaprf_hub_beacon_mac(uint8_t out_mac[6]) {
    if (!s_has_hub_beacon_mac || out_mac == NULL) {
        return false;
    }
    memcpy(out_mac, s_hub_beacon_mac, 6);
    return true;
}

uint8_t slaprf_spoke_beacon_gain(uint8_t slot) {
    if (slot < 2 || slot > 7) {
        return SLAPRF_RF58_DEFAULT_GAIN;
    }
    return s_beacon_spoke_gains[slot - 2];
}

void espnow_send(const void *frame, uint32_t len) {
    esp_now_send(BROADCAST_MAC, (const uint8_t *)frame, len);
}

int espnow_wait(void *buf, uint32_t cap, uint32_t timeout_ms) {
    rx_item_t item;
    if (s_rx_queue == NULL || xQueueReceive(s_rx_queue, &item, pdMS_TO_TICKS(timeout_ms)) != pdTRUE) {
        return 0;
    }
    uint32_t n = item.len < cap ? item.len : cap;
    memcpy(buf, item.data, n);
    return (int)n;
}

int espnow_poll(void *buf, uint32_t cap) {
    rx_item_t item;
    if (s_rx_queue == NULL || xQueueReceive(s_rx_queue, &item, 0) != pdTRUE) {
        return 0;
    }
    uint32_t n = item.len < cap ? item.len : cap;
    memcpy(buf, item.data, n);
    return (int)n;
}

/* ---- Timing --------------------------------------------------------------------------------- */

void slaprf_wait_for_next_sweep_tick(uint32_t interval_us) {
    static int64_t next_us = 0;
    int64_t now = esp_timer_get_time();
    if (next_us == 0 || now - next_us > (int64_t)interval_us) {
        next_us = now; // First tick, or we fell a whole interval behind: resync
    }
    next_us += interval_us;
    int64_t remaining = next_us - esp_timer_get_time();
    if (remaining > 2000) {
        vTaskDelay(pdMS_TO_TICKS((remaining - 1000) / 1000));
    }
    while (esp_timer_get_time() < next_us) {
        // Spin out the last <2 ms for an accurate tick
    }
}

void delay_microseconds(uint32_t us) {
    esp_rom_delay_us(us);
}

int64_t slaprf_now_us(void) {
    return esp_timer_get_time();
}

void slaprf_sleep_until_us(int64_t t_us) {
    if (t_us <= 0) {
        vTaskDelay(1);
        return;
    }
    // Sleep a tick at a time (1 ms at CONFIG_FREERTOS_HZ=1000) so the idle task and the Wi-Fi
    // stack get CPU, then spin out the final stretch so TDMA slots and sweeps start on time.
    while (t_us - esp_timer_get_time() > 1200) {
        vTaskDelay(1);
    }
    while (esp_timer_get_time() < t_us) {
    }
}

int64_t slaprf_last_hub_beacon_us(void) {
    return s_last_beacon_us;
}
