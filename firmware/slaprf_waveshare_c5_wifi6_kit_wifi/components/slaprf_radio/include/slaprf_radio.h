/**
 * slaprf_radio — hardware layer of the SlapRF firmware.
 *
 * The application (firmware/slaprf/main/main.c) owns the timing design: sweep rate, window size,
 * link choice, filters. This component owns "how do I talk to the XIAO ESP32-C5 hardware":
 * 2.4 GHz Wi-Fi / ESP-NOW, the Hub's USB relay to the laptop, sweep pacing, and the 5.8 GHz
 * RSSI measurement.
 */
#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* ---- Board ---------------------------------------------------------------------------------- */

/** Route the RF switch to the external U.FL antenna (XIAO ESP32-C5). */
void xiao_c5_select_ufl_antenna(void);

/** Battery voltage in mV, or 0 if unknown (the laptop then keeps its last value). */
uint16_t xiao_c5_read_battery_mv(void);

/* ---- 2.4 GHz link --------------------------------------------------------------------------- */

/** Restrict Wi-Fi to 2.4 GHz so the timer never transmits on 5.8 GHz FPV video channels. */
void slaprf_lock_wifi_band_2g4_only(void);

/** Bring up Wi-Fi + ESP-NOW on `channel` (1..13). `long_range` enables Espressif LR 500 kbps. */
void slaprf_init_2g4_radio(uint8_t channel, uint8_t long_range, uint8_t tx_power_qdbm);

/** Set the Hub course group (1 = H1 on ch 1, 2 = H2 on ch 6, 3 = H3 on ch 11; 0 defaults to 1). */
void slaprf_set_hub_group(uint8_t group);

/** Mark whether this node runs as a Hub (true) or Spoke (false) for ESP-NOW beacon filtering. */
void slaprf_set_is_hub(bool is_hub);

/** Active Hub course group (1..3). */
uint8_t slaprf_hub_group(void);

/** Default 2.4 GHz Wi-Fi channel for a Hub course group (1 -> 1, 2 -> 6, 3 -> 11). */
uint8_t slaprf_hub_group_channel(uint8_t group);

/** Set the ESP-NOW transmit PHY: "lr250", "lr500", "1m", "6m" or "mcs0" (persist: save to flash). */
bool slaprf_set_link_rate(const char *mode, bool persist);

/** Set max TX power in dBm (2..20) (persist: save to flash). */
bool slaprf_set_tx_power_dbm(int dbm, bool persist);

/** Boot: apply saved serial-console link settings, falling back to the firmware defaults. */
void slaprf_apply_link_settings(const char *default_rate, int8_t default_tx_power_qdbm);

/** Erase saved link settings and re-apply the firmware defaults. */
void slaprf_reset_link_settings(void);

/** Active TX power (quarter dBm) and whether rate/power come from saved settings. */
void slaprf_link_settings(int8_t *tx_power_qdbm, bool *saved);

/** Last received ESP-NOW frame's RSSI / rate / format, beacon and data frame counters, TX mode. */
void slaprf_link_stats(int8_t *rssi, uint8_t *rate, uint8_t *format, uint32_t *beacons, uint32_t *data,
                       const char **tx_mode);

/** Hub only: relay a frame (Spoke window, HELLO) to the laptop over USB. */
void slaprf_forward_to_laptop(const void *frame, uint32_t len);

/** Optional extra sink for every frame passed to slaprf_forward_to_laptop() (Wi-Fi Hub UDP stream). */
typedef void (*slaprf_frame_tap_fn)(const void *frame, uint32_t len);
void slaprf_set_laptop_frame_tap(slaprf_frame_tap_fn fn);

/**
 * Wi-Fi Hub: bring up a 2.4 GHz SoftAP (HT20, 11g/n, no 11b, no LR) on `channel` at
 * 192.168.<subnet_octet>.1/24 (DHCP offers no router/DNS) and ESP-NOW on the AP interface.
 * `pass` shorter than 8 bytes means an open network.
 */
void slaprf_init_2g4_radio_ap(uint8_t channel, uint8_t tx_power_qdbm, const char *ssid, const char *pass,
                              uint8_t subnet_octet);

/**
 * Wi-Fi Hub (Station mode): join an existing 2.4 GHz Wi-Fi network (WIFI_BAND_MODE_2G_ONLY,
 * WIFI_PS_NONE, DHCP) and run ESP-NOW on the STA interface. Waits up to `wait_ms` for initial
 * DHCP lease before returning so the 4-way handshake completes cleanly before 5.8 GHz sweeps start.
 */
void slaprf_init_2g4_radio_sta(uint8_t tx_power_qdbm, const char *ssid, const char *pass, uint32_t wait_ms);

/** Wi-Fi Hub: true when running in Station (Join Wi-Fi Network) mode rather than SoftAP mode. */
bool slaprf_wifi_is_sta_mode(void);

/** Wi-Fi Hub (Station mode): copy current IPv4 address string into `out`; returns true if assigned. */
bool slaprf_wifi_get_ip_str(char *out, size_t cap);

/** Wi-Fi Hub: active primary 2.4 GHz channel (1..13, or 0 if not yet associated). */
uint8_t slaprf_wifi_current_channel(void);

/** Wi-Fi Hub: number of associated stations (or 1/0 for AP link in STA mode), and RSSI (0 if none). */
int slaprf_ap_station_count(void);
int slaprf_ap_station_rssi(void);

/** Hub only: broadcast the sync beacon Spokes align their TDMA slots to. */
void slaprf_broadcast_hub_sync_beacon(uint8_t seq);

/** Spoke only: hop 2.4 GHz channels until the Hub's sync beacon is heard, then stay there. */
void slaprf_spoke_sync_to_hub_channel(void);

/** Spoke only: milliseconds since the last Hub sync beacon (UINT32_MAX if never heard). */
uint32_t slaprf_ms_since_hub_beacon(void);

/** Spoke only: copy out the 6-byte Wi-Fi STA MAC of the Hub whose sync beacon was heard. */
bool slaprf_hub_beacon_mac(uint8_t out_mac[6]);

/** Spoke only: Hub sync beacon's 5.8 GHz gain index for TDMA `slot` (2..7), or SLAPRF_RF58_DEFAULT_GAIN (38). */
uint8_t slaprf_spoke_beacon_gain(uint8_t slot);

/** Broadcast an ESP-NOW frame. */
void espnow_send(const void *frame, uint32_t len);

/** Wait up to `timeout_ms` for a received ESP-NOW frame; returns as soon as one arrives (0 on timeout). */
int espnow_wait(void *buf, uint32_t cap, uint32_t timeout_ms);

/** Pop one received ESP-NOW frame into `buf` (non-blocking). Returns its length, or 0. */
int espnow_poll(void *buf, uint32_t cap);

/* ---- 5.8 GHz sensing ------------------------------------------------------------------------ */

#define SLAPRF_RF58_DEFAULT_GAIN 38
#define SLAPRF_RF58_MIN_GAIN     12
#define SLAPRF_RF58_MAX_GAIN     68

/**
 * Prepare the 5 GHz raw-capture engine (forced gain, band calibration, boot capture check).
 * Call once after slaprf_init_2g4_radio(). Returns false if the boot capture check failed.
 */
bool slaprf_rf58_init(void);

/** Set the forced 5.8 GHz LNA/VGA receive gain index (clamped to [12, gain_max]). */
void slaprf_rf58_set_gain(int gain_index);

/** Current forced 5.8 GHz LNA/VGA receive gain index (default 38). */
int slaprf_rf58_get_gain(void);

/** Leave the 2.4 GHz link for a sweep: transmitter off, radio onto the 5 GHz band. */
void slaprf_rf58_enter(void);

/**
 * Band power (dBm, ~10 MHz around the carrier) at `center_freq_mhz` (5180..5917 MHz).
 * Only valid between slaprf_rf58_enter() and slaprf_rf58_leave().
 */
int8_t esp_sdr_measure_5g_channel_dbm(uint16_t center_freq_mhz);

/**
 * Band power at `center_freq_mhz` (5180..5917 MHz) integrated linearly across `avg_captures` (1..4)
 * back-to-back 1024-sample captures and encoded in 0.5 dB steps:
 *   0       = receiver off / invalid frequency
 *   1..255  = -127.5f + 0.5f * code (-127.0 .. 0.0 dBm)
 * Only valid between slaprf_rf58_enter() and slaprf_rf58_leave().
 */
uint8_t esp_sdr_measure_5g_channel_half_dbm(uint16_t center_freq_mhz, int avg_captures);

/**
 * Execute a complete 500 Hz multi-pass 5.8 GHz sweep across `ch_mhz[0..7]` within `budget_us`
 * (including slaprf_rf58_enter() and slaprf_rf58_leave()), combining up to 5 independent hopped
 * passes per channel via outlier-rejecting trimmed linear mean into `out_half_dbm[0..7]`.
 * Returns the number of sub-passes completed (1..5, or 0 when no channels are active).
 */
int slaprf_rf58_sweep_channels_half_dbm(const uint16_t ch_mhz[8], uint8_t out_half_dbm[8],
                                        int64_t sweep_start_us, uint32_t budget_us);

/** Number of 5.8 GHz sub-passes completed in the most recent slaprf_rf58_sweep_channels_half_dbm() call. */
int slaprf_rf58_last_sub_passes(void);

/** Sweep profiler: ",\"prof\":{...}" STATUS? member ([avgUs,maxUs,count] per stage), and reset. */
int slaprf_rf58_profile_json(char *out, size_t cap);
void slaprf_rf58_profile_reset(void);

/** Return to the 2.4 GHz link channel and re-enable the transmitter. */
void slaprf_rf58_leave(void);

/* ---- Timing --------------------------------------------------------------------------------- */

/** Microseconds since boot. */
int64_t slaprf_now_us(void);

/** Sleep (then spin for the last ~1.5 ms) until `t_us`; returns immediately if it has passed. */
void slaprf_sleep_until_us(int64_t t_us);

/** Spoke only: boot time (us) of the last Hub sync beacon heard, or 0. */
int64_t slaprf_last_hub_beacon_us(void);

/** Block until the next sweep tick (drift-free, `interval_us` apart). */
void slaprf_wait_for_next_sweep_tick(uint32_t interval_us);

/** Busy-wait `us` microseconds (TDMA slot offsets). */
void delay_microseconds(uint32_t us);

/* ---- USB debug console (web app Debug page) ---------------------------------------------- */

/**
 * Start the USB console: answers the flasher's "SLAPRF?" with the raw config block and serves
 * the Debug page (STATUS?, LIVE, SCAN, LOG, REBOOT; see slaprf_diag.c).
 */
void slaprf_diag_start(const volatile void *cfg, size_t len, uint8_t sweep_hz);

/** Legacy name for slaprf_diag_start() with a 50 Hz sweep rate. */
void slaprf_start_config_query_service(const volatile void *cfg, size_t len);

/** Report one finished sweep (8 channel readings and its duration) for STATUS? / LIVE. */
void slaprf_diag_sweep(const int8_t *dbm, uint32_t took_us);

/** Report the firmware's per-sweep time budget (us) so the Debug page can check sweep timing. */
void slaprf_diag_set_sweep_budget(uint32_t budget_us);

/** Report the TDMA slot this timer is using (1 = Hub). */
void slaprf_diag_set_slot(uint8_t slot);

/** Hub only: record a child Spoke that joined a TDMA slot (2..7) for STATUS? Network view. */
void slaprf_diag_note_spoke(uint8_t slot, uint32_t fp, const char *label);

/** Hub only: record a received telemetry frame from TDMA slot (2..7) for STATUS? Network view. */
void slaprf_diag_note_spoke_rx(uint8_t slot);

/** Hub only: record a full received Spoke window/single frame (slot, seq, 8-ch dBm) for STATUS? Network view. */
void slaprf_diag_note_spoke_frame(const uint8_t *frame, uint32_t len);

/** Hub only: forward a binary Hub/Spoke frame (HELLO, WINDOW, SINGLE) over USB serial to browser WASM clients. */
void slaprf_diag_forward_hub_frame(const void *frame, uint32_t len);

/** Run a pending SCAN (call from the main loop while the timer is on its 2.4 GHz gap). */
void slaprf_diag_service(void);

/**
 * Active frequency for channel index (5180..5917 MHz), or 0 when the channel slot is disabled
 * (either unchecked on the Debug page / Serial CHANNELS, or inactive in the Pilots list).
 */
uint16_t slaprf_diag_channel_mhz(int index, uint16_t configured);

/** Update the network-synced active pilot channel table (0 = slot disabled, 5180..5917 = active). */
void slaprf_diag_set_net_channels(const uint16_t freqs[8]);

/** Copy out the network-synced pilot channel table if one has been received from the laptop/Hub. */
bool slaprf_diag_get_net_channels(uint16_t out_freqs[8]);

/**
 * Hub only: copy out resolved 5.8 GHz gain indices for Spoke TDMA slots 2..7 (`out_gains[0..5]`).
 * Returns true if any slot differs from SLAPRF_RF58_DEFAULT_GAIN (38).
 */
bool slaprf_diag_get_spoke_slot_gains(uint8_t out_gains[6]);

/** Spoke only: apply 5.8 GHz gain received from the Hub's sync beacon unless overridden locally. */
void slaprf_diag_apply_spoke_beacon_gain(uint8_t gain);

/** False while the Debug page has switched the 5.8 GHz receiver off (RF 0). */
bool slaprf_diag_rf_enabled(void);

/** Spoke: an IDENTIFY frame for this board arrived (on = keep strobing ~1.5 s, off = stop now). */
void slaprf_diag_identify_rx(bool on);

/** Hub: call once per superframe; true when an IDENTIFY frame {fp, on} should go out now. */
bool slaprf_diag_identify_next_frame(uint32_t *fp, bool *on);

/**
 * Debug page continuous scan ("SCAN LIVE"): when active, measures the next chunk of the band
 * within `budget_us` and returns true; the caller then skips its pilot channels (readings -127).
 * Returns false (and does nothing) when no live scan is running.
 */
bool slaprf_diag_scan_live_step(uint32_t budget_us);

/** 5.8 GHz boot-check results for STATUS?. */
void slaprf_rf58_info(bool *ok, int *gain, int *gain_max, float *floor_db);

/**
 * Superframe scheduler health for STATUS? ("sched"): call once per sweep with how late the sweep
 * started versus its schedule (us), and with restarted=true when the loop fell behind and re-anchored.
 */
void slaprf_diag_note_schedule(int64_t late_us, bool restarted);

/** Optional extra JSON members appended to the STATUS? line (must start with ','; returns bytes written). */
typedef int (*slaprf_status_extra_fn)(char *out, size_t cap);
void slaprf_diag_set_status_extra(slaprf_status_extra_fn fn);

/** Optional network console output sink & attachment query (Wi-Fi Hub UDP :5480 command/status channel). */
typedef void (*slaprf_net_tx_fn)(const void *data, size_t len);
typedef bool (*slaprf_net_attached_fn)(void);
void slaprf_diag_set_net_console(slaprf_net_tx_fn tx_fn, slaprf_net_attached_fn attached_fn);

/** Execute one or more '\n'-separated console commands on behalf of the network transport, capturing replies via `capture_fn`. */
void slaprf_diag_exec_net_commands(const char *cmds, slaprf_net_tx_fn capture_fn);

/** True while a USB-C (or bridge UART) console host is actively attached. */
bool slaprf_diag_usb_attached(void);
#ifdef __cplusplus
}
#endif
