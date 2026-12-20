#include "slaprf_elrs_osd.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "esp_log.h"
#include "esp_now.h"
#include "esp_timer.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/portmacro.h"
#include "rom/ets_sys.h"

static const char *TAG = "slaprf_elrs_osd";

// ExpressLRS / HDZero MSPv2 opcodes (verified against ExpressLRS/Backpack & hd-zero/hdzero-goggle)
#define MSP_SET_VTX_CONFIG      0x0059U
#define MSP_ELRS_SET_OSD        0x00B6U
#define MSP_ELRS_SET_BUZZER     0x030BU

#define ELRS_OSD_SUB_RELEASE    0x01U
#define ELRS_OSD_SUB_CLEAR      0x02U
#define ELRS_OSD_SUB_WRITE      0x03U
#define ELRS_OSD_SUB_DRAW       0x04U

#define ELRS_ESPNOW_CHANNEL         1U
#define ELRS_TX_Q_CAP               48U
#define ELRS_MAX_MSP_FRAME          64U

// Firmware-level packet redundancy across spaced 2.4 GHz TX gaps:
// ExpressLRS 2.4 GHz radios hop at 250-500 Hz right next to the goggles and raw 802.11 /
// un-ACKed ESP-NOW frames have no MAC-layer retransmission. Repeating idempotent MSP OSD
// writes across multiple sweep gaps eliminates missed callouts and stuck banners while
// capping total attempts at ELRS_OSD_MAX_RETRIES before giving up.
#define ELRS_OSD_MAX_RETRIES        4U      // 1 initial pass + 4 spaced retries = 5 passes max, then give up
#define ELRS_OSD_RETRY_INTERVAL_US  50000LL // 50 ms between retry passes (~5 sweep cycles / 12-25 ELRS FHSS hops)
#define ELRS_OSD_VTX_RETRIES        2U      // 1 initial + 2 retries = 3 frames per VTX channel push
#define ELRS_CENTER_PAD_WIDTH       28U     // Centered banner width (cols 11..38) so WRITE overwrites stale chars
#define ELRS_CROSS_MIN_HOLD_US      200000LL // Brief 200 ms min hold on "[ <drone> ]" before lap time replaces it
#define ELRS_HW_TX_MAX_RETRIES      8U      // Re-try head item across up to 8 sweep gaps on Wi-Fi TX ring backpressure
#define ELRS_SLOT_TAG_NONE          0xFFU   // Queue items not tied to a replaceable pilot OSD canvas

// HDZero 50x18 OSD grid & verified BTFL_000.bmp glyphs
#define HDZERO_COLS                 50U
#define HDZERO_ROWS                 18U
#define HDZERO_DEFAULT_ROW          0U
#define HDZERO_GLYPH_PROP           '\x04'
#define HDZERO_GLYPH_DRONE          '\x9C'

typedef struct {
    uint8_t uid[6];
    uint8_t len;
    uint8_t osd_slot;
    uint8_t hw_retries;
    uint8_t frame[ELRS_MAX_MSP_FRAME];
} elrs_tx_item_t;

typedef struct {
    bool     valid;
    uint8_t  row;
    bool     need_clear;
    uint8_t  len_write;
    uint32_t auto_clear_ms;
    uint8_t  f_write[ELRS_MAX_MSP_FRAME];
} elrs_deferred_text_t;

typedef enum {
    ELRS_RETRY_NONE    = 0,
    ELRS_RETRY_TEXT    = 1,
    ELRS_RETRY_RELEASE = 2,
} elrs_retry_mode_t;

typedef struct {
    uint8_t mode;
    uint8_t retries_left;
    uint8_t len_write;
    uint8_t f_write[ELRS_MAX_MSP_FRAME];
    int64_t next_retry_us;
} elrs_pilot_retry_t;

static portMUX_TYPE s_mux = portMUX_INITIALIZER_UNLOCKED;
static uint8_t s_pilot_uid[8][6];
static uint8_t s_pilot_tx_uid[8][6];
static uint8_t s_uid_mask = 0;
static uint8_t s_tx_uid_mask = 0;
static uint8_t s_default_row = HDZERO_DEFAULT_ROW;
static uint8_t s_drawn_row[8] = { 0xFFU, 0xFFU, 0xFFU, 0xFFU, 0xFFU, 0xFFU, 0xFFU, 0xFFU };
static int64_t s_auto_clear_us[8];
static int64_t s_cross_hold_until_us[8];
static elrs_deferred_text_t *s_deferred = NULL;
static elrs_pilot_retry_t *s_retry = NULL;
static uint8_t s_retry_rr = 0;

static elrs_tx_item_t *s_q = NULL;
static uint8_t s_q_head = 0;
static uint8_t s_q_tail = 0;
static uint8_t s_q_count = 0;

static uint32_t s_tx_ok = 0;
static uint32_t s_tx_err = 0;
static uint32_t s_retry_passes = 0;

// Lazy-allocate OSD queue and per-pilot retry/deferred buffers in upper heap SRAM (above the
// 0x40820000..0x4083FFFF 5.8 GHz IQ capture bank) so NimBLE *_ble builds keep >= 4.5 KiB of
// static .bss headroom below 0x40820000 and timers without ELRS UIDs use zero extra RAM.
static bool ensure_osd_buffers(void) {
    if (s_q != NULL && s_deferred != NULL && s_retry != NULL) {
        return true;
    }
    elrs_tx_item_t *nq = (s_q != NULL) ? NULL : (elrs_tx_item_t *)calloc(ELRS_TX_Q_CAP, sizeof(*nq));
    elrs_deferred_text_t *nd = (s_deferred != NULL) ? NULL : (elrs_deferred_text_t *)calloc(8U, sizeof(*nd));
    elrs_pilot_retry_t *nr = (s_retry != NULL) ? NULL : (elrs_pilot_retry_t *)calloc(8U, sizeof(*nr));

    bool ok = true;
    portENTER_CRITICAL(&s_mux);
    if (s_q == NULL) {
        if (nq != NULL) {
            s_q = nq;
            nq = NULL;
        } else {
            ok = false;
        }
    }
    if (s_deferred == NULL) {
        if (nd != NULL) {
            s_deferred = nd;
            nd = NULL;
        } else {
            ok = false;
        }
    }
    if (s_retry == NULL) {
        if (nr != NULL) {
            s_retry = nr;
            nr = NULL;
        } else {
            ok = false;
        }
    }
    portEXIT_CRITICAL(&s_mux);

    free(nq);
    free(nd);
    free(nr);
    return ok;
}

static uint8_t crc8_dvb_s2(uint8_t crc, uint8_t a) {
    crc ^= a;
    for (int i = 0; i < 8; i++) {
        if (crc & 0x80U) {
            crc = (uint8_t)((crc << 1) ^ 0xD5U);
        } else {
            crc = (uint8_t)(crc << 1);
        }
    }
    return crc;
}

static uint8_t build_mspv2_cmd(uint8_t *out, uint8_t out_cap, uint16_t func, const uint8_t *payload, uint8_t plen) {
    if ((uint16_t)plen + 9U > out_cap) {
        return 0;
    }
    uint8_t pos = 0;
    out[pos++] = '$';
    out[pos++] = 'X';
    out[pos++] = '<';

    uint8_t hdr[5];
    hdr[0] = 0; // flags
    hdr[1] = (uint8_t)(func & 0xFFU);
    hdr[2] = (uint8_t)((func >> 8) & 0xFFU);
    hdr[3] = plen;
    hdr[4] = 0;

    uint8_t crc = 0;
    for (int i = 0; i < 5; i++) {
        out[pos++] = hdr[i];
        crc = crc8_dvb_s2(crc, hdr[i]);
    }
    for (uint8_t i = 0; i < plen; i++) {
        out[pos++] = payload[i];
        crc = crc8_dvb_s2(crc, payload[i]);
    }
    out[pos++] = crc;
    return pos;
}

static bool q_push_tagged_locked(const uint8_t uid[6], const uint8_t *frame, uint8_t len, uint8_t osd_slot) {
    if (s_q == NULL || len == 0 || len > ELRS_MAX_MSP_FRAME) {
        return false;
    }
    if (s_q_count >= ELRS_TX_Q_CAP) {
        s_q_head = (uint8_t)((s_q_head + 1U) % ELRS_TX_Q_CAP);
        s_q_count--;
    }
    elrs_tx_item_t *slot = &s_q[s_q_tail];
    memcpy(slot->uid, uid, 6);
    slot->len = len;
    slot->osd_slot = osd_slot;
    slot->hw_retries = 0;
    memcpy(slot->frame, frame, len);
    s_q_tail = (uint8_t)((s_q_tail + 1U) % ELRS_TX_Q_CAP);
    s_q_count++;
    return true;
}

static bool q_requeue_head_locked(const elrs_tx_item_t *it) {
    if (s_q == NULL || it->hw_retries >= ELRS_HW_TX_MAX_RETRIES || s_q_count >= ELRS_TX_Q_CAP) {
        return false;
    }
    s_q_head = (uint8_t)((s_q_head + ELRS_TX_Q_CAP - 1U) % ELRS_TX_Q_CAP);
    s_q[s_q_head] = *it;
    s_q[s_q_head].hw_retries++;
    s_q_count++;
    return true;
}

static void q_purge_pilot_osd_locked(uint8_t slot_idx) {
    if (s_q == NULL || s_q_count == 0) {
        return;
    }
    const uint8_t orig_count = s_q_count;
    uint8_t read_idx = s_q_head;
    uint8_t write_idx = s_q_head;
    uint8_t kept = 0;
    for (uint8_t n = 0; n < orig_count; n++) {
        if (s_q[read_idx].osd_slot != slot_idx) {
            if (write_idx != read_idx) {
                s_q[write_idx] = s_q[read_idx];
            }
            write_idx = (uint8_t)((write_idx + 1U) % ELRS_TX_Q_CAP);
            kept++;
        }
        read_idx = (uint8_t)((read_idx + 1U) % ELRS_TX_Q_CAP);
    }
    s_q_tail = write_idx;
    s_q_count = kept;
}

static int arm_pilot_release_locked(uint8_t slot_idx, int64_t now_us) {
    if (s_q == NULL || s_deferred == NULL || s_retry == NULL) {
        return 0;
    }
    uint8_t f_clear[ELRS_MAX_MSP_FRAME];
    uint8_t f_draw[ELRS_MAX_MSP_FRAME];
    uint8_t f_rel[ELRS_MAX_MSP_FRAME];
    const uint8_t p_clear[1] = { ELRS_OSD_SUB_CLEAR };
    const uint8_t p_draw[1] = { ELRS_OSD_SUB_DRAW };
    const uint8_t p_rel[1] = { ELRS_OSD_SUB_RELEASE };
    const uint8_t len_clear = build_mspv2_cmd(f_clear, sizeof(f_clear), MSP_ELRS_SET_OSD, p_clear, sizeof(p_clear));
    const uint8_t len_draw = build_mspv2_cmd(f_draw, sizeof(f_draw), MSP_ELRS_SET_OSD, p_draw, sizeof(p_draw));
    const uint8_t len_rel = build_mspv2_cmd(f_rel, sizeof(f_rel), MSP_ELRS_SET_OSD, p_rel, sizeof(p_rel));

    q_purge_pilot_osd_locked(slot_idx);
    s_auto_clear_us[slot_idx] = 0;
    s_cross_hold_until_us[slot_idx] = 0;
    s_deferred[slot_idx].valid = false;
    s_drawn_row[slot_idx] = 0xFFU;

    int queued = 0;
    if (q_push_tagged_locked(s_pilot_uid[slot_idx], f_clear, len_clear, slot_idx)) queued++;
    if (q_push_tagged_locked(s_pilot_uid[slot_idx], f_draw, len_draw, slot_idx)) queued++;
    if (q_push_tagged_locked(s_pilot_uid[slot_idx], f_rel, len_rel, slot_idx)) queued++;

    s_retry[slot_idx].mode = ELRS_RETRY_RELEASE;
    s_retry[slot_idx].retries_left = ELRS_OSD_MAX_RETRIES;
    s_retry[slot_idx].len_write = 0;
    s_retry[slot_idx].next_retry_us = now_us + ELRS_OSD_RETRY_INTERVAL_US;
    return queued;
}

bool slaprf_elrs_osd_set_uid(uint8_t slot_1based, const uint8_t uid[6], bool enabled) {
    if (slot_1based < 1U || slot_1based > 8U) {
        return false;
    }
    if (enabled && uid != NULL && !ensure_osd_buffers()) {
        return false;
    }
    const uint8_t idx = (uint8_t)(slot_1based - 1U);
    portENTER_CRITICAL(&s_mux);
    if (enabled && uid != NULL) {
        memcpy(s_pilot_uid[idx], uid, 6);
        s_pilot_uid[idx][0] &= (uint8_t)~0x01U; // Unicast MAC required by ExpressLRS Backpack
        s_uid_mask |= (uint8_t)(1U << idx);
    } else {
        q_purge_pilot_osd_locked(idx);
        memset(s_pilot_uid[idx], 0, 6);
        s_uid_mask &= (uint8_t)~(1U << idx);
        s_auto_clear_us[idx] = 0;
        s_cross_hold_until_us[idx] = 0;
        if (s_deferred != NULL) {
            s_deferred[idx].valid = false;
        }
        s_drawn_row[idx] = 0xFFU;
        if (s_retry != NULL) {
            s_retry[idx].mode = ELRS_RETRY_NONE;
            s_retry[idx].retries_left = 0;
        }
    }
    portEXIT_CRITICAL(&s_mux);
    return true;
}

bool slaprf_elrs_osd_set_tx_uid(uint8_t slot_1based, const uint8_t uid[6], bool enabled) {
    if (slot_1based < 1U || slot_1based > 8U) {
        return false;
    }
    if (enabled && uid != NULL && !ensure_osd_buffers()) {
        return false;
    }
    const uint8_t idx = (uint8_t)(slot_1based - 1U);
    portENTER_CRITICAL(&s_mux);
    if (enabled && uid != NULL) {
        memcpy(s_pilot_tx_uid[idx], uid, 6);
        s_pilot_tx_uid[idx][0] &= (uint8_t)~0x01U;
        s_tx_uid_mask |= (uint8_t)(1U << idx);
    } else {
        memset(s_pilot_tx_uid[idx], 0, 6);
        s_tx_uid_mask &= (uint8_t)~(1U << idx);
    }
    portEXIT_CRITICAL(&s_mux);
    return true;
}

void slaprf_elrs_osd_set_row(uint8_t row) {
    if (row >= HDZERO_ROWS) {
        row = HDZERO_DEFAULT_ROW;
    }
    portENTER_CRITICAL(&s_mux);
    s_default_row = row;
    portEXIT_CRITICAL(&s_mux);
}

uint8_t slaprf_elrs_osd_get_row(void) {
    portENTER_CRITICAL(&s_mux);
    uint8_t r = s_default_row;
    portEXIT_CRITICAL(&s_mux);
    return r;
}

static uint8_t center_col_for_len(size_t n) {
    if (n >= HDZERO_COLS) {
        return 0;
    }
    return (uint8_t)((HDZERO_COLS - n) / 2U);
}

/** Uppercase lowercase ASCII a..z so HDZero's BTFL_000.bmp never renders lowercase glyphs as HUD icons. */
static void sanitize_hdzero_bytes(uint8_t *dst, const char *src, size_t len) {
    for (size_t i = 0; i < len; i++) {
        uint8_t c = (uint8_t)src[i];
        if (c >= 'a' && c <= 'z') {
            c = (uint8_t)(c - ('a' - 'A'));
        }
        dst[i] = c;
    }
}

static int enqueue_text_internal(uint8_t slot_mask, uint8_t row, uint8_t col, bool clear_first,
                                 const char *text, uint32_t auto_clear_ms, bool is_cross) {
    if (!ensure_osd_buffers()) {
        return 0;
    }
    if (row >= HDZERO_ROWS) row = slaprf_elrs_osd_get_row();

    uint8_t f_clear[ELRS_MAX_MSP_FRAME];
    uint8_t f_write[ELRS_MAX_MSP_FRAME];
    uint8_t f_draw[ELRS_MAX_MSP_FRAME];

    const uint8_t p_clear[1] = { ELRS_OSD_SUB_CLEAR };
    const uint8_t p_draw[1] = { ELRS_OSD_SUB_DRAW };
    const uint8_t len_clear = build_mspv2_cmd(f_clear, sizeof(f_clear), MSP_ELRS_SET_OSD, p_clear, sizeof(p_clear));
    const uint8_t len_draw = build_mspv2_cmd(f_draw, sizeof(f_draw), MSP_ELRS_SET_OSD, p_draw, sizeof(p_draw));

    uint8_t p_write[4 + 44];
    uint8_t len_write = 0;
    bool padded_center = false;
    if (text && text[0] != '\0') {
        const bool auto_center = (col == 0xFFU || col >= HDZERO_COLS);
        size_t tlen = strlen(text);
        if (tlen > 44U) tlen = 44U;
        if (auto_center && tlen < ELRS_CENTER_PAD_WIDTH) {
            // Pad centered banners with spaces to a fixed 28-column field (cols 11..38) so a
            // single idempotent WRITE+DRAW completely overwrites any leftover characters on the
            // same row without sending an extra CLEAR packet (2 ESP-NOW frames instead of 3,
            // zero blanking flicker when `[ drone ]` resolves into the lap time).
            padded_center = true;
            const size_t pad_width = ELRS_CENTER_PAD_WIDTH;
            const size_t left_pad = (pad_width - tlen) / 2U;
            col = center_col_for_len(pad_width);
            p_write[0] = ELRS_OSD_SUB_WRITE;
            p_write[1] = row;
            p_write[2] = col;
            p_write[3] = 0x00U; // font page 0
            memset(&p_write[4], ' ', pad_width);
            sanitize_hdzero_bytes(&p_write[4 + left_pad], text, tlen);
            len_write = build_mspv2_cmd(f_write, sizeof(f_write), MSP_ELRS_SET_OSD, p_write, (uint8_t)(4U + pad_width));
        } else {
            if (auto_center) {
                col = center_col_for_len(tlen);
            }
            if (col + tlen > HDZERO_COLS) tlen = HDZERO_COLS - col;
            p_write[0] = ELRS_OSD_SUB_WRITE;
            p_write[1] = row;
            p_write[2] = col;
            p_write[3] = 0x00U; // font page 0
            sanitize_hdzero_bytes(&p_write[4], text, tlen);
            len_write = build_mspv2_cmd(f_write, sizeof(f_write), MSP_ELRS_SET_OSD, p_write, (uint8_t)(4U + tlen));
        }
    }

    int queued = 0;
    const int64_t now_us = esp_timer_get_time();
    portENTER_CRITICAL(&s_mux);
    const uint8_t active = (uint8_t)(slot_mask & s_uid_mask);
    for (uint8_t i = 0; i < 8U; i++) {
        if ((active & (1U << i)) == 0) continue;
        if (len_write == 0 && clear_first) {
            queued += arm_pilot_release_locked(i, now_us);
            continue;
        }
        const bool need_clear = clear_first && (!padded_center || (s_drawn_row[i] != 0xFFU && s_drawn_row[i] != row));
        if (!is_cross && len_write > 0 && s_cross_hold_until_us[i] > now_us) {
            // Keep `[ <drone> ]` visible for its full 360 ms minimum hold on fast passes, then
            // automatically transition to this finalized lap/holeshot/result banner!
            s_deferred[i].valid = true;
            s_deferred[i].row = row;
            s_deferred[i].need_clear = need_clear;
            s_deferred[i].len_write = len_write;
            s_deferred[i].auto_clear_ms = auto_clear_ms;
            memcpy(s_deferred[i].f_write, f_write, len_write);
            queued += 2;
            continue;
        }
        s_deferred[i].valid = false;
        s_cross_hold_until_us[i] = is_cross ? (now_us + ELRS_CROSS_MIN_HOLD_US) : 0;
        q_purge_pilot_osd_locked(i);
        if (need_clear && q_push_tagged_locked(s_pilot_uid[i], f_clear, len_clear, i)) queued++;
        if (len_write > 0 && q_push_tagged_locked(s_pilot_uid[i], f_write, len_write, i)) queued++;
        if (q_push_tagged_locked(s_pilot_uid[i], f_draw, len_draw, i)) queued++;
        if (len_write > 0) {
            s_drawn_row[i] = row;
        }
        if (len_write > 0 && ELRS_OSD_MAX_RETRIES > 0) {
            s_retry[i].mode = ELRS_RETRY_TEXT;
            s_retry[i].retries_left = is_cross ? 2U : ELRS_OSD_MAX_RETRIES;
            s_retry[i].len_write = len_write;
            memcpy(s_retry[i].f_write, f_write, len_write);
            s_retry[i].next_retry_us = now_us + ELRS_OSD_RETRY_INTERVAL_US;
        } else {
            s_retry[i].mode = ELRS_RETRY_NONE;
            s_retry[i].retries_left = 0;
        }
        s_auto_clear_us[i] = auto_clear_ms > 0 ? (now_us + (int64_t)auto_clear_ms * 1000LL) : 0;
    }
    portEXIT_CRITICAL(&s_mux);
    return queued;
}

int slaprf_elrs_osd_enqueue_text(uint8_t slot_mask, uint8_t row, uint8_t col, bool clear_first,
                                 const char *text, uint32_t auto_clear_ms) {
    return enqueue_text_internal(slot_mask, row, col, clear_first, text, auto_clear_ms, false);
}

int slaprf_elrs_osd_enqueue_beep(uint8_t slot_mask, uint16_t duration_ms) {
    if (!ensure_osd_buffers()) {
        return 0;
    }
    uint8_t f_beep[ELRS_MAX_MSP_FRAME];
    const uint8_t p[2] = { (uint8_t)(duration_ms & 0xFFU), (uint8_t)((duration_ms >> 8) & 0xFFU) };
    const uint8_t len = build_mspv2_cmd(f_beep, sizeof(f_beep), MSP_ELRS_SET_BUZZER, p, sizeof(p));
    int queued = 0;
    portENTER_CRITICAL(&s_mux);
    const uint8_t active = (uint8_t)(slot_mask & s_uid_mask);
    for (uint8_t i = 0; i < 8U; i++) {
        if ((active & (1U << i)) == 0) continue;
        if (q_push_tagged_locked(s_pilot_uid[i], f_beep, len, ELRS_SLOT_TAG_NONE)) queued++;
    }
    portEXIT_CRITICAL(&s_mux);
    return queued;
}

int slaprf_elrs_osd_enqueue_vtx(uint8_t slot_mask, uint8_t ch_idx, uint8_t power, uint8_t pitmode) {
    if (ch_idx >= 48U || !ensure_osd_buffers()) {
        return 0;
    }
    uint8_t f_vtx[ELRS_MAX_MSP_FRAME];
    const uint8_t p[4] = { ch_idx, 0x00U, power, (uint8_t)(pitmode ? 1U : 0U) };
    const uint8_t len = build_mspv2_cmd(f_vtx, sizeof(f_vtx), MSP_SET_VTX_CONFIG, p, sizeof(p));

    int queued = 0;
    portENTER_CRITICAL(&s_mux);
    for (uint8_t pass = 0; pass <= ELRS_OSD_VTX_RETRIES; pass++) {
        for (uint8_t i = 0; i < 8U; i++) {
            const uint8_t bit = (uint8_t)(1U << i);
            if ((slot_mask & bit) == 0) continue;
            const bool has_vrx = (s_uid_mask & bit) != 0;
            const bool has_tx = (s_tx_uid_mask & bit) != 0;
            if (has_vrx) {
                if (q_push_tagged_locked(s_pilot_uid[i], f_vtx, len, ELRS_SLOT_TAG_NONE)) queued++;
            }
            if (has_tx && (!has_vrx || memcmp(s_pilot_tx_uid[i], s_pilot_uid[i], 6) != 0)) {
                if (q_push_tagged_locked(s_pilot_tx_uid[i], f_vtx, len, ELRS_SLOT_TAG_NONE)) queued++;
            }
        }
    }
    portEXIT_CRITICAL(&s_mux);
    return queued;
}

static uint16_t read_le16(const uint8_t *p) {
    return (uint16_t)p[0] | ((uint16_t)p[1] << 8);
}

static uint32_t read_le32(const uint8_t *p) {
    return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

static const char *ordinal_suffix(uint8_t pos) {
    if (pos == 1U) return "ST";
    if (pos == 2U) return "ND";
    if (pos == 3U) return "RD";
    return "TH";
}

int slaprf_elrs_osd_enqueue_event(uint8_t slot_mask, uint8_t msg_type, const uint8_t *payload, uint8_t payload_len) {
    char msg[46] = {0};
    uint8_t row = slaprf_elrs_osd_get_row();
    bool clear_first = true;
    uint32_t auto_clear_ms = 3500;

    switch (msg_type) {
    case SLAPRF_OSD_CLEAR: {
        if (!ensure_osd_buffers()) {
            return 0;
        }
        const int64_t now_us = esp_timer_get_time();
        int queued = 0;
        portENTER_CRITICAL(&s_mux);
        const uint8_t active = (uint8_t)(slot_mask & s_uid_mask);
        for (uint8_t i = 0; i < 8U; i++) {
            if ((active & (1U << i)) == 0) continue;
            queued += arm_pilot_release_locked(i, now_us);
        }
        portEXIT_CRITICAL(&s_mux);
        return queued;
    }
    case SLAPRF_OSD_ARMED:
        snprintf(msg, sizeof(msg), "ARMED");
        auto_clear_ms = 3000;
        break;
    case SLAPRF_OSD_GO:
        snprintf(msg, sizeof(msg), "GO!");
        auto_clear_ms = 2000;
        break;
    case SLAPRF_OSD_LAST_LAP:
        snprintf(msg, sizeof(msg), "LAST LAP");
        auto_clear_ms = 2500;
        break;
    case SLAPRF_OSD_FINISHED:
        snprintf(msg, sizeof(msg), "FINISHED");
        auto_clear_ms = 4000;
        break;
    case SLAPRF_OSD_STOP:
        snprintf(msg, sizeof(msg), "STOP  LAND NOW");
        auto_clear_ms = 5000;
        break;
    case SLAPRF_OSD_CROSS:
        // Hold `[ <drone> ]` continuously across indoor gate exits (up to 2.2 s if no lap follows,
        // e.g. Start Pass 0) so the finalized lap time overwrites it directly in-place with no CLEAR gap.
        snprintf(msg, sizeof(msg), "[ %c ]", HDZERO_GLYPH_DRONE);
        return enqueue_text_internal(slot_mask, row, 0xFFU, clear_first, msg, 2200U, true);
    case SLAPRF_OSD_COUNTDOWN: {
        uint8_t sec = (payload && payload_len >= 1) ? payload[0] : 3;
        snprintf(msg, sizeof(msg), "START IN %u", (unsigned)sec);
        auto_clear_ms = 1500;
        break;
    }
    case SLAPRF_OSD_RANDOM_START: {
        uint8_t max_sec = (payload && payload_len >= 1) ? payload[0] : 5;
        snprintf(msg, sizeof(msg), "IN LESS THAN %u", (unsigned)max_sec);
        auto_clear_ms = (uint32_t)max_sec * 1000U + 1500U;
        break;
    }
    case SLAPRF_OSD_HOLESHOT: {
        uint32_t ms = (payload && payload_len >= 2) ? (uint32_t)read_le16(payload) : 0U;
        uint32_t cs = (ms + 5U) / 10U;
        snprintf(msg, sizeof(msg), "HS  %c %lu.%02lu", HDZERO_GLYPH_PROP,
                 (unsigned long)(cs / 100U), (unsigned long)(cs % 100U));
        auto_clear_ms = 4500;
        break;
    }
    case SLAPRF_OSD_LAP: {
        if (!payload || payload_len < 5) return 0;
        uint8_t lap = payload[0];
        uint32_t ms = read_le32(&payload[1]);
        uint32_t cs = (ms + 5U) / 10U;
        uint8_t flags = payload_len >= 7 ? payload[6] : 0;
        int n;
        if (lap > 0U) {
            n = snprintf(msg, sizeof(msg), "L%u  %c %lu.%02lu", (unsigned)lap, HDZERO_GLYPH_PROP,
                         (unsigned long)(cs / 100U), (unsigned long)(cs % 100U));
        } else {
            n = snprintf(msg, sizeof(msg), "%c %lu.%02lu", HDZERO_GLYPH_PROP,
                         (unsigned long)(cs / 100U), (unsigned long)(cs % 100U));
        }
        if ((flags & SLAPRF_OSD_LAP_FLAG_PB) && n > 0 && n < (int)sizeof(msg) - 5) {
            n += snprintf(msg + n, sizeof(msg) - (size_t)n, "  PB");
        } else if ((flags & SLAPRF_OSD_LAP_FLAG_BEST) && n > 0 && n < (int)sizeof(msg) - 6) {
            n += snprintf(msg + n, sizeof(msg) - (size_t)n, "  TOP");
        }
        if ((flags & SLAPRF_OSD_LAP_FLAG_FINAL) && n > 0 && n < (int)sizeof(msg) - 7) {
            snprintf(msg + n, sizeof(msg) - (size_t)n, "  LAST");
        }
        auto_clear_ms = 6500;
        break;
    }
    case SLAPRF_OSD_SECTOR: {
        if (!payload || payload_len < 3) return 0;
        uint8_t gate = payload[0];
        uint32_t ms = (uint32_t)read_le16(&payload[1]);
        uint32_t cs = (ms + 5U) / 10U;
        snprintf(msg, sizeof(msg), "G%u  %c %lu.%02lu", (unsigned)gate, HDZERO_GLYPH_PROP,
                 (unsigned long)(cs / 100U), (unsigned long)(cs % 100U));
        auto_clear_ms = 2500;
        break;
    }
    case SLAPRF_OSD_RESULT: {
        if (!payload || payload_len < 6) return 0;
        uint8_t pos = payload[0];
        uint8_t laps = payload[1];
        uint32_t ms = read_le32(&payload[2]);
        uint32_t cs = (ms + 5U) / 10U;
        if (pos > 0) {
            snprintf(msg, sizeof(msg), "%u%s  %uL  %c %lu.%02lu",
                     (unsigned)pos, ordinal_suffix(pos), (unsigned)laps, HDZERO_GLYPH_PROP,
                     (unsigned long)(cs / 100U), (unsigned long)(cs % 100U));
        } else {
            snprintf(msg, sizeof(msg), "%uL  %c %lu.%02lu",
                     (unsigned)laps, HDZERO_GLYPH_PROP,
                     (unsigned long)(cs / 100U), (unsigned long)(cs % 100U));
        }
        auto_clear_ms = 8000;
        break;
    }
    case SLAPRF_OSD_BEEP: {
        uint16_t ms = (payload && payload_len >= 2) ? read_le16(payload) : 120;
        return slaprf_elrs_osd_enqueue_beep(slot_mask, ms);
    }
    case SLAPRF_OSD_SET_VTX: {
        if (!payload || payload_len < 1) return 0;
        uint8_t ch_idx = payload[0];
        uint8_t power = payload_len >= 2 ? payload[1] : 0;
        uint8_t pitmode = payload_len >= 3 ? payload[2] : 0;
        return slaprf_elrs_osd_enqueue_vtx(slot_mask, ch_idx, power, pitmode);
    }
    case SLAPRF_OSD_CUSTOM: {
        if (!payload || payload_len < 3) return 0;
        row = payload[0];
        uint8_t col = payload[1];
        uint8_t flags = payload[2];
        clear_first = (flags & SLAPRF_OSD_CUSTOM_CLEAR) != 0;
        uint32_t hold_ms = (flags & SLAPRF_OSD_CUSTOM_HOLD) ? 0U : 4000U;
        size_t tlen = payload_len - 3U;
        if (tlen >= sizeof(msg)) tlen = sizeof(msg) - 1U;
        memcpy(msg, &payload[3], tlen);
        msg[tlen] = '\0';
        return slaprf_elrs_osd_enqueue_text(slot_mask, row, col, clear_first, msg, hold_ms);
    }
    default:
        return 0;
    }

    return slaprf_elrs_osd_enqueue_text(slot_mask, row, 0xFFU, clear_first, msg, auto_clear_ms);
}

/**
 * Fallback raw 802.11 Vendor-Action ESP-NOW transmitter for SoftAP (`WIFI_MODE_AP`) or connected
 * Wi-Fi STA interfaces where `esp_wifi_set_mac` cannot mutate the active interface MAC at runtime.
 */
static esp_err_t send_raw_espnow_action(wifi_interface_t ifx, const uint8_t uid[6], const uint8_t *payload, uint8_t plen) {
    static uint16_t s_raw_seq = 0;
    uint8_t pkt[24 + 15 + ELRS_MAX_MSP_FRAME];
    if (plen > ELRS_MAX_MSP_FRAME) {
        return ESP_ERR_INVALID_SIZE;
    }
    const uint16_t seq_ctrl = (uint16_t)((s_raw_seq++ & 0x0FFFU) << 4);
    size_t pos = 0;
    // IEEE 802.11 Action Management header (24 bytes):
    // Use broadcast Addr1 (FF:FF:FF:FF:FF:FF) with en_sys_seq=false so the Wi-Fi MAC sends each
    // ESP-NOW v1 frame in a single shot with ZERO 802.11 ACK wait / hardware CSMA retry stall on
    // associated WIFI_IF_STA (preventing UDP telemetry sendErr dropouts), while keeping Addr2 = uid
    // so ExpressLRS VRX/TX Backpacks pass their OnDataRecv(mac_addr == uid) check.
    pkt[pos++] = 0xD0; // Subtype: Action
    pkt[pos++] = 0x00; // Flags
    pkt[pos++] = 0x00; // Duration lo
    pkt[pos++] = 0x00; // Duration hi
    memset(&pkt[pos], 0xFF, 6); pos += 6; // Addr1 (DA = broadcast -> no 802.11 ACK stall!)
    memcpy(&pkt[pos], uid, 6); pos += 6;  // Addr2 (SA = pilot UID, checked by ELRS Backpack OnDataRecv)
    memset(&pkt[pos], 0xFF, 6); pos += 6; // Addr3 (BSSID = broadcast)
    pkt[pos++] = (uint8_t)(seq_ctrl & 0xFFU);
    pkt[pos++] = (uint8_t)((seq_ctrl >> 8) & 0xFFU);

    // Espressif Vendor-Specific Action body (ESP-NOW v1 unencrypted)
    pkt[pos++] = 0x7F; // Category: Vendor-specific
    pkt[pos++] = 0x18; pkt[pos++] = 0xFE; pkt[pos++] = 0x34; // OUI Espressif
    uint32_t rnd = (uint32_t)esp_timer_get_time();
    pkt[pos++] = (uint8_t)(rnd & 0xFFU);
    pkt[pos++] = (uint8_t)((rnd >> 8) & 0xFFU);
    pkt[pos++] = (uint8_t)((rnd >> 16) & 0xFFU);
    pkt[pos++] = (uint8_t)((rnd >> 24) & 0xFFU);
    pkt[pos++] = 0xDD; // Element ID: Vendor-specific
    pkt[pos++] = (uint8_t)(5U + plen); // Length: OUI(3) + Type(1) + Ver(1) + body
    pkt[pos++] = 0x18; pkt[pos++] = 0xFE; pkt[pos++] = 0x34; // OUI Espressif
    pkt[pos++] = 0x04; // Type: ESP-NOW
    pkt[pos++] = 0x01; // Version: 1
    memcpy(&pkt[pos], payload, plen);
    pos += plen;

    return esp_wifi_80211_tx(ifx, pkt, (int)pos, false);
}

bool slaprf_elrs_osd_service_gap1(void) {
    const int64_t now_us = esp_timer_get_time();
    elrs_tx_item_t item;
    bool have_item = false;

    uint8_t f_clear[ELRS_MAX_MSP_FRAME];
    uint8_t f_draw[ELRS_MAX_MSP_FRAME];
    uint8_t f_rel[ELRS_MAX_MSP_FRAME];
    const uint8_t p_clear[1] = { ELRS_OSD_SUB_CLEAR };
    const uint8_t p_draw[1] = { ELRS_OSD_SUB_DRAW };
    const uint8_t p_rel[1] = { ELRS_OSD_SUB_RELEASE };
    const uint8_t len_clear = build_mspv2_cmd(f_clear, sizeof(f_clear), MSP_ELRS_SET_OSD, p_clear, sizeof(p_clear));
    const uint8_t len_draw = build_mspv2_cmd(f_draw, sizeof(f_draw), MSP_ELRS_SET_OSD, p_draw, sizeof(p_draw));
    const uint8_t len_rel = build_mspv2_cmd(f_rel, sizeof(f_rel), MSP_ELRS_SET_OSD, p_rel, sizeof(p_rel));

    portENTER_CRITICAL(&s_mux);
    if (s_uid_mask != 0 && s_q != NULL && s_deferred != NULL && s_retry != NULL) {
        // 0. Flush any deferred lap/holeshot/result banner whose 360 ms `[ <drone> ]` hold has completed.
        for (uint8_t i = 0; i < 8U; i++) {
            if ((s_uid_mask & (1U << i)) == 0) continue;
            if (s_deferred[i].valid && now_us >= s_cross_hold_until_us[i]) {
                s_cross_hold_until_us[i] = 0;
                s_deferred[i].valid = false;
                q_purge_pilot_osd_locked(i);
                if (s_deferred[i].need_clear) {
                    (void)q_push_tagged_locked(s_pilot_uid[i], f_clear, len_clear, i);
                }
                (void)q_push_tagged_locked(s_pilot_uid[i], s_deferred[i].f_write, s_deferred[i].len_write, i);
                (void)q_push_tagged_locked(s_pilot_uid[i], f_draw, len_draw, i);
                s_drawn_row[i] = s_deferred[i].row;
                s_retry[i].mode = ELRS_RETRY_TEXT;
                s_retry[i].retries_left = ELRS_OSD_MAX_RETRIES;
                s_retry[i].len_write = s_deferred[i].len_write;
                memcpy(s_retry[i].f_write, s_deferred[i].f_write, s_deferred[i].len_write);
                s_retry[i].next_retry_us = now_us + ELRS_OSD_RETRY_INTERVAL_US;
                s_auto_clear_us[i] = s_deferred[i].auto_clear_ms > 0
                                         ? (now_us + (int64_t)s_deferred[i].auto_clear_ms * 1000LL)
                                         : 0;
                break;
            }
        }
        // 1. Arm redundant auto-clear / release for any expired hold timer.
        for (uint8_t i = 0; i < 8U; i++) {
            if ((s_uid_mask & (1U << i)) != 0 && s_auto_clear_us[i] > 0 && now_us >= s_auto_clear_us[i]) {
                (void)arm_pilot_release_locked(i, now_us);
                break;
            }
        }
        // 2. Schedule next redundant retry pass once the active queue has room (bounded by ELRS_OSD_MAX_RETRIES).
        if (s_q_count <= (ELRS_TX_Q_CAP - 4U)) {
            for (uint8_t step = 0; step < 8U; step++) {
                const uint8_t i = (uint8_t)((s_retry_rr + step) & 7U);
                if ((s_uid_mask & (1U << i)) == 0) continue;
                if (s_retry[i].mode == ELRS_RETRY_NONE || s_retry[i].retries_left == 0) continue;
                if (now_us < s_retry[i].next_retry_us) continue;

                if (s_retry[i].mode == ELRS_RETRY_TEXT) {
                    if (s_retry[i].len_write > 0) {
                        (void)q_push_tagged_locked(s_pilot_uid[i], s_retry[i].f_write, s_retry[i].len_write, i);
                    }
                    (void)q_push_tagged_locked(s_pilot_uid[i], f_draw, len_draw, i);
                } else if (s_retry[i].mode == ELRS_RETRY_RELEASE) {
                    if (s_retry[i].retries_left == ELRS_OSD_MAX_RETRIES) {
                        (void)q_push_tagged_locked(s_pilot_uid[i], f_clear, len_clear, i);
                        (void)q_push_tagged_locked(s_pilot_uid[i], f_draw, len_draw, i);
                    }
                    (void)q_push_tagged_locked(s_pilot_uid[i], f_rel, len_rel, i);
                }

                s_retry[i].retries_left--;
                s_retry_passes++;
                if (s_retry[i].retries_left == 0) {
                    s_retry[i].mode = ELRS_RETRY_NONE;
                } else {
                    s_retry[i].next_retry_us = now_us + ELRS_OSD_RETRY_INTERVAL_US;
                }
                s_retry_rr = (uint8_t)((i + 1U) & 7U);
                break;
            }
        }
    }
    if (s_q != NULL && s_q_count > 0) {
        item = s_q[s_q_head];
        s_q_head = (uint8_t)((s_q_head + 1U) % ELRS_TX_Q_CAP);
        s_q_count--;
        have_item = true;
    }
    portEXIT_CRITICAL(&s_mux);

    if (!have_item) {
        return false;
    }

    wifi_mode_t wmode = WIFI_MODE_STA;
    (void)esp_wifi_get_mode(&wmode);

    uint8_t orig_ch = ELRS_ESPNOW_CHANNEL;
    wifi_second_chan_t orig_sec = WIFI_SECOND_CHAN_NONE;
    esp_wifi_get_channel(&orig_ch, &orig_sec);

    if (wmode == WIFI_MODE_AP) {
        // SoftAP Wi-Fi Hub: never mutate the AP BSSID; inject raw 802.11 ESP-NOW Action frame.
        bool hopped = false;
        if (orig_ch != ELRS_ESPNOW_CHANNEL) {
            if (esp_wifi_set_channel(ELRS_ESPNOW_CHANNEL, WIFI_SECOND_CHAN_NONE) == ESP_OK) {
                hopped = true;
            }
        }
        esp_err_t tx_err = send_raw_espnow_action(WIFI_IF_AP, item.uid, item.frame, item.len);
        ets_delay_us(300);
        if (hopped) {
            (void)esp_wifi_set_channel(orig_ch, orig_sec);
        }
        if (tx_err == ESP_OK) {
            s_tx_ok++;
        } else {
            bool requeued = false;
            portENTER_CRITICAL(&s_mux);
            requeued = q_requeue_head_locked(&item);
            portEXIT_CRITICAL(&s_mux);
            if (!requeued) {
                s_tx_err++;
                ESP_LOGW(TAG, "ELRS AP 80211 tx failed (%d)", (int)tx_err);
            }
        }
        return true;
    }

    // If WIFI_IF_STA is actively associated to an external Wi-Fi router, NEVER call esp_wifi_set_mac()
    // or channel-hop away from the AP: on ESP32-C5 (ESP-IDF v5.5+), esp_wifi_set_mac() succeeds even
    // while associated and tears down the live WPA2 router session (~5 s UDP disconnect). Instead,
    // inject the raw 802.11 ESP-NOW Action frame directly with Addr2 = pilot UID when on Channel 1.
    wifi_ap_record_t assoc_ap;
    if (esp_wifi_sta_get_ap_info(&assoc_ap) == ESP_OK) {
        if (orig_ch != ELRS_ESPNOW_CHANNEL) {
            s_tx_err++;
            return true;
        }
        esp_err_t tx_err = send_raw_espnow_action(WIFI_IF_STA, item.uid, item.frame, item.len);
        ets_delay_us(300);
        if (tx_err == ESP_OK) {
            s_tx_ok++;
        } else {
            bool requeued = false;
            portENTER_CRITICAL(&s_mux);
            requeued = q_requeue_head_locked(&item);
            portEXIT_CRITICAL(&s_mux);
            if (!requeued) {
                s_tx_err++;
                ESP_LOGW(TAG, "ELRS associated-STA 80211 tx failed (%d)", (int)tx_err);
            }
        }
        return true;
    }

    // Unassociated STA mode (USB / BLE Hubs): use esp_wifi_set_mac + 1 Mbps esp_now_send.
    uint8_t orig_mac[6] = {0};
    esp_wifi_get_mac(WIFI_IF_STA, orig_mac);

    bool hopped = false;
    if (orig_ch != ELRS_ESPNOW_CHANNEL) {
        if (esp_wifi_set_channel(ELRS_ESPNOW_CHANNEL, WIFI_SECOND_CHAN_NONE) == ESP_OK) {
            hopped = true;
        }
    }

    esp_err_t mac_err = esp_wifi_set_mac(WIFI_IF_STA, item.uid);
    if (mac_err != ESP_OK) {
        esp_err_t tx_err = send_raw_espnow_action(WIFI_IF_STA, item.uid, item.frame, item.len);
        ets_delay_us(300);
        if (hopped) {
            (void)esp_wifi_set_channel(orig_ch, orig_sec);
        }
        if (tx_err == ESP_OK) {
            s_tx_ok++;
        } else {
            s_tx_err++;
            ESP_LOGW(TAG, "ELRS STA 80211 fallback tx failed (mac=%d tx=%d)", (int)mac_err, (int)tx_err);
        }
        return true;
    }

    esp_now_peer_info_t peer = {0};
    memcpy(peer.peer_addr, item.uid, 6);
    peer.channel = 0;
    peer.ifidx = WIFI_IF_STA;
    peer.encrypt = false;
    bool added_peer = false;
    if (!esp_now_is_peer_exist(item.uid)) {
        if (esp_now_add_peer(&peer) == ESP_OK) {
            added_peer = true;
        }
    }

    esp_now_rate_config_t rcfg = {
        .phymode = WIFI_PHY_MODE_11B,
        .rate = WIFI_PHY_RATE_1M_L,
        .ersu = false,
        .dcm = false,
    };
    (void)esp_now_set_peer_rate_config(item.uid, &rcfg);

    esp_err_t tx_err = esp_now_send(item.uid, item.frame, item.len);
    if (tx_err == ESP_OK) {
        s_tx_ok++;
    } else {
        s_tx_err++;
        ESP_LOGW(TAG, "ELRS OSD tx failed (tx=%d)", (int)tx_err);
    }

    ets_delay_us(400);

    if (added_peer) {
        esp_now_del_peer(item.uid);
    }
    esp_wifi_set_mac(WIFI_IF_STA, orig_mac);
    if (hopped) {
        esp_wifi_set_channel(orig_ch, orig_sec);
    }
    return true;
}

bool slaprf_elrs_osd_has_pending(void) {
    bool pending = false;
    const int64_t now_us = esp_timer_get_time();
    portENTER_CRITICAL(&s_mux);
    if (s_q != NULL && s_q_count > 0) {
        pending = true;
    } else if (s_uid_mask != 0 && s_deferred != NULL && s_retry != NULL) {
        for (uint8_t i = 0; i < 8U; i++) {
            if ((s_uid_mask & (1U << i)) == 0) continue;
            if (s_deferred[i].valid && now_us >= s_cross_hold_until_us[i]) {
                pending = true;
                break;
            }
            if (s_auto_clear_us[i] > 0 && now_us >= s_auto_clear_us[i]) {
                pending = true;
                break;
            }
            if (s_retry[i].mode != ELRS_RETRY_NONE && s_retry[i].retries_left > 0 && now_us >= s_retry[i].next_retry_us) {
                pending = true;
                break;
            }
        }
    }
    portEXIT_CRITICAL(&s_mux);
    return pending;
}

void slaprf_elrs_osd_get_status(slaprf_elrs_osd_status_t *out) {
    if (!out) return;
    memset(out, 0, sizeof(*out));
    uint8_t ch = 0;
    wifi_second_chan_t sec = WIFI_SECOND_CHAN_NONE;
    (void)esp_wifi_get_channel(&ch, &sec);

    wifi_mode_t wmode = WIFI_MODE_STA;
    (void)esp_wifi_get_mode(&wmode);
    bool ch_ok = (ch == ELRS_ESPNOW_CHANNEL);
    if (!ch_ok && (wmode == WIFI_MODE_STA || wmode == WIFI_MODE_APSTA)) {
        wifi_ap_record_t ap_info;
        if (esp_wifi_sta_get_ap_info(&ap_info) != ESP_OK) {
            // Unassociated STA can hop to Channel 1 per packet even when Hub Group is 2/3 (Ch 6/11)
            ch_ok = true;
        }
    }

    portENTER_CRITICAL(&s_mux);
    out->tx_ok = s_tx_ok;
    out->tx_err = s_tx_err;
    out->q_depth = s_q_count;
    out->uid_mask = s_uid_mask;
    out->tx_uid_mask = s_tx_uid_mask;
    out->default_row = s_default_row;
    out->wifi_ch = ch;
    out->ch_ok = ch_ok;
    portEXIT_CRITICAL(&s_mux);
}

static bool parse_uid_hex12(const char *s, uint8_t uid[6]) {
    if (!s || strlen(s) != 12U) return false;
    for (int i = 0; i < 6; i++) {
        unsigned bv = 0;
        char pair[3] = { s[i * 2], s[i * 2 + 1], '\0' };
        char *endp = NULL;
        bv = (unsigned)strtoul(pair, &endp, 16);
        if (!endp || *endp != '\0') return false;
        uid[i] = (uint8_t)bv;
    }
    return true;
}

static bool is_clear_tok(const char *s) {
    return s && (strcmp(s, "CLEAR") == 0 || strcmp(s, "OFF") == 0 || strcmp(s, "NONE") == 0);
}

bool slaprf_elrs_osd_handle_console(const char *line, char *reply, size_t reply_cap) {
    if (!line || !reply || reply_cap == 0) return false;

    if (strncmp(line, "ELRSUID ", 8) == 0) {
        // Usage:
        //   ELRSUID <slot 1..8> <vrx_12hex|CLEAR> [tx_12hex|CLEAR]
        //   ELRSUID <slot 1..8> TX <tx_12hex|CLEAR>
        unsigned slot = 0;
        char arg1[32] = {0};
        char arg2[32] = {0};
        int n = sscanf(line + 8, "%u %31s %31s", &slot, arg1, arg2);
        if (n >= 2 && slot >= 1U && slot <= 8U) {
            if (strcmp(arg1, "TX") == 0 && n == 3) {
                if (is_clear_tok(arg2)) {
                    slaprf_elrs_osd_set_tx_uid((uint8_t)slot, NULL, false);
                    snprintf(reply, reply_cap,
                             "@{\"t\":\"ok\",\"cmd\":\"elrsuid\",\"slot\":%u,\"txEnabled\":false}\n", slot);
                    return true;
                }
                uint8_t tx_uid[6] = {0};
                if (parse_uid_hex12(arg2, tx_uid)) {
                    slaprf_elrs_osd_set_tx_uid((uint8_t)slot, tx_uid, true);
                    snprintf(reply, reply_cap,
                             "@{\"t\":\"ok\",\"cmd\":\"elrsuid\",\"slot\":%u,\"txUid\":\"%02X%02X%02X%02X%02X%02X\"}\n",
                             slot, tx_uid[0] & ~1U, tx_uid[1], tx_uid[2], tx_uid[3], tx_uid[4], tx_uid[5]);
                    return true;
                }
                snprintf(reply, reply_cap, "@{\"t\":\"err\",\"msg\":\"bad tx uid hex\"}\n");
                return true;
            }

            bool vrx_ok = false;
            bool vrx_en = false;
            uint8_t vrx_uid[6] = {0};
            if (is_clear_tok(arg1)) {
                vrx_ok = true;
                vrx_en = false;
            } else if (parse_uid_hex12(arg1, vrx_uid)) {
                vrx_ok = true;
                vrx_en = true;
            }
            if (!vrx_ok) {
                snprintf(reply, reply_cap,
                         "@{\"t\":\"err\",\"msg\":\"usage: ELRSUID <1..8> <12hex|CLEAR> [tx_12hex|CLEAR]\"}\n");
                return true;
            }

            bool tx_en = false;
            uint8_t tx_uid[6] = {0};
            if (n >= 3 && !is_clear_tok(arg2)) {
                if (!parse_uid_hex12(arg2, tx_uid)) {
                    snprintf(reply, reply_cap, "@{\"t\":\"err\",\"msg\":\"bad tx uid hex\"}\n");
                    return true;
                }
                tx_en = true;
            }

            slaprf_elrs_osd_set_uid((uint8_t)slot, vrx_en ? vrx_uid : NULL, vrx_en);
            slaprf_elrs_osd_set_tx_uid((uint8_t)slot, tx_en ? tx_uid : NULL, tx_en);
            if (!vrx_en && !tx_en) {
                snprintf(reply, reply_cap,
                         "@{\"t\":\"ok\",\"cmd\":\"elrsuid\",\"slot\":%u,\"enabled\":false}\n", slot);
            } else {
                char vrx_str[13] = "";
                char tx_str[13] = "";
                if (vrx_en) {
                    snprintf(vrx_str, sizeof(vrx_str), "%02X%02X%02X%02X%02X%02X",
                             vrx_uid[0] & ~1U, vrx_uid[1], vrx_uid[2], vrx_uid[3], vrx_uid[4], vrx_uid[5]);
                }
                if (tx_en) {
                    snprintf(tx_str, sizeof(tx_str), "%02X%02X%02X%02X%02X%02X",
                             tx_uid[0] & ~1U, tx_uid[1], tx_uid[2], tx_uid[3], tx_uid[4], tx_uid[5]);
                }
                snprintf(reply, reply_cap,
                         "@{\"t\":\"ok\",\"cmd\":\"elrsuid\",\"slot\":%u,\"uid\":\"%s\",\"txUid\":\"%s\"}\n",
                         slot, vrx_str, tx_str);
            }
            return true;
        }
        snprintf(reply, reply_cap,
                 "@{\"t\":\"err\",\"msg\":\"usage: ELRSUID <1..8> <12hex|CLEAR> [tx_12hex|CLEAR]\"}\n");
        return true;
    }

    if (strcmp(line, "ELRSOSD?") == 0) {
        slaprf_elrs_osd_status_t st;
        slaprf_elrs_osd_get_status(&st);
        uint32_t retries = 0;
        portENTER_CRITICAL(&s_mux);
        retries = s_retry_passes;
        portEXIT_CRITICAL(&s_mux);
        snprintf(reply, reply_cap,
                 "@{\"t\":\"elrsosd\",\"txOk\":%lu,\"txErr\":%lu,\"qDepth\":%u,"
                 "\"retryPasses\":%lu,\"maxRetries\":%u,"
                 "\"uidMask\":\"0x%02X\",\"txUidMask\":\"0x%02X\",\"row\":%u,\"ch\":%u,\"chOk\":%s}\n",
                 (unsigned long)st.tx_ok, (unsigned long)st.tx_err, (unsigned)st.q_depth,
                 (unsigned long)retries, (unsigned)ELRS_OSD_MAX_RETRIES,
                 (unsigned)st.uid_mask, (unsigned)st.tx_uid_mask, (unsigned)st.default_row,
                 (unsigned)st.wifi_ch, st.ch_ok ? "true" : "false");
        return true;
    }

    if (strncmp(line, "ELRSOSD ", 8) == 0) {
        if (strncmp(line + 8, "ROW ", 4) == 0) {
            unsigned row = 0;
            if (sscanf(line + 12, "%u", &row) == 1 && row < 18U) {
                slaprf_elrs_osd_set_row((uint8_t)row);
                snprintf(reply, reply_cap, "@{\"t\":\"ok\",\"cmd\":\"elrsosd_row\",\"row\":%u}\n", row);
            } else {
                snprintf(reply, reply_cap, "@{\"t\":\"err\",\"msg\":\"usage: ELRSOSD ROW <0..17>\"}\n");
            }
            return true;
        }

        unsigned mask = 0;
        char sub[16] = {0};
        int consumed = 0;
        if (sscanf(line + 8, "%x %15s%n", &mask, sub, &consumed) >= 2) {
            const char *rest = line + 8 + consumed;
            while (*rest == ' ') rest++;
            int queued = 0;
            if (strcmp(sub, "TEXT") == 0) {
                unsigned row = 0, col = 0xFFU;
                int tcons = 0;
                if (sscanf(rest, "%u %u%n", &row, &col, &tcons) >= 2) {
                    const char *txt = rest + tcons;
                    while (*txt == ' ') txt++;
                    queued = slaprf_elrs_osd_enqueue_text((uint8_t)mask, (uint8_t)row, (uint8_t)col, true, txt, 0);
                }
            } else {
                unsigned mtype = 0;
                if (sscanf(sub, "%x", &mtype) == 1) {
                    uint8_t pl[48];
                    uint8_t plen = 0;
                    const char *p = rest;
                    while (*p && plen < sizeof(pl)) {
                        while (*p == ' ') p++;
                        if (!*p) break;
                        unsigned bv = 0;
                        if (sscanf(p, "%2x", &bv) == 1) {
                            pl[plen++] = (uint8_t)bv;
                            p += 2;
                        } else {
                            break;
                        }
                    }
                    queued = slaprf_elrs_osd_enqueue_event((uint8_t)mask, (uint8_t)mtype, pl, plen);
                }
            }
            snprintf(reply, reply_cap, "@{\"t\":\"ok\",\"cmd\":\"elrsosd\",\"queued\":%d}\n", queued);
            return true;
        }
        snprintf(reply, reply_cap, "@{\"t\":\"err\",\"msg\":\"usage: ELRSOSD <mask_hex> <type_hex|TEXT|ROW> ...\"}\n");
        return true;
    }

    return false;
}
