/**
 * slaprf_ble_console: debug / control console of the dedicated SlapRF Bluetooth Hub image.
 *
 * Forked from components/slaprf_radio/slaprf_diag.c (the USB image's console, which stays
 * untouched). Same commands and reply format, but the bytes travel over Bluetooth LE
 * (slaprf_ble_link) as the primary transport. The native USB port still answers every command too
 * (the flasher needs SLAPRF? to keep a board's fingerprint when reflashing, and it helps bench
 * debugging); replies and streams go to whichever transport sent the most recent command.
 *
 * Extra BLE-only command:
 *   BLESYNC 1|0      lock the sweep schedule to the BLE connection events (default on)
 *
 * Line-based commands, one per line:
 *   SLAPRF?          raw 160-byte SLAPRF02 config block (binary; used by the flasher)
 *   STATUS?          @{"t":"status",...}  identity, chip, uptime, reset reason, boot count, heap,
 *                    sweeps, 5.8 GHz boot check, receiver on/off, 2.4 GHz network, channel table
 *   LIVE 1|2|0       stream @{"t":"live","n","us","dbm":[8],"pk":[8],"hits":[8],"floor":[8]}:
 *                    1 = about 10x a second (pk = peak since the previous line), 2 = every sweep.
 *                    n = sweep counter (gaps = dropped lines), floor = typical noise per channel,
 *                    hits = readings > floor + 10 dB since the previous line
 *   SCAN a b s       spectrum scan a..b MHz in s MHz steps (peak of 4 captures per point);
 *                    replies @{"t":"scan","start","step","dbm":[...]} from the main loop
 *   SCAN LIVE a b s  continuous scan: each sweep slot measures the next chunk of a..b instead of
 *                    the pilot channels (lap timing pauses); streams
 *                    @{"t":"scan","live":true,"passMs",...} per completed pass. SCAN STOP ends it.
 *   LOG 1|0          mirror ESP-IDF log lines onto the active transport (plain text)
 *   BOOTLOG?         @{"t":"bootlog","which":"current",...,"text":"..."}  log since this boot
 *   LASTLOG?         @{"t":"bootlog","which":"last",...}  log of the previous boot
 *   CHANNELS a,..,h  temporary channel table (8 x 5180-5917 MHz) until reboot; CHANNELS RESET
 *   RF 1|0           5.8 GHz receiver on/off (off: sweeps skip the radio, readings -127)
 *   REBOOT           restart
 * Every reply line except SLAPRF? and mirrored log text starts with '@'.
 */
#include "c5_mini_kit_board.h"
#include "slaprf_elrs_osd.h"
#include "slaprf_radio.h"
#include "slaprf_ble_link.h"

#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>

#include "driver/gpio.h"
#include "driver/uart.h"
#include "driver/gpio.h"
#include "esp_bt.h"
#include "esp_ota_ops.h"
#include "esp_app_desc.h"
#include "nimble/nimble_port.h"

#define P4_LINK_UART    UART_NUM_1
#define P4_LINK_TX_GPIO 7
#define P4_LINK_RX_GPIO 8
#define P4_LINK_BAUD    921600
static volatile bool s_p4_tx_ready = false;
#include "esp_attr.h"
#include "esp_chip_info.h"
#include "esp_flash.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_mac.h"
#include "esp_system.h"
#include "esp_timer.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "nvs.h"
#include "nvs_flash.h"
#include "soc/lp_aon_reg.h"
#include "soc/lp_wdt_reg.h"

#define CFG_LEN           160
#define CFG_OFF_VERSION   8
#define CFG_OFF_ROLE      11
#define CFG_OFF_FP        14
#define CFG_OFF_FREQS     18
#define CFG_OFF_LABEL     107
#define CFG_OFF_ANTENNA   131
#define SCAN_MAX_POINTS   200
#define LOG_RING_BYTES    3072
#define LOG_RING_MAGIC    0x534C4F48U // "SLOH" (v2 with crash_streak)
#define RF_MIN_MHZ        5180
#define RF_MAX_MHZ        5945
#define SCAN_MAX_MHZ      5945
#define HIT_MARGIN_DB     10 // A "hit" is a reading this far above the channel's typical noise
#define FLOOR_UNSET       INT16_MIN
#define BLE_PAIR_NVS_NS   "slaprf_ble"
#define BLE_PAIR_NVS_KEY  "host_key"
#define BOOT_HOLD_TICKS   300 // 300 x 10 ms = 3.0 s hold on BOOT clears pairing and enters Pairing Mode

static const volatile uint8_t *s_cfg;
static size_t s_cfg_len;
static uint8_t s_sweep_hz = 50;
static uint32_t s_sweep_budget_us;
static uint32_t s_flash_bytes;
static SemaphoreHandle_t s_tx_lock;

static volatile uint8_t s_live; // 0 off, 1 ~10 lines/s with peaks, 2 every sweep
// A USB host (the browser) is listening: set by any command, cleared when writes keep failing.
// While set, status_push_task sends a status line every second so the host never has to poll.
static volatile bool s_host_attached;
static volatile bool s_log;
static volatile bool s_hub_usb_stream;
static uint8_t s_usb_hellos[7][36];
static volatile bool s_rf_enabled = true;
static volatile bool s_reboot_pending;
static volatile int64_t s_last_cmd_us;
static uint8_t s_tx_drops;
static vprintf_like_t s_prev_vprintf;
static volatile uint8_t s_slot;

/* ---- Transports & Claim-on-Pair BLE lock --------------------------------------------------------
 * Replies and streams go to the transport that sent the most recent command. Over BLE, a host must
 * authenticate with `AUTH <32-hex-key>` first: when unpaired (Pairing Mode), the first host claims
 * the Hub and stores its key in NVS; when paired, only that host is accepted until BOOT is held for
 * 3 seconds (or `BLEPAIR CLEAR` is sent). */
typedef enum { LINK_BLE = 0, LINK_USB = 1 } link_t;
static volatile link_t s_active = LINK_BLE;
static volatile int s_reply_override = -1; // >= 0 inside run_command() so USB queries never steal s_active from BLE
static volatile bool s_usb_ok;
static SemaphoreHandle_t s_cmd_lock;
static char s_paired_key[33];
static volatile bool s_paired;
static volatile bool s_ble_authed;
static volatile bool s_hello_due;
static volatile bool s_clear_pair_pending;
static volatile int64_t s_reject_disconnect_at_us;
static volatile uint16_t s_boot_hold_ticks;
static volatile int64_t s_pair_cleared_flash_until_us;

static void pair_nvs_load(void) {
    memset(s_paired_key, 0, sizeof(s_paired_key));
    s_paired = false;
    nvs_handle_t h;
    if (nvs_open(BLE_PAIR_NVS_NS, NVS_READONLY, &h) == ESP_OK) {
        size_t len = sizeof(s_paired_key);
        if (nvs_get_str(h, BLE_PAIR_NVS_KEY, s_paired_key, &len) == ESP_OK && strlen(s_paired_key) == 32) {
            s_paired = true;
        } else {
            memset(s_paired_key, 0, sizeof(s_paired_key));
        }
        nvs_close(h);
    }
}

static void pair_nvs_save(const char *key32) {
    nvs_handle_t h;
    if (nvs_open(BLE_PAIR_NVS_NS, NVS_READWRITE, &h) == ESP_OK) {
        nvs_set_str(h, BLE_PAIR_NVS_KEY, key32);
        nvs_commit(h);
        nvs_close(h);
    }
}

static void pair_nvs_clear(void) {
    nvs_handle_t h;
    if (nvs_open(BLE_PAIR_NVS_NS, NVS_READWRITE, &h) == ESP_OK) {
        nvs_erase_key(h, BLE_PAIR_NVS_KEY);
        nvs_commit(h);
        nvs_close(h);
    }
}

/* ---- Identify (find-my-timer LED strobe), toggled from the app ----------------------------
 * Own board (USB `IDENTIFY <own fp> 1|0`): strobes until switched off.
 * Spoke over the air: the Hub re-sends IDENTIFY every ~200 ms while it is on, and the Spoke
 * strobes while refreshes keep arriving (IDENTIFY_HOLD_US), so a lost "off" frame or a Hub that
 * goes away can never leave a Spoke strobing forever. */
#define IDENTIFY_HOLD_US       1500000LL
#define IDENTIFY_REFRESH_SF    5  // Superframes between Hub refreshes (5 x 20 ms = 100 ms)
#define IDENTIFY_OFF_REPEATS   8  // Explicit "off" frames sent when switched off
static volatile bool s_identify_local;
static volatile int64_t s_identify_until_us;
static volatile uint32_t s_identify_target_fp; // Hub: Spoke being identified (0 = none)
static volatile uint32_t s_identify_off_fp;
static volatile uint8_t s_identify_off_repeats;
static uint8_t s_identify_tick;

typedef struct {
    uint32_t fp;
    char label[25];
    int64_t last_rx_us;
    uint32_t frames;
    uint8_t last_seq;
    uint16_t batt_mv;
    int8_t floor_dbm;
    int8_t dbm[8];
    bool has_dbm;
} diag_spoke_peer_t;

static diag_spoke_peer_t s_peer_spokes[6]; // index 0..5 = TDMA slot 2..7

static volatile uint32_t s_sweeps;
static volatile uint32_t s_sweep_us_last;
static volatile uint32_t s_sweep_us_max;
static int8_t s_last_dbm[8];
static volatile bool s_has_dbm;
static int8_t s_peak[8];
static int16_t s_floor_q4[8]; // Slow-tracking noise floor per channel, dBm * 16
static uint8_t s_hits[8];     // Sweeps > floor + HIT_MARGIN_DB since the last LIVE line

static volatile bool s_chan_override;
static uint16_t s_chan_mhz[8];
static volatile uint8_t s_chan_mask = 0xFF;

static volatile bool s_net_chan_valid;
static uint16_t s_net_chan_mhz[8];
static uint16_t s_net_raw_freqs[8];
static volatile uint8_t s_net_chan_mask = 0xFF;

typedef struct {
    uint32_t fp;
    uint8_t  gain;
} net_fp_gain_t;

static volatile bool s_has_net_gains;
static volatile uint8_t s_net_default_gain = SLAPRF_RF58_DEFAULT_GAIN;
static net_fp_gain_t s_net_fp_gains[8];
static volatile uint8_t s_net_fp_gain_count;
static volatile uint8_t s_console_gain_override; // 0 = none; >0 = temporary console `GAIN <n>`
static volatile uint8_t s_spoke_beacon_gain;     // 0 = none
static portMUX_TYPE s_gain_mux = portMUX_INITIALIZER_UNLOCKED;

static volatile bool s_scan_pending;
static uint16_t s_scan_start, s_scan_stop, s_scan_step;

/* Continuous scan ("SCAN LIVE"): replaces the pilot channels in each sweep slot, so the band is
 * swept a chunk per superframe while the 2.4 GHz link keeps its time. Lap timing pauses. */
static volatile bool s_scan_live;
static uint16_t s_ls_start, s_ls_step, s_ls_count, s_ls_idx;
static int8_t s_ls_points[SCAN_MAX_POINTS];
static int8_t s_ls_out[SCAN_MAX_POINTS];
static volatile bool s_ls_ready;
static uint32_t s_ls_point_us = 800; // Measured cost of one point (PLL hop + capture)
static int64_t s_ls_pass_t0;
static uint32_t s_ls_pass_ms;

/* ---- Boot log ring (RTC memory: survives software resets, panics and watchdogs) ------------ */

typedef struct {
    uint32_t magic;
    uint32_t head;
    uint32_t len;
    uint32_t boots;
    uint32_t crash_streak;
    char data[LOG_RING_BYTES];
} log_ring_t;

static RTC_NOINIT_ATTR log_ring_t s_ring;

/* ---- Panic capture (RTC memory) ----------------------------------------------------------------
 * The panic handler prints its backtrace to UART0, which the laptop can't see. We wrap
 * esp_panic_handler (linker --wrap, see CMakeLists.txt) to stash the faulting PC, return address
 * and cause in RTC memory; the next boot reports it via PANIC? so it can be mapped with addr2line.
 */
#include "esp_private/panic_internal.h"
#include "riscv/rvruntime-frames.h"
#define PANIC_REC_MAGIC 0x50414E43U // "PANC"
typedef struct {
    uint32_t magic;
    uint32_t boot;   // Boot number that crashed
    uint32_t exc;    // panic_exception_t
    uint32_t pc;     // info->addr (faulting instruction)
    uint32_t mepc;
    uint32_t ra;
    uint32_t sp;
    uint32_t mcause;
    uint32_t mtval;
} panic_rec_t;
static RTC_NOINIT_ATTR panic_rec_t s_panic_rec;
static uint32_t s_boots;
void __real_esp_panic_handler(panic_info_t *info);
void IRAM_ATTR __wrap_esp_panic_handler(panic_info_t *info) {
    if (info != NULL) {
        s_panic_rec.boot = s_boots;
        s_panic_rec.exc = (uint32_t)info->exception;
        s_panic_rec.pc = (uint32_t)info->addr;
        const RvExcFrame *fr = (const RvExcFrame *)info->frame;
        if (fr != NULL) {
            s_panic_rec.mepc = fr->mepc;
            s_panic_rec.ra = fr->ra;
            s_panic_rec.sp = fr->sp;
            s_panic_rec.mcause = fr->mcause;
            s_panic_rec.mtval = fr->mtval;
        }
        s_panic_rec.magic = PANIC_REC_MAGIC;
    }
    __real_esp_panic_handler(info);
}
static char *s_last_log; // Previous boot's log, allocated on heap (outside 0x40820000 IQ bank) at startup
static size_t s_last_len;
static portMUX_TYPE s_ring_mux = portMUX_INITIALIZER_UNLOCKED;

static void ring_copy_out(char *dst, size_t *out_len) {
    const size_t len = s_ring.len;
    const size_t start = (s_ring.head + LOG_RING_BYTES - len) % LOG_RING_BYTES;
    for (size_t i = 0; i < len; i++) {
        dst[i] = s_ring.data[(start + i) % LOG_RING_BYTES];
    }
    *out_len = len;
}

static void ring_append(const char *s, size_t n) {
    portENTER_CRITICAL_SAFE(&s_ring_mux);
    for (size_t i = 0; i < n; i++) {
        s_ring.data[s_ring.head] = s[i];
        s_ring.head = (s_ring.head + 1) % LOG_RING_BYTES;
        if (s_ring.len < LOG_RING_BYTES) s_ring.len++;
    }
    portEXIT_CRITICAL_SAFE(&s_ring_mux);
}

/* ---- Output ------------------------------------------------------------------------------- */

static void stop_streams(void) {
    s_live = 0;
    s_scan_live = false;
    s_log = false;
    s_hub_usb_stream = false;
    s_host_attached = false;
    s_tx_drops = 0;
}

static void tx_raw(const void *data, size_t len) {
    if (s_tx_lock == NULL || xSemaphoreTake(s_tx_lock, pdMS_TO_TICKS(150)) != pdTRUE) {
        return;
    }
    const link_t dst = s_reply_override >= 0 ? (link_t)s_reply_override : s_active;
    if (dst == LINK_BLE) {
        // Blocking writes (command replies and 1 Hz status) wait for room in the BLE TX buffer.
        if (slaprf_ble_write(data, len, 350) < len && !slaprf_ble_ready()) {
            stop_streams();
        }
        xSemaphoreGive(s_tx_lock);
        return;
    }
    // Small 128-byte chunks ensure control replies (STATUS?, SLAPRF?) never stall waiting for a
    // 512-byte contiguous slot in the FreeRTOS byte ringbuffer while LIVE is active.
    if (s_p4_tx_ready && s_usb_ok) {
        uart_write_bytes(P4_LINK_UART, data, len);
    }
    xSemaphoreGive(s_tx_lock);
}

static void tx_line(const char *s) {
    tx_raw(s, strlen(s));
}

/** Best-effort write for streamed data: drops the line if the port is busy or the buffer full. */
static void tx_bytes_nowait(const void *data, size_t len) {
    // Wait up to 2 ms: if the low-priority console task holds the lock mid-reply, the mutex's
    // priority inheritance lets it finish quickly instead of this streamed frame being dropped.
    if (s_tx_lock == NULL || xSemaphoreTake(s_tx_lock, pdMS_TO_TICKS(2)) != pdTRUE) {
        return;
    }
    if (s_active == LINK_BLE) {
        // Never block the sweep loop: a full BLE buffer drops this record (counted in txDrops).
        if (!slaprf_ble_ready()) {
            stop_streams();
        } else {
            slaprf_ble_write(data, len, 0);
        }
        xSemaphoreGive(s_tx_lock);
        return;
    }
    if (s_p4_tx_ready && s_usb_ok) {
        size_t free_sz = 0;
        if (uart_get_tx_buffer_free_size(P4_LINK_UART, &free_sz) == ESP_OK && free_sz >= len) {
            uart_write_bytes(P4_LINK_UART, data, len);
        }
    }
    xSemaphoreGive(s_tx_lock);
}

static void tx_line_nowait(const char *s) {
    tx_bytes_nowait(s, strlen(s));
}

static int log_vprintf(const char *fmt, va_list args) {
    char buf[256];
    va_list copy;
    va_copy(copy, args);
    int m = vsnprintf(buf, sizeof(buf), fmt, copy);
    va_end(copy);
    if (m > 0) {
        const size_t n = (size_t)(m < (int)sizeof(buf) ? m : (int)sizeof(buf) - 1);
        ring_append(buf, n);
        if (s_log) {
            buf[n] = 0;
            tx_line_nowait(buf);
        }
    }
    return s_prev_vprintf ? s_prev_vprintf(fmt, args) : vprintf(fmt, args); // UART keeps logging
}

/** Runs before app_main(): disarm LP_WDT immediately and start recording the boot log. */
__attribute__((constructor)) static void diag_early_init(void) {
    REG_SET_FIELD(LP_AON_SYS_CFG_REG, LP_AON_FORCE_DOWNLOAD_BOOT, 0);
    REG_WRITE(LP_WDT_WPROTECT_REG, 0x50D83AA1U);
    REG_WRITE(LP_WDT_CONFIG0_REG, 0U);
    REG_WRITE(LP_WDT_WPROTECT_REG, 0U);

    if (s_ring.magic == LOG_RING_MAGIC && s_ring.len <= LOG_RING_BYTES && s_ring.head < LOG_RING_BYTES && s_ring.len > 0) {
        s_last_log = (char *)malloc(LOG_RING_BYTES);
        if (s_last_log != NULL) {
            ring_copy_out(s_last_log, &s_last_len);
        } else {
            s_last_len = 0;
        }
        s_boots = s_ring.boots + 1;
    } else {
        s_last_len = 0;
        s_boots = (s_ring.magic == LOG_RING_MAGIC) ? (s_ring.boots + 1) : 1;
    }
    s_ring.magic = LOG_RING_MAGIC;
    s_ring.head = 0;
    s_ring.len = 0;
    s_ring.boots = s_boots;
    s_ring.crash_streak = 0;
    s_prev_vprintf = esp_log_set_vprintf(log_vprintf);
}

/* ---- Commands ----------------------------------------------------------------------------- */

static const char *reset_reason_name(esp_reset_reason_t r) {
    switch (r) {
    case ESP_RST_POWERON: return "power-on";
    case ESP_RST_EXT: return "external";
    case ESP_RST_SW: return "software";
    case ESP_RST_PANIC: return "panic";
    case ESP_RST_INT_WDT: return "interrupt-watchdog";
    case ESP_RST_TASK_WDT: return "task-watchdog";
    case ESP_RST_WDT: return "watchdog";
    case ESP_RST_DEEPSLEEP: return "deep-sleep";
    case ESP_RST_BROWNOUT: return "brownout";
    case ESP_RST_USB: return "usb";
    case ESP_RST_JTAG: return "jtag";
    default: return "unknown";
    }
}

static uint16_t cfg_u16(size_t off) {
    return (uint16_t)(s_cfg[off] | (s_cfg[off + 1] << 8));
}

static uint16_t slot_display_mhz(int index) {
    if (index < 0 || index >= 8) {
        return 0;
    }
    if (s_chan_override && s_chan_mhz[index] >= RF_MIN_MHZ) {
        return s_chan_mhz[index];
    }
    if (s_net_chan_valid && s_net_chan_mhz[index] >= RF_MIN_MHZ) {
        return s_net_chan_mhz[index];
    }
    return s_cfg ? cfg_u16(CFG_OFF_FREQS + (size_t)index * 2) : 0;
}

static uint8_t active_chan_mask(void) {
    return s_chan_override ? s_chan_mask : s_net_chan_valid ? s_net_chan_mask : s_chan_mask;
}

uint16_t slaprf_diag_channel_mhz(int index, uint16_t configured) {
    if (index < 0 || index >= 8) {
        return 0;
    }
    const uint8_t mask = active_chan_mask();
    if (((mask >> index) & 1U) == 0) {
        return 0; // Slot disabled: skip 5.8 GHz capture on this slot
    }
    if (s_chan_override && s_chan_mhz[index] >= RF_MIN_MHZ) {
        return s_chan_mhz[index];
    }
    if (s_net_chan_valid && s_net_chan_mhz[index] >= RF_MIN_MHZ) {
        return s_net_chan_mhz[index];
    }
    return configured;
}

static volatile bool s_has_net_raw_freqs;

void slaprf_diag_set_net_channels(const uint16_t freqs[8]) {
    if (freqs == NULL) {
        return;
    }
    if (s_has_net_raw_freqs && memcmp(s_net_raw_freqs, freqs, sizeof(s_net_raw_freqs)) == 0) {
        return;
    }
    const bool was_override = s_chan_override;
    s_chan_override = false;
    s_chan_mask = 0xFF;
    s_has_net_raw_freqs = true;
    memcpy(s_net_raw_freqs, freqs, sizeof(s_net_raw_freqs));
    uint8_t mask = 0;
    for (int i = 0; i < 8; i++) {
        if (freqs[i] >= RF_MIN_MHZ && freqs[i] <= RF_MAX_MHZ) {
            mask |= (uint8_t)(1U << i);
            if (was_override || s_net_chan_mhz[i] != freqs[i]) {
                s_floor_q4[i] = FLOOR_UNSET;
                s_peak[i] = -127;
                s_hits[i] = 0;
            }
            s_net_chan_mhz[i] = freqs[i];
        } else {
            if (s_net_chan_mhz[i] < RF_MIN_MHZ && s_cfg != NULL) {
                s_net_chan_mhz[i] = cfg_u16(CFG_OFF_FREQS + (size_t)i * 2);
            }
            if (was_override) {
                s_floor_q4[i] = FLOOR_UNSET;
            }
            s_peak[i] = -127;
            s_hits[i] = 0;
        }
    }
    if (mask == 0) {
        s_net_chan_mask = 0xFF;
        s_net_chan_valid = false;
    } else {
        s_net_chan_mask = mask;
        s_net_chan_valid = true;
    }
}

bool slaprf_diag_get_net_channels(uint16_t out_freqs[8]) {
    if (!s_has_net_raw_freqs || out_freqs == NULL) {
        return false;
    }
    memcpy(out_freqs, s_net_raw_freqs, sizeof(s_net_raw_freqs));
    return true;
}

bool slaprf_diag_rf_enabled(void) {
    return s_rf_enabled;
}

static void send_status(void) {
    char label[25] = {0};
    for (int i = 0; i < 24 && s_cfg[CFG_OFF_LABEL + i]; i++) {
        char c = (char)s_cfg[CFG_OFF_LABEL + i];
        label[i] = (c == '"' || c == '\\' || c < 0x20) ? '?' : c;
    }
    const uint32_t fp = (uint32_t)s_cfg[CFG_OFF_FP] | ((uint32_t)s_cfg[CFG_OFF_FP + 1] << 8) |
                        ((uint32_t)s_cfg[CFG_OFF_FP + 2] << 16) | ((uint32_t)s_cfg[CFG_OFF_FP + 3] << 24);

    // Wi-Fi channel/mode are cached and refreshed at most every 5 s: querying the Wi-Fi driver on
    // every status line measurably cost the timing loop beacons.
    static uint8_t channel = 0;
    static wifi_mode_t mode = WIFI_MODE_NULL;
    static int64_t wifi_queried_us = 0;
    wifi_sta_list_t stas = {0};
    if (wifi_queried_us == 0 || esp_timer_get_time() - wifi_queried_us > 5000000LL) {
        wifi_second_chan_t second;
        esp_wifi_get_channel(&channel, &second);
        esp_wifi_get_mode(&mode);
        wifi_queried_us = esp_timer_get_time();
    }
    const char *mode_name = mode == WIFI_MODE_APSTA ? "ap+sta" : mode == WIFI_MODE_AP ? "ap" : mode == WIFI_MODE_STA ? "sta" : "off";

    bool rf_ok = false;
    int gain = 0, gain_max = 0;
    float floor_db = 0;
    slaprf_rf58_info(&rf_ok, &gain, &gain_max, &floor_db);
    const int sub_passes = slaprf_rf58_last_sub_passes();

    esp_chip_info_t chip;
    esp_chip_info(&chip);
    uint8_t mac[6] = {0};
    esp_read_mac(mac, ESP_MAC_WIFI_STA);

    int8_t lk_rssi = 0;
    uint8_t lk_rate = 0, lk_fmt = 0;
    uint32_t lk_beacons = 0, lk_data = 0;
    const char *lk_tx = "";
    slaprf_link_stats(&lk_rssi, &lk_rate, &lk_fmt, &lk_beacons, &lk_data, &lk_tx);
    int8_t lk_qdbm = 0;
    bool lk_saved = false;
    slaprf_link_settings(&lk_qdbm, &lk_saved);
    char (*out_buf)[2560] = malloc(sizeof(*out_buf));
    if (!out_buf) return;
    #define out (*out_buf)
    int n = snprintf(out, sizeof(out),
                     "@{\"t\":\"status\",\"fw\":\"v%u.%u.%u\",\"role\":%u,\"fp\":\"%08lX\","
                     "\"label\":\"%s\",\"uptimeMs\":%lld,\"reset\":\"%s\",\"boots\":%lu,"
                     "\"heapFree\":%lu,\"heapMin\":%lu,"
                     "\"sweepHz\":%u,\"sweeps\":%lu,\"sweepUs\":%lu,\"sweepUsMax\":%lu,\"sweepBudgetUs\":%lu,"
                     "\"rf\":{\"ok\":%s,\"enabled\":%s,\"gain\":%d,\"defaultGain\":%d,\"gainTemporary\":%s,\"gainSynced\":%s,\"gainMax\":%d,\"floorDb\":%.1f,\"subPasses\":%d,\"rfHz\":%d},"
                     "\"chip\":{\"model\":\"%s\",\"rev\":\"v%d.%d\",\"mac\":\"%02X:%02X:%02X:%02X:%02X:%02X\",\"flashMB\":%lu},"
                     "\"net\":{\"mode\":\"%s\",\"stations\":%d},\"link\":{\"rssi\":%d,\"rate\":%u,\"fmt\":%u,\"beacons\":%lu,\"data\":%lu,\"tx\":\"%s\",\"txPowerDbm\":%.2f,\"saved\":%s},"
                     "\"channel\":%u,\"slot\":%u,\"scanLive\":%s,\"freqsTemporary\":%s,\"chanMask\":%u,\"freqs\":[",
                     s_cfg[CFG_OFF_VERSION], s_cfg[CFG_OFF_VERSION + 1], s_cfg[CFG_OFF_VERSION + 2],
                     s_cfg[CFG_OFF_ROLE], (unsigned long)fp, label,
                     (long long)(esp_timer_get_time() / 1000), reset_reason_name(esp_reset_reason()),
                     (unsigned long)s_boots,
                     (unsigned long)esp_get_free_heap_size(),
                     (unsigned long)esp_get_minimum_free_heap_size(), s_sweep_hz, (unsigned long)s_sweeps,
                     (unsigned long)s_sweep_us_last, (unsigned long)s_sweep_us_max, (unsigned long)s_sweep_budget_us,
                     rf_ok ? "true" : "false",
                     s_rf_enabled ? "true" : "false", gain, SLAPRF_RF58_DEFAULT_GAIN,
                     s_console_gain_override != 0 ? "true" : "false",
                     s_has_net_gains ? "true" : "false",
                     gain_max, floor_db, sub_passes, sub_passes * (int)s_sweep_hz,
                     chip.model == CHIP_ESP32C5 ? "ESP32-C5" : "ESP32", chip.revision / 100, chip.revision % 100,
                     mac[0], mac[1], mac[2], mac[3], mac[4], mac[5], (unsigned long)(s_flash_bytes / (1024 * 1024)),
                     mode_name, stas.num, (int)lk_rssi, (unsigned)lk_rate, (unsigned)lk_fmt, (unsigned long)lk_beacons,
                     (unsigned long)lk_data, lk_tx, lk_qdbm / 4.0, lk_saved ? "true" : "false", channel, s_slot, s_scan_live ? "true" : "false",
                     s_chan_override ? "true" : "false", (unsigned)active_chan_mask());
    for (int i = 0; i < 8 && n < (int)sizeof(out) - 64; i++) {
        n += snprintf(out + n, sizeof(out) - n, "%s%u", i ? "," : "", slot_display_mhz(i));
    }
    n += snprintf(out + n, sizeof(out) - n, "]");
    if (s_has_dbm && n < (int)sizeof(out) - 96) {
        n += snprintf(out + n, sizeof(out) - n,
                      ",\"dbm\":[%d,%d,%d,%d,%d,%d,%d,%d]",
                      s_last_dbm[0], s_last_dbm[1], s_last_dbm[2], s_last_dbm[3],
                      s_last_dbm[4], s_last_dbm[5], s_last_dbm[6], s_last_dbm[7]);
    }
    if (s_cfg[CFG_OFF_ROLE] == 1) {
        n += snprintf(out + n, sizeof(out) - n, ",\"spokes\":[");
        bool first_sp = true;
        for (int i = 0; i < 6 && n < (int)sizeof(out) - 180; i++) {
            const diag_spoke_peer_t *sp = &s_peer_spokes[i];
            if (sp->fp == 0 && sp->frames == 0) continue;
            const int64_t last_rx_us = sp->last_rx_us;
            const int64_t diff_us = esp_timer_get_time() - last_rx_us;
            const uint32_t ms_ago = (last_rx_us > 0 && diff_us > 0)
                                        ? (uint32_t)(diff_us / 1000)
                                        : 0;
            n += snprintf(out + n, sizeof(out) - n,
                          "%s{\"slot\":%d,\"fp\":\"%08lX\",\"label\":\"%s\",\"msAgo\":%lu,\"frames\":%lu,\"seq\":%u",
                          first_sp ? "" : ",", i + 2, (unsigned long)sp->fp, sp->label,
                          (unsigned long)ms_ago,
                          (unsigned long)sp->frames, (unsigned)sp->last_seq);
            if (sp->has_dbm) {
                n += snprintf(out + n, sizeof(out) - n,
                              ",\"dbm\":[%d,%d,%d,%d,%d,%d,%d,%d]",
                              sp->dbm[0], sp->dbm[1], sp->dbm[2], sp->dbm[3],
                              sp->dbm[4], sp->dbm[5], sp->dbm[6], sp->dbm[7]);
            }
            n += snprintf(out + n, sizeof(out) - n, "}");
            first_sp = false;
        }
        n += snprintf(out + n, sizeof(out) - n, "]");
    } else {
        const uint32_t b_ms = slaprf_ms_since_hub_beacon();
        uint8_t hub_mac[6] = {0};
        if (b_ms != UINT32_MAX) {
            n += snprintf(out + n, sizeof(out) - n, ",\"beaconMsAgo\":%lu", (unsigned long)b_ms);
            if (slaprf_hub_beacon_mac(hub_mac)) {
                n += snprintf(out + n, sizeof(out) - n,
                              ",\"hub\":{\"linked\":%s,\"mac\":\"%02X:%02X:%02X:%02X:%02X:%02X\",\"beaconMsAgo\":%lu}",
                              (s_slot >= 2 && b_ms < 5000) ? "true" : "false",
                              hub_mac[0], hub_mac[1], hub_mac[2], hub_mac[3], hub_mac[4], hub_mac[5],
                              (unsigned long)b_ms);
            }
        }
    }
    const bool identifying = s_identify_local || esp_timer_get_time() < s_identify_until_us;
    n += snprintf(out + n, sizeof(out) - n, ",\"hubGroup\":%u,\"identify\":%s",
                  (unsigned)slaprf_hub_group(), identifying ? "true" : "false");
    if (s_identify_target_fp != 0) {
        n += snprintf(out + n, sizeof(out) - n, ",\"identifyFp\":\"%08lX\"", (unsigned long)s_identify_target_fp);
    }
    n += snprintf(out + n, sizeof(out) - n, ",\"board\":\"waveshare_p4_nano_wifi6_db\"");
    slaprf_ble_stats_t bs;
    slaprf_ble_get_stats(&bs);
    if (n < (int)sizeof(out) - 360) {
        n += snprintf(out + n, sizeof(out) - n,
                      ",\"image\":\"ble\",\"transport\":\"%s\",\"ble\":{\"connected\":%s,\"paired\":%s,\"pairingMode\":%s,"
                      "\"intervalUs\":%lu,\"mtu\":%u,\"phy\":%u,\"rssi\":%d,\"txNotifies\":%lu,\"txBytes\":%lu,"
                      "\"txDrops\":%lu,\"rxWrites\":%lu,\"nocp\":%lu,\"connects\":%lu,"
                      "\"sync\":%s,\"syncLocked\":%s,\"phaseUs\":%ld}",
                      s_active == LINK_BLE ? "ble" : "usb", bs.connected ? "true" : "false",
                      s_paired ? "true" : "false", !s_paired ? "true" : "false",
                      (unsigned long)bs.interval_us, (unsigned)bs.mtu, (unsigned)bs.phy, (int)bs.rssi,
                      (unsigned long)bs.tx_notifies, (unsigned long)bs.tx_bytes, (unsigned long)bs.tx_drops,
                      (unsigned long)bs.rx_writes, (unsigned long)bs.nocp_events, (unsigned long)bs.connects,
                      bs.sync_enabled ? "true" : "false", bs.sync_locked ? "true" : "false", (long)bs.phase_us);
    }
    snprintf(out + n, sizeof(out) - n, "}\n");
    tx_line(out);
    #undef out
    free(out_buf);
}

static uint32_t own_fingerprint(void) {
    return (uint32_t)s_cfg[CFG_OFF_FP] | ((uint32_t)s_cfg[CFG_OFF_FP + 1] << 8) |
           ((uint32_t)s_cfg[CFG_OFF_FP + 2] << 16) | ((uint32_t)s_cfg[CFG_OFF_FP + 3] << 24);
}

/** `IDENTIFY <fp hex> 1|0`: strobe this board's LED, or (Hub) relay to the Spoke with that fp. */
static void handle_identify(const char *args) {
    while (*args == ' ') args++;
    char *end;
    const unsigned long fp = strtoul(args, &end, 16);
    while (*end == ' ') end++;
    if (end == args || fp == 0 || (*end != '0' && *end != '1')) {
        tx_line("@{\"t\":\"err\",\"msg\":\"IDENTIFY needs <fingerprint hex> 1|0\"}\n");
        return;
    }
    const bool on = *end == '1';
    if ((uint32_t)fp == own_fingerprint()) {
        s_identify_local = on;
    } else if (s_cfg[CFG_OFF_ROLE] == 1) {
        const uint32_t prev = s_identify_target_fp;
        if (on) {
            if (prev != 0 && prev != (uint32_t)fp) {
                s_identify_off_fp = prev; // Only one Spoke at a time: switch the previous one off
                s_identify_off_repeats = IDENTIFY_OFF_REPEATS;
            }
            s_identify_tick = IDENTIFY_REFRESH_SF; // Send the first refresh right away
            s_identify_target_fp = (uint32_t)fp;
        } else {
            if (prev == (uint32_t)fp) {
                s_identify_target_fp = 0;
            }
            s_identify_off_fp = (uint32_t)fp;
            s_identify_off_repeats = IDENTIFY_OFF_REPEATS;
        }
    } else {
        tx_line("@{\"t\":\"err\",\"msg\":\"IDENTIFY: not this timer (connect the Hub to identify a Spoke)\"}\n");
        return;
    }
    char reply[96];
    snprintf(reply, sizeof(reply), "@{\"t\":\"ok\",\"cmd\":\"identify\",\"fp\":\"%08lX\",\"on\":%s}\n", fp,
             on ? "true" : "false");
    tx_line(reply);
}

void slaprf_diag_identify_rx(bool on) {
    s_identify_until_us = on ? esp_timer_get_time() + IDENTIFY_HOLD_US : 0;
}

bool slaprf_diag_identify_next_frame(uint32_t *fp, bool *on) {
    if (s_identify_off_repeats > 0) {
        s_identify_off_repeats--;
        *fp = s_identify_off_fp;
        *on = false;
        return true;
    }
    const uint32_t target = s_identify_target_fp;
    if (target == 0) {
        return false;
    }
    if (++s_identify_tick < IDENTIFY_REFRESH_SF) {
        return false;
    }
    s_identify_tick = 0;
    *fp = target;
    *on = true;
    return true;
}

/** Send a log buffer as one JSON line (escaped). */
static void send_log(const char *which, const char *text, size_t len) {
    char (*out_buf)[64 + LOG_RING_BYTES * 2 + 96] = malloc(sizeof(*out_buf));
    if (!out_buf) return;
    #define out (*out_buf)
    int n = snprintf(out, sizeof(out), "@{\"t\":\"bootlog\",\"which\":\"%s\",\"boots\":%lu,\"reset\":\"%s\",\"text\":\"",
                     which, (unsigned long)s_boots, reset_reason_name(esp_reset_reason()));
    for (size_t i = 0; i < len && n < (int)sizeof(out) - 8; i++) {
        const char c = text[i];
        if (c == '"' || c == '\\') {
            out[n++] = '\\';
            out[n++] = c;
        } else if (c == '\n') {
            out[n++] = '\\';
            out[n++] = 'n';
        } else if ((unsigned char)c < 0x20 || (unsigned char)c > 0x7E) {
            // Drop ANSI colour escapes and other control / non-ASCII bytes
        } else {
            out[n++] = c;
        }
    }
    n += snprintf(out + n, sizeof(out) - n, "\"}\n");
    tx_raw(out, (size_t)n);
    #undef out
    free(out_buf);
}

static void handle_channels(const char *args) {
    while (*args == ' ') args++;
    if (strncmp(args, "RESET", 5) == 0) {
        s_chan_override = false;
        s_chan_mask = 0xFF;
        for (int i = 0; i < 8; i++) s_floor_q4[i] = FLOOR_UNSET; // New frequencies: relearn the noise
        char reply[96];
        snprintf(reply, sizeof(reply), "@{\"t\":\"ok\",\"cmd\":\"channels\",\"temporary\":false,\"chanMask\":%u}\n",
                 (unsigned)active_chan_mask());
        tx_line(reply);
        return;
    }
    if (strncmp(args, "MASK", 4) == 0) {
        const char *p = args + 4;
        while (*p == ' ') p++;
        char *end;
        long v = strtol(p, &end, 0);
        if (end == p || v < 0 || v > 255) {
            tx_line("@{\"t\":\"err\",\"msg\":\"CHANNELS MASK needs 0..255 (bit i = 1 enables slot i)\"}\n");
            return;
        }
        if (!s_chan_override) {
            for (int i = 0; i < 8; i++) {
                s_chan_mhz[i] = slot_display_mhz(i);
            }
        }
        s_chan_mask = (uint8_t)v;
        s_chan_override = true;
        for (int i = 0; i < 8; i++) {
            if (((s_chan_mask >> i) & 1U) == 0) {
                s_peak[i] = -127;
                s_hits[i] = 0;
            }
        }
        char reply[96];
        snprintf(reply, sizeof(reply), "@{\"t\":\"ok\",\"cmd\":\"channels\",\"temporary\":true,\"chanMask\":%u}\n",
                 (unsigned)s_chan_mask);
        tx_line(reply);
        return;
    }
    uint16_t f[8];
    uint8_t new_mask = 0;
    int count = 0;
    const char *p = args;
    while (*p && count < 8) {
        char *end;
        long v = strtol(p, &end, 10);
        if (end == p) break;
        if (v == 0) {
            f[count] = slot_display_mhz(count);
            count++;
        } else if (v >= RF_MIN_MHZ && v <= RF_MAX_MHZ) {
            f[count] = (uint16_t)v;
            new_mask |= (uint8_t)(1U << count);
            count++;
        } else {
            tx_line("@{\"t\":\"err\",\"msg\":\"channels must be 5180-5917 MHz (or 0 to disable a slot)\"}\n");
            return;
        }
        p = end;
        while (*p == ',' || *p == ' ') p++;
    }
    if (count != 8) {
        tx_line("@{\"t\":\"err\",\"msg\":\"CHANNELS needs 8 values (5180-5917 MHz or 0), e.g. CHANNELS 5658,0,5732,0,5806,0,0,5917\"}\n");
        return;
    }
    memcpy(s_chan_mhz, f, sizeof(f));
    s_chan_mask = new_mask;
    s_chan_override = true;
    for (int i = 0; i < 8; i++) {
        s_floor_q4[i] = FLOOR_UNSET;
        s_peak[i] = -127;
        s_hits[i] = 0;
    }
    char reply[96];
    snprintf(reply, sizeof(reply), "@{\"t\":\"ok\",\"cmd\":\"channels\",\"temporary\":true,\"chanMask\":%u}\n",
             (unsigned)s_chan_mask);
    tx_line(reply);
}

static void handle_netchannels(const char *args) {
    while (*args == ' ') args++;
    uint16_t f[8] = {0};
    int count = 0;
    const char *p = args;
    while (*p && count < 8) {
        char *end;
        long v = strtol(p, &end, 10);
        if (end == p) break;
        if (v >= RF_MIN_MHZ && v <= RF_MAX_MHZ) {
            f[count++] = (uint16_t)v;
        } else {
            f[count++] = 0;
        }
        p = end;
        while (*p == ',' || *p == ' ') p++;
    }
    if (count != 8) {
        tx_line("@{\"t\":\"err\",\"msg\":\"NETCHANNELS needs 8 values\"}\n");
        return;
    }
    if (s_chan_override) {
        s_has_net_raw_freqs = false;
    }
    slaprf_diag_set_net_channels(f);
    tx_line("@{\"t\":\"ok\",\"cmd\":\"netchannels\"}\n");
}

static uint8_t clamp_gain_u8(long v) {
    if (v < SLAPRF_RF58_MIN_GAIN) return SLAPRF_RF58_MIN_GAIN;
    if (v > SLAPRF_RF58_MAX_GAIN) return SLAPRF_RF58_MAX_GAIN;
    return (uint8_t)v;
}

static uint8_t resolve_fp_gain_locked(uint32_t fp) {
    if (fp != 0 && (fp & 0xFFFFFF00UL) != 0x53504B00UL) {
        const uint8_t n = s_net_fp_gain_count;
        for (uint8_t i = 0; i < n && i < 8; i++) {
            if (s_net_fp_gains[i].fp == fp) {
                return s_net_fp_gains[i].gain;
            }
        }
    }
    return s_net_default_gain;
}

static int apply_effective_local_gain(void) {
    const uint32_t own_fp = s_cfg ? own_fingerprint() : 0;
    uint8_t want = SLAPRF_RF58_DEFAULT_GAIN;
    portENTER_CRITICAL(&s_gain_mux);
    if (s_console_gain_override != 0) {
        want = s_console_gain_override;
    } else if (s_has_net_gains) {
        want = resolve_fp_gain_locked(own_fp);
    } else if (s_spoke_beacon_gain != 0) {
        want = s_spoke_beacon_gain;
    }
    portEXIT_CRITICAL(&s_gain_mux);

    const int prev = slaprf_rf58_get_gain();
    slaprf_rf58_set_gain((int)want);
    const int applied = slaprf_rf58_get_gain();
    if (applied != prev) {
        for (int i = 0; i < 8; i++) {
            s_floor_q4[i] = FLOOR_UNSET;
        }
    }
    return applied;
}

bool slaprf_diag_get_spoke_slot_gains(uint8_t out_gains[6]) {
    bool any_non_default = false;
    portENTER_CRITICAL(&s_gain_mux);
    for (int i = 0; i < 6; i++) {
        const uint8_t g = resolve_fp_gain_locked(s_peer_spokes[i].fp);
        if (out_gains != NULL) {
            out_gains[i] = g;
        }
        if (g != SLAPRF_RF58_DEFAULT_GAIN) {
            any_non_default = true;
        }
    }
    portEXIT_CRITICAL(&s_gain_mux);
    return any_non_default;
}

void slaprf_diag_apply_spoke_beacon_gain(uint8_t gain) {
    const uint8_t clean = clamp_gain_u8((long)gain);
    if (s_spoke_beacon_gain == clean && s_console_gain_override == 0 && !s_has_net_gains &&
        slaprf_rf58_get_gain() == (int)clean) {
        return;
    }
    portENTER_CRITICAL(&s_gain_mux);
    s_spoke_beacon_gain = clean;
    portEXIT_CRITICAL(&s_gain_mux);
    apply_effective_local_gain();
}

static void handle_netgains(const char *args) {
    while (*args == ' ') args++;
    char *end = NULL;
    long def_v = strtol(args, &end, 10);
    if (end == args) {
        tx_line("@{\"t\":\"err\",\"msg\":\"NETGAINS needs <default_gain> [FP:gain,...]\"}\n");
        return;
    }
    const uint8_t def_gain = clamp_gain_u8(def_v);
    net_fp_gain_t parsed[8] = {{0}};
    uint8_t cnt = 0;
    const char *p = end;
    while (*p == ' ' || *p == ',') p++;
    while (*p && cnt < 8) {
        char *fp_end = NULL;
        const unsigned long fp = strtoul(p, &fp_end, 16);
        if (fp_end == p || *fp_end != ':') {
            tx_line("@{\"t\":\"err\",\"msg\":\"NETGAINS override format is <FP_HEX>:<gain>\"}\n");
            return;
        }
        char *g_end = NULL;
        const long gv = strtol(fp_end + 1, &g_end, 10);
        if (g_end == fp_end + 1) {
            tx_line("@{\"t\":\"err\",\"msg\":\"NETGAINS override needs numeric gain\"}\n");
            return;
        }
        if (fp != 0) {
            parsed[cnt].fp = (uint32_t)fp;
            parsed[cnt].gain = clamp_gain_u8(gv);
            cnt++;
        }
        p = g_end;
        while (*p == ',' || *p == ' ') p++;
    }

    portENTER_CRITICAL(&s_gain_mux);
    s_net_default_gain = def_gain;
    memcpy(s_net_fp_gains, parsed, sizeof(s_net_fp_gains));
    s_net_fp_gain_count = cnt;
    s_has_net_gains = true;
    s_console_gain_override = 0;
    portEXIT_CRITICAL(&s_gain_mux);

    const int eff = apply_effective_local_gain();
    char reply[96];
    snprintf(reply, sizeof(reply),
             "@{\"t\":\"ok\",\"cmd\":\"netgains\",\"gain\":%d,\"defaultGain\":%u,\"overrides\":%u}\n",
             eff, (unsigned)def_gain, (unsigned)cnt);
    tx_line(reply);
}

static void handle_gain(const char *args) {
    while (*args == ' ' || *args == '?') args++;
    if (*args == '\0') {
        char reply[96];
        snprintf(reply, sizeof(reply),
                 "@{\"t\":\"ok\",\"cmd\":\"gain\",\"gain\":%d,\"defaultGain\":%d,\"temporary\":%s}\n",
                 slaprf_rf58_get_gain(), SLAPRF_RF58_DEFAULT_GAIN,
                 s_console_gain_override != 0 ? "true" : "false");
        tx_line(reply);
        return;
    }
    if (strncmp(args, "RESET", 5) == 0 || strncmp(args, "reset", 5) == 0) {
        portENTER_CRITICAL(&s_gain_mux);
        s_console_gain_override = 0;
        portEXIT_CRITICAL(&s_gain_mux);
        const int eff = apply_effective_local_gain();
        char reply[96];
        snprintf(reply, sizeof(reply),
                 "@{\"t\":\"ok\",\"cmd\":\"gain\",\"gain\":%d,\"temporary\":false}\n", eff);
        tx_line(reply);
        return;
    }
    char *end = NULL;
    const long v = strtol(args, &end, 10);
    if (end == args || v < SLAPRF_RF58_MIN_GAIN || v > SLAPRF_RF58_MAX_GAIN) {
        tx_line("@{\"t\":\"err\",\"msg\":\"GAIN needs 12..68 or RESET\"}\n");
        return;
    }
    portENTER_CRITICAL(&s_gain_mux);
    s_console_gain_override = (uint8_t)v;
    portEXIT_CRITICAL(&s_gain_mux);
    const int eff = apply_effective_local_gain();
    char reply[96];
    snprintf(reply, sizeof(reply),
             "@{\"t\":\"ok\",\"cmd\":\"gain\",\"gain\":%d,\"temporary\":true}\n", eff);
    tx_line(reply);
}

/**
 * Streams one Hub frame to the laptop as a compact binary record on the USB serial link:
 *
 *   [0x1E][len][frame bytes...]
 *
 * 0x1E (ASCII Record Separator) never appears in the text/JSON lines, so the host parser can
 * tell records and lines apart; every frame ends with its own XOR crc8, which the host checks to
 * resync if a record is ever cut short. Costs len + 2 bytes instead of ~2.5x as hex-in-JSON.
 */
static void send_usb_pkt_line(const uint8_t *raw, uint32_t len, bool blocking) {
    if (raw == NULL || len == 0 || len > 250) return;
    uint8_t rec[2 + 250];
    rec[0] = 0x1E;
    rec[1] = (uint8_t)len;
    memcpy(rec + 2, raw, len);
    if (blocking) {
        tx_raw(rec, (size_t)len + 2);
    } else {
        tx_bytes_nowait(rec, (size_t)len + 2);
    }
}

void slaprf_diag_forward_hub_frame(const void *frame, uint32_t len) {
    const uint8_t *f = (const uint8_t *)frame;
    if (f == NULL || len < 4 || len > 180) return;
    if (len == 36 && f[0] == 0xC5 && f[1] == 0x5A && f[2] >= 1 && f[2] <= 7) {
        memcpy(s_usb_hellos[f[2] - 1], f, 36);
    }
    // Streams while a host is attached (set by any command, cleared when USB writes start failing).
    if (!s_hub_usb_stream || s_scan_live) return;
    send_usb_pkt_line(f, len, false);
}


/* ---- Coprocessor self-update over the P4 UART link -------------------------------------------
 * The ESP32-C5 download pins are not wired to the P4, so after the one-time ESP-Hosted SDIO OTA the
 * C5 updates itself over UART1 (TX=7, RX=8):
 *   P4: OTA BEGIN <bytes>\n        C5: @{"t":"ota","stage":"ready",...}   (slot erased)
 *   P4: <=4096 raw image bytes      C5: @{"t":"ota","stage":"ack","got":<bytes>}   (repeat)
 *   last block                      C5: @{"t":"ota","stage":"done"} then reboots into the new image
 *   OTA ABORT\n / 5 s silence       C5: @{"t":"ota","stage":"error","msg":...}
 *   OTA?\n                          C5: @{"t":"ota","stage":"info","running":"ota_1","version":...}
 */
#define OTA_BLOCK_BYTES 4096
#define OTA_IDLE_US     5000000LL
typedef struct {
    volatile bool active;
    esp_ota_handle_t handle;
    const esp_partition_t *part;
    uint32_t total;
    uint32_t got;
    uint32_t fill;
    int64_t last_us;
    uint8_t buf[OTA_BLOCK_BYTES];
} ota_rx_t;
static ota_rx_t s_ota;

static void ota_reply(const char *stage, const char *msg) {
    char out[200];
    snprintf(out, sizeof(out), "@{\"t\":\"ota\",\"stage\":\"%s\",\"got\":%lu,\"total\":%lu%s%s%s}\n", stage,
             (unsigned long)s_ota.got, (unsigned long)s_ota.total, msg ? ",\"msg\":\"" : "", msg ? msg : "",
             msg ? "\"" : "");
    tx_line(out);
}

static void ota_fail(const char *msg) {
    if (s_ota.active && s_ota.handle) {
        esp_ota_abort(s_ota.handle);
    }
    s_ota.active = false;
    s_ota.handle = 0;
    ota_reply("error", msg);
    s_rf_enabled = true;
}

static void ota_info(void) {
    const esp_partition_t *run = esp_ota_get_running_partition();
    const esp_app_desc_t *d = esp_app_get_description();
    esp_ota_img_states_t st = ESP_OTA_IMG_UNDEFINED;
    if (run) esp_ota_get_state_partition(run, &st);
    uint8_t sha[32] = {0};
    char sha_hex[65] = {0};
    if (run && esp_partition_get_sha256(run, sha) == ESP_OK) {
        for (int i = 0; i < 32; i++) snprintf(&sha_hex[i * 2], 3, "%02x", sha[i]);
    }
    char out[300];
    snprintf(out, sizeof(out),
             "@{\"t\":\"ota\",\"stage\":\"info\",\"running\":\"%s\",\"project\":\"%s\",\"version\":\"%s\",\"state\":%d,\"sha\":\"%s\"}\n",
             run ? run->label : "?", d->project_name, d->version, (int)st, sha_hex);
    tx_line(out);
}

static void ota_begin(const char *args) {
    unsigned long size = strtoul(args, NULL, 10);
    const esp_partition_t *part = esp_ota_get_next_update_partition(NULL);
    if (part == NULL) {
        ota_fail("no ota slot");
        return;
    }
    if (size < 1024 || size > part->size) {
        ota_fail("bad size");
        return;
    }
    s_live = 0;
    s_scan_live = false;
    s_hub_usb_stream = false;
    s_rf_enabled = false;
    nimble_port_stop();
    vTaskDelay(pdMS_TO_TICKS(30));
    nimble_port_deinit();
    esp_bt_controller_disable();
    esp_wifi_stop();
    memset(&s_ota, 0, sizeof(s_ota));
    s_ota.part = part;
    s_ota.total = (uint32_t)size;
    esp_err_t err = esp_ota_begin(part, size, &s_ota.handle);
    if (err != ESP_OK) {
        s_ota.handle = 0;
        ota_fail(esp_err_to_name(err));
        return;
    }
    s_ota.last_us = esp_timer_get_time();
    s_ota.active = true;
    ota_reply("ready", part->label);
}

static void ota_flush_block(void) {
    if (s_ota.fill == 0) return;
    esp_err_t err = esp_ota_write(s_ota.handle, s_ota.buf, s_ota.fill);
    if (err != ESP_OK) {
        ota_fail(esp_err_to_name(err));
        return;
    }
    s_ota.got += s_ota.fill;
    s_ota.fill = 0;
    if (s_ota.got < s_ota.total) {
        ota_reply("ack", NULL);
        return;
    }
    err = esp_ota_end(s_ota.handle);
    s_ota.handle = 0;
    if (err == ESP_OK) {
        err = esp_ota_set_boot_partition(s_ota.part);
    }
    if (err != ESP_OK) {
        s_ota.active = false;
        ota_reply("error", esp_err_to_name(err));
        s_rf_enabled = true;
        return;
    }
    ota_reply("done", s_ota.part->label);
    s_ota.active = false;
    s_reboot_pending = true;
    vTaskDelay(pdMS_TO_TICKS(150));
    esp_restart();
}

static void ota_feed(const uint8_t *data, int n) {
    s_ota.last_us = esp_timer_get_time();
    for (int i = 0; i < n && s_ota.active; i++) {
        s_ota.buf[s_ota.fill++] = data[i];
        if (s_ota.fill == OTA_BLOCK_BYTES || s_ota.got + s_ota.fill == s_ota.total) {
            ota_flush_block();
        }
    }
}

static void handle_command(char *line) {
    while (*line == ' ') line++;
    if (line[0] == '\0') return;
    if (strcmp(line, "DETACH") == 0) {
        const link_t src = s_reply_override >= 0 ? (link_t)s_reply_override : s_active;
        if (src == s_active) {
            stop_streams();
        }
        return;
    }
    s_last_cmd_us = esp_timer_get_time();
    s_host_attached = true;
    if (s_cfg && s_cfg[CFG_OFF_ROLE] == 1) {
        s_hub_usb_stream = true;
    }
    if (strcmp(line, "SLAPRF?") == 0) {
        uint8_t copy[CFG_LEN];
        size_t len = s_cfg_len < sizeof(copy) ? s_cfg_len : sizeof(copy);
        memcpy(copy, (const void *)s_cfg, len);
        tx_raw(copy, len);
    } else if (strcmp(line, "STATUS?") == 0) {
        send_status();
        // The host only asks on connect or after pushes went quiet: replay cached HELLOs so it
        // can map every slot to its timer straight away.
        if (s_cfg && s_cfg[CFG_OFF_ROLE] == 1) {
            for (int i = 0; i < 7; i++) {
                if (s_usb_hellos[i][0] == 0xC5 && s_usb_hellos[i][1] == 0x5A) {
                    send_usb_pkt_line(s_usb_hellos[i], 36, false);
                }
            }
        }
    } else if (strncmp(line, "NETCHANNELS", 11) == 0) {
        handle_netchannels(line + 11);
    } else if (strncmp(line, "NETGAINS", 8) == 0) {
        handle_netgains(line + 8);
    } else if (strncmp(line, "GAIN", 4) == 0 && (line[4] == '\0' || line[4] == ' ' || line[4] == '?')) {
        handle_gain(line + 4);
    } else if (strncmp(line, "LIVE ", 5) == 0) {
        s_live = line[5] == '2' ? 2 : line[5] == '1' ? 1 : 0;
        if (s_live) memset(s_hits, 0, sizeof(s_hits)); // Don't report hits counted while paused
        tx_line(s_live ? "@{\"t\":\"ok\",\"cmd\":\"live\",\"on\":true}\n" : "@{\"t\":\"ok\",\"cmd\":\"live\",\"on\":false}\n");
    } else if (strncmp(line, "LOG ", 4) == 0) {
        s_log = line[4] == '1';
        tx_line(s_log ? "@{\"t\":\"ok\",\"cmd\":\"log\",\"on\":true}\n" : "@{\"t\":\"ok\",\"cmd\":\"log\",\"on\":false}\n");
    } else if (strcmp(line, "BOOTLOG?") == 0) {
        char *cur = (char *)malloc(LOG_RING_BYTES);
        if (cur) {
            size_t len = 0;
            portENTER_CRITICAL(&s_ring_mux);
            ring_copy_out(cur, &len);
            portEXIT_CRITICAL(&s_ring_mux);
            send_log("current", cur, len);
            free(cur);
        }
    } else if (strncmp(line, "LINKRATE ", 9) == 0) {
        // Serial-console tuning (not exposed in the app): ESP-NOW TX PHY, saved to flash.
        if (slaprf_set_link_rate(line + 9, true)) {
            tx_line("@{\"t\":\"ok\",\"cmd\":\"linkrate\",\"saved\":true}\n");
        } else {
            tx_line("@{\"t\":\"err\",\"msg\":\"LINKRATE needs 6m|mcs0 (protocol v4 slots are OFDM only)\"}\n");
        }
    } else if (strncmp(line, "TXPOWER ", 8) == 0) {
        // Serial-console tuning: max TX power in dBm (2..20), saved to flash.
        if (slaprf_set_tx_power_dbm(atoi(line + 8), true)) {
            tx_line("@{\"t\":\"ok\",\"cmd\":\"txpower\",\"saved\":true}\n");
        } else {
            tx_line("@{\"t\":\"err\",\"msg\":\"TXPOWER needs 2..20 (dBm)\"}\n");
        }
    } else if (strcmp(line, "LINKRESET") == 0) {
        // Forget saved LINKRATE / TXPOWER and return to the firmware defaults.
        slaprf_reset_link_settings();
        tx_line("@{\"t\":\"ok\",\"cmd\":\"linkreset\"}\n");
    } else if (strcmp(line, "PANIC?") == 0) {
        char msg[220];
        if (s_panic_rec.magic == PANIC_REC_MAGIC) {
            snprintf(msg, sizeof(msg),
                     "@{\"t\":\"panic\",\"boot\":%lu,\"exc\":%lu,\"pc\":\"0x%08lx\",\"mepc\":\"0x%08lx\",\"ra\":\"0x%08lx\","
                     "\"sp\":\"0x%08lx\",\"mcause\":%lu,\"mtval\":\"0x%08lx\"}\n",
                     (unsigned long)s_panic_rec.boot, (unsigned long)s_panic_rec.exc, (unsigned long)s_panic_rec.pc,
                     (unsigned long)s_panic_rec.mepc, (unsigned long)s_panic_rec.ra, (unsigned long)s_panic_rec.sp,
                     (unsigned long)s_panic_rec.mcause, (unsigned long)s_panic_rec.mtval);
        } else {
            snprintf(msg, sizeof(msg), "@{\"t\":\"panic\",\"none\":true}\n");
        }
        tx_line(msg);
    } else if (strcmp(line, "LASTLOG?") == 0) {
        send_log("last", s_last_log ? s_last_log : "", s_last_log ? s_last_len : 0);
    } else if (strncmp(line, "CHANNELS", 8) == 0) {
        handle_channels(line + 8);
    } else if (strncmp(line, "IDENTIFY", 8) == 0) {
        handle_identify(line + 8);
    } else if (strncmp(line, "BLESYNC ", 8) == 0) {
        const bool on = line[8] == '1';
        slaprf_ble_set_sync_enabled(on);
        tx_line(on ? "@{\"t\":\"ok\",\"cmd\":\"blesync\",\"on\":true}\n" : "@{\"t\":\"ok\",\"cmd\":\"blesync\",\"on\":false}\n");
    } else if (strcmp(line, "BLEPAIR CLEAR") == 0) {
        tx_line("@{\"t\":\"ok\",\"cmd\":\"blepair\",\"pairingMode\":true}\n");
        s_clear_pair_pending = true;

    } else if (strcmp(line, "OTA?") == 0) {
        ota_info();
    } else if (strncmp(line, "OTA BEGIN ", 10) == 0) {
        ota_begin(line + 10);
    } else if (strcmp(line, "OTA ABORT") == 0) {
        ota_fail("aborted");
    } else if (strncmp(line, "RF ", 3) == 0) {
        s_rf_enabled = line[3] == '1';
        tx_line(s_rf_enabled ? "@{\"t\":\"ok\",\"cmd\":\"rf\",\"on\":true}\n" : "@{\"t\":\"ok\",\"cmd\":\"rf\",\"on\":false}\n");
    } else if (strncmp(line, "SCAN STOP", 9) == 0) {
        s_scan_live = false;
        tx_line("@{\"t\":\"ok\",\"cmd\":\"scan\",\"live\":false}\n");
    } else if (strncmp(line, "SCAN", 4) == 0) {
        const bool live = strncmp(line + 4, " LIVE", 5) == 0;
        unsigned a = RF_MIN_MHZ, b = SCAN_MAX_MHZ, s = 5;
        sscanf(line + (live ? 9 : 4), "%u %u %u", &a, &b, &s);
        if (a < RF_MIN_MHZ) a = RF_MIN_MHZ;
        if (b > SCAN_MAX_MHZ) b = SCAN_MAX_MHZ;
        if (s < 1) s = 1;
        if (b < a || (b - a) / s + 1 > SCAN_MAX_POINTS) {
            tx_line("@{\"t\":\"err\",\"msg\":\"scan range too large (max 200 points, 5180-5917 MHz)\"}\n");
            return;
        }
        if (!s_rf_enabled) {
            tx_line("@{\"t\":\"err\",\"msg\":\"5.8 GHz receiver is off (RF 1 to enable)\"}\n");
            return;
        }
        if (live) {
            s_scan_live = false; // Sweep task sees a consistent setup when it flips back on
            s_ls_start = (uint16_t)a;
            s_ls_step = (uint16_t)s;
            s_ls_count = (uint16_t)((b - a) / s + 1);
            s_ls_idx = 0;
            s_ls_ready = false;
            s_ls_pass_t0 = esp_timer_get_time();
            s_scan_live = true;
            tx_line("@{\"t\":\"ok\",\"cmd\":\"scan\",\"live\":true}\n");
            return;
        }
        s_scan_start = (uint16_t)a;
        s_scan_stop = (uint16_t)b;
        s_scan_step = (uint16_t)s;
        s_scan_pending = true;
    } else if (strncmp(line, "ELRSUID ", 8) == 0 || strncmp(line, "ELRSOSD", 7) == 0) {
        char r[192];
        if (slaprf_elrs_osd_handle_console(line, r, sizeof(r))) {
            tx_line(r);
        }
    } else if (strcmp(line, "REBOOT") == 0) {
        s_live = 0;
        s_scan_live = false;
        s_rf_enabled = false;
        s_ring.crash_streak = 0;
        tx_line("@{\"t\":\"ok\",\"cmd\":\"reboot\"}\n");
        s_reboot_pending = true;
        vTaskDelay(pdMS_TO_TICKS(50));
        esp_restart();
    } else if (strcmp(line, "BOOTLOADER") == 0) {
        s_live = 0;
        s_scan_live = false;
        s_rf_enabled = false;
        s_hub_usb_stream = false;
        s_ring.crash_streak = 0;
        tx_line("@{\"t\":\"ok\",\"cmd\":\"bootloader\"}\n");
        s_reboot_pending = true;
        vTaskDelay(pdMS_TO_TICKS(40));
        REG_SET_FIELD(LP_AON_SYS_CFG_REG, LP_AON_FORCE_DOWNLOAD_BOOT, 1);
        esp_restart();
    } else if (line[0]) {
        tx_line("@{\"t\":\"err\",\"msg\":\"unknown command\"}\n");
    }
}

static void handle_ble_auth(const char *args) {
    while (*args == ' ') args++;
    char tok[33];
    int n = 0;
    while (args[n] && args[n] != ' ' && n < 33) {
        char c = args[n];
        if (c >= 'a' && c <= 'f') c = (char)(c - 'a' + 'A');
        if (!((c >= '0' && c <= '9') || (c >= 'A' && c <= 'F'))) {
            n = -1;
            break;
        }
        if (n < 32) tok[n] = c;
        n++;
    }
    if (n != 32) {
        const char *msg = "@{\"t\":\"err\",\"code\":\"auth_invalid\",\"msg\":\"AUTH needs a 32-character hex host key\"}\n";
        slaprf_ble_write(msg, strlen(msg), 150);
        s_reject_disconnect_at_us = esp_timer_get_time() + 120000LL;
        return;
    }
    tok[32] = '\0';

    if (!s_paired) {
        // Pairing Mode: first host to connect claims this Hub.
        pair_nvs_save(tok);
        memcpy(s_paired_key, tok, sizeof(s_paired_key));
        s_paired = true;
        s_ble_authed = true;
        s_reject_disconnect_at_us = 0;
        s_active = LINK_BLE;
        s_host_attached = true;
        if (s_cfg && s_cfg[CFG_OFF_ROLE] == 1) {
            s_hub_usb_stream = true;
        }
        s_hello_due = true;
        slaprf_ble_set_paired_flag(true);
        slaprf_ble_trigger_reacquire(600000);
        tx_line("@{\"t\":\"ok\",\"cmd\":\"auth\",\"paired\":true,\"claimed\":true}\n");
        return;
    }

    if (strcmp(s_paired_key, tok) == 0) {
        s_ble_authed = true;
        s_reject_disconnect_at_us = 0;
        s_active = LINK_BLE;
        s_host_attached = true;
        if (s_cfg && s_cfg[CFG_OFF_ROLE] == 1) {
            s_hub_usb_stream = true;
        }
        s_hello_due = true;
        slaprf_ble_trigger_reacquire(600000);
        tx_line("@{\"t\":\"ok\",\"cmd\":\"auth\",\"paired\":true,\"claimed\":false}\n");
        return;
    }

    // Wrong host key: notify the caller why and drop the BLE connection shortly after.
    s_ble_authed = false;
    const char *msg =
        "@{\"t\":\"err\",\"code\":\"auth_mismatch\",\"msg\":\"Hub is paired to another device. Hold BOOT for 3 s on the Hub to pair with this device.\"}\n";
    slaprf_ble_write(msg, strlen(msg), 150);
    s_reject_disconnect_at_us = esp_timer_get_time() + 120000LL;
}

/** Run one command line from `from`; replies and streams follow the transport that spoke last. */
static void run_command(char *line, link_t from) {
    while (*line == ' ') line++;
    if (line[0] == '\0') return;
    if (s_cmd_lock == NULL || xSemaphoreTake(s_cmd_lock, portMAX_DELAY) != pdTRUE) {
        return;
    }
    if (from == LINK_BLE) {
        if (strncmp(line, "AUTH ", 5) == 0 || strcmp(line, "AUTH") == 0) {
            s_reply_override = (int)LINK_BLE;
            handle_ble_auth(line + 4);
            s_reply_override = -1;
            xSemaphoreGive(s_cmd_lock);
            return;
        }
        if (!s_ble_authed) {
            if (s_reject_disconnect_at_us == 0) {
                const char *msg =
                    "@{\"t\":\"err\",\"code\":\"unpaired\",\"msg\":\"Hub requires Bluetooth pairing authentication. Hold BOOT for 3 s on the Hub to pair.\"}\n";
                slaprf_ble_write(msg, strlen(msg), 150);
                s_reject_disconnect_at_us = esp_timer_get_time() + 120000LL;
            }
            xSemaphoreGive(s_cmd_lock);
            return;
        }
    }
    // Keep async Hub frames and 1 Hz status streaming on BLE while an authenticated BLE host is
    // connected; USB bench commands (e.g. SLAPRF? from the flasher or STATUS? on USB) still reply
    // over USB via s_reply_override without stealing s_active from BLE.
    if (from == LINK_BLE || !(slaprf_ble_ready() && s_ble_authed)) {
        if (s_active != from) {
            s_live = 0;
            s_scan_live = false;
            s_log = false;
            s_active = from;
        }
    }
    s_reply_override = (int)from;
    handle_command(line);
    s_reply_override = -1;
    xSemaphoreGive(s_cmd_lock);
}

bool slaprf_ble_take_hello_due(void) {
    if (!s_hello_due) {
        return false;
    }
    s_hello_due = false;
    return true;
}

static void console_task(void *arg) {
    (void)arg;
    char line[160];
    size_t len = 0;
    uint8_t rx[64];
    for (;;) {
        const int n = uart_read_bytes(P4_LINK_UART, rx, sizeof(rx), pdMS_TO_TICKS(20));
        if (s_ota.active) {
            if (n > 0) {
                ota_feed(rx, n);
            } else if (esp_timer_get_time() - s_ota.last_us > OTA_IDLE_US) {
                ota_fail("timeout");
            }
            continue;
        }
        if (n <= 0) {
            continue;
        }
        for (int i = 0; i < n; i++) {
            const uint8_t ch = rx[i];
            if (ch == '\r' || ch == 0) {
                continue;
            }
            if (ch == '\n') {
                line[len] = 0;
                if (len > 0) {
                    if (!s_p4_tx_ready) {
                        gpio_set_level((gpio_num_t)P4_LINK_TX_GPIO, 1);
                        uart_set_pin(P4_LINK_UART, P4_LINK_TX_GPIO, P4_LINK_RX_GPIO, UART_PIN_NO_CHANGE, UART_PIN_NO_CHANGE);
                        gpio_set_pull_mode((gpio_num_t)P4_LINK_RX_GPIO, GPIO_PULLUP_ONLY);
                        s_p4_tx_ready = true;
                    }
                    run_command(line, LINK_USB);
                }
                len = 0;
            } else if (ch >= 0x20 && ch <= 0x7E && len < sizeof(line) - 1) {
                line[len++] = (char)ch;
            } else if (ch < 0x20 || ch > 0x7E) {
                len = 0;
            }
        }
    }
}

/** BLE RX bytes (runs in slaprf_ble_link's RX task): reassemble lines across GATT writes. */
static void ble_rx(const uint8_t *data, size_t n) {
    static char line[160];
    static size_t len = 0;
    for (size_t i = 0; i < n; i++) {
        const uint8_t ch = data[i];
        if (ch == '\r') {
            continue;
        }
        if (ch == '\n') {
            line[len] = 0;
            run_command(line, LINK_BLE);
            len = 0;
        } else if (len < sizeof(line) - 1) {
            line[len++] = (char)ch;
        }
    }
}

/** BLE central subscribed / went away. */
static void ble_event(bool connected) {
    if (connected) {
        // Wait for `AUTH <host_key>` before starting Hub frame or status streams.
        s_reject_disconnect_at_us = 0;
        if (s_ble_authed) {
            s_active = LINK_BLE;
            s_host_attached = true;
            if (s_cfg && s_cfg[CFG_OFF_ROLE] == 1) {
                s_hub_usb_stream = true;
            }
        }
    } else {
        s_ble_authed = false;
        s_reject_disconnect_at_us = 0;
        if (s_active == LINK_BLE) {
            stop_streams();
        }
    }
}

/* ---- Public API --------------------------------------------------------------------------- */

static void start_led_timer(void); // Health LED renderer, defined below
static void send_status(void);

/** 100 ms housekeeping + 1 Hz status push while an authenticated host is attached. */
static void status_push_task(void *arg) {
    (void)arg;
    uint8_t status_ticks = 0;
    for (;;) {
        vTaskDelay(pdMS_TO_TICKS(100));
        const int64_t now_us = esp_timer_get_time();

        // Physical BOOT button held for 3 s (or `BLEPAIR CLEAR` command): erase saved host key,
        // drop any active BLE connection, and advertise in Pairing Mode.
        if (s_clear_pair_pending) {
            s_clear_pair_pending = false;
            pair_nvs_clear();
            memset(s_paired_key, 0, sizeof(s_paired_key));
            s_paired = false;
            s_ble_authed = false;
            s_reject_disconnect_at_us = 0;
            if (s_active == LINK_BLE) {
                stop_streams();
            }
            slaprf_ble_set_paired_flag(false);
            if (slaprf_ble_connected()) {
                slaprf_ble_disconnect();
            }
        }

        // Deferred disconnect after sending an `auth_mismatch` / `unpaired` error reply over BLE.
        if (s_reject_disconnect_at_us > 0 && now_us >= s_reject_disconnect_at_us) {
            s_reject_disconnect_at_us = 0;
            if (slaprf_ble_connected() && !s_ble_authed) {
                slaprf_ble_disconnect();
            }
        }

        // Never let an unauthenticated central sit silently connected and block the legitimate owner.
        if (slaprf_ble_connected() && !s_ble_authed && slaprf_ble_connected_us() > 2500000LL) {
            slaprf_ble_disconnect();
        }

        if (++status_ticks >= 10) {
            status_ticks = 0;
            if (s_host_attached && !s_scan_live && (s_active == LINK_USB || s_ble_authed)) {
                send_status();
            }
        }
    }
}

static void disarm_lp_wdt(void) {
    REG_SET_FIELD(LP_AON_SYS_CFG_REG, LP_AON_FORCE_DOWNLOAD_BOOT, 0);
    // Keep LP_WDT (RTC watchdog) disabled: on ESP32-C5/C6, an LP_WDT RTC reset triggers a
    // USB-Serial/JTAG controller erratum that wedges the USB bulk endpoints ("Write timeout")
    // until a physical power-cycle (see Espressif esptool targets/esp32c6.py watchdog_reset).
    REG_WRITE(LP_WDT_WPROTECT_REG, 0x50D83AA1U);
    REG_WRITE(LP_WDT_CONFIG0_REG, 0U);
    REG_WRITE(LP_WDT_WPROTECT_REG, 0U);
}

void slaprf_diag_start(const volatile void *cfg, size_t len, uint8_t sweep_hz) {
    disarm_lp_wdt();
    s_cfg = (const volatile uint8_t *)cfg;
    s_cfg_len = len;
    s_sweep_hz = sweep_hz ? sweep_hz : 50;
    s_tx_lock = xSemaphoreCreateMutex();
    memset(s_peak, -127, sizeof(s_peak));
    for (int i = 0; i < 8; i++) s_floor_q4[i] = FLOOR_UNSET;
    if (esp_flash_get_physical_size(NULL, &s_flash_bytes) != ESP_OK) {
        esp_flash_get_size(NULL, &s_flash_bytes);
    }
    c5_mini_kit_board_init();

    start_led_timer();
    s_cmd_lock = xSemaphoreCreateMutex();
    const uart_config_t uart_cfg = {
        .baud_rate = P4_LINK_BAUD,
        .data_bits = UART_DATA_8_BITS,
        .parity = UART_PARITY_DISABLE,
        .stop_bits = UART_STOP_BITS_1,
        .flow_ctrl = UART_HW_FLOWCTRL_DISABLE,
        .source_clk = UART_SCLK_DEFAULT,
    };
    gpio_reset_pin((gpio_num_t)P4_LINK_TX_GPIO);
    gpio_set_direction((gpio_num_t)P4_LINK_TX_GPIO, GPIO_MODE_INPUT);
    gpio_set_pull_mode((gpio_num_t)P4_LINK_TX_GPIO, GPIO_PULLUP_ONLY);
    if (uart_driver_install(P4_LINK_UART, 8192, 4096, 0, NULL, 0) == ESP_OK) {
        uart_param_config(P4_LINK_UART, &uart_cfg);
        uart_set_pin(P4_LINK_UART, UART_PIN_NO_CHANGE, P4_LINK_RX_GPIO, UART_PIN_NO_CHANGE, UART_PIN_NO_CHANGE);
        gpio_set_pull_mode((gpio_num_t)P4_LINK_RX_GPIO, GPIO_PULLUP_ONLY);
        s_usb_ok = true;
        xTaskCreate(console_task, "slaprf_diag", 6144, NULL, 2, NULL);
    }
    xTaskCreate(status_push_task, "slaprf_status", 4096, NULL, 2, NULL);
}

void slaprf_ble_console_start_link(void) {
    pair_nvs_load();
    char label[25] = {0};
    for (int i = 0; i < 24 && s_cfg[CFG_OFF_LABEL + i]; i++) {
        label[i] = (char)s_cfg[CFG_OFF_LABEL + i];
    }
    const uint8_t ver[3] = {s_cfg[CFG_OFF_VERSION], s_cfg[CFG_OFF_VERSION + 1], s_cfg[CFG_OFF_VERSION + 2]};
    slaprf_ble_link_start(label, own_fingerprint(), s_cfg[CFG_OFF_ROLE], ver, s_paired, ble_rx, ble_event);
}

void slaprf_start_config_query_service(const volatile void *cfg, size_t len) {
    slaprf_diag_start(cfg, len, 50);
}

void slaprf_diag_set_sweep_budget(uint32_t budget_us) {
    s_sweep_budget_us = budget_us;
}

void slaprf_diag_set_slot(uint8_t slot) {
    s_slot = slot;
}

void slaprf_diag_note_spoke(uint8_t slot, uint32_t fp, const char *label) {
    if (slot < 2 || slot > 7) return;
    diag_spoke_peer_t *p = &s_peer_spokes[slot - 2];
    if (p->fp != 0 && p->fp != fp && (p->fp & 0xFFFFFF00UL) != 0x53504B00UL) {
        p->frames = 0;
        p->has_dbm = false;
    }
    p->fp = fp;
    memset(p->label, 0, sizeof(p->label));
    if (label) {
        for (int i = 0; i < 24 && label[i]; i++) {
            char c = label[i];
            p->label[i] = (c == '"' || c == '\\' || c < 0x20) ? '?' : c;
        }
    }
    if (p->last_rx_us == 0) {
        p->last_rx_us = esp_timer_get_time();
    }
}

void slaprf_diag_note_spoke_rx(uint8_t slot) {
    if (slot < 2 || slot > 7) return;
    diag_spoke_peer_t *p = &s_peer_spokes[slot - 2];
    p->last_rx_us = esp_timer_get_time();
    p->frames++;
}

static inline int8_t halfdb_code_to_dbm_i8(uint8_t code) {
    if (code == 0U) return -127;
    int v = -128 + ((int)code + 1) / 2;
    if (v < -127) v = -127;
    if (v > 0) v = 0;
    return (int8_t)v;
}

void slaprf_diag_note_spoke_frame(const uint8_t *frame, uint32_t len) {
    if (frame == NULL || len < 4) return;
    const uint8_t slot = frame[2];
    if (slot < 2 || slot > 7) return;
    diag_spoke_peer_t *p = &s_peer_spokes[slot - 2];
    p->last_rx_us = esp_timer_get_time();
    p->frames++;
    if (p->label[0] == '\0') {
        snprintf(p->label, sizeof(p->label), "T%u", (unsigned)(slot - 1));
    }
    if (frame[1] == 0x60) { // FRAME_MAGIC_WINDOW (0.5 dB)
        const uint8_t sample_count = frame[3];
        if (sample_count >= 1 && len >= 7U + (uint32_t)sample_count * 9U + 1U) {
            p->batt_mv = (uint16_t)frame[4] | ((uint16_t)frame[5] << 8);
            p->floor_dbm = (int8_t)frame[6];
            const uint32_t newest_off = 7U + (uint32_t)(sample_count - 1U) * 9U;
            p->last_seq = frame[newest_off];
            for (int ch = 0; ch < 8; ch++) {
                int8_t best = halfdb_code_to_dbm_i8(frame[newest_off + 1U + (uint32_t)ch]);
                for (uint8_t s = 0; s < sample_count; s++) {
                    const int8_t v = halfdb_code_to_dbm_i8(frame[7U + (uint32_t)s * 9U + 1U + (uint32_t)ch]);
                    if (v > best) best = v;
                }
                p->dbm[ch] = best;
            }
            p->has_dbm = true;
        }
    } else if (frame[1] == 0x61 && len >= 16U) { // FRAME_MAGIC_SINGLE (0.5 dB)
        p->last_seq = frame[3];
        p->batt_mv = (uint16_t)frame[4] | ((uint16_t)frame[5] << 8);
        p->floor_dbm = (int8_t)frame[6];
        for (int ch = 0; ch < 8; ch++) {
            p->dbm[ch] = halfdb_code_to_dbm_i8(frame[7 + ch]);
        }
        p->has_dbm = true;
    }
}

/* ---- Health LED ------------------------------------------------------------------------------
 * Rendered by a 10 ms esp_timer, independent of the radio loop, so blink timing never depends on
 * when sweeps or the service loop happen to run. The loop only publishes state (s_led_rf_ok etc.).
 *   Hub:                    single blip every 2 s
 *   Spoke, joined:          double blip every 2 s
 *   Spoke searching:        slow 1 Hz blink
 *   Debug LIVE / SCAN LIVE: 5 Hz
 *   5.8 GHz boot check bad: 10 Hz
 */
static volatile bool s_led_rf_ok = true;
static esp_timer_handle_t s_led_timer;

static void led_timer_cb(void *arg) {
    (void)arg;
    const uint8_t role = s_cfg ? s_cfg[CFG_OFF_ROLE] : 1;
    const int64_t now_us = esp_timer_get_time();
    const int64_t now_ms = now_us / 1000;

    // Poll BOOT button (GPIO28, active-low) after the first second of uptime:
    // holding for 3.0 s clears the saved pairing token and enters Pairing Mode.
    bool boot_holding = false;
    if (now_ms >= 1000 && c5_mini_kit_board_boot_pressed()) {
        if (s_boot_hold_ticks < 60000) {
            s_boot_hold_ticks++;
        }
        if (s_boot_hold_ticks >= 30 && s_boot_hold_ticks < BOOT_HOLD_TICKS) {
            boot_holding = true;
        } else if (s_boot_hold_ticks == BOOT_HOLD_TICKS) {
            s_clear_pair_pending = true;
            s_pair_cleared_flash_until_us = now_us + 800000LL;
        }
    } else {
        s_boot_hold_ticks = 0;
    }

    c5_mini_kit_led_color_t color = C5_MINI_KIT_LED_OFF;
    if (now_us < s_pair_cleared_flash_until_us) {
        if (((now_ms / 60) & 1LL) == 0) {
            color = C5_MINI_KIT_LED_BLE_PAIRING;
        }
    } else if (boot_holding) {
        color = C5_MINI_KIT_LED_BLE_PAIRING;
    } else if (s_identify_local || now_us < s_identify_until_us) {
        if (((now_ms / 100) & 1LL) == 0) {
            color = C5_MINI_KIT_LED_IDENTIFY;
        }
    } else if (!s_led_rf_ok) {
        if (((now_ms / 100) & 1LL) == 0) {
            color = C5_MINI_KIT_LED_ERROR;
        }
    } else if (s_live || s_scan_live) {
        if (((now_ms / 250) & 1LL) == 0) {
            color = C5_MINI_KIT_LED_DIAG;
        }
    } else if (role != 1 && (s_slot < 2 || slaprf_ms_since_hub_beacon() > 2500)) {
        if (((now_ms / 500) & 1LL) == 0) {
            color = C5_MINI_KIT_LED_WAITING;
        }
    } else if (role == 1 && !((slaprf_ble_ready() && s_ble_authed) || (s_active == LINK_USB && s_host_attached))) {
        if (!s_paired) {
            // Unclaimed BLE Hub: 2 Hz blue blink (250 ms ON / 250 ms OFF)
            if (((now_ms / 250) & 1LL) == 0) {
                color = C5_MINI_KIT_LED_BLE_PAIRING;
            }
        } else {
            // Claimed BLE Hub waiting to reconnect: 1 Hz amber blink (500 ms ON / 500 ms OFF)
            if (((now_ms / 500) & 1LL) == 0) {
                color = C5_MINI_KIT_LED_WAITING;
            }
        }
    } else {
        // Connected & authenticated Hub: steady green (Spoke: steady cyan)
        color = (role == 1) ? C5_MINI_KIT_LED_HUB : C5_MINI_KIT_LED_SPOKE;
    }
    c5_mini_kit_board_led_set(color);
}

static void start_led_timer(void) {
    if (s_led_timer != NULL) return;
    const esp_timer_create_args_t args = {
        .callback = led_timer_cb,
        .dispatch_method = ESP_TIMER_TASK,
        .name = "slaprf_led",
    };
    if (esp_timer_create(&args, &s_led_timer) == ESP_OK) {
        esp_timer_start_periodic(s_led_timer, 10000);
    }
}

/** Loop-side housekeeping: auto-stop orphaned USB streams and publish RF health for the LED. */
static void update_health_led(void) {
    // Streams (LIVE / SCAN LIVE / LOG) run until the host stops them or USB writes keep failing
    // (tab closed: see tx_bytes_nowait / tx_raw). No command-silence timeout: the browser no longer
    // polls, so a timeout would cut off a LIVE stream the Debug page is still showing.

    bool rf_ok = false;
    int gain = 0, gain_max = 0;
    float floor_db = 0;
    slaprf_rf58_info(&rf_ok, &gain, &gain_max, &floor_db);
    s_led_rf_ok = rf_ok;
}

void slaprf_diag_sweep(const int8_t *dbm, uint32_t took_us) {
    s_sweeps++;
    s_sweep_us_last = took_us;
    if (took_us > s_sweep_us_max) s_sweep_us_max = took_us;
    memcpy(s_last_dbm, dbm, sizeof(s_last_dbm));
    s_has_dbm = true;
    update_health_led();
    for (int i = 0; i < 8; i++) {
        if (dbm[i] <= -127) continue; // Receiver off or slot used by a live scan: no reading
        const int16_t v = (int16_t)(dbm[i] * 16);
        if (dbm[i] > s_peak[i]) s_peak[i] = dbm[i];
        // Floor = typical noise level: a slow average of readings that look like noise. Readings
        // well above it (a VTX, a Wi-Fi burst) are left out, so a parked VTX can't lift it.
        if (s_floor_q4[i] == FLOOR_UNSET) {
            s_floor_q4[i] = v; // First reading on this channel (boot, or channel table changed)
        } else if (v < s_floor_q4[i] + HIT_MARGIN_DB * 16 / 2) {
            s_floor_q4[i] += (v - s_floor_q4[i]) / 32;
        } else {
            s_floor_q4[i] += (v - s_floor_q4[i]) / 2048; // Very slow: follows a lasting rise in noise
        }
        if (v > s_floor_q4[i] + HIT_MARGIN_DB * 16 && s_hits[i] < 255) s_hits[i]++;
    }
    // LIVE 1: about 10 lines a second with the peak since the last line; LIVE 2: every sweep.
    const uint32_t every = s_live == 2 ? 1 : s_sweep_hz >= 10 ? s_sweep_hz / 10 : 1;
    if (!s_live || s_sweeps % every != 0) {
        return;
    }
    static char out[300];
    int8_t fl[8];
    for (int i = 0; i < 8; i++) fl[i] = s_floor_q4[i] == FLOOR_UNSET ? -127 : (int8_t)(s_floor_q4[i] / 16);
    snprintf(out, sizeof(out),
             "@{\"t\":\"live\",\"n\":%lu,\"us\":%lu,\"dbm\":[%d,%d,%d,%d,%d,%d,%d,%d],\"pk\":[%d,%d,%d,%d,%d,%d,%d,%d],"
             "\"hits\":[%u,%u,%u,%u,%u,%u,%u,%u],\"floor\":[%d,%d,%d,%d,%d,%d,%d,%d]}\n",
             (unsigned long)s_sweeps, (unsigned long)took_us, dbm[0], dbm[1], dbm[2], dbm[3], dbm[4], dbm[5], dbm[6],
             dbm[7], s_peak[0], s_peak[1], s_peak[2], s_peak[3], s_peak[4], s_peak[5], s_peak[6], s_peak[7],
             s_hits[0], s_hits[1], s_hits[2], s_hits[3], s_hits[4], s_hits[5], s_hits[6], s_hits[7], fl[0], fl[1],
             fl[2], fl[3], fl[4], fl[5], fl[6], fl[7]);
    for (int i = 0; i < 8; i++) {
        s_peak[i] = -127;
        s_hits[i] = 0;
    }
    tx_line_nowait(out); // Runs in the sweep task: never block timing on a slow USB host
}

void slaprf_diag_service(void) {
    if (s_reboot_pending) {
        vTaskDelay(pdMS_TO_TICKS(40));
        esp_restart();
    }
    // Streams (LIVE / SCAN LIVE / LOG) run until the host stops them or USB writes keep failing
    // (tab closed: see tx_bytes_nowait / tx_raw). No command-silence timeout: the browser no longer
    // polls, so a timeout would cut off a LIVE stream the Debug page is still showing.

    // Health LED (Hub single blip, Spoke double blip, Spoke searching 1 Hz, ...). Also refreshed on
    // every sweep; the collector Hub doesn't sweep, so this keeps its heartbeat going.
    update_health_led();
    if (s_ls_ready) {
        // A live-scan pass finished in the last sweep slot; send it from here (outside the slot).
        static char live_out[96 + SCAN_MAX_POINTS * 5];
        const uint16_t count = s_ls_count;
        int n = snprintf(live_out, sizeof(live_out),
                         "@{\"t\":\"scan\",\"live\":true,\"passMs\":%lu,\"start\":%u,\"step\":%u,\"dbm\":[",
                         (unsigned long)s_ls_pass_ms, s_ls_start, s_ls_step);
        for (int i = 0; i < count; i++) {
            n += snprintf(live_out + n, sizeof(live_out) - n, "%s%d", i ? "," : "", s_ls_out[i]);
        }
        snprintf(live_out + n, sizeof(live_out) - n, "]}\n");
        s_ls_ready = false;
        tx_line(live_out);
    }
    if (!s_scan_pending) {
        return;
    }
    s_scan_pending = false;
    static int8_t points[SCAN_MAX_POINTS];
    int count = 0;
    slaprf_rf58_enter();
    for (unsigned f = s_scan_start; f <= s_scan_stop && count < SCAN_MAX_POINTS; f += s_scan_step) {
        int8_t best = -127;
        for (int k = 0; k < 4; k++) {
            int8_t v = esp_sdr_measure_5g_channel_dbm((uint16_t)f);
            if (v > best) best = v;
        }
        points[count++] = best;
    }
    slaprf_rf58_leave();

    static char out[48 + SCAN_MAX_POINTS * 5];
    int n = snprintf(out, sizeof(out), "@{\"t\":\"scan\",\"start\":%u,\"step\":%u,\"dbm\":[", s_scan_start, s_scan_step);
    for (int i = 0; i < count; i++) {
        n += snprintf(out + n, sizeof(out) - n, "%s%d", i ? "," : "", points[i]);
    }
    snprintf(out + n, sizeof(out) - n, "]}\n");
    tx_line(out);
}

bool slaprf_diag_scan_live_step(uint32_t budget_us) {
    if (!s_scan_live || !s_rf_enabled || s_ls_count == 0) {
        return false;
    }
    const int64_t t0 = esp_timer_get_time();
    const int64_t margin = 300; // Leave room for leave() and slot overhead
    slaprf_rf58_enter();
    while (esp_timer_get_time() - t0 + (int64_t)s_ls_point_us + margin < (int64_t)budget_us) {
        const int64_t tp = esp_timer_get_time();
        s_ls_points[s_ls_idx] = esp_sdr_measure_5g_channel_dbm((uint16_t)(s_ls_start + s_ls_idx * s_ls_step));
        const uint32_t took = (uint32_t)(esp_timer_get_time() - tp);
        s_ls_point_us = (s_ls_point_us * 7 + took) / 8; // Track the real per-point cost
        if (++s_ls_idx >= s_ls_count) {
            const int64_t now = esp_timer_get_time();
            memcpy(s_ls_out, s_ls_points, s_ls_count);
            s_ls_pass_ms = (uint32_t)((now - s_ls_pass_t0) / 1000);
            s_ls_pass_t0 = now;
            s_ls_idx = 0;
            s_ls_ready = true;
            break; // Send this pass before starting the next
        }
    }
    slaprf_rf58_leave();
    return true;
}