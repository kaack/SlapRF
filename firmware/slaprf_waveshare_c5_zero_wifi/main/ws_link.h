/**
 * ws_link: single-client WebSocket stream on TCP :80 (`ws://192.168.4.1/ws` or `ws://slaprf.local/ws`)
 * plus lightweight mDNS responder (`slaprf.local` and `slaprf-<fp4>.local`) for browser apps.
 */
#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifndef WS_LINK_PORT
#define WS_LINK_PORT 80
#endif

typedef void (*ws_link_cmd_fn)(const char *cmds);
typedef void (*ws_link_open_fn)(void);
typedef uint32_t (*ws_link_ip_fn)(void); // Current IPv4 in network byte order (or 0 if none)
typedef bool (*ws_link_busy_fn)(void);   // True when the single client slot is owned by UDP :5480

/** Allocate buffers and open the WebSocket (:80) and mDNS (:5353) sockets. */
bool ws_link_start(ws_link_cmd_fn on_cmd, ws_link_open_fn on_open, ws_link_ip_fn get_ip,
                   ws_link_busy_fn is_udp_busy, uint32_t fp);

/** Accept, handshake, answer mDNS, read commands, and flush queued bytes until `deadline_us`. */
void ws_link_service(int64_t deadline_us);

/** Queue raw stream bytes for the connected browser (dropped when no client or queue is full). */
void ws_link_push(const void *data, size_t len);

/** True while a browser holds an open WebSocket. */
bool ws_link_active(void);

/** True while an accepted TCP socket is completing its HTTP -> WebSocket upgrade. */
bool ws_link_handshaking(void);

/** Format `<ip>:ws` of the connected WebSocket client (empty string when none). */
void ws_link_peer(char *out, size_t cap);

/** STATUS? extra JSON fragment (`,"ws":{...}`). */
int ws_link_status_json(char *out, size_t cap);
