#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

// Compact Host -> Hub ELRS Backpack message types (1-byte opcode).
#define SLAPRF_OSD_CLEAR        0x01U
#define SLAPRF_OSD_ARMED        0x02U
#define SLAPRF_OSD_GO           0x03U
#define SLAPRF_OSD_LAST_LAP     0x04U
#define SLAPRF_OSD_FINISHED     0x05U
#define SLAPRF_OSD_STOP         0x06U
#define SLAPRF_OSD_CROSS        0x07U // zero-payload instant gate-pass indicator ("[ <drone> ]")
#define SLAPRF_OSD_COUNTDOWN    0x10U // payload: u8 seconds
#define SLAPRF_OSD_RANDOM_START 0x11U // payload: u8 max_seconds ("IN LESS THAN N")
#define SLAPRF_OSD_HOLESHOT     0x12U // payload: u16 ms
#define SLAPRF_OSD_LAP          0x20U // payload: u8 lap, u32 ms, u8 pos, u8 flags
#define SLAPRF_OSD_SECTOR       0x21U // payload: u8 gate, u16 ms
#define SLAPRF_OSD_RESULT       0x22U // payload: u8 pos, u8 laps, u32 total_ms
#define SLAPRF_OSD_BEEP         0x30U // payload: u16 duration_ms (MSP_SET_BUZZER 0x030B)
#define SLAPRF_OSD_SET_VTX      0x40U // payload: u8 ch_idx (0..47), u8 power, u8 pitmode (MSP_SET_VTX_CONFIG 0x0059)
#define SLAPRF_OSD_CUSTOM       0xFEU // payload: u8 row, u8 col (0xFF=center), u8 flags, char text[]

// Flags for SLAPRF_OSD_LAP
#define SLAPRF_OSD_LAP_FLAG_PB    0x01U
#define SLAPRF_OSD_LAP_FLAG_BEST  0x02U
#define SLAPRF_OSD_LAP_FLAG_FINAL 0x04U

// Flags for SLAPRF_OSD_CUSTOM
#define SLAPRF_OSD_CUSTOM_CLEAR   0x01U // Clear OSD before writing
#define SLAPRF_OSD_CUSTOM_DRAW    0x02U // Commit/draw immediately after writing
#define SLAPRF_OSD_CUSTOM_HOLD    0x04U // Hold on screen indefinitely (no auto-clear)

// Diagnostic status snapshot for ELRSOSD?
typedef struct {
    uint32_t tx_ok;
    uint32_t tx_err;
    uint8_t  q_depth;
    uint8_t  uid_mask;
    uint8_t  tx_uid_mask;
    uint8_t  default_row;
    uint8_t  wifi_ch;
    bool     ch_ok;
} slaprf_elrs_osd_status_t;

/** Set or clear the primary Goggles / VRX 6-byte ELRS Backpack UID for active slot (1..8). */
bool slaprf_elrs_osd_set_uid(uint8_t slot_1based, const uint8_t uid[6], bool enabled);

/** Set or clear an optional separate Radio TX Backpack 6-byte UID for active slot (1..8). */
bool slaprf_elrs_osd_set_tx_uid(uint8_t slot_1based, const uint8_t uid[6], bool enabled);

/** Set or read the default HDZero OSD row (0..17; default 0 = top row). */
void slaprf_elrs_osd_set_row(uint8_t row);
uint8_t slaprf_elrs_osd_get_row(void);

/** Enqueue an OSD text message for pilots matching `slot_mask` (bit 0 = slot 1). Pass col=0xFF to auto-center. */
int slaprf_elrs_osd_enqueue_text(uint8_t slot_mask, uint8_t row, uint8_t col, bool clear_first,
                                 const char *text, uint32_t auto_clear_ms);

/** Enqueue an HDZero goggle buzzer beep (MSP 0x030B) for pilots matching `slot_mask`. */
int slaprf_elrs_osd_enqueue_beep(uint8_t slot_mask, uint16_t duration_ms);

/** Enqueue a VTX channel change (MSP_SET_VTX_CONFIG 0x0059) to Goggles VRX and (if distinct) Radio TX Backpacks. */
int slaprf_elrs_osd_enqueue_vtx(uint8_t slot_mask, uint8_t ch_idx, uint8_t power, uint8_t pitmode);

/** Enqueue a predefined opcode (SLAPRF_OSD_*) with its compact binary parameters. */
int slaprf_elrs_osd_enqueue_event(uint8_t slot_mask, uint8_t msg_type, const uint8_t *payload, uint8_t payload_len);

/**
 * Call once per Hub Gap 1 (every 20 ms) while the 2.4 GHz radio is active and no Spokes are
 * transmitting. Sends at most one queued MSPv2 ESP-NOW frame on 2.4 GHz Channel 1 and restores
 * the Hub's MAC/channel immediately. Returns true if a frame was transmitted.
 */
bool slaprf_elrs_osd_service_gap1(void);

/** Return true if any ELRS OSD/VTX frame or expired auto-clear is waiting to transmit in Gap 1. */
bool slaprf_elrs_osd_has_pending(void);

/** Populate diagnostic status counters and 2.4 GHz channel readiness. */
void slaprf_elrs_osd_get_status(slaprf_elrs_osd_status_t *out);

/**
 * Parse and execute ELRSUID / ELRSOSD / ELRSOSD? console commands.
 * Returns true if `line` matched an ELRS command and writes a newline-terminated `@{"t":...}\n`
 * JSON reply into `reply`.
 */
bool slaprf_elrs_osd_handle_console(const char *line, char *reply, size_t reply_cap);

#ifdef __cplusplus
}
#endif
