/**
 * wifi_net — Wi-Fi Hub bench link over UDP :5480.
 *
 * Timing contract (all calls from the superframe task except the net task itself):
 *   - wifi_net_tap() is the slaprf_forward_to_laptop() tap: it collects every 0xC5 frame of the
 *     current superframe as a 0x1E-framed record.
 *   - wifi_net_end_superframe() is called once per superframe at the start of Gap 1 (17.0 ms). It
 *     builds one telemetry datagram (header + last 3 superframes of telemetry + fresh HELLOs) and
 *     wakes the net task, which sends telemetry, services bench RX (DISCOVER?, SUB, UNSUB, CMD),
 *     and transmits console reply fragments before `tx_deadline_us`.
 *   - The net task never runs a socket call outside that window, so nothing is queued for TX while
 *     the radio is on 5.8 GHz.
 *
 * Telemetry datagram layout ("SRW1", little-endian):
 *   [0..3]   "SRW1"
 *   [4..7]   dgram_seq  u32  (+1 per telemetry datagram built; gaps = lost datagrams)
 *   [8..11]  hub_us     u32  (esp_timer low 32 bits when the datagram was built)
 *   [12..13] sf_seq     u16  (superframe counter of the newest telemetry included)
 *   [14]     flags      u8   (bit0 = contains fresh HELLO records)
 *   [15]     replay     u8   (number of superframes of telemetry included, oldest first)
 *   [16..]   0x1E records: superframes sf_seq-(replay-1) .. sf_seq, then fresh HELLOs
 *
 * Console / command reply datagram layout ("SRWC", little-endian):
 *   [0..3]   "SRWC"
 *   [4..7]   cmd_seq    u32  (matching `CMD <seq>` request, or 0 for async status/scan pushes)
 *   [8..9]   frag_idx   u16  (0-based fragment index)
 *   [10..11] frag_cnt   u16  (total fragments for this reply, >= 1)
 *   [12..15] hub_us     u32  (esp_timer low 32 bits when sent)
 *   [16..]   raw console bytes (@JSON lines and/or 160-byte SLAPRF02 readout)
 */
#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define WIFI_NET_PORT 5480

/** Create the UDP socket, register the net console sink, and start the Gap 1 net task. */
void wifi_net_start(const char *ssid, uint8_t channel, uint8_t subnet_octet, uint32_t fp,
                    const char *label, const uint8_t fw_ver[3]);

/** slaprf_forward_to_laptop() tap: queue one Hub/Spoke frame for the current superframe. */
void wifi_net_tap(const void *frame, uint32_t len);

/** Close the current superframe, build its datagram, and wake the net task (send before deadline). */
void wifi_net_end_superframe(uint16_t sf_seq, int64_t tx_deadline_us);

/** Solo Wi-Fi Gap 0 (no Spokes, no UDP lease): flush newly packed WebSocket telemetry and service mDNS/TCP. */
void wifi_net_service_gap0(int64_t tx_deadline_us);

/** True once after a bench subscriber joins or queries STATUS? (triggers cached HELLO replay). */
bool wifi_net_take_hello_request(void);

/** True while a UDP :5480 subscriber lease is active. */
bool wifi_net_has_udp_sub(void);

/** True while a browser WebSocket (:80) client is connected. */
bool wifi_net_has_ws_client(void);

/** True while a browser TCP socket is completing its HTTP -> WebSocket upgrade. */
bool wifi_net_ws_handshaking(void);

/** STATUS? extra JSON (",\"transport\":\"wifi\",\"wifi\":{...}"). */
int wifi_net_status_json(char *out, size_t cap);
