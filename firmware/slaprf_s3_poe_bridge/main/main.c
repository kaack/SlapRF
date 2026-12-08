/*
 * Generic PoE Ethernet <-> Hardware UART Bridge Firmware
 * Target: Waveshare ESP32-S3-ETH (ESP32-S3R8 + W5500 SPI 10/100M Ethernet + PoE)
 *
 * Design:
 *  - Pure, protocol-agnostic raw TCP <-> UART bridge on TCP port 5480:
 *      * Every byte received on TCP :5480 is transmitted verbatim over UART1 (default TX=GPIO43, 921600 8N1).
 *      * Every byte received on UART1 (default RX=GPIO44, 921600 8N1) is streamed verbatim to TCP :5480
 *        with TCP_NODELAY=1 (<0.5 ms latency) and zero protocol inspection or injected bytes while a TCP
 *        client is connected.
 *  - Leaves GPIO 4, 5, 6, 7 (onboard MicroSD slot) completely untouched.
 *  - Brings up 100 Mbps W5500 SPI Ethernet (SCLK=13, MOSI=11, MISO=12, CS=14, INT=10, RST=9) with
 *    factory ESP_MAC_ETH eFuse MAC, DHCP + RFC 3927 AutoIP (169.254.x.x) fallback, and optional
 *    persistent static IP configuration via USB-C or UDP :5480 (`NETCFG STATIC <ip> <mask> <gw>`).
 *  - Out-of-band UDP :5480 discovery responder (`DISCOVER?` / `SLAPRF_DISCOVER?`) reports IP, MAC,
 *    Ethernet link speed, baud rate, and attached UART Hub presence (`usbConnected`) without touching
 *    the active TCP serial stream.
 *  - Native USB-Serial-JTAG (GPIO19/20 USB-C port) exposes local management (`STATUS?`, `BAUD <n>`,
 *    `PINS <tx> <rx>`, `NETCFG`, `REBOOT`) for WebSerial flash verification and bench diagnostics.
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
#include "driver/spi_master.h"
#include "driver/uart.h"
#include "driver/usb_serial_jtag.h"
#include "esp_err.h"
#include "esp_eth.h"
#include "esp_eth_mac_spi.h"
#include "esp_event.h"
#include "esp_log.h"
#include "esp_mac.h"
#include "esp_netif.h"
#include "esp_system.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "lwip/inet.h"
#include "lwip/sockets.h"
#include "nvs.h"
#include "nvs_flash.h"

#define BRIDGE_FW_VERSION       "0.2.3"
#define BRIDGE_TCP_PORT         5480
#define MAX_TCP_CLIENTS         1
#define DEFAULT_UART_BAUD       921600

/* Waveshare ESP32-S3-ETH hardware pin map */
#define S3_ETH_SPI_HOST         SPI2_HOST
#define S3_ETH_SPI_CLOCK_HZ     (32 * 1000 * 1000)
#define S3_ETH_SCLK_GPIO        13
#define S3_ETH_MOSI_GPIO        11
#define S3_ETH_MISO_GPIO        12
#define S3_ETH_CS_GPIO          14
#define S3_ETH_INT_GPIO         10
#define S3_ETH_RST_GPIO         9

/* Default 3.3V UART bridge pins to ESP32-C5 Hub (GPIO 4-7 onboard MicroSD slot stays untouched) */
#define BRIDGE_UART_NUM         UART_NUM_1
#define DEFAULT_UART_TX_GPIO    43
#define DEFAULT_UART_RX_GPIO    44

#define UART_RX_RING_SIZE       65536
#define UART_ONLINE_HOLD_US     6500000LL
#define UART_IDLE_PROBE_US      2500000LL
#define UART_SCAN_STEP_US       80000LL
#define UART_SCAN_PAUSE_US      1000000LL

typedef struct {
    int tx_gpio;
    int rx_gpio;
} uart_pin_pair_t;

/*
 * Automatic multi-UART + polarity scan table across Waveshare ESP32-S3-ETH header UART pins:
 *  - IO43 / IO44: ESP32-S3 native UART0 (U0TXD Pin #21 / U0RXD Pin #22, bottom-left corner)
 *  - IO17 / IO18: ESP32-S3 native UART1 (U1TXD Pin #33 / U1RXD Pin #30, upper-left header)
 *  - IO17 / IO16: Classic ESP32 UART2 pair (Pin #33 / Pin #31, upper-left header)
 * Both normal (TX->RX) and reversed (TX->TX / RX->RX) wire polarities are probed automatically.
 */
static const uart_pin_pair_t k_s3_uart_candidates[] = {
    {43, 44},
    {44, 43},
    {17, 18},
    {18, 17},
    {17, 16},
    {16, 17},
};
#define NUM_S3_UART_CANDIDATES  (sizeof(k_s3_uart_candidates) / sizeof(k_s3_uart_candidates[0]))

static const char *TAG = "s3_poe_bridge";

typedef struct {
    bool static_ip;
    char ip[16];
    char netmask[16];
    char gateway[16];
    uint32_t baud_rate;
    int tx_gpio;
    int rx_gpio;
    bool auto_pins;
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

    bool usb_connected;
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
} bridge_state_t;

typedef struct {
    int fd;
    char peer_ip[16];
} tcp_client_slot_t;

static SemaphoreHandle_t g_state_mu = NULL;
static SemaphoreHandle_t g_uart_tx_mu = NULL;
static SemaphoreHandle_t g_ring_mu = NULL;
static SemaphoreHandle_t g_clients_mu = NULL;

static bridge_state_t g_state;
static bridge_cfg_t g_cfg;
static esp_netif_t *g_eth_netif = NULL;

static tcp_client_slot_t g_tcp_clients[MAX_TCP_CLIENTS];
static volatile int g_tcp_client_count = 0;
static TaskHandle_t g_tcp_tx_task = NULL;
static volatile int64_t g_last_uart_rx_us = 0;

static uint8_t g_rx_ring[UART_RX_RING_SIZE];
static size_t g_rx_head = 0;
static size_t g_rx_tail = 0;
static size_t g_rx_count = 0;

/* ---- Lock-protected ring buffer: UART RX -> TCP TX ------------------------------------------ */

static void ring_push_bytes(const uint8_t *data, size_t len)
{
    if (len == 0 || g_tcp_client_count <= 0) {
        return;
    }
    xSemaphoreTake(g_ring_mu, portMAX_DELAY);
    if (len >= UART_RX_RING_SIZE) {
        data += (len - UART_RX_RING_SIZE);
        len = UART_RX_RING_SIZE;
        g_rx_head = 0;
        g_rx_tail = 0;
        g_rx_count = 0;
    }
    size_t free_space = UART_RX_RING_SIZE - g_rx_count;
    if (len > free_space) {
        size_t drop = len - free_space;
        g_rx_tail = (g_rx_tail + drop) % UART_RX_RING_SIZE;
        g_rx_count -= drop;
    }
    size_t first = UART_RX_RING_SIZE - g_rx_head;
    if (first > len) {
        first = len;
    }
    memcpy(&g_rx_ring[g_rx_head], data, first);
    if (len > first) {
        memcpy(&g_rx_ring[0], data + first, len - first);
    }
    g_rx_head = (g_rx_head + len) % UART_RX_RING_SIZE;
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
        size_t first = UART_RX_RING_SIZE - g_rx_tail;
        if (first > n) {
            first = n;
        }
        memcpy(out, &g_rx_ring[g_rx_tail], first);
        if (n > first) {
            memcpy(out + first, &g_rx_ring[0], n - first);
        }
        g_rx_tail = (g_rx_tail + n) % UART_RX_RING_SIZE;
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

/* ---- Out-of-band status JSON (for UDP :5480 discovery & USB-C console) ---------------------- */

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
        "\"board\":\"ESP32-S3-ETH\",\"bridgeFw\":\"%s\",\"port\":%d,\"upMs\":%" PRIu64 ","
        "\"usbConnected\":%s,\"usbVid\":\"%04X\",\"usbPid\":\"%04X\",\"baud\":%" PRIu32 ","
        "\"txGpio\":%d,\"rxGpio\":%d,\"autoPins\":%s,"
        "\"dtr\":%s,\"rts\":%s,"
        "\"ip\":\"%s\",\"netmask\":\"%s\",\"gateway\":\"%s\",\"mac\":\"%s\","
        "\"staticIp\":\"%s\",\"staticNetmask\":\"%s\",\"staticGateway\":\"%s\","
        "\"linkUp\":%s,\"linkSpeedMbps\":%d,\"fullDuplex\":%s,\"dhcp\":%s,"
        "\"tcpConnected\":%s,\"tcpClients\":%d,\"maxClients\":%d,\"tcpPeer\":\"%s\","
        "\"rxBytes\":%" PRIu64 ",\"txBytes\":%" PRIu64 "}%s",
        as_at_line ? "@" : "",
        BRIDGE_FW_VERSION,
        BRIDGE_TCP_PORT,
        up_ms,
        snap.usb_connected ? "true" : "false",
        snap.usb_vid,
        snap.usb_pid,
        snap.usb_baud,
        cfg_snap.tx_gpio,
        cfg_snap.rx_gpio,
        cfg_snap.auto_pins ? "true" : "false",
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
        as_at_line ? "\n" : ""
    );
    if (n < 0) {
        return 0;
    }
    return (size_t)n < buf_sz ? (size_t)n : (buf_sz - 1);
}

/* ---- Hardware UART1 Bridge (Auto-Detecting UART0 / UART1 / UART2 & Polarity @ 921600 8N1) --- */

static bool is_safe_s3_uart_gpio(int pin)
{
    if (pin < 1 || pin > 48) {
        return false;
    }
    /* Reserve strapping (0, 3, 45, 46), MicroSD (4-7), W5500 SPI (9-14), USB-JTAG (19-20), and Flash/Octal PSRAM (26-37) */
    if (pin == 3 || (pin >= 4 && pin <= 7) || (pin >= 9 && pin <= 14) || pin == 19 || pin == 20 ||
        (pin >= 26 && pin <= 37) || pin == 45 || pin == 46) {
        return false;
    }
    return true;
}

static esp_err_t uart_send_bytes_raw(const uint8_t *data, size_t len)
{
    if (len == 0) {
        return ESP_OK;
    }
    xSemaphoreTake(g_uart_tx_mu, portMAX_DELAY);
    int written = uart_write_bytes(BRIDGE_UART_NUM, data, len);
    xSemaphoreGive(g_uart_tx_mu);
    if (written > 0) {
        xSemaphoreTake(g_state_mu, portMAX_DELAY);
        g_state.usb_tx_bytes += (uint64_t)written;
        xSemaphoreGive(g_state_mu);
        return ESP_OK;
    }
    return ESP_FAIL;
}

static void switch_bridge_uart_pins(int tx_gpio, int rx_gpio)
{
    int prev_tx = -1;
    xSemaphoreTake(g_state_mu, portMAX_DELAY);
    prev_tx = g_cfg.tx_gpio;
    xSemaphoreGive(g_state_mu);

    xSemaphoreTake(g_uart_tx_mu, portMAX_DELAY);
    uart_wait_tx_done(BRIDGE_UART_NUM, pdMS_TO_TICKS(10));
    uart_set_pin(BRIDGE_UART_NUM, tx_gpio, rx_gpio, UART_PIN_NO_CHANGE, UART_PIN_NO_CHANGE);
    gpio_set_pull_mode((gpio_num_t)rx_gpio, GPIO_PULLUP_ONLY);
    if (prev_tx > 0 && prev_tx != tx_gpio && prev_tx != rx_gpio) {
        gpio_set_direction((gpio_num_t)prev_tx, GPIO_MODE_INPUT);
        gpio_set_pull_mode((gpio_num_t)prev_tx, GPIO_PULLUP_ONLY);
    }
    uart_flush_input(BRIDGE_UART_NUM);
    xSemaphoreGive(g_uart_tx_mu);

    xSemaphoreTake(g_state_mu, portMAX_DELAY);
    g_cfg.tx_gpio = tx_gpio;
    g_cfg.rx_gpio = rx_gpio;
    xSemaphoreGive(g_state_mu);
}

static void init_bridge_uart(uint32_t baud, int tx_gpio, int rx_gpio)
{
    /* Detach ROM U0TXD function from GPIO43 so GPIO43 can safely become RX if TX/RX wires are swapped. */
    gpio_reset_pin(GPIO_NUM_43);
    gpio_set_direction(GPIO_NUM_43, GPIO_MODE_INPUT);
    gpio_set_pull_mode(GPIO_NUM_43, GPIO_PULLUP_ONLY);

    const uart_config_t uart_cfg = {
        .baud_rate = (int)baud,
        .data_bits = UART_DATA_8_BITS,
        .parity = UART_PARITY_DISABLE,
        .stop_bits = UART_STOP_BITS_1,
        .flow_ctrl = UART_HW_FLOWCTRL_DISABLE,
        .source_clk = UART_SCLK_DEFAULT,
    };
    ESP_ERROR_CHECK(uart_driver_install(BRIDGE_UART_NUM, 16384, 4096, 0, NULL, 0));
    ESP_ERROR_CHECK(uart_param_config(BRIDGE_UART_NUM, &uart_cfg));
    ESP_ERROR_CHECK(uart_set_pin(BRIDGE_UART_NUM, tx_gpio, rx_gpio, UART_PIN_NO_CHANGE, UART_PIN_NO_CHANGE));
    gpio_set_pull_mode((gpio_num_t)rx_gpio, GPIO_PULLUP_ONLY);
    ESP_LOGI(TAG, "UART1 bridge configured on TX=GPIO%d RX=GPIO%d @ %" PRIu32 " baud (8N1, auto=%s)",
             tx_gpio, rx_gpio, baud, g_cfg.auto_pins ? "true" : "false");
}

static bool looks_like_slaprf_rx(const uint8_t *buf, size_t len)
{
    for (size_t i = 0; i < len; i++) {
        uint8_t b = buf[i];
        if (b == '@' || b == 0x1E || b == 0xC5 || (b == 'S' && i + 5 < len && memcmp(buf + i, "SLAPRF", 6) == 0)) {
            return true;
        }
    }
    return false;
}

static void send_status_probe(void)
{
    const char *probe = "\nSTATUS?\n";
    xSemaphoreTake(g_uart_tx_mu, portMAX_DELAY);
    uart_write_bytes(BRIDGE_UART_NUM, probe, strlen(probe));
    xSemaphoreGive(g_uart_tx_mu);
}

static void uart_rx_pump_task(void *arg)
{
    (void)arg;
    uint8_t buf[1024];
    int64_t last_idle_probe_us = 0;
    int64_t last_scan_step_us = 0;
    size_t scan_step = 0;
    size_t preferred_idx = 0;
    bool scan_resting = false;

    while (true) {
        int n = uart_read_bytes(BRIDGE_UART_NUM, buf, sizeof(buf), pdMS_TO_TICKS(20));
        int64_t now_us = esp_timer_get_time();

        if (n > 0) {
            bool active_tcp = (g_tcp_client_count > 0);
            bool already_locked = false;
            xSemaphoreTake(g_state_mu, portMAX_DELAY);
            already_locked = g_state.usb_connected;
            xSemaphoreGive(g_state_mu);

            bool valid_rx = already_locked || looks_like_slaprf_rx(buf, (size_t)n);
            if (valid_rx) {
                g_last_uart_rx_us = now_us;
                xSemaphoreTake(g_state_mu, portMAX_DELAY);
                g_state.usb_rx_bytes += (uint64_t)n;
                if (!g_state.usb_connected) {
                    g_state.usb_connected = true;
                    g_state.usb_vid = 0x303A;
                    g_state.usb_pid = 0x1001;
                    for (size_t k = 0; k < NUM_S3_UART_CANDIDATES; k++) {
                        if (k_s3_uart_candidates[k].tx_gpio == g_cfg.tx_gpio &&
                            k_s3_uart_candidates[k].rx_gpio == g_cfg.rx_gpio) {
                            preferred_idx = k;
                            break;
                        }
                    }
                    scan_step = 0;
                    scan_resting = false;
                    ESP_LOGI(TAG, "ESP32-C5 Hub locked on UART1 (TX=GPIO%d RX=GPIO%d)", g_cfg.tx_gpio, g_cfg.rx_gpio);
                }
                xSemaphoreGive(g_state_mu);
            }
            if (active_tcp && valid_rx) {
                ring_push_bytes(buf, (size_t)n);
            }
            continue;
        }

        int64_t last_rx = g_last_uart_rx_us;
        bool locked = false;
        bool auto_pins = false;
        int cur_tx = 0, cur_rx = 0;

        xSemaphoreTake(g_state_mu, portMAX_DELAY);
        if (last_rx > 0 && (now_us - last_rx) > UART_ONLINE_HOLD_US && g_state.usb_connected) {
            g_state.usb_connected = false;
            g_state.usb_vid = 0;
            g_state.usb_pid = 0;
            scan_step = 0;
            scan_resting = false;
            ESP_LOGW(TAG, "ESP32-C5 Hub UART1 link silent (>6.5 s)");
        }
        locked = g_state.usb_connected;
        auto_pins = g_cfg.auto_pins;
        cur_tx = g_cfg.tx_gpio;
        cur_rx = g_cfg.rx_gpio;
        xSemaphoreGive(g_state_mu);

        if (locked) {
            /* Once locked onto a C5 Hub, keep pins fixed and never inject bytes while a TCP client owns :5480 */
            if (g_tcp_client_count <= 0 && (now_us - last_idle_probe_us) >= UART_IDLE_PROBE_US &&
                (now_us - last_rx) >= UART_IDLE_PROBE_US) {
                last_idle_probe_us = now_us;
                send_status_probe();
            }
            continue;
        }

        if (!auto_pins) {
            if (g_tcp_client_count <= 0 && (now_us - last_idle_probe_us) >= UART_IDLE_PROBE_US) {
                last_idle_probe_us = now_us;
                send_status_probe();
            }
            continue;
        }

        /* Auto-probe standard S3 UART pairs (and swapped TX/RX polarities) until the C5 replies */
        const int64_t step_budget_us = (g_tcp_client_count > 0) ? 240000LL : UART_SCAN_STEP_US;
        if (scan_resting) {
            if ((now_us - last_scan_step_us) < UART_SCAN_PAUSE_US) {
                continue;
            }
            scan_resting = false;
            scan_step = 0;
        } else if (last_scan_step_us > 0 && (now_us - last_scan_step_us) < step_budget_us) {
            continue;
        }

        if (scan_step >= NUM_S3_UART_CANDIDATES) {
            /* Park on the preferred pair for 1 s between sweeps when no Hub is plugged in */
            const uart_pin_pair_t *pref = &k_s3_uart_candidates[preferred_idx];
            if (cur_tx != pref->tx_gpio || cur_rx != pref->rx_gpio) {
                switch_bridge_uart_pins(pref->tx_gpio, pref->rx_gpio);
            }
            scan_resting = true;
            last_scan_step_us = now_us;
            continue;
        }

        const size_t cand_idx = (preferred_idx + scan_step) % NUM_S3_UART_CANDIDATES;
        const uart_pin_pair_t *cand = &k_s3_uart_candidates[cand_idx];
        scan_step++;
        last_scan_step_us = now_us;
        if (cur_tx != cand->tx_gpio || cur_rx != cand->rx_gpio) {
            switch_bridge_uart_pins(cand->tx_gpio, cand->rx_gpio);
        }
        send_status_probe();
    }
}

/* ---- NVS Network / Baud / Pin Configuration ------------------------------------------------- */

static void load_bridge_cfg(void)
{
    memset(&g_cfg, 0, sizeof(g_cfg));
    g_cfg.baud_rate = DEFAULT_UART_BAUD;
    g_cfg.tx_gpio = DEFAULT_UART_TX_GPIO;
    g_cfg.rx_gpio = DEFAULT_UART_RX_GPIO;
    g_cfg.auto_pins = true;

    nvs_handle_t h;
    if (nvs_open("poe_bridge", NVS_READONLY, &h) != ESP_OK) {
        return;
    }
    uint32_t baud = 0;
    if (nvs_get_u32(h, "baud", &baud) == ESP_OK && baud >= 1200 && baud <= 4000000) {
        g_cfg.baud_rate = baud;
    }
    uint8_t manual_pins = 0;
    int32_t tx_p = 0, rx_p = 0;
    if (nvs_get_u8(h, "manual_pins", &manual_pins) == ESP_OK && manual_pins == 1 &&
        nvs_get_i32(h, "tx_gpio", &tx_p) == ESP_OK && nvs_get_i32(h, "rx_gpio", &rx_p) == ESP_OK &&
        tx_p != rx_p && is_safe_s3_uart_gpio((int)tx_p) && is_safe_s3_uart_gpio((int)rx_p)) {
        g_cfg.tx_gpio = (int)tx_p;
        g_cfg.rx_gpio = (int)rx_p;
        g_cfg.auto_pins = false;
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
    if (nvs_open("poe_bridge", NVS_READWRITE, &h) != ESP_OK) {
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
    if (baud < 1200 || baud > 4000000) {
        return false;
    }
    nvs_handle_t h;
    if (nvs_open("poe_bridge", NVS_READWRITE, &h) != ESP_OK) {
        return false;
    }
    nvs_set_u32(h, "baud", baud);
    nvs_commit(h);
    nvs_close(h);
    g_cfg.baud_rate = baud;

    xSemaphoreTake(g_uart_tx_mu, portMAX_DELAY);
    uart_set_baudrate(BRIDGE_UART_NUM, baud);
    xSemaphoreGive(g_uart_tx_mu);

    xSemaphoreTake(g_state_mu, portMAX_DELAY);
    g_state.usb_baud = baud;
    xSemaphoreGive(g_state_mu);
    return true;
}

static bool save_and_apply_pins(int tx_gpio, int rx_gpio)
{
    if (tx_gpio == rx_gpio || !is_safe_s3_uart_gpio(tx_gpio) || !is_safe_s3_uart_gpio(rx_gpio)) {
        return false;
    }
    nvs_handle_t h;
    if (nvs_open("poe_bridge", NVS_READWRITE, &h) != ESP_OK) {
        return false;
    }
    nvs_set_u8(h, "manual_pins", 1);
    nvs_set_i32(h, "tx_gpio", tx_gpio);
    nvs_set_i32(h, "rx_gpio", rx_gpio);
    nvs_commit(h);
    nvs_close(h);

    switch_bridge_uart_pins(tx_gpio, rx_gpio);
    xSemaphoreTake(g_state_mu, portMAX_DELAY);
    g_cfg.auto_pins = false;
    g_state.usb_connected = false;
    xSemaphoreGive(g_state_mu);
    g_last_uart_rx_us = 0;
    return true;
}

static bool save_and_apply_auto_pins(void)
{
    nvs_handle_t h;
    if (nvs_open("poe_bridge", NVS_READWRITE, &h) != ESP_OK) {
        return false;
    }
    nvs_set_u8(h, "manual_pins", 0);
    nvs_commit(h);
    nvs_close(h);

    switch_bridge_uart_pins(DEFAULT_UART_TX_GPIO, DEFAULT_UART_RX_GPIO);
    xSemaphoreTake(g_state_mu, portMAX_DELAY);
    g_cfg.auto_pins = true;
    g_state.usb_connected = false;
    xSemaphoreGive(g_state_mu);
    g_last_uart_rx_us = 0;
    return true;
}

static bool reset_attached_uart_device(void)
{
    /* Hardware UART has no DTR/RTS reset wires to the C5; send soft REBOOT command cleanly */
    const char *cmd = "\nREBOOT\n";
    return uart_send_bytes_raw((const uint8_t *)cmd, strlen(cmd)) == ESP_OK;
}

/* ---- W5500 SPI Ethernet Events & Initialization --------------------------------------------- */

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
            "W5500 Ethernet link UP (%d Mbps %s, MAC %02X:%02X:%02X:%02X:%02X:%02X)",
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
        ESP_LOGW(TAG, "W5500 Ethernet link DOWN");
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
    ESP_LOGI(TAG, "TCP UART bridge ready at %s:%d", g_state.ip_str, BRIDGE_TCP_PORT);
}

static void init_w5500_ethernet(void)
{
    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());

    esp_netif_config_t netif_cfg = ESP_NETIF_DEFAULT_ETH();
    g_eth_netif = esp_netif_new(&netif_cfg);
    esp_netif_set_hostname(g_eth_netif, "slaprf-s3-poe-bridge");

    /* Install GPIO ISR service required by W5500 interrupt-driven SPI RX on GPIO10 */
    esp_err_t isr_err = gpio_install_isr_service(0);
    if (isr_err != ESP_OK && isr_err != ESP_ERR_INVALID_STATE) {
        ESP_ERROR_CHECK(isr_err);
    }

    spi_bus_config_t buscfg = {
        .miso_io_num = S3_ETH_MISO_GPIO,
        .mosi_io_num = S3_ETH_MOSI_GPIO,
        .sclk_io_num = S3_ETH_SCLK_GPIO,
        .quadwp_io_num = -1,
        .quadhd_io_num = -1,
    };
    ESP_ERROR_CHECK(spi_bus_initialize(S3_ETH_SPI_HOST, &buscfg, SPI_DMA_CH_AUTO));

    spi_device_interface_config_t spi_devcfg = {
        .mode = 0,
        .clock_speed_hz = S3_ETH_SPI_CLOCK_HZ,
        .spics_io_num = S3_ETH_CS_GPIO,
        .queue_size = 20,
    };

    eth_mac_config_t mac_cfg = ETH_MAC_DEFAULT_CONFIG();
    eth_w5500_config_t w5500_cfg = ETH_W5500_DEFAULT_CONFIG(S3_ETH_SPI_HOST, &spi_devcfg);
    w5500_cfg.int_gpio_num = S3_ETH_INT_GPIO;

    eth_phy_config_t phy_cfg = ETH_PHY_DEFAULT_CONFIG();
    phy_cfg.autonego_timeout_ms = 0;
    phy_cfg.reset_gpio_num = S3_ETH_RST_GPIO;

    esp_eth_mac_t *mac = esp_eth_mac_new_w5500(&w5500_cfg, &mac_cfg);
    esp_eth_phy_t *phy = esp_eth_phy_new_w5500(&phy_cfg);

    esp_eth_config_t eth_cfg = ETH_DEFAULT_CONFIG(mac, phy);
    esp_eth_handle_t eth_handle = NULL;
    ESP_ERROR_CHECK(esp_eth_driver_install(&eth_cfg, &eth_handle));

    /* W5500 has no factory burned MAC: program the ESP32-S3's unique factory Ethernet MAC from eFuse */
    uint8_t mac_addr[6] = {0};
    ESP_ERROR_CHECK(esp_read_mac(mac_addr, ESP_MAC_ETH));
    ESP_ERROR_CHECK(esp_eth_ioctl(eth_handle, ETH_CMD_S_MAC_ADDR, mac_addr));

    xSemaphoreTake(g_state_mu, portMAX_DELAY);
    snprintf(
        g_state.mac_str,
        sizeof(g_state.mac_str),
        "%02X:%02X:%02X:%02X:%02X:%02X",
        mac_addr[0], mac_addr[1], mac_addr[2], mac_addr[3], mac_addr[4], mac_addr[5]
    );
    xSemaphoreGive(g_state_mu);

    ESP_ERROR_CHECK(esp_netif_attach(g_eth_netif, esp_eth_new_netif_glue(eth_handle)));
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
        } else if (strcasecmp(cmd, "PINS AUTO") == 0) {
            bool ok = save_and_apply_auto_pins();
            int ack_n = snprintf(tx_buf, sizeof(tx_buf), "{\"ok\":%s,\"autoPins\":true}", ok ? "true" : "false");
            if (ack_n > 0) {
                sendto(sock, tx_buf, (size_t)ack_n, 0, (struct sockaddr *)&src_addr, socklen);
            }
        } else if (strncasecmp(cmd, "PINS ", 5) == 0) {
            int tx_p = 0, rx_p = 0;
            bool ok = (sscanf(cmd + 5, "%d %d", &tx_p, &rx_p) == 2) && save_and_apply_pins(tx_p, rx_p);
            int ack_n = snprintf(tx_buf, sizeof(tx_buf), "{\"ok\":%s,\"autoPins\":false,\"txGpio\":%d,\"rxGpio\":%d}", ok ? "true" : "false", tx_p, rx_p);
            if (ack_n > 0) {
                sendto(sock, tx_buf, (size_t)ack_n, 0, (struct sockaddr *)&src_addr, socklen);
            }
        } else if (strncasecmp(cmd, "CTRL ", 5) == 0) {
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
                xSemaphoreTake(g_state_mu, portMAX_DELAY);
                if (dtr >= 0) {
                    g_state.usb_dtr = (dtr != 0);
                }
                if (rts >= 0) {
                    g_state.usb_rts = (rts != 0);
                }
                xSemaphoreGive(g_state_mu);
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
            bool ok = reset_attached_uart_device();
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

    ESP_LOGI(TAG, "Raw TCP UART server listening on :%d (max %d concurrent clients)", BRIDGE_TCP_PORT, MAX_TCP_CLIENTS);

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
                    ESP_LOGW(TAG, "Rejected TCP client %s: UART bridge already in use by %s", peer_ip, busy_owner);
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

            /* Pure transparent passthrough: write every TCP byte verbatim to UART1 TX */
            uart_send_bytes_raw(rx_buf, (size_t)n);
        }
    }
}

/* ---- Native USB-Serial-JTAG Local Console (`STATUS?`, `BAUD <n>`, `PINS`, `NETCFG`) --------- */

static void usb_write_str(const char *s)
{
    size_t len = strlen(s);
    size_t off = 0;
    while (off < len) {
        size_t chunk = (len - off) > 128 ? 128 : (len - off);
        int w = usb_serial_jtag_write_bytes(s + off, chunk, pdMS_TO_TICKS(100));
        if (w <= 0) {
            break;
        }
        off += (size_t)w;
    }
}

static void usb_console_task(void *arg)
{
    (void)arg;
    if (!usb_serial_jtag_is_driver_installed()) {
        usb_serial_jtag_driver_config_t usb_cfg = {
            .tx_buffer_size = 2048,
            .rx_buffer_size = 512,
        };
        if (usb_serial_jtag_driver_install(&usb_cfg) != ESP_OK) {
            ESP_LOGW(TAG, "USB-Serial-JTAG local console unavailable");
            vTaskDelete(NULL);
            return;
        }
    }

    uint8_t rx[64];
    char line[256];
    size_t len = 0;
    char reply[640];

    while (true) {
        int r = usb_serial_jtag_read_bytes(rx, sizeof(rx), pdMS_TO_TICKS(100));
        if (r <= 0) {
            continue;
        }
        for (int i = 0; i < r; i++) {
            uint8_t ch = rx[i];
            if (ch == '\r') {
                continue;
            }
            if (ch == '\n') {
                line[len] = '\0';
                const char *cmd = line;
                while (*cmd == ' ' || *cmd == '\t') {
                    cmd++;
                }
                if (*cmd != '\0') {
                    if (strcasecmp(cmd, "STATUS?") == 0 || strcasecmp(cmd, "BRIDGE?") == 0 || strcasecmp(cmd, "NETCFG?") == 0) {
                        format_bridge_json(reply, sizeof(reply), true);
                        usb_write_str(reply);
                    } else if (strncasecmp(cmd, "BAUD ", 5) == 0) {
                        uint32_t b = (uint32_t)strtoul(cmd + 5, NULL, 10);
                        bool ok = save_and_apply_baud(b);
                        snprintf(reply, sizeof(reply), "@{\"t\":\"baud\",\"ok\":%s,\"baud\":%" PRIu32 "}\n", ok ? "true" : "false", b);
                        usb_write_str(reply);
                    } else if (strcasecmp(cmd, "PINS AUTO") == 0) {
                        bool ok = save_and_apply_auto_pins();
                        snprintf(reply, sizeof(reply), "@{\"t\":\"pins\",\"ok\":%s,\"autoPins\":true}\n", ok ? "true" : "false");
                        usb_write_str(reply);
                    } else if (strncasecmp(cmd, "PINS ", 5) == 0) {
                        int tx_p = 0, rx_p = 0;
                        bool ok = (sscanf(cmd + 5, "%d %d", &tx_p, &rx_p) == 2) && save_and_apply_pins(tx_p, rx_p);
                        snprintf(reply, sizeof(reply), "@{\"t\":\"pins\",\"ok\":%s,\"autoPins\":false,\"txGpio\":%d,\"rxGpio\":%d}\n", ok ? "true" : "false", tx_p, rx_p);
                        usb_write_str(reply);
                    } else if (strcasecmp(cmd, "NETCFG DHCP") == 0) {
                        bool ok = save_and_apply_net_cfg(false, "", "", "");
                        snprintf(reply, sizeof(reply), "@{\"t\":\"netcfg\",\"ok\":%s,\"mode\":\"dhcp\"}\n", ok ? "true" : "false");
                        usb_write_str(reply);
                    } else if (strncasecmp(cmd, "NETCFG STATIC ", 14) == 0) {
                        char ip[20] = {0}, mask[20] = {0}, gw[20] = "0.0.0.0";
                        int parts = sscanf(cmd + 14, "%19s %19s %19s", ip, mask, gw);
                        bool ok = (parts >= 2) && save_and_apply_net_cfg(true, ip, mask, gw);
                        snprintf(
                            reply,
                            sizeof(reply),
                            "@{\"t\":\"netcfg\",\"ok\":%s,\"mode\":\"static\",\"ip\":\"%s\",\"netmask\":\"%s\",\"gateway\":\"%s\"}\n",
                            ok ? "true" : "false",
                            ip,
                            mask,
                            gw
                        );
                        usb_write_str(reply);
                    } else if (strcasecmp(cmd, "RESET_USB") == 0) {
                        bool ok = reset_attached_uart_device();
                        snprintf(reply, sizeof(reply), "@{\"t\":\"reset_usb\",\"ok\":%s}\n", ok ? "true" : "false");
                        usb_write_str(reply);
                    } else if (strcasecmp(cmd, "RESET_COUNTERS") == 0) {
                        xSemaphoreTake(g_state_mu, portMAX_DELAY);
                        g_state.usb_rx_bytes = 0;
                        g_state.usb_tx_bytes = 0;
                        xSemaphoreGive(g_state_mu);
                        usb_write_str("@{\"t\":\"counters\",\"ok\":true}\n");
                    } else if (strcasecmp(cmd, "REBOOT") == 0) {
                        usb_write_str("@{\"t\":\"ack\",\"cmd\":\"REBOOT\"}\n");
                        vTaskDelay(pdMS_TO_TICKS(50));
                        esp_restart();
                    }
                }
                len = 0;
            } else if (len + 1 < sizeof(line)) {
                line[len++] = (char)ch;
            }
        }
    }
}

void app_main(void)
{
    g_state_mu = xSemaphoreCreateMutex();
    g_uart_tx_mu = xSemaphoreCreateMutex();
    g_ring_mu = xSemaphoreCreateMutex();
    g_clients_mu = xSemaphoreCreateMutex();
    for (int i = 0; i < MAX_TCP_CLIENTS; i++) {
        g_tcp_clients[i].fd = -1;
        g_tcp_clients[i].peer_ip[0] = '\0';
    }
    memset(&g_state, 0, sizeof(g_state));
    g_state.usb_baud = DEFAULT_UART_BAUD;
    g_state.usb_dtr = true;
    g_state.usb_rts = false;

    /* 1. Initialize NVS & load optional static IP / baud / pin configuration */
    esp_err_t nvs_err = nvs_flash_init();
    if (nvs_err == ESP_ERR_NVS_NO_FREE_PAGES || nvs_err == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_ERROR_CHECK(nvs_flash_erase());
        nvs_err = nvs_flash_init();
    }
    ESP_ERROR_CHECK(nvs_err);
    load_bridge_cfg();
    g_state.usb_baud = g_cfg.baud_rate;

    /* 2. Bring up 100 Mbps W5500 SPI Ethernet & hardware UART1 bridge */
    init_bridge_uart(g_cfg.baud_rate, g_cfg.tx_gpio, g_cfg.rx_gpio);
    init_w5500_ethernet();

    /* 3. Launch raw TCP <-> UART pump, out-of-band UDP discovery, and USB-C management console */
    xTaskCreate(tcp_tx_pump_task, "tcp_tx", 4096, NULL, 18, &g_tcp_tx_task);
    xTaskCreate(uart_rx_pump_task, "uart_rx", 4096, NULL, 17, NULL);
    xTaskCreate(udp_discovery_task, "udp_disc", 4096, NULL, 12, NULL);
    xTaskCreate(tcp_server_task, "tcp_srv", 6144, NULL, 14, NULL);
    xTaskCreate(usb_console_task, "usb_con", 4096, NULL, 8, NULL);

    ESP_LOGI(TAG, "Waveshare ESP32-S3-ETH UART <-> TCP Bridge v%s started on :%d", BRIDGE_FW_VERSION, BRIDGE_TCP_PORT);
}
