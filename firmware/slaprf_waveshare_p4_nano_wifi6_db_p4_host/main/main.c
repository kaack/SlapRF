/*
 * SlapRF host firmware for the Waveshare ESP32-P4-NANO-WIFI6-DB (ESP32-P4 + onboard ESP32-C5-MINI-1U).
 *
 * One board, one wired gate timer:
 *  - The onboard ESP32-C5 runs the SlapRF Hub firmware (5.8 GHz sweeps + 2.4 GHz ESP-NOW Spokes) and
 *    talks to the P4 over a 921600-baud UART on two of its SDIO lines (P4 GPIO14 TX -> C5 GPIO8,
 *    C5 GPIO7 -> P4 GPIO15 RX). P4 GPIO54 drives the C5 EN pin.
 *  - The P4 bridges that byte stream, unchanged, to:
 *      * TCP :5480 over 100 Mbps RMII Ethernet (IP101GRI) with PoE power (SlapRF "Network" mode),
 *        with DHCP + RFC 3927 AutoIP and the same UDP :5480 discovery JSON as the PoE Bridge.
 *      * UART0 on the USB-C (CH343) port at 921600 baud (SlapRF "USB" mode), once a host sends a line.
 *  - Zero-wire C5 provisioning: if the C5 does not answer (still on the factory ESP-Hosted firmware),
 *    the P4 boots its `ota_0` provisioner once, which pushes the staged `c5_usb` image over SDIO.
 *  - C5 self-update: when the staged `c5_usb` image SHA-256 differs from the running C5 image, the P4
 *    streams it to the C5 over the UART link (`OTA BEGIN` / 4 KB blocks / `ack`).
 */

#include <ctype.h>
#include <errno.h>
#include <inttypes.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "driver/gpio.h"
#include "driver/uart.h"
#include "esp_app_format.h"
#include "esp_attr.h"
#include "esp_err.h"
#include "esp_eth.h"
#include "esp_eth_mac_esp.h"
#include "esp_event.h"
#include "esp_log.h"
#include "esp_netif.h"
#include "esp_ota_ops.h"
#include "esp_partition.h"
#include "esp_rom_uart.h"
#include "esp_system.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "lwip/inet.h"
#include "lwip/sockets.h"
#include "nvs.h"
#include "nvs_flash.h"

#define BRIDGE_FW_VERSION       "0.1.0"
#define BRIDGE_TCP_PORT         5480
#define MAX_TCP_CLIENTS         1

/* Waveshare ESP32-P4-NANO-WIFI6-DB pin map (schematic V1.0) */
#define P4_C5_EN_GPIO           54  /* C5 CHIP_PU: low = reset, high = run */
#define P4_C5_LINK_TX_GPIO      14  /* SDIO D0 net -> C5 GPIO8 (UART RX) */
#define P4_C5_LINK_RX_GPIO      15  /* SDIO D1 net <- C5 GPIO7 (UART TX) */
#define P4_C5_IDLE_GPIO_MASK    ((1ULL << 16) | (1ULL << 17) | (1ULL << 18) | (1ULL << 19) | (1ULL << 6))
#define P4_ETH_MDC_GPIO         31
#define P4_ETH_MDIO_GPIO        52
#define P4_ETH_PHY_RST_GPIO     51
#define P4_ETH_RMII_CLK_GPIO    50
#define P4_ETH_TX_EN_GPIO       49
#define P4_ETH_TXD0_GPIO        34
#define P4_ETH_TXD1_GPIO        35
#define P4_ETH_CRS_DV_GPIO      28
#define P4_ETH_RXD0_GPIO        29
#define P4_ETH_RXD1_GPIO        30

#define C5_LINK_UART            UART_NUM_1
#define C5_LINK_BAUD            921600
#define USB_CONSOLE_UART        UART_NUM_0
#define USB_CONSOLE_BAUD        921600
#define USB_RX_RING_SIZE        65536

#define C5_IMAGE_PARTITION      "c5_usb"
#define C5_IMAGE_SUBTYPE        0x40
#define C5_OTA_BLOCK            4096
#define PROV_RTC_MAGIC          0x50525631U /* "PRV1" */

static const char *TAG = "p4nano";

typedef enum {
    C5_STATE_BOOTING = 0,
    C5_STATE_ONLINE,
    C5_STATE_UPDATING,
    C5_STATE_ABSENT,
} c5_state_t;

typedef struct {
    bool static_ip;
    char ip[16];
    char netmask[16];
    char gateway[16];
    uint32_t baud_rate; /* USB-C console (UART0) baud */
} bridge_cfg_t;

typedef struct {
    bool eth_link_up;
    int link_speed_mbps;
    bool full_duplex;
    char mac_str[18];
    char ip_str[16];
    char netmask_str[16];
    char gw_str[16];
    bool using_static_ip;

    bool usb_connected; /* "device attached" in the bridge JSON = onboard C5 answering */
    uint16_t usb_vid;
    uint16_t usb_pid;
    uint32_t usb_baud;
    bool usb_dtr;
    bool usb_rts;
    uint64_t usb_rx_bytes;
    uint64_t usb_tx_bytes;
    bool tcp_connected;
    int tcp_clients;
    char tcp_peer[96];

    c5_state_t c5_state;
    char c5_fw[24];
    char c5_mode[12];
    bool usb_console_active;
} bridge_state_t;

typedef struct {
    int fd;
    char peer_ip[16];
} tcp_client_slot_t;

static SemaphoreHandle_t g_state_mu = NULL;
static SemaphoreHandle_t g_link_tx_mu = NULL;
static SemaphoreHandle_t g_ring_mu = NULL;
static SemaphoreHandle_t g_clients_mu = NULL;

static bridge_state_t g_state;
static bridge_cfg_t g_cfg;
static esp_netif_t *g_eth_netif = NULL;

static tcp_client_slot_t g_tcp_clients[MAX_TCP_CLIENTS];
static volatile int g_tcp_client_count = 0;
static TaskHandle_t g_tcp_tx_task = NULL;

static uint8_t g_rx_ring[USB_RX_RING_SIZE];
static size_t g_rx_head = 0;
static size_t g_rx_tail = 0;
static size_t g_rx_count = 0;

/* Survives esp_restart (not power-off): stops a reboot loop into the provisioner. */
static RTC_NOINIT_ATTR uint32_t s_prov_attempt_magic;
static volatile bool g_c5_link_closing = false;

/* ---- Lock-protected ring buffer: C5 link RX -> TCP TX ------------------------------------------ */

static __attribute__((noipa)) void ring_push_bytes(const uint8_t *data, size_t len)
{
    if (len == 0 || g_tcp_client_count <= 0) {
        return;
    }
    xSemaphoreTake(g_ring_mu, portMAX_DELAY);
    if (len >= USB_RX_RING_SIZE) {
        data += (len - USB_RX_RING_SIZE);
        len = USB_RX_RING_SIZE;
        g_rx_head = 0;
        g_rx_tail = 0;
        g_rx_count = 0;
    }
    size_t free_space = USB_RX_RING_SIZE - g_rx_count;
    if (len > free_space) {
        size_t drop = len - free_space;
        g_rx_tail = (g_rx_tail + drop) % USB_RX_RING_SIZE;
        g_rx_count -= drop;
    }
    size_t first = USB_RX_RING_SIZE - g_rx_head;
    if (first > len) {
        first = len;
    }
    memcpy(&g_rx_ring[g_rx_head], data, first);
    if (len > first) {
        memcpy(&g_rx_ring[0], data + first, len - first);
    }
    g_rx_head = (g_rx_head + len) % USB_RX_RING_SIZE;
    g_rx_count += len;
    xSemaphoreGive(g_ring_mu);

    if (g_tcp_tx_task != NULL) {
        xTaskNotifyGive(g_tcp_tx_task);
    }
}

static size_t ring_pop_bytes(uint8_t *out, size_t max_len)
{
    xSemaphoreTake(g_ring_mu, portMAX_DELAY);
    size_t n = g_rx_count;
    if (n > max_len) {
        n = max_len;
    }
    if (n > 0) {
        size_t first = USB_RX_RING_SIZE - g_rx_tail;
        if (first > n) {
            first = n;
        }
        memcpy(out, &g_rx_ring[g_rx_tail], first);
        if (n > first) {
            memcpy(out + first, &g_rx_ring[0], n - first);
        }
        g_rx_tail = (g_rx_tail + n) % USB_RX_RING_SIZE;
        g_rx_count -= n;
    }
    xSemaphoreGive(g_ring_mu);
    return n;
}

static void ring_clear(void)
{
    xSemaphoreTake(g_ring_mu, portMAX_DELAY);
    g_rx_head = 0;
    g_rx_tail = 0;
    g_rx_count = 0;
    xSemaphoreGive(g_ring_mu);
}

static const char *c5_state_name(c5_state_t s)
{
    switch (s) {
    case C5_STATE_ONLINE:
        return "online";
    case C5_STATE_UPDATING:
        return "updating";
    case C5_STATE_ABSENT:
        return "absent";
    case C5_STATE_BOOTING:
    default:
        return "booting";
    }
}

/* ---- Out-of-band status JSON (for UDP :5480 discovery & UART0 console only) ----------------- */

static size_t format_bridge_json(char *buf, size_t buf_sz, bool as_at_line)
{
    bridge_state_t snap;
    bridge_cfg_t cfg_snap;
    xSemaphoreTake(g_state_mu, portMAX_DELAY);
    snap = g_state;
    cfg_snap = g_cfg;
    xSemaphoreGive(g_state_mu);

    uint64_t up_ms = (uint64_t)(esp_timer_get_time() / 1000ULL);
    int n = snprintf(
        buf,
        buf_sz,
        "%s{\"t\":\"bridge\",\"proto\":\"usb-serial-eth\",\"ver\":1,"
        "\"board\":\"waveshare_p4_nano_wifi6_db\",\"bridgeFw\":\"%s\",\"port\":%d,\"upMs\":%" PRIu64 ","
        "\"usbConnected\":%s,\"usbVid\":\"%04X\",\"usbPid\":\"%04X\",\"baud\":%" PRIu32 ","
        "\"dtr\":%s,\"rts\":%s,"
        "\"ip\":\"%s\",\"netmask\":\"%s\",\"gateway\":\"%s\",\"mac\":\"%s\","
        "\"staticIp\":\"%s\",\"staticNetmask\":\"%s\",\"staticGateway\":\"%s\","
        "\"linkUp\":%s,\"linkSpeedMbps\":%d,\"fullDuplex\":%s,\"dhcp\":%s,"
        "\"tcpConnected\":%s,\"tcpClients\":%d,\"maxClients\":%d,\"tcpPeer\":\"%s\","
        "\"rxBytes\":%" PRIu64 ",\"txBytes\":%" PRIu64 ",\"c5\":\"%s\",\"c5Fw\":\"%s\",\"c5Mode\":\"%s\",\"usbConsole\":%s}%s",
        as_at_line ? "@" : "",
        BRIDGE_FW_VERSION,
        BRIDGE_TCP_PORT,
        up_ms,
        snap.usb_connected ? "true" : "false",
        snap.usb_vid,
        snap.usb_pid,
        snap.usb_baud,
        snap.usb_dtr ? "true" : "false",
        snap.usb_rts ? "true" : "false",
        snap.ip_str,
        snap.netmask_str,
        snap.gw_str,
        snap.mac_str,
        cfg_snap.ip,
        cfg_snap.netmask,
        cfg_snap.gateway,
        snap.eth_link_up ? "true" : "false",
        snap.link_speed_mbps,
        snap.full_duplex ? "true" : "false",
        snap.using_static_ip ? "false" : "true",
        snap.tcp_connected ? "true" : "false",
        snap.tcp_clients,
        MAX_TCP_CLIENTS,
        snap.tcp_peer,
        snap.usb_rx_bytes,
        snap.usb_tx_bytes,
        c5_state_name(snap.c5_state),
        snap.c5_fw,
        snap.c5_mode[0] ? snap.c5_mode : "wired",
        snap.usb_console_active ? "true" : "false",
        as_at_line ? "\n" : ""
    );
    if (n < 0) {
        return 0;
    }
    return (size_t)n < buf_sz ? (size_t)n : (buf_sz - 1);
}

/* ---- UART link to the onboard ESP32-C5 ------------------------------------------------------ */

typedef struct {
    char stage[10];
    uint32_t got;
    char sha[65];
    char msg[40];
} c5_ota_evt_t;

static QueueHandle_t g_ota_evt_q = NULL;
static volatile bool g_ota_active = false;
static volatile int64_t g_c5_last_rx_us = 0;
static volatile int64_t g_c5_last_status_us = 0;

static void c5_set_state(c5_state_t st)
{
    xSemaphoreTake(g_state_mu, portMAX_DELAY);
    g_state.c5_state = st;
    g_state.usb_connected = (st == C5_STATE_ONLINE) && (strcmp(g_state.c5_mode, "ble") != 0);
    xSemaphoreGive(g_state_mu);
}

static void c5_enable(bool run)
{
    gpio_set_level(P4_C5_EN_GPIO, run ? 1 : 0);
}

static void c5_reset_pulse(void)
{
    c5_enable(false);
    vTaskDelay(pdMS_TO_TICKS(120));
    c5_enable(true);
}

static void c5_link_init(void)
{
    /* EN first, held low until the UART is ready so the C5 boots into a quiet link. */
    gpio_config_t en = {
        .pin_bit_mask = 1ULL << P4_C5_EN_GPIO,
        .mode = GPIO_MODE_OUTPUT,
        .pull_up_en = GPIO_PULLUP_DISABLE,
        .pull_down_en = GPIO_PULLDOWN_DISABLE,
        .intr_type = GPIO_INTR_DISABLE,
    };
    gpio_config(&en);
    c5_enable(false);

    /* The remaining SDIO nets (D2, D3, CLK, CMD) and C5 IO2 stay high-impedance inputs. */
    gpio_config_t idle = {
        .pin_bit_mask = P4_C5_IDLE_GPIO_MASK,
        .mode = GPIO_MODE_INPUT,
        .pull_up_en = GPIO_PULLUP_DISABLE,
        .pull_down_en = GPIO_PULLDOWN_DISABLE,
        .intr_type = GPIO_INTR_DISABLE,
    };
    gpio_config(&idle);

    const uart_config_t cfg = {
        .baud_rate = C5_LINK_BAUD,
        .data_bits = UART_DATA_8_BITS,
        .parity = UART_PARITY_DISABLE,
        .stop_bits = UART_STOP_BITS_1,
        .flow_ctrl = UART_HW_FLOWCTRL_DISABLE,
        .source_clk = UART_SCLK_DEFAULT,
    };
    ESP_ERROR_CHECK(uart_driver_install(C5_LINK_UART, 16384, 8192, 0, NULL, 0));
    ESP_ERROR_CHECK(uart_param_config(C5_LINK_UART, &cfg));
    ESP_ERROR_CHECK(uart_set_pin(C5_LINK_UART, P4_C5_LINK_TX_GPIO, P4_C5_LINK_RX_GPIO, UART_PIN_NO_CHANGE,
                                 UART_PIN_NO_CHANGE));
    gpio_set_pull_mode(P4_C5_LINK_RX_GPIO, GPIO_PULLUP_ONLY);
}

/* Internal writes (provisioning probes, OTA) bypass the OTA gate. */
static void c5_link_write_raw(const void *data, size_t len)
{
    if (len == 0) {
        return;
    }
    xSemaphoreTake(g_link_tx_mu, portMAX_DELAY);
    uart_write_bytes(C5_LINK_UART, data, len);
    xSemaphoreGive(g_link_tx_mu);
    xSemaphoreTake(g_state_mu, portMAX_DELAY);
    g_state.usb_tx_bytes += len;
    xSemaphoreGive(g_state_mu);
}

static void c5_link_cmd(const char *line)
{
    c5_link_write_raw(line, strlen(line));
}

/* Host traffic (TCP :5480 and the USB-C console). Dropped while a C5 update streams raw image bytes. */
static esp_err_t c5_link_write(const uint8_t *data, size_t len)
{
    if (g_ota_active) {
        return ESP_ERR_INVALID_STATE;
    }
    c5_link_write_raw(data, len);
    return ESP_OK;
}

static bool json_str_field(const char *line, const char *key, char *out, size_t out_sz)
{
    char pat[24];
    snprintf(pat, sizeof(pat), "\"%s\":\"", key);
    const char *p = strstr(line, pat);
    if (p == NULL || out_sz == 0) {
        return false;
    }
    p += strlen(pat);
    size_t n = 0;
    while (*p && *p != '"' && n + 1 < out_sz) {
        out[n++] = *p++;
    }
    out[n] = '\0';
    return true;
}

static uint32_t json_u32_field(const char *line, const char *key)
{
    char pat[24];
    snprintf(pat, sizeof(pat), "\"%s\":", key);
    const char *p = strstr(line, pat);
    return p ? (uint32_t)strtoul(p + strlen(pat), NULL, 10) : 0;
}

static void c5_handle_line(const char *line)
{
    if (strncmp(line, "@{\"t\":\"status\"", 14) == 0) {
        g_c5_last_status_us = esp_timer_get_time();
        char fw[24];
        if (json_str_field(line, "fw", fw, sizeof(fw))) {
            xSemaphoreTake(g_state_mu, portMAX_DELAY);
            snprintf(g_state.c5_fw, sizeof(g_state.c5_fw), "%s", fw);
            xSemaphoreGive(g_state_mu);
        }
    } else if (strncmp(line, "@{\"t\":\"ota\"", 11) == 0 && g_ota_evt_q != NULL) {
        c5_ota_evt_t evt = {0};
        json_str_field(line, "stage", evt.stage, sizeof(evt.stage));
        json_str_field(line, "sha", evt.sha, sizeof(evt.sha));
        json_str_field(line, "msg", evt.msg, sizeof(evt.msg));
        evt.got = json_u32_field(line, "got");
        char proj[40] = {0};
        if (json_str_field(line, "project", proj, sizeof(proj))) {
            const char *mode = "wired";
            if (strstr(proj, "_ble") != NULL) {
                mode = "ble";
            } else if (strstr(proj, "_wifi") != NULL) {
                mode = "wifi";
            }
            xSemaphoreTake(g_state_mu, portMAX_DELAY);
            snprintf(g_state.c5_mode, sizeof(g_state.c5_mode), "%s", mode);
            g_state.usb_connected = (g_state.c5_state == C5_STATE_ONLINE) && (strcmp(mode, "ble") != 0);
            xSemaphoreGive(g_state_mu);
        }
        xQueueSend(g_ota_evt_q, &evt, 0);
    }
}

static void c5_rx_task(void *arg)
{
    (void)arg;
    static uint8_t buf[512];
    static char line[2048];
    size_t line_len = 0;
    bool collecting = false;
    bool prev_at = false;
    while (true) {
        if (g_c5_link_closing) {
            vTaskDelay(pdMS_TO_TICKS(50));
            continue;
        }
        int n = uart_read_bytes(C5_LINK_UART, buf, sizeof(buf), pdMS_TO_TICKS(20));
        if (n <= 0) {
            continue;
        }
        g_c5_last_rx_us = esp_timer_get_time();
        xSemaphoreTake(g_state_mu, portMAX_DELAY);
        g_state.usb_rx_bytes += (uint64_t)n;
        const bool usb_console = g_state.usb_console_active;
        xSemaphoreGive(g_state_mu);

        ring_push_bytes(buf, (size_t)n); /* -> TCP :5480 */
        if (usb_console) {
            uart_write_bytes(USB_CONSOLE_UART, buf, (size_t)n); /* -> USB-C console */
        }

        /* 0x1E binary RF frames do not end with '\n', so `@{"t":...}\n` JSON records often start
         * immediately after the last byte of a binary frame. Trigger (or restart) framing on `@{`. */
        for (int i = 0; i < n; i++) {
            const char c = (char)buf[i];
            if (c == '\r') {
                continue;
            }
            if (c == '\n') {
                if (collecting && line_len >= 6 && strncmp(line, "@{\"t\":", 6) == 0) {
                    line[line_len] = '\0';
                    c5_handle_line(line);
                }
                collecting = false;
                line_len = 0;
                prev_at = false;
                continue;
            }
            if (prev_at && c == '{') {
                collecting = true;
                line[0] = '@';
                line[1] = '{';
                line_len = 2;
                prev_at = false;
                continue;
            }
            prev_at = (c == '@');
            if (collecting) {
                if (line_len + 1 < sizeof(line)) {
                    line[line_len++] = c;
                } else {
                    collecting = false;
                    line_len = 0;
                }
            }
        }
    }
}

/* Waits for the C5 to report status, probing with STATUS? (the probe also attaches the P4 as host). */
static bool c5_wait_status(int timeout_ms)
{
    const int64_t start = esp_timer_get_time();
    const int64_t since = start;
    int64_t next_probe = 0;
    while ((esp_timer_get_time() - start) < (int64_t)timeout_ms * 1000) {
        if (g_c5_last_status_us > since) {
            return true;
        }
        if (esp_timer_get_time() >= next_probe) {
            c5_link_cmd("\nSTATUS?\n");
            next_probe = esp_timer_get_time() + 400000;
        }
        vTaskDelay(pdMS_TO_TICKS(25));
    }
    return false;
}

static bool c5_wait_ota(const char *stage, uint32_t min_got, int timeout_ms, c5_ota_evt_t *out)
{
    const int64_t deadline = esp_timer_get_time() + (int64_t)timeout_ms * 1000;
    c5_ota_evt_t evt;
    while (esp_timer_get_time() < deadline) {
        if (xQueueReceive(g_ota_evt_q, &evt, pdMS_TO_TICKS(50)) != pdTRUE) {
            continue;
        }
        if (strcmp(evt.stage, "error") == 0) {
            ESP_LOGW(TAG, "C5 update error: %s", evt.msg);
            if (out) *out = evt;
            return false;
        }
        if (strcmp(evt.stage, stage) == 0 && evt.got >= min_got) {
            if (out) *out = evt;
            return true;
        }
        if (strcmp(stage, "ack") == 0 && strcmp(evt.stage, "done") == 0) {
            if (out) *out = evt;
            return true;
        }
    }
    return false;
}

/* Size + appended SHA-256 of the staged C5 app image (`c5_usb` partition). */
static bool staged_c5_image(const esp_partition_t **part_out, size_t *len_out, char sha_hex[65])
{
    const esp_partition_t *part =
        esp_partition_find_first(ESP_PARTITION_TYPE_DATA, C5_IMAGE_SUBTYPE, C5_IMAGE_PARTITION);
    if (part == NULL) {
        return false;
    }
    esp_image_header_t hdr;
    if (esp_partition_read(part, 0, &hdr, sizeof(hdr)) != ESP_OK || hdr.magic != ESP_IMAGE_HEADER_MAGIC ||
        hdr.chip_id != ESP_CHIP_ID_ESP32C5 || hdr.hash_appended != 1) {
        return false;
    }
    size_t off = sizeof(hdr);
    for (int i = 0; i < hdr.segment_count; i++) {
        esp_image_segment_header_t seg;
        if (esp_partition_read(part, off, &seg, sizeof(seg)) != ESP_OK) {
            return false;
        }
        off += sizeof(seg) + seg.data_len;
        if (off > part->size) {
            return false;
        }
    }
    /* ESP image layout: pad + 1 checksum byte align to a 16-byte boundary, followed by 32-byte SHA-256. */
    off = (off + 16U) & ~(size_t)15U;
    uint8_t sha[32];
    if (esp_partition_read(part, off, sha, sizeof(sha)) != ESP_OK) {
        return false;
    }
    off += 32;
    for (int i = 0; i < 32; i++) {
        snprintf(&sha_hex[i * 2], 3, "%02x", sha[i]);
    }
    *part_out = part;
    *len_out = off;
    return true;
}

static void c5_update_if_needed(void)
{
    const esp_partition_t *part = NULL;
    size_t len = 0;
    char staged_sha[65] = {0};
    if (!staged_c5_image(&part, &len, staged_sha)) {
        ESP_LOGI(TAG, "No staged C5 image; keeping the running C5 firmware");
        return;
    }
    xQueueReset(g_ota_evt_q);
    c5_link_cmd("OTA?\n");
    c5_ota_evt_t info = {0};
    if (!c5_wait_ota("info", 0, 2500, &info)) {
        ESP_LOGW(TAG, "C5 did not answer OTA?; skipping the C5 update");
        return;
    }
    if (strcasecmp(info.sha, staged_sha) == 0) {
        ESP_LOGI(TAG, "C5 firmware matches the staged image (%.12s)", staged_sha);
        return;
    }
    ESP_LOGW(TAG, "Updating C5: running %.12s -> staged %.12s (%u bytes)", info.sha, staged_sha, (unsigned)len);

    c5_set_state(C5_STATE_UPDATING);
    g_ota_active = true;
    vTaskDelay(pdMS_TO_TICKS(50));
    xQueueReset(g_ota_evt_q);
    char cmd[40];
    snprintf(cmd, sizeof(cmd), "OTA BEGIN %u\n", (unsigned)len);
    c5_link_cmd(cmd);
    bool ok = c5_wait_ota("ready", 0, 25000, NULL);
    static uint8_t block[C5_OTA_BLOCK];
    size_t off = 0;
    while (ok && off < len) {
        const size_t n = (len - off) > sizeof(block) ? sizeof(block) : (len - off);
        if (esp_partition_read(part, off, block, n) != ESP_OK) {
            ok = false;
            break;
        }
        c5_link_write_raw(block, n);
        off += n;
        ok = c5_wait_ota("ack", (uint32_t)off, 6000, NULL);
    }
    if (ok) {
        ok = (off == len);
    }
    g_ota_active = false;
    if (!ok) {
        ESP_LOGE(TAG, "C5 update failed at %u/%u bytes", (unsigned)off, (unsigned)len);
        c5_link_cmd("\nOTA ABORT\n");
    } else {
        ESP_LOGI(TAG, "C5 update streamed; pulsing C5 EN to boot new firmware");
        vTaskDelay(pdMS_TO_TICKS(250));
        c5_reset_pulse();
        vTaskDelay(pdMS_TO_TICKS(200));
    }
    if (!c5_wait_status(4000)) {
        c5_reset_pulse();
        vTaskDelay(pdMS_TO_TICKS(200));
    }
    if (c5_wait_status(6000)) {
        c5_set_state(C5_STATE_ONLINE);
        c5_link_cmd("OTA?\n");
    } else {
        c5_set_state(C5_STATE_ABSENT);
    }
}

static void handoff_to_provisioner_and_restart(void)
{
    /* Quiesce c5_rx_task without calling uart_driver_delete() (which asserts if a read was in flight),
     * hold C5 EN low long enough to discharge its 1 uF RC filter, and release the shared SDIO D0/D1 pins. */
    g_ota_active = true;
    g_c5_link_closing = true;
    vTaskDelay(pdMS_TO_TICKS(60));
    c5_enable(false);
    gpio_reset_pin(P4_C5_LINK_TX_GPIO);
    gpio_reset_pin(P4_C5_LINK_RX_GPIO);
    vTaskDelay(pdMS_TO_TICKS(150));
    esp_restart();
}

static void boot_provisioner_once(void)
{
    const esp_partition_t *part = NULL;
    size_t len = 0;
    char sha[65];
    if (!staged_c5_image(&part, &len, sha)) {
        ESP_LOGW(TAG, "C5 silent and no staged C5 image to provision");
        return;
    }
    if (s_prov_attempt_magic == PROV_RTC_MAGIC) {
        ESP_LOGW(TAG, "C5 still silent after one provisioning pass; not retrying until power-cycle");
        return;
    }
    const esp_partition_t *prov =
        esp_partition_find_first(ESP_PARTITION_TYPE_APP, ESP_PARTITION_SUBTYPE_APP_OTA_0, NULL);
    if (prov == NULL) {
        return;
    }
    esp_app_desc_t desc;
    if (esp_ota_get_partition_description(prov, &desc) != ESP_OK) {
        ESP_LOGW(TAG, "No C5 provisioner app in ota_0");
        return;
    }
    ESP_LOGW(TAG, "C5 silent: booting the C5 provisioner (%s %s) once", desc.project_name, desc.version);
    s_prov_attempt_magic = PROV_RTC_MAGIC;
    if (esp_ota_set_boot_partition(prov) == ESP_OK) {
        handoff_to_provisioner_and_restart();
    }
}

static void c5_supervisor_task(void *arg)
{
    (void)arg;
    c5_set_state(C5_STATE_BOOTING);
    vTaskDelay(pdMS_TO_TICKS(120));
    c5_enable(true);

    if (!c5_wait_status(6000)) {
        c5_set_state(C5_STATE_ABSENT);
        boot_provisioner_once();
        while (!c5_wait_status(3000)) {
        }
    }
    s_prov_attempt_magic = 0;
    c5_set_state(C5_STATE_ONLINE);
    c5_update_if_needed();

    while (true) {
        vTaskDelay(pdMS_TO_TICKS(1000));
        if (g_ota_active) {
            continue;
        }
        const int64_t now = esp_timer_get_time();
        if (now - g_c5_last_status_us > 3000000) {
            /* The C5 pushes status every second while a host is attached; re-attach after a DETACH. */
            c5_link_cmd("\nSTATUS?\n");
        }
        if (now - g_c5_last_rx_us > 15000000) {
            c5_set_state(C5_STATE_ABSENT);
        } else if (g_state.c5_state == C5_STATE_ABSENT) {
            c5_set_state(C5_STATE_ONLINE);
        }
    }
}

/* ---- NVS Network / Baud Configuration (UART0 local management only) ------------------------ */

static void load_bridge_cfg(void)
{
    memset(&g_cfg, 0, sizeof(g_cfg));
    g_cfg.baud_rate = USB_CONSOLE_BAUD;

    nvs_handle_t h;
    if (nvs_open("p4nano", NVS_READONLY, &h) != ESP_OK) {
        return;
    }
    uint32_t baud = 0;
    if (nvs_get_u32(h, "baud", &baud) == ESP_OK && baud >= 1200 && baud <= 4000000) {
        g_cfg.baud_rate = baud;
    }
    uint8_t is_static = 0;
    size_t sz = sizeof(g_cfg.ip);
    if (nvs_get_str(h, "ip", g_cfg.ip, &sz) == ESP_OK) {
        sz = sizeof(g_cfg.netmask);
        if (nvs_get_str(h, "mask", g_cfg.netmask, &sz) != ESP_OK) {
            snprintf(g_cfg.netmask, sizeof(g_cfg.netmask), "255.255.255.0");
        }
        sz = sizeof(g_cfg.gateway);
        if (nvs_get_str(h, "gw", g_cfg.gateway, &sz) != ESP_OK) {
            snprintf(g_cfg.gateway, sizeof(g_cfg.gateway), "0.0.0.0");
        }
        if (nvs_get_u8(h, "static", &is_static) == ESP_OK && is_static == 1) {
            g_cfg.static_ip = true;
        }
    }
    nvs_close(h);
}

static esp_err_t apply_net_cfg_to_netif(void)
{
    if (!g_eth_netif) {
        return ESP_ERR_INVALID_STATE;
    }
    if (!g_cfg.static_ip) {
        esp_netif_dhcpc_start(g_eth_netif);
        xSemaphoreTake(g_state_mu, portMAX_DELAY);
        g_state.using_static_ip = false;
        xSemaphoreGive(g_state_mu);
        return ESP_OK;
    }

    esp_netif_ip_info_t info;
    memset(&info, 0, sizeof(info));
    info.ip.addr = esp_ip4addr_aton(g_cfg.ip);
    info.netmask.addr = esp_ip4addr_aton(g_cfg.netmask);
    info.gw.addr = esp_ip4addr_aton(g_cfg.gateway);
    if (info.ip.addr == IPADDR_NONE || info.ip.addr == 0 || info.netmask.addr == IPADDR_NONE || info.netmask.addr == 0) {
        return ESP_ERR_INVALID_ARG;
    }
    esp_netif_dhcpc_stop(g_eth_netif);
    esp_err_t err = esp_netif_set_ip_info(g_eth_netif, &info);
    if (err == ESP_OK) {
        xSemaphoreTake(g_state_mu, portMAX_DELAY);
        g_state.using_static_ip = true;
        snprintf(g_state.ip_str, sizeof(g_state.ip_str), "%s", g_cfg.ip);
        snprintf(g_state.netmask_str, sizeof(g_state.netmask_str), "%s", g_cfg.netmask);
        snprintf(g_state.gw_str, sizeof(g_state.gw_str), "%s", g_cfg.gateway);
        xSemaphoreGive(g_state_mu);
    }
    return err;
}

static bool validate_and_store_net_cfg(bool is_static, const char *ip, const char *mask, const char *gw)
{
    if (is_static) {
        uint32_t ip_a = esp_ip4addr_aton(ip);
        uint32_t mk_a = esp_ip4addr_aton(mask);
        uint32_t gw_a = esp_ip4addr_aton(gw);
        if (ip_a == IPADDR_NONE || ip_a == 0 || mk_a == IPADDR_NONE || mk_a == 0 || gw_a == IPADDR_NONE) {
            return false;
        }
    }
    nvs_handle_t h;
    if (nvs_open("p4nano", NVS_READWRITE, &h) != ESP_OK) {
        return false;
    }
    nvs_set_u8(h, "static", is_static ? 1 : 0);
    xSemaphoreTake(g_state_mu, portMAX_DELAY);
    if (is_static) {
        nvs_set_str(h, "ip", ip);
        nvs_set_str(h, "mask", mask);
        nvs_set_str(h, "gw", gw);
        g_cfg.static_ip = true;
        snprintf(g_cfg.ip, sizeof(g_cfg.ip), "%s", ip);
        snprintf(g_cfg.netmask, sizeof(g_cfg.netmask), "%s", mask);
        snprintf(g_cfg.gateway, sizeof(g_cfg.gateway), "%s", gw);
    } else {
        g_cfg.static_ip = false;
    }
    xSemaphoreGive(g_state_mu);
    nvs_commit(h);
    nvs_close(h);
    return true;
}

static bool save_and_apply_net_cfg(bool is_static, const char *ip, const char *mask, const char *gw)
{
    if (!validate_and_store_net_cfg(is_static, ip, mask, gw)) {
        return false;
    }
    return apply_net_cfg_to_netif() == ESP_OK;
}

static bool save_and_apply_baud(uint32_t baud)
{
    if (baud < 9600 || baud > 3000000) {
        return false;
    }
    nvs_handle_t h;
    if (nvs_open("p4nano", NVS_READWRITE, &h) != ESP_OK) {
        return false;
    }
    nvs_set_u32(h, "baud", baud);
    nvs_commit(h);
    nvs_close(h);
    g_cfg.baud_rate = baud;
    uart_set_baudrate(USB_CONSOLE_UART, baud);
    xSemaphoreTake(g_state_mu, portMAX_DELAY);
    g_state.usb_baud = baud;
    xSemaphoreGive(g_state_mu);
    return true;
}

/* RESET_USB (UDP / console): the onboard C5 has no DTR/RTS lines, so it is reset through its EN pin. */
static bool reset_attached_usb_device(void)
{
    if (g_ota_active) {
        return false;
    }
    c5_reset_pulse();
    return true;
}

/* ---- Ethernet Events & Initialization ------------------------------------------------------- */

static void eth_event_handler(void *arg, esp_event_base_t event_base, int32_t event_id, void *event_data)
{
    (void)arg;
    (void)event_base;
    esp_eth_handle_t eth_handle = *(esp_eth_handle_t *)event_data;
    uint8_t mac[6] = {0};
    eth_speed_t speed = ETH_SPEED_100M;
    eth_duplex_t duplex = ETH_DUPLEX_FULL;

    switch (event_id) {
    case ETHERNET_EVENT_CONNECTED:
        esp_eth_ioctl(eth_handle, ETH_CMD_G_MAC_ADDR, mac);
        esp_eth_ioctl(eth_handle, ETH_CMD_G_SPEED, &speed);
        esp_eth_ioctl(eth_handle, ETH_CMD_G_DUPLEX_MODE, &duplex);
        xSemaphoreTake(g_state_mu, portMAX_DELAY);
        g_state.eth_link_up = true;
        g_state.link_speed_mbps = (speed == ETH_SPEED_100M) ? 100 : 10;
        g_state.full_duplex = (duplex == ETH_DUPLEX_FULL);
        snprintf(
            g_state.mac_str,
            sizeof(g_state.mac_str),
            "%02X:%02X:%02X:%02X:%02X:%02X",
            mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]
        );
        xSemaphoreGive(g_state_mu);
        ESP_LOGI(
            TAG,
            "Ethernet link UP (%d Mbps %s, MAC %02X:%02X:%02X:%02X:%02X:%02X)",
            (speed == ETH_SPEED_100M) ? 100 : 10,
            (duplex == ETH_DUPLEX_FULL) ? "Full-Duplex" : "Half-Duplex",
            mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]
        );
        break;
    case ETHERNET_EVENT_DISCONNECTED:
        xSemaphoreTake(g_state_mu, portMAX_DELAY);
        g_state.eth_link_up = false;
        if (!g_state.using_static_ip) {
            g_state.ip_str[0] = '\0';
        }
        xSemaphoreGive(g_state_mu);
        ESP_LOGW(TAG, "Ethernet link DOWN");
        break;
    default:
        break;
    }
}

static void got_ip_event_handler(void *arg, esp_event_base_t event_base, int32_t event_id, void *event_data)
{
    (void)arg;
    (void)event_base;
    (void)event_id;
    const ip_event_got_ip_t *event = (const ip_event_got_ip_t *)event_data;
    xSemaphoreTake(g_state_mu, portMAX_DELAY);
    snprintf(g_state.ip_str, sizeof(g_state.ip_str), IPSTR, IP2STR(&event->ip_info.ip));
    snprintf(g_state.netmask_str, sizeof(g_state.netmask_str), IPSTR, IP2STR(&event->ip_info.netmask));
    snprintf(g_state.gw_str, sizeof(g_state.gw_str), IPSTR, IP2STR(&event->ip_info.gw));
    xSemaphoreGive(g_state_mu);
    ESP_LOGI(TAG, "TCP serial bridge ready at %s:%d", g_state.ip_str, BRIDGE_TCP_PORT);
}

static void init_ethernet(void)
{
    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());

    esp_netif_config_t netif_cfg = ESP_NETIF_DEFAULT_ETH();
    g_eth_netif = esp_netif_new(&netif_cfg);
    esp_netif_set_hostname(g_eth_netif, "slaprf-p4-nano");

    eth_mac_config_t mac_cfg = ETH_MAC_DEFAULT_CONFIG();
    eth_esp32_emac_config_t esp32_emac_cfg = ETH_ESP32_EMAC_DEFAULT_CONFIG();
    esp32_emac_cfg.smi_gpio.mdc_num = P4_ETH_MDC_GPIO;
    esp32_emac_cfg.smi_gpio.mdio_num = P4_ETH_MDIO_GPIO;
    esp32_emac_cfg.interface = EMAC_DATA_INTERFACE_RMII;
    esp32_emac_cfg.clock_config.rmii.clock_mode = EMAC_CLK_EXT_IN;
    esp32_emac_cfg.clock_config.rmii.clock_gpio = P4_ETH_RMII_CLK_GPIO;
    esp32_emac_cfg.emac_dataif_gpio.rmii.tx_en_num = P4_ETH_TX_EN_GPIO;
    esp32_emac_cfg.emac_dataif_gpio.rmii.txd0_num = P4_ETH_TXD0_GPIO;
    esp32_emac_cfg.emac_dataif_gpio.rmii.txd1_num = P4_ETH_TXD1_GPIO;
    esp32_emac_cfg.emac_dataif_gpio.rmii.crs_dv_num = P4_ETH_CRS_DV_GPIO;
    esp32_emac_cfg.emac_dataif_gpio.rmii.rxd0_num = P4_ETH_RXD0_GPIO;
    esp32_emac_cfg.emac_dataif_gpio.rmii.rxd1_num = P4_ETH_RXD1_GPIO;

    esp_eth_mac_t *mac = esp_eth_mac_new_esp32(&esp32_emac_cfg, &mac_cfg);

    eth_phy_config_t phy_cfg = ETH_PHY_DEFAULT_CONFIG();
    phy_cfg.phy_addr = ESP_ETH_PHY_ADDR_AUTO;
    phy_cfg.reset_gpio_num = P4_ETH_PHY_RST_GPIO;
    esp_eth_phy_t *phy = esp_eth_phy_new_ip101(&phy_cfg);

    esp_eth_config_t eth_cfg = ETH_DEFAULT_CONFIG(mac, phy);
    esp_eth_handle_t eth_handle = NULL;
    ESP_ERROR_CHECK(esp_eth_driver_install(&eth_cfg, &eth_handle));
    ESP_ERROR_CHECK(esp_netif_attach(g_eth_netif, esp_eth_new_netif_glue(eth_handle)));

    uint8_t mac_addr[6] = {0};
    if (esp_eth_ioctl(eth_handle, ETH_CMD_G_MAC_ADDR, mac_addr) == ESP_OK) {
        xSemaphoreTake(g_state_mu, portMAX_DELAY);
        snprintf(
            g_state.mac_str,
            sizeof(g_state.mac_str),
            "%02X:%02X:%02X:%02X:%02X:%02X",
            mac_addr[0], mac_addr[1], mac_addr[2], mac_addr[3], mac_addr[4], mac_addr[5]
        );
        xSemaphoreGive(g_state_mu);
    }

    ESP_ERROR_CHECK(esp_event_handler_register(ETH_EVENT, ESP_EVENT_ANY_ID, &eth_event_handler, NULL));
    ESP_ERROR_CHECK(esp_event_handler_register(IP_EVENT, IP_EVENT_ETH_GOT_IP, &got_ip_event_handler, NULL));

    apply_net_cfg_to_netif();
    ESP_ERROR_CHECK(esp_eth_start(eth_handle));
}

/* ---- Out-of-Band UDP :5480 Discovery & Pure Raw TCP :5480 Serial Pipe ---------------------- */

static void udp_discovery_task(void *arg)
{
    (void)arg;
    int sock = socket(AF_INET, SOCK_DGRAM, IPPROTO_IP);
    if (sock < 0) {
        ESP_LOGE(TAG, "UDP discovery socket failed: errno=%d", errno);
        vTaskDelete(NULL);
        return;
    }
    int yes = 1;
    setsockopt(sock, SOL_SOCKET, SO_BROADCAST, &yes, sizeof(yes));
    setsockopt(sock, SOL_SOCKET, SO_REUSEADDR, &yes, sizeof(yes));

    struct sockaddr_in bind_addr = {
        .sin_family = AF_INET,
        .sin_port = htons(BRIDGE_TCP_PORT),
        .sin_addr.s_addr = htonl(INADDR_ANY),
    };
    if (bind(sock, (struct sockaddr *)&bind_addr, sizeof(bind_addr)) < 0) {
        ESP_LOGE(TAG, "UDP discovery bind(:%d) failed: errno=%d", BRIDGE_TCP_PORT, errno);
        close(sock);
        vTaskDelete(NULL);
        return;
    }

    char rx_buf[192];
    char tx_buf[640];
    while (true) {
        struct sockaddr_in src_addr;
        socklen_t socklen = sizeof(src_addr);
        ssize_t n = recvfrom(sock, rx_buf, sizeof(rx_buf) - 1, 0, (struct sockaddr *)&src_addr, &socklen);
        if (n <= 0) {
            continue;
        }
        rx_buf[n] = '\0';
        while (n > 0 && (rx_buf[n - 1] == '\n' || rx_buf[n - 1] == '\r' || rx_buf[n - 1] == ' ' || rx_buf[n - 1] == '\t')) {
            rx_buf[--n] = '\0';
        }
        const char *cmd = rx_buf;
        while (*cmd == ' ' || *cmd == '\t') {
            cmd++;
        }

        if (strcasecmp(cmd, "DISCOVER?") == 0 || strcasecmp(cmd, "SLAPRF_DISCOVER?") == 0 ||
            strcasecmp(cmd, "STATUS?") == 0 || strcasecmp(cmd, "BRIDGE?") == 0 || strcasecmp(cmd, "NETCFG?") == 0) {
            size_t len = format_bridge_json(tx_buf, sizeof(tx_buf), false);
            if (len > 0) {
                sendto(sock, tx_buf, len, 0, (struct sockaddr *)&src_addr, socklen);
            }
        } else if (strncasecmp(cmd, "BAUD ", 5) == 0) {
            uint32_t b = (uint32_t)strtoul(cmd + 5, NULL, 10);
            bool ok = save_and_apply_baud(b);
            int ack_n = snprintf(tx_buf, sizeof(tx_buf), "{\"ok\":%s,\"baud\":%" PRIu32 "}", ok ? "true" : "false", b);
            if (ack_n > 0) {
                sendto(sock, tx_buf, (size_t)ack_n, 0, (struct sockaddr *)&src_addr, socklen);
            }
        } else if (strncasecmp(cmd, "CTRL ", 5) == 0) {
            /* Out-of-band serial control lines (`CTRL dtr=1 rts=0 baud=115200`) so TCP :5480
             * stays 100% pure unescaped serial bytes while still supporting remote DTR/RTS/baud! */
            int dtr = -1, rts = -1;
            unsigned long baud = 0;
            const char *p_dtr = strstr(cmd + 5, "dtr=");
            const char *p_rts = strstr(cmd + 5, "rts=");
            const char *p_baud = strstr(cmd + 5, "baud=");
            if (p_dtr) {
                dtr = atoi(p_dtr + 4) ? 1 : 0;
            }
            if (p_rts) {
                rts = atoi(p_rts + 4) ? 1 : 0;
            }
            if (p_baud) {
                baud = strtoul(p_baud + 5, NULL, 10);
            }
            if (baud >= 1200 && baud <= 4000000) {
                save_and_apply_baud((uint32_t)baud);
            }
            if (dtr >= 0 || rts >= 0) {
                bool next_dtr = true;
                bool next_rts = false;
                xSemaphoreTake(g_state_mu, portMAX_DELAY);
                next_dtr = (dtr >= 0) ? (dtr != 0) : g_state.usb_dtr;
                next_rts = (rts >= 0) ? (rts != 0) : g_state.usb_rts;
                g_state.usb_dtr = next_dtr;
                g_state.usb_rts = next_rts;
                xSemaphoreGive(g_state_mu);

                (void)next_dtr;
                (void)next_rts;
            }
            int ack_n = snprintf(tx_buf, sizeof(tx_buf), "{\"ok\":true}");
            if (ack_n > 0) {
                sendto(sock, tx_buf, (size_t)ack_n, 0, (struct sockaddr *)&src_addr, socklen);
            }
        } else if (strcasecmp(cmd, "NETCFG DHCP") == 0) {
            bool ok = validate_and_store_net_cfg(false, "", "", "");
            int ack_n = snprintf(tx_buf, sizeof(tx_buf), "{\"ok\":%s,\"mode\":\"dhcp\"}", ok ? "true" : "false");
            if (ack_n > 0) {
                sendto(sock, tx_buf, (size_t)ack_n, 0, (struct sockaddr *)&src_addr, socklen);
            }
            if (ok) {
                vTaskDelay(pdMS_TO_TICKS(25));
                apply_net_cfg_to_netif();
            }
        } else if (strncasecmp(cmd, "NETCFG STATIC ", 14) == 0) {
            char ip[20] = {0}, mask[20] = {0}, gw[20] = "0.0.0.0";
            int parts = sscanf(cmd + 14, "%19s %19s %19s", ip, mask, gw);
            bool ok = (parts >= 2) && validate_and_store_net_cfg(true, ip, mask, gw);
            int ack_n = snprintf(
                tx_buf,
                sizeof(tx_buf),
                "{\"ok\":%s,\"mode\":\"static\",\"ip\":\"%s\",\"netmask\":\"%s\",\"gateway\":\"%s\"}",
                ok ? "true" : "false",
                ip,
                mask,
                gw
            );
            if (ack_n > 0) {
                sendto(sock, tx_buf, (size_t)ack_n, 0, (struct sockaddr *)&src_addr, socklen);
            }
            if (ok) {
                vTaskDelay(pdMS_TO_TICKS(25));
                apply_net_cfg_to_netif();
            }
        } else if (strcasecmp(cmd, "RESET_USB") == 0) {
            bool ok = reset_attached_usb_device();
            int ack_n = snprintf(tx_buf, sizeof(tx_buf), "{\"ok\":%s,\"cmd\":\"RESET_USB\"}", ok ? "true" : "false");
            if (ack_n > 0) {
                sendto(sock, tx_buf, (size_t)ack_n, 0, (struct sockaddr *)&src_addr, socklen);
            }
        } else if (strcasecmp(cmd, "RESET_COUNTERS") == 0) {
            xSemaphoreTake(g_state_mu, portMAX_DELAY);
            g_state.usb_rx_bytes = 0;
            g_state.usb_tx_bytes = 0;
            xSemaphoreGive(g_state_mu);
            int ack_n = snprintf(tx_buf, sizeof(tx_buf), "{\"ok\":true}");
            if (ack_n > 0) {
                sendto(sock, tx_buf, (size_t)ack_n, 0, (struct sockaddr *)&src_addr, socklen);
            }
        } else if (strcasecmp(cmd, "REBOOT") == 0) {
            int ack_n = snprintf(tx_buf, sizeof(tx_buf), "{\"ok\":true,\"cmd\":\"REBOOT\"}");
            if (ack_n > 0) {
                sendto(sock, tx_buf, (size_t)ack_n, 0, (struct sockaddr *)&src_addr, socklen);
            }
            vTaskDelay(pdMS_TO_TICKS(80));
            esp_restart();
        }
    }
}

static void sync_tcp_clients_state(void)
{
    int count = 0;
    char peers[96] = {0};
    size_t pos = 0;

    xSemaphoreTake(g_clients_mu, portMAX_DELAY);
    for (int i = 0; i < MAX_TCP_CLIENTS; i++) {
        if (g_tcp_clients[i].fd >= 0) {
            count++;
            int w = snprintf(peers + pos, sizeof(peers) - pos, "%s%s", pos > 0 ? ", " : "", g_tcp_clients[i].peer_ip);
            if (w > 0) {
                size_t adv = (size_t)w;
                pos = (pos + adv < sizeof(peers)) ? (pos + adv) : (sizeof(peers) - 1);
            }
        }
    }
    g_tcp_client_count = count;
    xSemaphoreGive(g_clients_mu);

    xSemaphoreTake(g_state_mu, portMAX_DELAY);
    g_state.tcp_connected = (count > 0);
    g_state.tcp_clients = count;
    snprintf(g_state.tcp_peer, sizeof(g_state.tcp_peer), "%s", peers);
    xSemaphoreGive(g_state_mu);
}

static void tcp_tx_pump_task(void *arg)
{
    (void)arg;
    uint8_t chunk[1460];
    int fds[MAX_TCP_CLIENTS];

    while (true) {
        ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(20));
        while (true) {
            if (g_tcp_client_count <= 0) {
                ring_clear();
                break;
            }
            size_t n = ring_pop_bytes(chunk, sizeof(chunk));
            if (n == 0) {
                break;
            }

            xSemaphoreTake(g_clients_mu, portMAX_DELAY);
            for (int i = 0; i < MAX_TCP_CLIENTS; i++) {
                fds[i] = g_tcp_clients[i].fd;
            }
            xSemaphoreGive(g_clients_mu);

            for (int i = 0; i < MAX_TCP_CLIENTS; i++) {
                int fd = fds[i];
                if (fd < 0) {
                    continue;
                }
                size_t sent_total = 0;
                int retries = 0;
                while (sent_total < n) {
                    ssize_t w = send(fd, chunk + sent_total, n - sent_total, 0);
                    if (w < 0) {
                        if (errno == EINTR) {
                            continue;
                        }
                        if ((errno == EAGAIN || errno == EWOULDBLOCK) && retries < 2) {
                            retries++;
                            vTaskDelay(pdMS_TO_TICKS(1));
                            continue;
                        }
                        /* Stall or disconnect: shut down socket so tcp_server_task reclaims the slot */
                        shutdown(fd, SHUT_RDWR);
                        break;
                    }
                    if (w == 0) {
                        shutdown(fd, SHUT_RDWR);
                        break;
                    }
                    sent_total += (size_t)w;
                }
            }
        }
    }
}

static void configure_client_socket(int fd)
{
    int nodelay = 1;
    int keepalive = 1;
    int keepidle = 3;
    int keepintvl = 1;
    int keepcnt = 2;
    struct timeval snd_tv = {.tv_sec = 0, .tv_usec = 120000};
    setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &nodelay, sizeof(nodelay));
    setsockopt(fd, SOL_SOCKET, SO_KEEPALIVE, &keepalive, sizeof(keepalive));
    setsockopt(fd, IPPROTO_TCP, TCP_KEEPIDLE, &keepidle, sizeof(keepidle));
    setsockopt(fd, IPPROTO_TCP, TCP_KEEPINTVL, &keepintvl, sizeof(keepintvl));
    setsockopt(fd, IPPROTO_TCP, TCP_KEEPCNT, &keepcnt, sizeof(keepcnt));
    setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &snd_tv, sizeof(snd_tv));
}

static void tcp_server_task(void *arg)
{
    (void)arg;
    int listen_fd = socket(AF_INET, SOCK_STREAM, IPPROTO_IP);
    if (listen_fd < 0) {
        ESP_LOGE(TAG, "TCP socket failed: errno=%d", errno);
        vTaskDelete(NULL);
        return;
    }
    int yes = 1;
    setsockopt(listen_fd, SOL_SOCKET, SO_REUSEADDR, &yes, sizeof(yes));

    struct sockaddr_in bind_addr = {
        .sin_family = AF_INET,
        .sin_port = htons(BRIDGE_TCP_PORT),
        .sin_addr.s_addr = htonl(INADDR_ANY),
    };
    if (bind(listen_fd, (struct sockaddr *)&bind_addr, sizeof(bind_addr)) < 0 || listen(listen_fd, MAX_TCP_CLIENTS + 2) < 0) {
        ESP_LOGE(TAG, "TCP bind/listen(:%d) failed: errno=%d", BRIDGE_TCP_PORT, errno);
        close(listen_fd);
        vTaskDelete(NULL);
        return;
    }

    ESP_LOGI(TAG, "Raw TCP serial server listening on :%d (max %d concurrent clients)", BRIDGE_TCP_PORT, MAX_TCP_CLIENTS);

    uint8_t rx_buf[1024];
    while (true) {
        fd_set rfds;
        FD_ZERO(&rfds);
        FD_SET(listen_fd, &rfds);
        int max_fd = listen_fd;

        xSemaphoreTake(g_clients_mu, portMAX_DELAY);
        for (int i = 0; i < MAX_TCP_CLIENTS; i++) {
            int cfd = g_tcp_clients[i].fd;
            if (cfd >= 0) {
                FD_SET(cfd, &rfds);
                if (cfd > max_fd) {
                    max_fd = cfd;
                }
            }
        }
        xSemaphoreGive(g_clients_mu);

        struct timeval tv = {.tv_sec = 1, .tv_usec = 0};
        int sel = select(max_fd + 1, &rfds, NULL, NULL, &tv);
        if (sel < 0) {
            if (errno == EINTR) {
                continue;
            }
            vTaskDelay(pdMS_TO_TICKS(20));
            continue;
        }
        if (sel == 0) {
            continue;
        }

        if (FD_ISSET(listen_fd, &rfds)) {
            struct sockaddr_in next_addr;
            socklen_t nlen = sizeof(next_addr);
            int nfd = accept(listen_fd, (struct sockaddr *)&next_addr, &nlen);
            if (nfd >= 0) {
                char peer_ip[16] = {0};
                inet_ntoa_r(next_addr.sin_addr, peer_ip, sizeof(peer_ip) - 1);

                /* First reap any active slot whose peer already closed before rejecting a new connection */
                xSemaphoreTake(g_clients_mu, portMAX_DELAY);
                for (int i = 0; i < MAX_TCP_CLIENTS; i++) {
                    int efd = g_tcp_clients[i].fd;
                    if (efd >= 0) {
                        uint8_t peek_b = 0;
                        ssize_t pr = recv(efd, &peek_b, 1, MSG_PEEK | MSG_DONTWAIT);
                        if (pr == 0 || (pr < 0 && errno != EAGAIN && errno != EWOULDBLOCK && errno != EINTR)) {
                            close(efd);
                            g_tcp_clients[i].fd = -1;
                            g_tcp_clients[i].peer_ip[0] = '\0';
                            if (g_tcp_client_count > 0) {
                                g_tcp_client_count--;
                            }
                        }
                    }
                }

                int chosen_slot = -1;
                int prev_count = g_tcp_client_count;
                char busy_owner[16] = {0};
                for (int i = 0; i < MAX_TCP_CLIENTS; i++) {
                    if (g_tcp_clients[i].fd < 0) {
                        chosen_slot = i;
                        break;
                    }
                    if (busy_owner[0] == '\0') {
                        snprintf(busy_owner, sizeof(busy_owner), "%s", g_tcp_clients[i].peer_ip);
                    }
                }
                if (chosen_slot >= 0) {
                    configure_client_socket(nfd);
                    if (prev_count == 0) {
                        ring_clear();
                    }
                    g_tcp_clients[chosen_slot].fd = nfd;
                    snprintf(g_tcp_clients[chosen_slot].peer_ip, sizeof(g_tcp_clients[chosen_slot].peer_ip), "%s", peer_ip);
                    g_tcp_client_count = prev_count + 1;
                }
                xSemaphoreGive(g_clients_mu);

                if (chosen_slot < 0) {
                    /* Send a brief BUSY notice on the rejected socket and close it without touching the active owner */
                    char busy_msg[128];
                    int bn = snprintf(
                        busy_msg,
                        sizeof(busy_msg),
                        "@{\"t\":\"err\",\"code\":\"BUSY\",\"peer\":\"%s\"}\n",
                        busy_owner[0] ? busy_owner : "another client"
                    );
                    if (bn > 0) {
                        struct timeval btv = {.tv_sec = 0, .tv_usec = 40000};
                        setsockopt(nfd, SOL_SOCKET, SO_SNDTIMEO, &btv, sizeof(btv));
                        send(nfd, busy_msg, (size_t)bn, 0);
                    }
                    ESP_LOGW(TAG, "Rejected TCP client %s: serial port already in use by %s", peer_ip, busy_owner);
                    close(nfd);
                } else {
                    sync_tcp_clients_state();
                    ESP_LOGI(TAG, "TCP client connected from %s", peer_ip);
                }
            }
        }

        for (int i = 0; i < MAX_TCP_CLIENTS; i++) {
            int cfd = -1;
            char peer_ip[16] = {0};
            xSemaphoreTake(g_clients_mu, portMAX_DELAY);
            cfd = g_tcp_clients[i].fd;
            if (cfd >= 0) {
                snprintf(peer_ip, sizeof(peer_ip), "%s", g_tcp_clients[i].peer_ip);
            }
            xSemaphoreGive(g_clients_mu);

            if (cfd < 0 || !FD_ISSET(cfd, &rfds)) {
                continue;
            }

            ssize_t n = recv(cfd, rx_buf, sizeof(rx_buf), 0);
            if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR)) {
                continue;
            }
            if (n <= 0) {
                xSemaphoreTake(g_clients_mu, portMAX_DELAY);
                g_tcp_clients[i].fd = -1;
                g_tcp_clients[i].peer_ip[0] = '\0';
                xSemaphoreGive(g_clients_mu);

                close(cfd);
                sync_tcp_clients_state();
                if (g_tcp_client_count <= 0) {
                    ring_clear();
                }
                ESP_LOGI(TAG, "TCP client disconnected (%s), active=%d/%d", peer_ip, g_tcp_client_count, MAX_TCP_CLIENTS);
                continue;
            }

            /* Pure transparent passthrough: write every TCP byte verbatim to USB TX */
            c5_link_write(rx_buf, (size_t)n);
        }
    }
}

/* ---- USB-C console (UART0 via CH343): pass-through to the C5 plus local bridge commands -------- */

static void usb_console_reply(const char *s)
{
    uart_write_bytes(USB_CONSOLE_UART, s, strlen(s));
}

/* Returns true when the line was a P4-local command (not forwarded to the C5). */
static bool usb_console_local_command(const char *cmd, char *reply, size_t reply_sz)
{
    if (strcasecmp(cmd, "BRIDGE?") == 0 || strcasecmp(cmd, "NETCFG?") == 0) {
        format_bridge_json(reply, reply_sz, true);
        usb_console_reply(reply);
    } else if (strncasecmp(cmd, "BAUD ", 5) == 0) {
        uint32_t b = (uint32_t)strtoul(cmd + 5, NULL, 10);
        int n = snprintf(reply, reply_sz, "@{\"t\":\"baud\",\"ok\":%s,\"baud\":%" PRIu32 "}\n",
                         (b >= 9600 && b <= 3000000) ? "true" : "false", b);
        if (n > 0) {
            usb_console_reply(reply);
        }
        uart_wait_tx_done(USB_CONSOLE_UART, pdMS_TO_TICKS(100));
        save_and_apply_baud(b);
    } else if (strcasecmp(cmd, "NETCFG DHCP") == 0) {
        bool ok = save_and_apply_net_cfg(false, "", "", "");
        snprintf(reply, reply_sz, "@{\"t\":\"netcfg\",\"ok\":%s,\"mode\":\"dhcp\"}\n", ok ? "true" : "false");
        usb_console_reply(reply);
    } else if (strncasecmp(cmd, "NETCFG STATIC ", 14) == 0) {
        char ip[20] = {0}, mask[20] = {0}, gw[20] = "0.0.0.0";
        int parts = sscanf(cmd + 14, "%19s %19s %19s", ip, mask, gw);
        bool ok = (parts >= 2) && save_and_apply_net_cfg(true, ip, mask, gw);
        snprintf(reply, reply_sz,
                 "@{\"t\":\"netcfg\",\"ok\":%s,\"mode\":\"static\",\"ip\":\"%s\",\"netmask\":\"%s\",\"gateway\":\"%s\"}\n",
                 ok ? "true" : "false", ip, mask, gw);
        usb_console_reply(reply);
    } else if (strcasecmp(cmd, "RESET_C5") == 0 || strcasecmp(cmd, "RESET_USB") == 0) {
        bool ok = reset_attached_usb_device();
        snprintf(reply, reply_sz, "@{\"t\":\"reset_c5\",\"ok\":%s}\n", ok ? "true" : "false");
        usb_console_reply(reply);
    } else if (strcasecmp(cmd, "REBOOT_P4") == 0) {
        usb_console_reply("@{\"t\":\"ack\",\"cmd\":\"REBOOT_P4\"}\n");
        uart_wait_tx_done(USB_CONSOLE_UART, pdMS_TO_TICKS(100));
        esp_restart();
    } else if (strcasecmp(cmd, "PROVISION_C5") == 0) {
        /* Bench / recovery: force one ESP-Hosted SDIO provisioning pass on the next boot. */
        s_prov_attempt_magic = 0;
        const esp_partition_t *prov =
            esp_partition_find_first(ESP_PARTITION_TYPE_APP, ESP_PARTITION_SUBTYPE_APP_OTA_0, NULL);
        bool ok = prov != NULL && esp_ota_set_boot_partition(prov) == ESP_OK;
        snprintf(reply, reply_sz, "@{\"t\":\"provision_c5\",\"ok\":%s}\n", ok ? "true" : "false");
        usb_console_reply(reply);
        if (ok) {
            uart_wait_tx_done(USB_CONSOLE_UART, pdMS_TO_TICKS(100));
            handoff_to_provisioner_and_restart();
        }
    } else {
        return false;
    }
    return true;
}

static void usb_console_task(void *arg)
{
    (void)arg;
    uart_driver_install(USB_CONSOLE_UART, 4096, 8192, 0, NULL, 0);
    uart_set_baudrate(USB_CONSOLE_UART, g_cfg.baud_rate);
    uart_flush_input(USB_CONSOLE_UART);

    uint8_t rx[128];
    char line[300];
    size_t len = 0;
    char reply[700];

    while (true) {
        int r = uart_read_bytes(USB_CONSOLE_UART, rx, sizeof(rx), pdMS_TO_TICKS(50));
        for (int i = 0; i < r; i++) {
            const unsigned char uch = rx[i];
            const char ch = (char)uch;
            if (ch == '\r') {
                continue;
            }
            if (ch != '\n') {
                if ((uch >= 0x20 && uch < 0x7F) || ch == '\t') {
                    if (len + 2 < sizeof(line)) {
                        line[len++] = ch;
                    }
                }
                continue;
            }
            line[len] = '\0';
            const char *cmd = line;
            while (*cmd == ' ' || *cmd == '\t') {
                cmd++;
            }
            if (*cmd != '\0' && !usb_console_local_command(cmd, reply, sizeof(reply))) {
                xSemaphoreTake(g_state_mu, portMAX_DELAY);
                const bool first = !g_state.usb_console_active;
                g_state.usb_console_active = true;
                xSemaphoreGive(g_state_mu);
                if (first) {
                    /* A SlapRF host is reading this port now: keep P4 log text out of its stream. */
                    esp_log_level_set("*", ESP_LOG_ERROR);
                }
                line[len++] = '\n';
                c5_link_write((const uint8_t *)line, len);
            }
            len = 0;
        }
    }
}

void app_main(void)
{
    g_state_mu = xSemaphoreCreateMutex();
    g_link_tx_mu = xSemaphoreCreateMutex();
    g_ring_mu = xSemaphoreCreateMutex();
    g_clients_mu = xSemaphoreCreateMutex();
    g_ota_evt_q = xQueueCreate(16, sizeof(c5_ota_evt_t));
    for (int i = 0; i < MAX_TCP_CLIENTS; i++) {
        g_tcp_clients[i].fd = -1;
        g_tcp_clients[i].peer_ip[0] = '\0';
    }
    memset(&g_state, 0, sizeof(g_state));
    g_state.usb_vid = 0x303A; /* Espressif ESP32-C5 (onboard), as the bridge JSON "attached device" */
    g_state.usb_pid = 0x1001;
    g_state.usb_dtr = true;

    /* 1. Hold the onboard C5 in reset until the UART link is configured */
    c5_link_init();

    /* 2. NVS: optional static IP and USB-C console baud */
    esp_err_t nvs_err = nvs_flash_init();
    if (nvs_err == ESP_ERR_NVS_NO_FREE_PAGES || nvs_err == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_ERROR_CHECK(nvs_flash_erase());
        nvs_err = nvs_flash_init();
    }
    ESP_ERROR_CHECK(nvs_err);
    load_bridge_cfg();
    g_state.usb_baud = g_cfg.baud_rate;

    /* 3. Bring up the C5 UART link and 921600 USB-C console immediately (before Ethernet PHY autoneg,
     * which can wait ~4 s when RJ45 is unplugged) so USB Hub mode attaches in ~1 s after reset. */
    xTaskCreate(c5_rx_task, "c5_rx", 6144, NULL, 19, NULL);
    xTaskCreate(c5_supervisor_task, "c5_sup", 6144, NULL, 10, NULL);
    ESP_LOGI(TAG, "SlapRF P4-NANO host v%s: Ethernet TCP/UDP :%d + USB-C console @ %" PRIu32 " baud",
             BRIDGE_FW_VERSION, BRIDGE_TCP_PORT, g_cfg.baud_rate);
    fflush(stdout);
    esp_rom_output_tx_wait_idle(0);
    xTaskCreate(usb_console_task, "usb_con", 6144, NULL, 8, NULL);

    /* 4. 100 Mbps RMII Ethernet (IP101GRI) with optional PoE power + TCP/UDP :5480 servers */
    init_ethernet();
    xTaskCreate(tcp_tx_pump_task, "tcp_tx", 4096, NULL, 18, &g_tcp_tx_task);
    xTaskCreate(udp_discovery_task, "udp_disc", 4096, NULL, 12, NULL);
    xTaskCreate(tcp_server_task, "tcp_srv", 6144, NULL, 14, NULL);
}
