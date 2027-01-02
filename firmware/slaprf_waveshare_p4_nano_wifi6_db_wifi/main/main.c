/**
 * SlapRF Wi-Fi Hub firmware for the Seeed XIAO ESP32-C5 (Phase 0 RF / sensing spike).
 *
 * Same Hub as firmware/slaprf_xiao_c5_usb (100 Hz 8-channel 5.8 GHz sweeps, ESP-NOW Spokes,
 * USB console), plus a 2.4 GHz SoftAP that streams every Hub/Spoke frame to the bench over UDP
 * :5480 (see wifi_net.h). The Hub sweeps at the full 100 Hz: protocol v4 packs all 6 Spoke slots
 * into Gap 0, so Gap 1 is free for Hub-only 2.4 GHz traffic:
 *
 *   |<------------------------------- 20.0 ms superframe ------------------------------->|
 *   0.0        ~6.3  7.0                 ~9.7 10.0       ~16.3 17.0          19.0   19.5  20.0
 *   [all timers 5.8G][Beacon][S1..S6 x 400us][all timers 5.8G][UDP + IDENTIFY][JOIN]
 *
 * Wire structs and the Spoke role below implement protocol v4. This variant is self-contained:
 * flash it with Role = Hub (Wi-Fi Hub) or Role = Spoke (matching v4 Spoke). It never shares code
 * with the USB or Bluetooth images.
 */

#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "esp_log.h"
#include "esp_ota_ops.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "slaprf_elrs_osd.h"
#include "slaprf_radio.h"
#include "wifi_net.h"

/* ---- Tuning (protocol v4) ----------------------------------------------------------------- */
#define SWEEP_HZ                 100
#define WINDOW_SAMPLES           6    // 6 sweeps sent every 2: each sample rides in 3 ESP-NOW frames (Go accepts up to 6)
#define TX_EVERY_SWEEPS          2
#define LINK_LONG_RANGE          1    // Spoke role: also receive Espressif LR frames
#define LINK_TX_RATE             "6m"
#define TX_POWER_QDBM            80   // +20 dBm
#define TDMA_SLOT_US             400
#define SWEEP_BUDGET_US          7000 // Sweep budget when wireless Spokes are active (7.3..9.7 ms TDMA slots)
#define SWEEP_BUDGET_DED_S0_US   8000 // Solo Wi-Fi Hub (0 Spokes), Sweep 0: 8.6 ms RF + 1.4 ms beacon/JOIN/Wi-Fi RX
#define SWEEP_BUDGET_DED_S1_US   8000 // Solo SoftAP Hub (0 Spokes), Sweep 1: 8.0 ms RF + 2.0 ms Wi-Fi UDP TX
#define SWEEP_BUDGET_STA_S1_US   7200 // Solo STA Hub (0 Spokes), Sweep 1: 7.2 ms RF + 2.8 ms CSMA/CA Wi-Fi TX window
#define IDENTIFY_GAP1_OFFSET_US  1600 // After the UDP burst at Gap 1 + 0.05 ms
#define JOIN_REFRESH_OFFSET_US   2000 // Spoke periodic JOIN: Gap 1 + 2.0 ms + 80 us per slot (19.0..19.4 ms)
#define JOIN_REFRESH_STEP_US     80
#define WIFI_TX_WINDOW_US        1900 // With Spokes: net task stops before 18.9 ms so 19.0 ms Spoke JOINs stay clear
#define WIFI_TX_WINDOW_DED_US    1600 // With 0 Spokes (SoftAP): net task uses 18.0..19.6 ms (400 us guard)
#define WIFI_TX_WINDOW_STA_US    2400 // With 0 Spokes (STA): net task uses 17.2..19.6 ms (2.4 ms for crowded AP CSMA/CA)
#define SUPERFRAME_TASK_PRIO     22   // Below the Wi-Fi driver (23), above lwIP (18) and wifi_net (10)
#define BEACON_WAIT_US           3000
#define BEACON_GRACE_US          250

#define MAX_SPOKES               6
#define SWEEP_INTERVAL_US        (1000000UL / SWEEP_HZ)
#define SUPERFRAME_US            (TX_EVERY_SWEEPS * SWEEP_INTERVAL_US)
#define SLOT_GUARD_US            300
#define GAP_US                   (SWEEP_INTERVAL_US - SWEEP_BUDGET_US)
#define SLOTS_PER_GAP            ((GAP_US - SLOT_GUARD_US) / TDMA_SLOT_US)

_Static_assert(SLOTS_PER_GAP >= MAX_SPOKES, "v4 needs every Spoke slot in Gap 0 so Gap 1 stays free for Wi-Fi");
_Static_assert(WINDOW_SAMPLES >= TX_EVERY_SWEEPS, "window must cover every sweep since the last send");

/* ---- Shared protocol ---------------------------------------------------------------------- */
#define MAX_PILOT_SLOTS          8
#define FRAME_MAGIC_0            0xC5
#define FRAME_MAGIC_HELLO        0x5A
#define FRAME_MAGIC_JOIN         0x5B
#define FRAME_MAGIC_ASSIGN       0x5C
#define FRAME_MAGIC_IDENTIFY     0x5F
#define FRAME_MAGIC_WINDOW       0x60
#define FRAME_MAGIC_SINGLE       0x61
#define WIRE_PROTO_VER           4U
#define ROLE_HUB_TIMER           1
#define ROLE_SPOKE_TIMER         2
#define HUB_SLOT                 1

static const char *TAG = "slaprf_wifi";

#pragma pack(push, 1)
/** 160-byte SLAPRF02 config block — layout mirrored in internal/firmware/image.go. */
typedef struct {
    char     magic[8];
    uint8_t  version[3];
    uint8_t  role;
    uint8_t  reserved0;
    uint8_t  wifi_mode;                       // Wi-Fi Hub: SoftAP (wifi_ssid overrides the default name)
    uint32_t fingerprint;
    uint16_t slot_freqs_mhz[MAX_PILOT_SLOTS];
    char     wifi_ssid[33];
    char     wifi_pass[40];                   // >= 8 chars: WPA2, else open
    char     timer_label[24];
    uint8_t  antenna_mode;
    uint8_t  hub_group;
    uint8_t  reserved[26];
    uint8_t  crc8;
} slaprf_flash_config_t;
_Static_assert(sizeof(slaprf_flash_config_t) == 160, "SLAPRF02 config block must be 160 bytes");

typedef struct {
    uint8_t seq_num;
    uint8_t rssi_half_dbm[MAX_PILOT_SLOTS];
} raw_rssi_sample_t;

typedef struct {
    uint8_t           magic0, magic1, slot, sample_count;
    uint16_t          battery_mv;
    int8_t            noise_floor_dbm;
    raw_rssi_sample_t samples[WINDOW_SAMPLES];
    uint8_t           crc8_room;
} timer_window_frame_t;

typedef struct {
    uint8_t  magic0, magic1;
    uint32_t fingerprint;
    uint8_t  role;
    uint8_t  proto_ver;
    uint8_t  hub_group;
    uint8_t  sweep_hz;
    char     timer_label[24];
    uint8_t  fw_version[3];
    uint8_t  crc8;
} spoke_join_frame_t;

typedef struct {
    uint8_t  magic0, magic1;
    uint32_t fingerprint;
    uint8_t  hub_group;
    uint8_t  slot;
    uint8_t  crc8;
} hub_assign_frame_t;

typedef struct {
    uint8_t  magic0, magic1;
    uint32_t fingerprint;
    uint8_t  hub_group;
    uint8_t  on;
    uint8_t  crc8;
} hub_identify_frame_t;

typedef struct {
    uint8_t  magic0, magic1, slot, role;
    uint32_t fingerprint;
    uint8_t  reserved0;
    uint8_t  sweep_hz;
    char     timer_label[24];
    uint8_t  reserved;
    uint8_t  crc8;
} hub_hello_frame_t;
#pragma pack(pop)

_Static_assert(sizeof(timer_window_frame_t) == 7 + WINDOW_SAMPLES * 9 + 1, "window frame = 7 B header + 9 B per sample + crc");
_Static_assert(sizeof(spoke_join_frame_t) == 38, "v4 spoke_join_frame_t must be 38 bytes");
_Static_assert(sizeof(hub_assign_frame_t) == 9, "hub_assign_frame_t must be 9 bytes");
_Static_assert(sizeof(hub_identify_frame_t) == 9, "hub_identify_frame_t must be 9 bytes");
_Static_assert(sizeof(hub_hello_frame_t) == 36, "hub_hello_frame_t must be 36 bytes");

// Patched by internal/firmware/image.go or esp_flasher.ts at flash time. Same default version as
// the USB image so unpatched bench builds of Hub and Spokes match.
__attribute__((used, section(".rodata.slaprf_cfg")))
static const volatile slaprf_flash_config_t g_flash_cfg = {
    .magic          = {'S', 'L', 'A', 'P', 'R', 'F', '0', '2'},
    .version        = {0, 1, 9},
    .role           = ROLE_HUB_TIMER,
    .wifi_mode      = 0,
    .fingerprint    = 1,
    .slot_freqs_mhz = {5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917},
};

static uint8_t compute_crc8(const uint8_t *data, uint32_t len) {
    uint8_t crc = 0;
    for (uint32_t i = 0; i < len; i++) crc ^= data[i];
    return crc;
}

/* ---- Sweeps (identical to the USB image) --------------------------------------------------- */
static raw_rssi_sample_t s_ring[WINDOW_SAMPLES];
static uint8_t s_filled;
static uint8_t s_seq;

static inline int8_t half_code_to_dbm_i8(uint8_t code) {
    if (code == 0U) return -127;
    int v = -128 + ((int)code + 1) / 2;
    if (v < -127) v = -127;
    if (v > 0) v = 0;
    return (int8_t)v;
}

static void sweep_once_budget(uint32_t target_budget_us) {
    if (s_filled < WINDOW_SAMPLES) {
        s_filled++;
    } else {
        memmove(&s_ring[0], &s_ring[1], sizeof(raw_rssi_sample_t) * (WINDOW_SAMPLES - 1));
    }
    raw_rssi_sample_t *cur = &s_ring[s_filled - 1];
    cur->seq_num = s_seq++;

    const int64_t t0 = slaprf_now_us();
    const uint32_t budget_us =
        (g_flash_cfg.role == ROLE_HUB_TIMER && slaprf_ap_station_count() == 0)
            ? 2800U // Fast 1-pass sweep (~2.3 ms) while unassociated so AP discovery/Auth/Assoc succeeds immediately
            : target_budget_us;
    const bool scanning = slaprf_diag_scan_live_step(budget_us);
    const bool rf_on = !scanning && slaprf_diag_rf_enabled();
    uint16_t ch_mhz[MAX_PILOT_SLOTS];
    for (int i = 0; i < MAX_PILOT_SLOTS; i++) {
        ch_mhz[i] = rf_on ? slaprf_diag_channel_mhz(i, g_flash_cfg.slot_freqs_mhz[i]) : 0;
    }
    slaprf_rf58_sweep_channels_half_dbm(ch_mhz, cur->rssi_half_dbm, t0, budget_us);
    int8_t diag_dbm[MAX_PILOT_SLOTS];
    for (int i = 0; i < MAX_PILOT_SLOTS; i++) diag_dbm[i] = half_code_to_dbm_i8(cur->rssi_half_dbm[i]);
    const int64_t took = slaprf_now_us() - t0;
    if (took > (int64_t)budget_us) {
        ESP_LOGW(TAG, "sweep took %lld us (budget %lu us)", (long long)took, (unsigned long)budget_us);
    }
    slaprf_diag_set_sweep_budget(target_budget_us);
    slaprf_diag_sweep(diag_dbm, (uint32_t)took);
}

static void sweep_once(void) {
    sweep_once_budget(SWEEP_BUDGET_US);
}

static uint32_t pack_window(uint8_t *pkt, uint8_t slot) {
    timer_window_frame_t *w = (timer_window_frame_t *)pkt;
    w->magic0 = FRAME_MAGIC_0;
    w->magic1 = FRAME_MAGIC_WINDOW;
    w->slot = slot;
    w->sample_count = s_filled;
    w->battery_mv = xiao_c5_read_battery_mv();
    w->noise_floor_dbm = -91;
    memcpy(w->samples, s_ring, sizeof(raw_rssi_sample_t) * s_filled);
    uint32_t len = 7 + (uint32_t)s_filled * sizeof(raw_rssi_sample_t);
    pkt[len] = compute_crc8(pkt, len);
    return len + 1;
}

/* ---- Hub (USB image logic + v4 version check) ----------------------------------------------- */
static uint32_t s_slot_fp[MAX_SPOKES];
static int64_t s_slot_heard_us[MAX_SPOKES];
static hub_hello_frame_t s_hello[1 + MAX_SPOKES];

#define HELLO_REPEAT_US 2000000
#define SLOT_STALE_US   10000000

static bool hub_slot_stale(int idx, int64_t now) {
    return s_slot_heard_us[idx] == 0 || now - s_slot_heard_us[idx] > SLOT_STALE_US;
}

static bool hub_has_active_spokes(int64_t now) {
    for (int i = 0; i < MAX_SPOKES; i++) {
        if (s_slot_fp[i] != 0 && !hub_slot_stale(i, now)) {
            return true;
        }
    }
    return false;
}

static void hub_send_hello(uint8_t slot, uint8_t role, uint32_t fp, uint8_t sweep_hz, const char *label) {
    hub_hello_frame_t h;
    memset(&h, 0, sizeof(h));
    h.magic0 = FRAME_MAGIC_0;
    h.magic1 = FRAME_MAGIC_HELLO;
    h.slot = slot;
    h.role = role;
    h.fingerprint = fp;
    h.sweep_hz = sweep_hz;
    memcpy(h.timer_label, label, sizeof(h.timer_label));
    h.crc8 = compute_crc8((const uint8_t *)&h, sizeof(h) - 1);
    slaprf_forward_to_laptop(&h, sizeof(h));
    if (slot >= 1 && slot <= 1 + MAX_SPOKES) s_hello[slot - 1] = h;
}

static void hub_repeat_hellos(void) {
    const int64_t now = slaprf_now_us();
    for (int i = 0; i < 1 + MAX_SPOKES; i++) {
        if (i > 0 && hub_slot_stale(i - 1, now)) continue;
        if (s_hello[i].magic0 == FRAME_MAGIC_0) slaprf_forward_to_laptop(&s_hello[i], sizeof(s_hello[i]));
    }
}

static uint8_t configured_hub_group(void) {
    const uint8_t g = g_flash_cfg.hub_group;
    if (g >= 1U && g <= 3U) return g;
    if ((g_flash_cfg.timer_label[0] == 'H' || g_flash_cfg.timer_label[0] == 'h') &&
        g_flash_cfg.timer_label[1] >= '1' && g_flash_cfg.timer_label[1] <= '3' && g_flash_cfg.timer_label[2] == 0) {
        return (uint8_t)(g_flash_cfg.timer_label[1] - '0');
    }
    return 1U;
}

static void hub_handle_join(const spoke_join_frame_t *j) {
    if (j->proto_ver != WIRE_PROTO_VER) {
        ESP_LOGW(TAG, "Spoke %08lX (%s) has firmware proto %u (expected %u); flash all timers with the same build",
                 (unsigned long)j->fingerprint, j->timer_label, (unsigned)j->proto_ver, (unsigned)WIRE_PROTO_VER);
        return;
    }
    if (j->fw_version[0] != g_flash_cfg.version[0] || j->fw_version[1] != g_flash_cfg.version[1] ||
        j->fw_version[2] != g_flash_cfg.version[2]) {
        ESP_LOGW(TAG, "Spoke %08lX (%s) runs v%u.%u.%u, Hub runs v%u.%u.%u; flash all timers with the same build",
                 (unsigned long)j->fingerprint, j->timer_label, j->fw_version[0], j->fw_version[1], j->fw_version[2],
                 g_flash_cfg.version[0], g_flash_cfg.version[1], g_flash_cfg.version[2]);
        return;
    }
    const uint8_t my_grp = configured_hub_group();
    if (j->hub_group != my_grp) return;
    const int64_t now = slaprf_now_us();
    int idx = -1;
    for (int i = 0; i < MAX_SPOKES; i++) {
        if (s_slot_fp[i] == j->fingerprint) { idx = i; break; }
    }
    for (int i = 0; idx < 0 && i < MAX_SPOKES; i++) {
        if (s_slot_fp[i] == 0 || (s_slot_fp[i] & 0xFFFFFF00UL) == 0x53504B00UL) { idx = i; break; }
    }
    for (int i = 0; idx < 0 && i < MAX_SPOKES; i++) {
        if (hub_slot_stale(i, now)) { idx = i; break; }
    }
    if (idx < 0) return;
    s_slot_fp[idx] = j->fingerprint;
    s_slot_heard_us[idx] = now;
    const uint8_t slot = (uint8_t)(idx + 2);
    hub_assign_frame_t a = { FRAME_MAGIC_0, FRAME_MAGIC_ASSIGN, j->fingerprint, my_grp, slot, 0 };
    a.crc8 = compute_crc8((const uint8_t *)&a, sizeof(a) - 1);
    espnow_send(&a, sizeof(a));
    slaprf_diag_note_spoke(slot, j->fingerprint, j->timer_label);
    hub_send_hello(slot, j->role, j->fingerprint, j->sweep_hz, j->timer_label);
}

static void hub_handle_rx_frame(const uint8_t *buf, int n) {
    if (n < 3 || buf[0] != FRAME_MAGIC_0 || compute_crc8(buf, (uint32_t)n - 1) != buf[n - 1]) return;
    if (buf[1] == FRAME_MAGIC_JOIN && n == (int)sizeof(spoke_join_frame_t)) {
        hub_handle_join((const spoke_join_frame_t *)buf);
    } else if (buf[1] == FRAME_MAGIC_WINDOW || buf[1] == FRAME_MAGIC_SINGLE) {
        const uint8_t raw_slot = buf[2];
        const uint8_t frame_grp = (uint8_t)(raw_slot >> 4);
        const uint8_t slot = (uint8_t)(raw_slot & 0x0FU);
        if (frame_grp != configured_hub_group() || slot < 2 || slot >= 2 + MAX_SPOKES) return;
        s_slot_heard_us[slot - 2] = slaprf_now_us();
        if (s_hello[slot - 1].magic0 != FRAME_MAGIC_0) {
            char fallback_label[24] = {0};
            fallback_label[0] = 'T';
            fallback_label[1] = (char)('0' + (slot - 1));
            const uint32_t fp = s_slot_fp[slot - 2] ? s_slot_fp[slot - 2] : (0x53504B00UL | slot);
            slaprf_diag_note_spoke(slot, fp, fallback_label);
            hub_send_hello(slot, ROLE_SPOKE_TIMER, fp, SWEEP_HZ, fallback_label);
        }
        uint8_t clean_buf[250];
        memcpy(clean_buf, buf, (size_t)n);
        clean_buf[2] = slot;
        clean_buf[n - 1] = compute_crc8(clean_buf, (uint32_t)n - 1);
        slaprf_diag_note_spoke_frame(clean_buf, (uint32_t)n);
        slaprf_forward_to_laptop(clean_buf, (uint32_t)n);
    }
}

static void hub_drain_rx(void) {
    uint8_t buf[250];
    for (int n = espnow_poll(buf, sizeof(buf)); n > 0; n = espnow_poll(buf, sizeof(buf))) {
        hub_handle_rx_frame(buf, n);
    }
}

static void hub_listen_until(int64_t until_us) {
    uint8_t buf[250];
    hub_drain_rx();
    for (;;) {
        const int64_t left_us = until_us - slaprf_now_us() - 1200;
        if (left_us <= 0) {
            hub_drain_rx();
            return;
        }
        int n = espnow_wait(buf, sizeof(buf), (uint32_t)(left_us / 1000 > 0 ? left_us / 1000 : 1));
        for (; n > 0; n = espnow_poll(buf, sizeof(buf))) hub_handle_rx_frame(buf, n);
    }
}

static void hub_run(void) {
    slaprf_diag_set_slot(HUB_SLOT);
    hub_send_hello(HUB_SLOT, ROLE_HUB_TIMER, g_flash_cfg.fingerprint, SWEEP_HZ, (const char *)g_flash_cfg.timer_label);
    uint8_t pkt[sizeof(timer_window_frame_t)];
    uint8_t beacon_seq = 0;
    uint16_t sf_seq = 0;
    int64_t t_sf = slaprf_now_us() + 10000;
    int64_t next_hello = t_sf + HELLO_REPEAT_US;
    for (;;) {
        const bool has_spokes = hub_has_active_spokes(slaprf_now_us());
        const bool is_sta = slaprf_wifi_is_sta_mode();
        const bool has_udp = wifi_net_has_udp_sub();
        const bool has_ws = wifi_net_has_ws_client();
        const bool ws_handshaking = wifi_net_ws_handshaking();
        for (int k = 0; k < TX_EVERY_SWEEPS; k++) {
            uint32_t budget_us;
            if (has_spokes) {
                budget_us = SWEEP_BUDGET_US;
            } else if ((!has_udp && !has_ws) || (ws_handshaking && !has_udp)) {
                // Fast 1-pass sweep (~2.8 ms) only while no network client is attached yet (or during
                // a ~20 ms HTTP -> WebSocket upgrade) so DHCP, ARP, mDNS, UDP discovery, and TCP
                // handshakes complete immediately; full multi-pass 5.8 GHz sweeps engage the
                // instant the single network client (UDP :5480 or TCP ws://) connects.
                budget_us = 3200U;
            } else if (has_ws && !has_udp) {
                // Active TCP WebSocket client: 7.2 ms / 6.8 ms multi-pass 5.8 GHz sweeps
                // (~6.3 passes/sweep on 1 ch, ~4.0 passes/sweep on 8 ch) while keeping 2.8 ms /
                // 3.2 ms 2.4 GHz windows so inbound TCP ACKs and commands never stall.
                budget_us = (k == 0) ? 7200U : 6800U;
            } else {
                // UDP :5480 client: 100% identical to original Wi-Fi Hub schedule.
                const uint32_t s1_ded_us = is_sta ? SWEEP_BUDGET_STA_S1_US : SWEEP_BUDGET_DED_S1_US;
                budget_us = (k == 0) ? SWEEP_BUDGET_DED_S0_US : s1_ded_us;
            }
            const int64_t t_sweep = t_sf + (int64_t)k * SWEEP_INTERVAL_US;
            const int64_t t_gap = t_sweep + (int64_t)budget_us;
            slaprf_sleep_until_us(t_sweep);
            slaprf_diag_note_schedule(slaprf_now_us() - t_sweep, false);
            hub_drain_rx();
            sweep_once_budget(budget_us);
            slaprf_sleep_until_us(t_gap);
            if (k == 0) {
                // Gap 0: beacon, then Spoke slots (7.3..9.7 ms when active) or 2.0 ms JOIN/Wi-Fi RX/ELRS OSD window.
                slaprf_broadcast_hub_sync_beacon(beacon_seq++);
                slaprf_forward_to_laptop(pkt, pack_window(pkt, HUB_SLOT));
                if (!has_spokes && !has_udp) {
                    const int64_t gap0_win_us = (SWEEP_INTERVAL_US > budget_us + 450U)
                                                    ? (int64_t)(SWEEP_INTERVAL_US - budget_us - 450U)
                                                    : 1800;
                    wifi_net_service_gap0(t_gap + gap0_win_us);
                }
                if (!has_spokes && slaprf_elrs_osd_has_pending()) {
                    const int64_t t_osd0 = t_gap + 450;
                    hub_listen_until(t_osd0);
                    slaprf_sleep_until_us(t_osd0);
                    slaprf_elrs_osd_service_gap1();
                }
            } else {
                // Gap 1: Hub-only 2.4 GHz Wi-Fi UDP burst (+ IDENTIFY/JOIN when Spokes are active).
                if (slaprf_now_us() >= next_hello || wifi_net_take_hello_request()) {
                    hub_repeat_hellos();
                    next_hello = slaprf_now_us() + HELLO_REPEAT_US;
                }
                const int64_t ded_win_us = (SWEEP_INTERVAL_US > budget_us + 400U)
                                               ? (int64_t)(SWEEP_INTERVAL_US - budget_us - 400U)
                                               : (is_sta ? WIFI_TX_WINDOW_STA_US : WIFI_TX_WINDOW_DED_US);
                const int64_t tx_win_us = has_spokes ? WIFI_TX_WINDOW_US : ded_win_us;
                wifi_net_end_superframe(sf_seq++, t_gap + tx_win_us);
                uint32_t id_fp;
                bool id_on;
                if (has_spokes && slaprf_diag_identify_next_frame(&id_fp, &id_on)) {
                    const int64_t t_id = t_sweep + SWEEP_BUDGET_US + IDENTIFY_GAP1_OFFSET_US;
                    hub_listen_until(t_id);
                    slaprf_sleep_until_us(t_id);
                    hub_drain_rx();
                    hub_identify_frame_t f = { FRAME_MAGIC_0, FRAME_MAGIC_IDENTIFY, id_fp, configured_hub_group(), id_on ? 1 : 0, 0 };
                    f.crc8 = compute_crc8((const uint8_t *)&f, sizeof(f) - 1);
                    espnow_send(&f, sizeof(f));
                } else if (slaprf_elrs_osd_has_pending()) {
                    const int64_t t_osd = t_gap + (is_sta ? 1300 : 900);
                    hub_listen_until(t_osd);
                    slaprf_sleep_until_us(t_osd);
                    slaprf_elrs_osd_service_gap1();
                }
            }
            hub_listen_until(t_sweep + SWEEP_INTERVAL_US - (has_spokes ? 500 : 350));
        }
        slaprf_diag_service();
        t_sf += SUPERFRAME_US;
        if (slaprf_now_us() > t_sf + SWEEP_INTERVAL_US) {
            t_sf = slaprf_now_us() + 1000;
            slaprf_diag_note_schedule(0, true);
        }
    }
}

/* ---- Spoke -------------------------------------------------------------------------------- */

static void spoke_fill_join(spoke_join_frame_t *j) {
    memset(j, 0, sizeof(*j));
    j->magic0 = FRAME_MAGIC_0;
    j->magic1 = FRAME_MAGIC_JOIN;
    j->fingerprint = g_flash_cfg.fingerprint;
    j->role = ROLE_SPOKE_TIMER;
    j->proto_ver = WIRE_PROTO_VER;
    j->hub_group = configured_hub_group();
    j->sweep_hz = SWEEP_HZ;
    memcpy(j->timer_label, (const void *)g_flash_cfg.timer_label, sizeof(j->timer_label));
    j->fw_version[0] = g_flash_cfg.version[0];
    j->fw_version[1] = g_flash_cfg.version[1];
    j->fw_version[2] = g_flash_cfg.version[2];
    j->crc8 = compute_crc8((const uint8_t *)j, sizeof(*j) - 1);
}

static uint8_t spoke_join_hub(void) {
    spoke_join_frame_t j;
    spoke_fill_join(&j);
    const uint8_t my_grp = configured_hub_group();

    // The receive queue also fills with every other Spoke's window frames (each Spoke broadcasts).
    // Drop the backlog from the channel scan, then empty the whole queue on every check: reading
    // one frame per check fell behind once 3 Spokes were streaming, the queue stayed full, and the
    // Hub's ASSIGN reply was dropped, so a 4th Spoke could never join.
    uint8_t buf[250];
    while (espnow_poll(buf, sizeof(buf)) > 0) {
    }
    for (int attempt = 0; attempt < 12; attempt++) {
        espnow_send(&j, sizeof(j)); // Lands in one of the Hub's 2.4 GHz gaps sooner or later
        for (int wait = 0; wait < 50; wait++) { // ~250 ms per attempt
            slaprf_sleep_until_us(slaprf_now_us() + 5000);
            slaprf_diag_service();
            for (int n = espnow_poll(buf, sizeof(buf)); n > 0; n = espnow_poll(buf, sizeof(buf))) {
                if (n == (int)sizeof(hub_assign_frame_t) && buf[0] == FRAME_MAGIC_0 && buf[1] == FRAME_MAGIC_ASSIGN &&
                    compute_crc8(buf, (uint32_t)n - 1) == buf[n - 1]) {
                    const hub_assign_frame_t *a = (const hub_assign_frame_t *)buf;
                    if (a->fingerprint == g_flash_cfg.fingerprint && a->hub_group == my_grp &&
                        a->slot >= 2 && a->slot < 2 + MAX_SPOKES) {
                        return a->slot;
                    }
                }
            }
        }
    }
    return 0;
}

/** Wait for a Hub beacon newer than `after_us` until `deadline_us`; returns its time or 0. */
static int64_t spoke_wait_beacon(int64_t after_us, int64_t deadline_us) {
    for (;;) {
        int64_t b = slaprf_last_hub_beacon_us();
        if (b > after_us) {
            return b;
        }
        if (slaprf_now_us() >= deadline_us) {
            return 0;
        }
        slaprf_sleep_until_us(slaprf_now_us() + 200);
    }
}

static void spoke_run(void) {
    uint8_t pkt[sizeof(timer_window_frame_t)];
    spoke_join_frame_t join_pkt;
    spoke_fill_join(&join_pkt);
    const uint8_t my_grp = configured_hub_group();
    for (;;) {
        slaprf_diag_set_slot(0);
        slaprf_diag_apply_spoke_beacon_gain(SLAPRF_RF58_DEFAULT_GAIN);
        slaprf_spoke_sync_to_hub_channel();
        uint8_t slot = spoke_join_hub();
        if (slot < 2) {
            continue;
        }
        slaprf_diag_set_slot(slot);
        uint8_t idx = (uint8_t)(slot - 2);
        int my_gap = idx / SLOTS_PER_GAP;
        int64_t my_offset = SLOT_GUARD_US + (int64_t)(idx % SLOTS_PER_GAP) * TDMA_SLOT_US;
        ESP_LOGI(TAG, "joined H%u as slot %u (gap %d, +%lld us)", (unsigned)my_grp, slot, my_gap, (long long)my_offset);

        int64_t beacon = spoke_wait_beacon(slaprf_now_us(), slaprf_now_us() + 2500000LL);
        if (!beacon) {
            continue;
        }
        int64_t next_join_refresh = beacon + HELLO_REPEAT_US;
        while (slaprf_ms_since_hub_beacon() <= 2500) {
            const int64_t t_sf = beacon - SWEEP_BUDGET_US; // Superframe start implied by the beacon
            for (int k = 0; k < TX_EVERY_SWEEPS; k++) {
                const int64_t t_sweep = t_sf + (int64_t)k * SWEEP_INTERVAL_US;
                if (k > 0) {
                    slaprf_sleep_until_us(t_sweep);
                    slaprf_diag_note_schedule(slaprf_now_us() - t_sweep, false);
                    slaprf_diag_apply_spoke_beacon_gain(slaprf_spoke_beacon_gain(slot));
                    sweep_once();
                }
                if (k == my_gap) {
                    slaprf_sleep_until_us(t_sweep + SWEEP_BUDGET_US + my_offset);
                    espnow_send(pkt, pack_window(pkt, (uint8_t)((my_grp << 4) | slot)));
                }
                // v4: the 400 us data slot carries only the window frame; the periodic JOIN refresh
                // goes in its own staggered contention slot at the end of Gap 1 (19.0..19.4 ms).
                if (k == TX_EVERY_SWEEPS - 1 && slaprf_now_us() >= next_join_refresh) {
                    slaprf_sleep_until_us(t_sweep + SWEEP_BUDGET_US + JOIN_REFRESH_OFFSET_US +
                                          (int64_t)idx * JOIN_REFRESH_STEP_US);
                    espnow_send(&join_pkt, sizeof(join_pkt));
                    next_join_refresh = slaprf_now_us() + HELLO_REPEAT_US;
                }
            }
            // Sweep 0 of the next superframe, then expect its beacon right after.
            const int64_t next_sf = t_sf + SUPERFRAME_US;
            slaprf_sleep_until_us(next_sf);
            slaprf_diag_note_schedule(slaprf_now_us() - next_sf, false);
            slaprf_diag_apply_spoke_beacon_gain(slaprf_spoke_beacon_gain(slot));
            sweep_once();
            // Predicted beacon = last beacon + one superframe. Wait just past it (never into our TX
            // slot); if it's missed, free-run on the prediction so the schedule never slips.
            const int64_t predicted = beacon + SUPERFRAME_US;
            int64_t b = spoke_wait_beacon(next_sf, predicted + BEACON_GRACE_US);
            beacon = b ? b : predicted;
            slaprf_diag_service(); // Debug-page spectrum scan, if one was requested
            if (slaprf_now_us() > beacon + SWEEP_INTERVAL_US || slaprf_ms_since_hub_beacon() > 200) {
                // Fell behind (e.g. spectrum scan) or missed >5 beacons (phase shift / Hub reset):
                // pause 5.8 GHz sweeps and listen continuously on 2.4 GHz to re-lock phase immediately.
                const int64_t wait_start = slaprf_now_us();
                int64_t relock = spoke_wait_beacon(wait_start, wait_start + 600000LL);
                if (relock) {
                    beacon = relock;
                    espnow_send(&join_pkt, sizeof(join_pkt));
                    next_join_refresh = relock + HELLO_REPEAT_US;
                } else {
                    beacon = slaprf_now_us() + SWEEP_BUDGET_US;
                }
            }
            uint8_t rx_buf[250];
            int rx_n;
            while ((rx_n = espnow_poll(rx_buf, sizeof(rx_buf))) > 0) {
                if (rx_n == (int)sizeof(hub_identify_frame_t) && rx_buf[0] == FRAME_MAGIC_0 &&
                    rx_buf[1] == FRAME_MAGIC_IDENTIFY && compute_crc8(rx_buf, (uint32_t)rx_n - 1) == rx_buf[rx_n - 1]) {
                    const hub_identify_frame_t *f = (const hub_identify_frame_t *)rx_buf;
                    if (f->fingerprint == g_flash_cfg.fingerprint && f->hub_group == my_grp) {
                        slaprf_diag_identify_rx(f->on != 0);
                    }
                    continue;
                }
                if (rx_n == (int)sizeof(hub_assign_frame_t) && rx_buf[0] == FRAME_MAGIC_0 &&
                    rx_buf[1] == FRAME_MAGIC_ASSIGN && compute_crc8(rx_buf, (uint32_t)rx_n - 1) == rx_buf[rx_n - 1]) {
                    const hub_assign_frame_t *a = (const hub_assign_frame_t *)rx_buf;
                    if (a->fingerprint == g_flash_cfg.fingerprint && a->hub_group == my_grp &&
                        a->slot >= 2 && a->slot < 2 + MAX_SPOKES && a->slot != slot) {
                        slot = a->slot;
                        slaprf_diag_set_slot(slot);
                        idx = (uint8_t)(slot - 2);
                        my_gap = idx / SLOTS_PER_GAP;
                        my_offset = SLOT_GUARD_US + (int64_t)(idx % SLOTS_PER_GAP) * TDMA_SLOT_US;
                    }
                }
            }

        }
        ESP_LOGW(TAG, "Hub beacon lost for >2.5 s; re-syncing and re-joining Hub");
    }
}

/* ---- Entry -------------------------------------------------------------------------------- */

/** STATUS? extras: Wi-Fi link counters plus the 5.8 GHz sweep profile. */
static int hub_status_extra(char *out, size_t cap) {
    int n = wifi_net_status_json(out, cap);
    if (n > 0 && (size_t)n + 480 < cap) { // Skip the sweep profile rather than truncate mid-JSON
        n += slaprf_rf58_profile_json(out + n, cap - (size_t)n);
    }
    if (n < 0) return 0;
    return ((size_t)n >= cap) ? (int)cap - 1 : n; // Never report more bytes than were written
}

void app_main(void) {
    slaprf_diag_start(&g_flash_cfg, sizeof(g_flash_cfg), SWEEP_HZ);
    esp_ota_mark_app_valid_cancel_rollback();
    slaprf_diag_set_sweep_budget((g_flash_cfg.role == ROLE_HUB_TIMER) ? SWEEP_BUDGET_DED_S0_US : SWEEP_BUDGET_US);

    const uint8_t hub_grp = configured_hub_group();
    uint8_t channel = slaprf_hub_group_channel(hub_grp);
#ifdef SLAPRF_HUB_CHANNEL_OVERRIDE
    if (g_flash_cfg.role == ROLE_HUB_TIMER) {
        channel = SLAPRF_HUB_CHANNEL_OVERRIDE; // Bench A/B build only; Spokes find it by scanning
    }
#endif
    slaprf_set_hub_group(hub_grp);

    if (g_flash_cfg.role != ROLE_HUB_TIMER) {
        // Spoke role: identical radio setup to the USB Spoke (STA interface, ESP-NOW, no AP),
        // running the protocol v4 schedule so it pairs with this Wi-Fi Hub.
        slaprf_set_is_hub(false);
        slaprf_init_2g4_radio(channel, LINK_LONG_RANGE, TX_POWER_QDBM);
        slaprf_apply_link_settings(LINK_TX_RATE, TX_POWER_QDBM);
        if (!slaprf_rf58_init()) {
            ESP_LOGE(TAG, "5.8 GHz capture engine failed its boot check; readings will be the noise floor");
        }
        spoke_run();
        return;
    }

    const uint8_t subnet = (uint8_t)(3U + hub_grp); // H1 -> 192.168.4.1, H2 -> .5.1, H3 -> .6.1

    char ssid[33] = {0};
    if (g_flash_cfg.wifi_ssid[0] != 0) {
        for (int i = 0; i < 32 && g_flash_cfg.wifi_ssid[i]; i++) ssid[i] = g_flash_cfg.wifi_ssid[i];
    } else {
        snprintf(ssid, sizeof(ssid), "SlapRF-H%u-%04lX", (unsigned)hub_grp,
                 (unsigned long)(g_flash_cfg.fingerprint & 0xFFFFUL));
    }
    char pass[40] = {0};
    for (int i = 0; i < 39 && g_flash_cfg.wifi_pass[i]; i++) pass[i] = g_flash_cfg.wifi_pass[i];

    slaprf_set_is_hub(true);
    const bool sta_mode = (g_flash_cfg.wifi_mode == 1 && g_flash_cfg.wifi_ssid[0] != 0);
    if (sta_mode) {
        slaprf_init_2g4_radio_sta(TX_POWER_QDBM, ssid, pass, 6000);
        const uint8_t active_ch = slaprf_wifi_current_channel();
        if (active_ch > 0) {
            channel = active_ch;
        }
    } else {
        slaprf_init_2g4_radio_ap(channel, TX_POWER_QDBM, ssid, pass, subnet);
    }
    slaprf_apply_link_settings(LINK_TX_RATE, TX_POWER_QDBM);
    if (!slaprf_rf58_init()) {
        ESP_LOGE(TAG, "5.8 GHz capture engine failed its boot check; readings will be the noise floor");
    }

    const uint8_t fw_ver[3] = { g_flash_cfg.version[0], g_flash_cfg.version[1], g_flash_cfg.version[2] };
    wifi_net_start(ssid, channel, subnet, g_flash_cfg.fingerprint,
                   (const char *)g_flash_cfg.timer_label, fw_ver);
    slaprf_set_laptop_frame_tap(wifi_net_tap);
    slaprf_diag_set_status_extra(hub_status_extra);

    // The superframe loop outranks lwIP and the UDP task so Wi-Fi work can never delay a sweep.
    vTaskPrioritySet(NULL, SUPERFRAME_TASK_PRIO);
    hub_run();
}
