/**
 * wifi_net — Wi-Fi Hub bench link over UDP :5480 (Phase 0 spike).
 *
 * Timing contract (all calls from the superframe task except the net task itself):
 *   - wifi_net_tap() is the slaprf_forward_to_laptop() tap: it collects every 0xC5 frame of the
 *     current superframe as a 0x1E-framed record.
 *   - wifi_net_end_superframe() is called once per superframe at the start of Gap 1 (17.0 ms). It
 *     builds one datagram (header + last 3 superframes of telemetry + fresh HELLOs) and wakes the
 *     net task, which sends it and services bench RX (DISCOVER?, SUB, UNSUB) before `tx_deadline_us`.
 *   - The net task never runs a socket call outside that window, so nothing is queued for TX while
 *     the radio is on 5.8 GHz.
 *
 * Datagram layout (little-endian):
 *   [0..3]   "SRW1"
 *   [4..7]   dgram_seq  u32  (+1 per datagram built; gaps = lost datagrams)
 *   [8..11]  hub_us     u32  (esp_timer low 32 bits when the datagram was built)
 *   [12..13] sf_seq     u16  (superframe counter of the newest telemetry included)
 *   [14]     flags      u8   (bit0 = contains fresh HELLO records)
 *   [15]     replay     u8   (number of superframes of telemetry included, oldest first)
 *   [16..]   0x1E records: superframes sf_seq-(replay-1) .. sf_seq, then fresh HELLOs
 */
#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define WIFI_NET_PORT 5480

/** Create the UDP socket and the net task (priority below the superframe task). */
void wifi_net_start(const char *ssid, uint8_t channel, uint8_t subnet_octet);

/** slaprf_forward_to_laptop() tap: queue one Hub/Spoke frame for the current superframe. */
void wifi_net_tap(const void *frame, uint32_t len);

/** Close the current superframe, build its datagram, and wake the net task (send before deadline). */
void wifi_net_end_superframe(uint16_t sf_seq, int64_t tx_deadline_us);

/** True once after a new bench subscriber joined (the Hub should replay its cached HELLOs). */
bool wifi_net_take_hello_request(void);

/** STATUS? extra JSON (",\"wifi\":{...}"). */
int wifi_net_status_json(char *out, size_t cap);
