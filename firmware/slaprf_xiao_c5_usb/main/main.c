/**
 * SlapRF firmware for the Seeed XIAO ESP32-C5 (one firmware, one tuned configuration).
 *
 * Every timer runs this same image; the role (Hub or Spoke), fingerprint, channel table and timer
 * name are stamped into the SLAPRF02 config block at flash time. The design: 100 Hz 8-channel
 * 5.8 GHz sweeps, 4-sweep windows sent every 2 sweeps (every 20 ms) so every sample arrives twice,
 * over 6 Mbps OFDM ESP-NOW at +20 dBm. Link rate and TX power can be overridden from the USB serial
 * console (LINKRATE / TXPOWER / LINKRESET, saved in NVS). The Hub sweeps 5.8 GHz in its own slot
 * (Slot 1) identically to a Spoke while also collecting Spoke frames and streaming all frames over USB.
 *
 * Anything on the wire (config block, frame layouts) must stay in sync with
 * internal/firmware/image.go, internal/ingest/hub_frames.go and web/src/services/esp_flasher.ts.
 *
 * Identity: every board carries a random 32-bit fingerprint stamped at flash time. Spokes have no
 * fixed slot: on boot they send JOIN {fingerprint, name} until the Hub replies ASSIGN
 * {fingerprint, slot}; the Hub forwards HELLO {slot, fingerprint, name} so the laptop maps the slot
 * back to the stable timer.
 *
 * One radio, time-sliced (TDMA superframe):
 *   The C5 has a single radio. It is either measuring 5.8 GHz (transmitter off) or on the 2.4 GHz
 *   link, never both. Every timer on the course therefore runs the same schedule, anchored to the
 *   Hub's beacon, so all radios leave 2.4 GHz together and come back together:
 *
 *     superframe = TX_EVERY_SWEEPS sweep intervals
 *     interval k:  [ sweep: all timers on 5.8 GHz, <= SWEEP_BUDGET_US ][ gap k: everyone on 2.4 GHz ]
 *     gap 0 opens with the Hub beacon; Spoke slot j transmits in gap j / SLOTS_PER_GAP at
 *     GUARD + (j % SLOTS_PER_GAP) * TDMA_SLOT_US after the gap opens.
 *
 *   Sweeps start exactly one interval apart, so sample timestamps stay uniform for the laptop.
 */

#include <stdint.h>
#include <string.h>

#include "esp_log.h"
#include "slaprf_radio.h"

/* ---- Tuning ------------------------------------------------------------------------------ */
#define SWEEP_HZ                 100  // 8-channel 5.8 GHz sweeps per second
#define WINDOW_SAMPLES           4    // Sweeps per window frame
#define TX_EVERY_SWEEPS          2    // 4 / 2 = every sweep delivered twice
#define LINK_LONG_RANGE          1    // Also receive Espressif LR frames (TX rate is set by LINK_TX_RATE)
#define LINK_TX_RATE             "6m" // ESP-NOW transmit PHY: 6 Mbps OFDM (~0.15 ms per frame; measured best at 100 Hz)
#define TX_POWER_QDBM            80   // +20 dBm
#ifdef SLAPRF_PROTO_V4
// Protocol v4: 6 Mbps OFDM frames take ~0.14 ms, so 400 us slots pack all 6 Spokes into Gap 0
// (300 + 6 x 400 = 2700 us) and leave Gap 1 to the Hub (Wi-Fi uplink, IDENTIFY, JOIN refresh).
#define TDMA_SLOT_US             400
#define JOIN_REFRESH_OFFSET_US   2000 // Spoke periodic JOIN: Gap 1 + 2.0 ms + 80 us per slot (19.0..19.4 ms)
#define JOIN_REFRESH_STEP_US     80
#define IDENTIFY_GAP1_OFFSET_US  1600 // Hub IDENTIFY: Gap 1 + 1.6 ms (after a Wi-Fi Hub's UDP burst)
#else
#define TDMA_SLOT_US             900  // 1 Mbps frame (~0.5 ms) + guard
#endif
#define SWEEP_BUDGET_US          7000 // Radio away from 2.4 GHz per sweep (measured ~6.3 ms on chip v1.0)

/* ---- Schedule (derived) ------------------------------------------------------------------- */
#define MAX_SPOKES               6
#define SWEEP_INTERVAL_US        (1000000UL / SWEEP_HZ)
#define SUPERFRAME_US            (TX_EVERY_SWEEPS * SWEEP_INTERVAL_US)
#define SLOT_GUARD_US            300
#define GAP_US                   (SWEEP_INTERVAL_US - SWEEP_BUDGET_US)
#define SLOTS_PER_GAP            ((GAP_US - SLOT_GUARD_US) / TDMA_SLOT_US)
#define BEACON_WAIT_US           3000 // Initial lock: how long a Spoke waits past the predicted beacon
// Once locked, wait only this long past the predicted beacon before free-running on the prediction
// (crystal drift is < 1 us per superframe), so a missed beacon never delays the Spoke's TX slot.
#define BEACON_GRACE_US          250

_Static_assert(SLOTS_PER_GAP * TX_EVERY_SWEEPS >= MAX_SPOKES,
               "schedule has fewer TDMA slots per superframe than Spokes");
_Static_assert(WINDOW_SAMPLES >= TX_EVERY_SWEEPS, "window must cover every sweep since the last send");

/* ---- Shared protocol ---------------------------------------------------------------------- */
#define MAX_PILOT_SLOTS          8

#define FRAME_MAGIC_0            0xC5
#define FRAME_MAGIC_HELLO        0x5A // Hub -> laptop: slot <-> fingerprint announcement (36 bytes)
#define FRAME_MAGIC_JOIN         0x5B // Spoke -> Hub: request a TDMA slot
#define FRAME_MAGIC_ASSIGN       0x5C // Hub -> Spoke: slot assignment
#define FRAME_MAGIC_IDENTIFY     0x5F // Hub -> Spoke: LED identify strobe on/off (refreshed while on)
#define FRAME_MAGIC_WINDOW       0x60 // 0.5 dB sliding-window recorder frame (7 + n*9 + 1 bytes)
#define FRAME_MAGIC_SINGLE       0x61 // 0.5 dB single-sample frame (16 bytes)

#ifdef SLAPRF_PROTO_V4
#define WIRE_PROTO_VER           4U   // Hub and all Spokes must run the same firmware (v4: compact Gap 0 slots + version check)
#else
#define WIRE_PROTO_VER           3U   // Hub and all Spokes must run matching firmware protocol version
#endif

#define ROLE_HUB_TIMER           1
#define ROLE_SPOKE_TIMER         2
#define HUB_SLOT                 1    // Hub's own frames always use slot 1

static const char *TAG = "slaprf";

#pragma pack(push, 1)
/** 160-byte SLAPRF02 config block — layout mirrored in internal/firmware/image.go. */
typedef struct {
    char     magic[8];                        // "SLAPRF02"
    uint8_t  version[3];                      // major, minor, patch
    uint8_t  role;                            // ROLE_HUB_TIMER / ROLE_SPOKE_TIMER
    uint8_t  reserved0;                       // Reserved (0)
    uint8_t  wifi_mode;                       // Hub: 0 = host "SlapRF" AP, 1 = join wifi_ssid
    uint32_t fingerprint;                     // Stable per-board identity, never 0
    uint16_t slot_freqs_mhz[MAX_PILOT_SLOTS]; // 8 pilot frequencies in MHz
    char     wifi_ssid[33];                   // Hub only
    char     wifi_pass[40];                   // Hub only
    char     timer_label[24];                 // Cosmetic timer name
    uint8_t  antenna_mode;                    // Byte [131]: 0 = onboard ceramic, 1 = external IPEX-1
    uint8_t  hub_group;                       // Byte [132]: 0/1 = H1 (ch 1), 2 = H2 (ch 6), 3 = H3 (ch 11)
    uint8_t  reserved[26];
    uint8_t  crc8;                            // XOR of bytes [0..158]
} slaprf_flash_config_t;

_Static_assert(sizeof(slaprf_flash_config_t) == 160, "SLAPRF02 config block must be 160 bytes");

typedef struct {
    uint8_t  seq_num;
    uint8_t  rssi_half_dbm[MAX_PILOT_SLOTS]; // 0 = disabled, 1..255 => -127.5 + 0.5 * code dBm
} raw_rssi_sample_t;

/** Sliding-window recorder frame. Only `sample_count` samples are sent, followed by crc8. */
typedef struct {
    uint8_t           magic0;                 // 0xC5
    uint8_t           magic1;                 // 0x59
    uint8_t           slot;                   // Hub-assigned TDMA slot (1 = Hub)
    uint8_t           sample_count;           // 1..WINDOW_SAMPLES (oldest -> newest)
    uint16_t          battery_mv;
    int8_t            noise_floor_dbm;
    raw_rssi_sample_t samples[WINDOW_SAMPLES];
    uint8_t           crc8_room;              // crc8 is written right after the last sample
} timer_window_frame_t;

typedef struct {
    uint8_t  magic0, magic1;                  // 0xC5 0x5B
    uint32_t fingerprint;
    uint8_t  role;
    uint8_t  proto_ver;                       // WIRE_PROTO_VER (3)
    uint8_t  hub_group;                       // Target Hub group: 1 = H1, 2 = H2, 3 = H3
    uint8_t  sweep_hz;
    char     timer_label[24];
#ifdef SLAPRF_PROTO_V4
    uint8_t  fw_version[3];                   // SLAPRF02 major/minor/patch: Hub refuses any other build
#endif
    uint8_t  crc8;
} spoke_join_frame_t;

typedef struct {
    uint8_t  magic0, magic1;                  // 0xC5 0x5C
    uint32_t fingerprint;
    uint8_t  hub_group;                       // Assigning Hub group (1..3)
    uint8_t  slot;                            // 2..7
    uint8_t  crc8;
} hub_assign_frame_t;

typedef struct {
    uint8_t  magic0, magic1;                  // 0xC5 0x5F
    uint32_t fingerprint;                     // Target Spoke
    uint8_t  hub_group;                       // Hub group (1..3)
    uint8_t  on;                              // 1 = strobe (refresh), 0 = stop
    uint8_t  crc8;
} hub_identify_frame_t;

typedef struct {
    uint8_t  magic0, magic1;                  // 0xC5 0x5A
    uint8_t  slot;
    uint8_t  role;
    uint32_t fingerprint;
    uint8_t  reserved0;                       // Reserved (0)
    uint8_t  sweep_hz;
    char     timer_label[24];
    uint8_t  reserved;
    uint8_t  crc8;
} hub_hello_frame_t;                          // 36 bytes
#pragma pack(pop)

_Static_assert(sizeof(timer_window_frame_t) == 44, "4-sample window frame must be 44 bytes");
#ifdef SLAPRF_PROTO_V4
_Static_assert(sizeof(spoke_join_frame_t) == 38, "v4 spoke_join_frame_t must match 38-byte Spoke wire layout");
#else
_Static_assert(sizeof(spoke_join_frame_t) == 35, "spoke_join_frame_t must match 35-byte Spoke wire layout");
#endif
_Static_assert(sizeof(hub_assign_frame_t) == 9, "hub_assign_frame_t must match 9-byte Spoke wire layout");
_Static_assert(sizeof(hub_identify_frame_t) == 9, "hub_identify_frame_t must match 9-byte Spoke wire layout");
_Static_assert(sizeof(hub_hello_frame_t) == 36, "hub_hello_frame_t must match 36-byte host wire layout");

// Patched by `internal/firmware/image.go` (server) or `esp_flasher.ts` (browser) at flash time.
__attribute__((used, section(".rodata.slaprf_cfg")))
static const volatile slaprf_flash_config_t g_flash_cfg = {
    .magic          = {'S', 'L', 'A', 'P', 'R', 'F', '0', '2'},
    .version        = {0, 1, 8},
    .role           = ROLE_HUB_TIMER,
    .wifi_mode      = 0,
    .fingerprint    = 1,
    .slot_freqs_mhz = {5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917},
};

static uint8_t compute_crc8(const uint8_t *data, uint32_t len) {
    uint8_t crc = 0;
    for (uint32_t i = 0; i < len; i++) {
        crc ^= data[i];
    }
    return crc;
}

/* ---- Sliding window of sweeps ------------------------------------------------------------- */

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

/** One 8-channel 5.8 GHz sweep into the ring. The 2.4 GHz link is off for its duration. */
static void sweep_once(void) {
    if (s_filled < WINDOW_SAMPLES) {
        s_filled++;
    } else {
        memmove(&s_ring[0], &s_ring[1], sizeof(raw_rssi_sample_t) * (WINDOW_SAMPLES - 1));
    }
    raw_rssi_sample_t *cur = &s_ring[s_filled - 1];
    cur->seq_num = s_seq++;

    const int64_t t0 = slaprf_now_us();
    // Debug page: a live spectrum scan takes over the sweep slot (lap timing pauses), and the
    // receiver can be switched off. Either way the pilot readings are -127 for this sweep.
    const bool scanning = slaprf_diag_scan_live_step(SWEEP_BUDGET_US);
    const bool rf_on = !scanning && slaprf_diag_rf_enabled();
    uint16_t ch_mhz[MAX_PILOT_SLOTS];
    for (int i = 0; i < MAX_PILOT_SLOTS; i++) {
        ch_mhz[i] = rf_on ? slaprf_diag_channel_mhz(i, g_flash_cfg.slot_freqs_mhz[i]) : 0;
    }
    slaprf_rf58_sweep_channels_half_dbm(ch_mhz, cur->rssi_half_dbm, t0, SWEEP_BUDGET_US);
    int8_t diag_dbm[MAX_PILOT_SLOTS];
    for (int i = 0; i < MAX_PILOT_SLOTS; i++) {
        diag_dbm[i] = half_code_to_dbm_i8(cur->rssi_half_dbm[i]);
    }
    const int64_t took = slaprf_now_us() - t0;
    if (took > SWEEP_BUDGET_US) {
        ESP_LOGW(TAG, "sweep took %lld us (budget %d us)", (long long)took, SWEEP_BUDGET_US);
    }
    slaprf_diag_sweep(diag_dbm, (uint32_t)took); // Debug page: STATUS? / LIVE
}

/** Pack the current window into `pkt`; returns the frame length. */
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

/* ---- Hub ---------------------------------------------------------------------------------- */

static uint32_t s_slot_fp[MAX_SPOKES]; // slot = index + 2
static int64_t s_slot_heard_us[MAX_SPOKES]; // Last JOIN or window frame heard in each slot
static hub_hello_frame_t s_hello[1 + MAX_SPOKES]; // [0] = Hub, [n] = slot n + 1; magic0 == 0 means unused
#define HELLO_REPEAT_US 2000000 // Re-announce every timer so a laptop that (re)connects late learns them
// A slot silent for this long can be handed to a different Spoke, and is no longer re-announced
// to the laptop (so a powered-off or reflashed Spoke never blocks the course or shows as online).
#define SLOT_STALE_US   10000000

static bool hub_slot_stale(int idx, int64_t now) {
    return s_slot_heard_us[idx] == 0 || now - s_slot_heard_us[idx] > SLOT_STALE_US;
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
    if (slot >= 1 && slot <= 1 + MAX_SPOKES) {
        s_hello[slot - 1] = h;
    }
}

/** Repeat every known HELLO (laptops that join or restart after boot still map slots). */
static void hub_repeat_hellos(void) {
    const int64_t now = slaprf_now_us();
    for (int i = 0; i < 1 + MAX_SPOKES; i++) {
        if (i > 0 && hub_slot_stale(i - 1, now)) {
            continue; // Spoke went quiet: stop announcing it
        }
        if (s_hello[i].magic0 == FRAME_MAGIC_0) {
            slaprf_forward_to_laptop(&s_hello[i], sizeof(s_hello[i]));
        }
    }
}

static uint8_t configured_hub_group(void) {
    const uint8_t g = g_flash_cfg.hub_group;
    if (g >= 1U && g <= 3U) {
        return g;
    }
    if (g_flash_cfg.role == ROLE_HUB_TIMER &&
        (g_flash_cfg.timer_label[0] == 'H' || g_flash_cfg.timer_label[0] == 'h') &&
        g_flash_cfg.timer_label[1] >= '1' && g_flash_cfg.timer_label[1] <= '3' &&
        g_flash_cfg.timer_label[2] == 0) {
        return (uint8_t)(g_flash_cfg.timer_label[1] - '0');
    }
    return 1U;
}

/** Reuse a Spoke's slot if its fingerprint is known, else hand out the first free (or stale) one. */
static void hub_handle_join(const spoke_join_frame_t *j) {
    if (j->proto_ver != WIRE_PROTO_VER) {
        ESP_LOGW(TAG, "Spoke %08lX (%s) has mismatched firmware proto %u (expected %u); reflash all timers",
                 (unsigned long)j->fingerprint, j->timer_label, (unsigned)j->proto_ver, (unsigned)WIRE_PROTO_VER);
        return;
    }
#ifdef SLAPRF_PROTO_V4
    if (j->fw_version[0] != g_flash_cfg.version[0] || j->fw_version[1] != g_flash_cfg.version[1] ||
        j->fw_version[2] != g_flash_cfg.version[2]) {
        ESP_LOGW(TAG, "Spoke %08lX (%s) runs v%u.%u.%u, Hub runs v%u.%u.%u; flash all timers with the same build",
                 (unsigned long)j->fingerprint, j->timer_label, j->fw_version[0], j->fw_version[1], j->fw_version[2],
                 g_flash_cfg.version[0], g_flash_cfg.version[1], g_flash_cfg.version[2]);
        return;
    }
#endif
    const uint8_t my_grp = configured_hub_group();
    if (j->hub_group != my_grp) {
        return; // Spoke is assigned to a different Hub group (H1/H2/H3)
    }
    const int64_t now = slaprf_now_us();
    int idx = -1;
    for (int i = 0; i < MAX_SPOKES; i++) {
        if (s_slot_fp[i] == j->fingerprint) { idx = i; break; }
    }
    for (int i = 0; idx < 0 && i < MAX_SPOKES; i++) {
        if (s_slot_fp[i] == 0 || (s_slot_fp[i] & 0xFFFFFF00UL) == 0x53504B00UL) { idx = i; break; }
    }
    for (int i = 0; idx < 0 && i < MAX_SPOKES; i++) {
        if (hub_slot_stale(i, now)) { idx = i; break; } // Previous owner has been silent > 10 s
    }
    if (idx < 0) {
        return; // Course is full
    }
    s_slot_fp[idx] = j->fingerprint;
    s_slot_heard_us[idx] = now;
    uint8_t slot = (uint8_t)(idx + 2);

    hub_assign_frame_t a = { FRAME_MAGIC_0, FRAME_MAGIC_ASSIGN, j->fingerprint, my_grp, slot, 0 };
    a.crc8 = compute_crc8((const uint8_t *)&a, sizeof(a) - 1);
    espnow_send(&a, sizeof(a));
    slaprf_diag_note_spoke(slot, j->fingerprint, j->timer_label);
    hub_send_hello(slot, j->role, j->fingerprint, j->sweep_hz, j->timer_label);
}

/** Process one received ESP-NOW frame on the Hub. */
static void hub_handle_rx_frame(const uint8_t *buf, int n) {
    if (n < 3 || buf[0] != FRAME_MAGIC_0 || compute_crc8(buf, (uint32_t)n - 1) != buf[n - 1]) {
        return;
    }
    if (buf[1] == FRAME_MAGIC_JOIN && n == (int)sizeof(spoke_join_frame_t)) {
        hub_handle_join((const spoke_join_frame_t *)buf);
    } else if (buf[1] == FRAME_MAGIC_WINDOW || buf[1] == FRAME_MAGIC_SINGLE) {
        const uint8_t raw_slot = buf[2];
        const uint8_t frame_grp = (uint8_t)(raw_slot >> 4);
        const uint8_t slot = (uint8_t)(raw_slot & 0x0FU);
        if (frame_grp != configured_hub_group() || slot < 2 || slot >= 2 + MAX_SPOKES) {
            return;
        }
        s_slot_heard_us[slot - 2] = slaprf_now_us();
        if (s_hello[slot - 1].magic0 != FRAME_MAGIC_0) {
            // Spoke was already running in this TDMA slot before the Hub booted:
            // announce a fallback HELLO so the laptop ingests its frames immediately,
            // until the Spoke's next periodic JOIN supplies its real fingerprint.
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

/** Drain all currently queued ESP-NOW frames without blocking. */
static void hub_drain_rx(void) {
    uint8_t buf[250];
    for (int n = espnow_poll(buf, sizeof(buf)); n > 0; n = espnow_poll(buf, sizeof(buf))) {
        hub_handle_rx_frame(buf, n);
    }
}

/** Drain received ESP-NOW frames (joins, Spoke windows) until `until_us`. */
static void hub_listen_until(int64_t until_us) {
    uint8_t buf[250];
    hub_drain_rx();
    for (;;) {
        // Block on the receive queue (wakes the instant a frame arrives, so it's forwarded to USB
        // within microseconds) but stop ~1.2 ms early so the caller can spin out an exact deadline.
        const int64_t left_us = until_us - slaprf_now_us() - 1200;
        if (left_us <= 0) {
            hub_drain_rx();
            return;
        }
        int n = espnow_wait(buf, sizeof(buf), (uint32_t)(left_us / 1000 > 0 ? left_us / 1000 : 1));
        for (; n > 0; n = espnow_poll(buf, sizeof(buf))) {
            hub_handle_rx_frame(buf, n);
        }
    }
}

static void hub_run(void) {
    slaprf_diag_set_slot(HUB_SLOT);
    hub_send_hello(HUB_SLOT, ROLE_HUB_TIMER, g_flash_cfg.fingerprint, SWEEP_HZ, (const char *)g_flash_cfg.timer_label);
    uint8_t pkt[sizeof(timer_window_frame_t)];
    uint8_t beacon_seq = 0;
    int64_t t_sf = slaprf_now_us() + 10000;
    int64_t next_hello = t_sf + HELLO_REPEAT_US;
    for (;;) {
        for (int k = 0; k < TX_EVERY_SWEEPS; k++) {
            const int64_t t_sweep = t_sf + (int64_t)k * SWEEP_INTERVAL_US;
            const int64_t t_gap = t_sweep + SWEEP_BUDGET_US;
            slaprf_sleep_until_us(t_sweep);
            slaprf_diag_note_schedule(slaprf_now_us() - t_sweep, false);
            hub_drain_rx(); // Forward any Spoke frame that arrived during the final spin before sweeping
            // The Hub always sweeps 5.8 GHz in the shared sweep interval, identically to a Spoke.
            // All Spokes are also on 5.8 GHz during this window, so no 2.4 GHz frames are missed.
            sweep_once();
            slaprf_sleep_until_us(t_gap);
            if (k == 0) {
                slaprf_broadcast_hub_sync_beacon(beacon_seq++); // Anchors every Spoke's schedule
                slaprf_forward_to_laptop(pkt, pack_window(pkt, HUB_SLOT)); // Hub's own Slot 1 0.5 dB window frame
            }
#ifdef SLAPRF_PROTO_V4
            // v4: Gap 0 is full of Spoke slots, so IDENTIFY goes out in Gap 1 (Spokes are on 2.4 GHz, idle).
            if (k == 1) {
                uint32_t id_fp;
                bool id_on;
                if (slaprf_diag_identify_next_frame(&id_fp, &id_on)) {
                    const int64_t t_id = t_gap + IDENTIFY_GAP1_OFFSET_US;
                    hub_listen_until(t_id);
                    slaprf_sleep_until_us(t_id);
                    hub_drain_rx();
                    hub_identify_frame_t f = { FRAME_MAGIC_0, FRAME_MAGIC_IDENTIFY, id_fp, configured_hub_group(), id_on ? 1 : 0, 0 };
                    f.crc8 = compute_crc8((const uint8_t *)&f, sizeof(f) - 1);
                    espnow_send(&f, sizeof(f));
                }
            }
#else
            if (k == 0) {
                uint32_t id_fp;
                bool id_on;
                if (slaprf_diag_identify_next_frame(&id_fp, &id_on)) {
                    // Wait until Gap 0 Spoke TDMA slots (Slots 2..4 at +300..+2300 us) finish TX
                    // so half-duplex Spokes are back in 2.4 GHz RX when IDENTIFY goes on air.
                    const int64_t t_id = t_gap + 2450;
                    hub_listen_until(t_id);
                    slaprf_sleep_until_us(t_id);
                    hub_drain_rx();
                    hub_identify_frame_t f = { FRAME_MAGIC_0, FRAME_MAGIC_IDENTIFY, id_fp, configured_hub_group(), id_on ? 1 : 0, 0 };
                    f.crc8 = compute_crc8((const uint8_t *)&f, sizeof(f) - 1);
                    espnow_send(&f, sizeof(f));
                }
            }
#endif
            if (k == TX_EVERY_SWEEPS - 1 && slaprf_now_us() >= next_hello) {
                hub_repeat_hellos();
                next_hello += HELLO_REPEAT_US;
            }
            // Stop listening a little early so queued UDP leaves before the radio goes deaf.
            hub_listen_until(t_sweep + SWEEP_INTERVAL_US - 500);
        }
        slaprf_diag_service(); // Debug-page spectrum scan, if one was requested
        t_sf += SUPERFRAME_US;
        if (slaprf_now_us() > t_sf + SWEEP_INTERVAL_US) {
            t_sf = slaprf_now_us() + 1000; // Fell behind (e.g. a slow Wi-Fi call): restart cleanly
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
#ifdef SLAPRF_PROTO_V4
    j->fw_version[0] = g_flash_cfg.version[0];
    j->fw_version[1] = g_flash_cfg.version[1];
    j->fw_version[2] = g_flash_cfg.version[2];
#endif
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
#ifndef SLAPRF_PROTO_V4
                    if (slaprf_now_us() >= next_join_refresh) {
                        espnow_send(&join_pkt, sizeof(join_pkt));
                        next_join_refresh = slaprf_now_us() + HELLO_REPEAT_US;
                    }
#endif
                }
#ifdef SLAPRF_PROTO_V4
                // v4: the 400 us data slot carries only the window frame; the periodic JOIN refresh
                // goes in its own staggered contention slot at the end of Gap 1 (19.0..19.4 ms).
                if (k == TX_EVERY_SWEEPS - 1 && slaprf_now_us() >= next_join_refresh) {
                    slaprf_sleep_until_us(t_sweep + SWEEP_BUDGET_US + JOIN_REFRESH_OFFSET_US +
                                          (int64_t)idx * JOIN_REFRESH_STEP_US);
                    espnow_send(&join_pkt, sizeof(join_pkt));
                    next_join_refresh = slaprf_now_us() + HELLO_REPEAT_US;
                }
#endif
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

void app_main(void) {
    // USB console: the flasher's config readback plus the web app's Debug page.
    slaprf_diag_start(&g_flash_cfg, sizeof(g_flash_cfg), SWEEP_HZ);
    slaprf_diag_set_sweep_budget(SWEEP_BUDGET_US);

    // External U.FL antenna; 2.4 GHz link (the driver never uses 5 GHz); 5.8 GHz capture engine.
    xiao_c5_select_ufl_antenna();
    const uint8_t hub_grp = configured_hub_group();
    slaprf_set_hub_group(hub_grp);
    slaprf_set_is_hub(g_flash_cfg.role == ROLE_HUB_TIMER);
    slaprf_init_2g4_radio(slaprf_hub_group_channel(hub_grp), LINK_LONG_RANGE, TX_POWER_QDBM);
    // Link rate / TX power: firmware defaults, unless changed (and saved) from the serial console.
    slaprf_apply_link_settings(LINK_TX_RATE, TX_POWER_QDBM);
    if (!slaprf_rf58_init()) {
        ESP_LOGE(TAG, "5.8 GHz capture engine failed its boot check; readings will be the noise floor");
    }

    if (g_flash_cfg.role == ROLE_HUB_TIMER) {
        hub_run();
    } else {
        spoke_run();
    }
}
