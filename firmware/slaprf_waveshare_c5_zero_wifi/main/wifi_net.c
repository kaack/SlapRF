#include "wifi_net.h"

#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "lwip/inet.h"
#include "lwip/sockets.h"
#include "slaprf_radio.h"
#include "ws_link.h"

static const char *TAG = "wifi_net";

#define REPLAY_DEPTH      3
#define SF_TELEM_BYTES    512   // Hub + 6 Spokes 6-sample window frames (7 x 64 B = 448 B) per superframe
#define SF_FRESH_BYTES    320   // HELLO records (7 x 38 B = 266 B), sent once, never replayed
#define DGRAM_MAX         1460  // Stay below one 1472 B UDP MTU: never IP-fragmented
#define HEADER_LEN        16
#define CMD_REPLY_MAX     2304  // Fits BOOTLOG? (~2.2 KB) or STATUS? + SLAPRF? (~1.6 KB)
#define ASYNC_BUF_MAX     768   // SCAN LIVE / LOG 1 async console lines
#define CMD_FRAG_MAX      640   // Compact UDP chunks for reliable delivery on low-RSSI STA links
#define RX_DGRAM_MAX      384
#define LEASE_US          5000000LL
#define NET_TASK_PRIO     19    // Above lwIP tcpip_thread (18) so incoming RX never delays Gap 1 UDP TX past deadline
#define NET_TASK_STACK    4096  // WebSocket + UDP Gap 1 task (all large buffers live on heap)
#define FRAME_MAGIC_HELLO 0x5A

typedef struct {
    struct sockaddr_in addr;
    int64_t last_us;
    bool used;
} sub_t;

// ---- Superframe task side ----
// Large buffers live on the heap: static .bss must stay below the 0x40820000 IQ capture bank.
static uint8_t *s_cur_telem;              // [SF_TELEM_BYTES]
static uint16_t s_cur_telem_len;
static uint8_t *s_cur_fresh;              // [SF_FRESH_BYTES]
static uint16_t s_cur_fresh_len;
static uint8_t (*s_ring)[SF_TELEM_BYTES]; // [REPLAY_DEPTH]
static uint16_t s_ring_len[REPLAY_DEPTH];
static uint8_t s_ring_filled;
static uint32_t s_dgram_seq;
static uint8_t *s_dgram;                  // [DGRAM_MAX]
static uint16_t s_dgram_len;

// ---- Net task & console buffers (heap) ----
static uint8_t *s_cmd_reply;              // [CMD_REPLY_MAX]
static uint16_t s_cmd_reply_len;
static uint32_t s_last_cmd_seq;
static uint32_t s_cmd_send_seq;
static uint16_t s_cmd_frag_idx;
static uint16_t s_cmd_frag_cnt;
static bool s_cmd_send_pending;

static SemaphoreHandle_t s_async_lock;
static uint8_t *s_async_buf;              // [ASYNC_BUF_MAX]
static uint16_t s_async_len;
static uint8_t *s_srwc_pkt;               // [HEADER_LEN + CMD_FRAG_MAX]
static char *s_rx_buf;                    // [RX_DGRAM_MAX]

static TaskHandle_t s_task;
static int s_sock = -1;
static sub_t s_sub;
static volatile int s_sub_count;
static volatile bool s_hello_req;
static volatile int64_t s_tx_deadline_us;

static char s_ssid[33];
static char s_label[25];
static uint32_t s_fp;
static uint8_t s_fw_ver[3];
static uint8_t s_channel;
static uint8_t s_subnet;

// ---- Stats ----
static volatile uint32_t s_stat_dgrams;
static volatile uint32_t s_stat_srwc_dgrams;
static volatile uint32_t s_stat_send_err;
static volatile uint32_t s_stat_late_skip;
static volatile uint32_t s_stat_sf_overflow;
static volatile uint32_t s_stat_rx;
static volatile uint32_t s_stat_cmds;
static volatile uint32_t s_stat_tx_us_max;

static void append_record(uint8_t *buf, uint16_t *len, uint16_t cap, const uint8_t *frame, uint32_t flen) {
    if (*len + 2U + flen > cap) {
        s_stat_sf_overflow++;
        return;
    }
    buf[*len] = 0x1E;
    buf[*len + 1] = (uint8_t)flen;
    memcpy(buf + *len + 2, frame, flen);
    *len += (uint16_t)(2U + flen);
}

void wifi_net_tap(const void *frame, uint32_t len) {
    const uint8_t *f = (const uint8_t *)frame;
    if (s_cur_telem == NULL || f == NULL || len < 4 || len > 250) return;
    if (f[1] == FRAME_MAGIC_HELLO) {
        append_record(s_cur_fresh, &s_cur_fresh_len, SF_FRESH_BYTES, f, len);
    } else {
        append_record(s_cur_telem, &s_cur_telem_len, SF_TELEM_BYTES, f, len);
    }
}

static void put_u16(uint8_t *p, uint16_t v) {
    p[0] = (uint8_t)v;
    p[1] = (uint8_t)(v >> 8);
}

static void put_u32(uint8_t *p, uint32_t v) {
    p[0] = (uint8_t)v;
    p[1] = (uint8_t)(v >> 8);
    p[2] = (uint8_t)(v >> 16);
    p[3] = (uint8_t)(v >> 24);
}

static bool wifi_net_has_sub(void) {
    return s_sub_count > 0 || ws_link_active();
}

bool wifi_net_has_udp_sub(void) {
    return s_sub_count > 0;
}

bool wifi_net_has_ws_client(void) {
    return ws_link_active();
}

bool wifi_net_ws_handshaking(void) {
    return ws_link_handshaking();
}

static bool udp_sub_active_fresh(void) {
    if (!s_sub.used) return false;
    if (esp_timer_get_time() - s_sub.last_us > LEASE_US) return false;
    return true;
}

static void wifi_net_async_tx(const void *data, size_t len) {
    if (data != NULL && len > 0 && ws_link_active()) {
        ws_link_push(data, len); // Browser WebSocket gets the same async console stream
    }
    if (data == NULL || len == 0 || s_async_buf == NULL || s_async_lock == NULL || s_sub_count <= 0) {
        return;
    }
    if (xSemaphoreTake(s_async_lock, pdMS_TO_TICKS(2)) != pdTRUE) {
        return;
    }
    if (len > ASYNC_BUF_MAX) {
        data = (const uint8_t *)data + (len - ASYNC_BUF_MAX);
        len = ASYNC_BUF_MAX;
    }
    if ((size_t)s_async_len + len > ASYNC_BUF_MAX) {
        const size_t drop = ((size_t)s_async_len + len) - ASYNC_BUF_MAX;
        if (drop >= s_async_len) {
            s_async_len = 0;
        } else {
            memmove(s_async_buf, s_async_buf + drop, s_async_len - drop);
            s_async_len = (uint16_t)(s_async_len - drop);
        }
    }
    memcpy(s_async_buf + s_async_len, data, len);
    s_async_len = (uint16_t)(s_async_len + len);
    xSemaphoreGive(s_async_lock);
}

static void capture_cmd_bytes(const void *data, size_t len) {
    if (data == NULL || len == 0 || s_cmd_reply == NULL) return;
    const size_t room = CMD_REPLY_MAX - s_cmd_reply_len;
    const size_t copy_len = len < room ? len : room;
    if (copy_len > 0) {
        memcpy(s_cmd_reply + s_cmd_reply_len, data, copy_len);
        s_cmd_reply_len = (uint16_t)(s_cmd_reply_len + copy_len);
    }
}

void wifi_net_service_gap0(int64_t tx_deadline_us) {
    if (s_cur_telem == NULL || s_sub_count > 0) return;
    if (ws_link_active()) {
        if (s_cur_telem_len > 0) {
            ws_link_push(s_cur_telem, s_cur_telem_len);
            s_cur_telem_len = 0;
        }
        if (s_cur_fresh_len > 0) {
            ws_link_push(s_cur_fresh, s_cur_fresh_len);
            s_cur_fresh_len = 0;
        }
    }
    s_tx_deadline_us = tx_deadline_us;
    if (s_task) {
        xTaskNotify(s_task, 99U, eSetValueWithOverwrite);
    }
}

void wifi_net_end_superframe(uint16_t sf_seq, int64_t tx_deadline_us) {
    if (s_cur_telem == NULL) return;
    static uint8_t head = REPLAY_DEPTH - 1;
    if (s_cur_telem_len > 0) {
        head = (uint8_t)((head + 1) % REPLAY_DEPTH);
        memcpy(s_ring[head], s_cur_telem, s_cur_telem_len);
        s_ring_len[head] = s_cur_telem_len;
        if (s_ring_filled < REPLAY_DEPTH) s_ring_filled++;
    }

    const bool have_subs = s_sub_count > 0;
    int idx = -1;
    if (have_subs) {
        uint8_t *d = s_dgram;
        uint16_t n = HEADER_LEN;
        uint8_t replay = 0;
        for (int age = s_ring_filled - 1; age >= 0; age--) {
            const uint8_t r = (uint8_t)((head + REPLAY_DEPTH - age) % REPLAY_DEPTH);
            if (n + s_ring_len[r] + s_cur_fresh_len > DGRAM_MAX) continue;
            memcpy(d + n, s_ring[r], s_ring_len[r]);
            n += s_ring_len[r];
            replay++;
        }
        if (n + s_cur_fresh_len <= DGRAM_MAX) {
            memcpy(d + n, s_cur_fresh, s_cur_fresh_len);
            n += s_cur_fresh_len;
        }
        d[0] = 'S'; d[1] = 'R'; d[2] = 'W'; d[3] = '1';
        put_u32(d + 4, 0); // Sequence stamped at actual sendto() so lateSkip doesn't inflate lossPct
        put_u32(d + 8, (uint32_t)esp_timer_get_time());
        d[12] = (uint8_t)sf_seq;
        d[13] = (uint8_t)(sf_seq >> 8);
        d[14] = s_cur_fresh_len > 0 ? 1 : 0;
        d[15] = replay;
        s_dgram_len = n;
        idx = 0;
    }
    if (ws_link_active()) {
        // TCP is reliable, so the browser gets each superframe once (no replay ring), in the same
        // 0x1E-framed record format as the USB-C byte stream.
        if (s_cur_telem_len > 0) ws_link_push(s_cur_telem, s_cur_telem_len);
        if (s_cur_fresh_len > 0) ws_link_push(s_cur_fresh, s_cur_fresh_len);
    }
    s_cur_telem_len = 0;
    s_cur_fresh_len = 0;

    s_tx_deadline_us = tx_deadline_us;
    if (s_task) {
        xTaskNotify(s_task, (uint32_t)(idx + 1), eSetValueWithOverwrite);
    }
}

bool wifi_net_take_hello_request(void) {
    if (!s_hello_req) return false;
    s_hello_req = false;
    return true;
}

static void expire_stale_sub(int64_t now) {
    if (s_sub.used && now - s_sub.last_us > LEASE_US) {
        s_sub.used = false;
        s_sub_count = 0;
        s_cmd_send_pending = false;
        ESP_LOGW(TAG, "bench subscriber lease expired");
    }
}

static void reply_text(const struct sockaddr_in *to, const char *msg) {
    if (esp_timer_get_time() > s_tx_deadline_us) {
        s_stat_late_skip++;
        return;
    }
    sendto(s_sock, msg, strlen(msg), MSG_DONTWAIT, (const struct sockaddr *)to, sizeof(*to));
}

static void reply_busy_peer(const struct sockaddr_in *to, const char *peer) {
    char msg[88];
    snprintf(msg, sizeof(msg), "@{\"t\":\"err\",\"code\":\"BUSY\",\"peer\":\"%s\"}\n", peer ? peer : "");
    reply_text(to, msg);
}

static void reply_busy(const struct sockaddr_in *to) {
    char peer_ip[16] = {0};
    inet_ntoa_r(s_sub.addr.sin_addr, peer_ip, sizeof(peer_ip));
    reply_busy_peer(to, peer_ip);
}

static bool claim_or_refresh_sub(const struct sockaddr_in *from, int64_t now, bool *newly_claimed) {
    expire_stale_sub(now);
    if (ws_link_active()) {
        char ws_peer[24] = {0};
        ws_link_peer(ws_peer, sizeof(ws_peer));
        reply_busy_peer(from, ws_peer[0] ? ws_peer : "ws");
        return false;
    }
    if (s_sub.used && s_sub.addr.sin_addr.s_addr != from->sin_addr.s_addr) {
        reply_busy(from);
        return false;
    }
    const bool changed = !s_sub.used || s_sub.addr.sin_port != from->sin_port;
    s_sub.used = true;
    s_sub.addr = *from;
    s_sub.last_us = now;
    s_sub_count = 1;
    if (changed) {
        s_last_cmd_seq = 0;
        s_cmd_send_pending = false;
        s_hello_req = true;
        if (s_async_lock && xSemaphoreTake(s_async_lock, pdMS_TO_TICKS(2)) == pdTRUE) {
            s_async_len = 0;
            xSemaphoreGive(s_async_lock);
        }
        char ip[16];
        inet_ntoa_r(from->sin_addr, ip, sizeof(ip));
        ESP_LOGW(TAG, "bench subscriber %s:%u claimed lease", ip, (unsigned)ntohs(from->sin_port));
    }
    if (newly_claimed) *newly_claimed = changed;
    return true;
}

static void send_srwc_chunk(const struct sockaddr_in *to, uint32_t cmd_seq, uint16_t frag_idx,
                            uint16_t frag_cnt, const uint8_t *payload, uint16_t plen) {
    if (s_srwc_pkt == NULL) return;
    if (esp_timer_get_time() > s_tx_deadline_us) {
        s_stat_late_skip++;
        return;
    }
    s_srwc_pkt[0] = 'S'; s_srwc_pkt[1] = 'R'; s_srwc_pkt[2] = 'W'; s_srwc_pkt[3] = 'C';
    put_u32(s_srwc_pkt + 4, cmd_seq);
    put_u16(s_srwc_pkt + 8, frag_idx);
    put_u16(s_srwc_pkt + 10, frag_cnt);
    put_u32(s_srwc_pkt + 12, (uint32_t)esp_timer_get_time());
    if (plen > 0 && payload != NULL) {
        memcpy(s_srwc_pkt + HEADER_LEN, payload, plen);
    }
    const int r = sendto(s_sock, s_srwc_pkt, (size_t)HEADER_LEN + plen, MSG_DONTWAIT,
                         (const struct sockaddr *)to, sizeof(*to));
    if (r < 0) {
        s_stat_send_err++;
    } else {
        s_stat_srwc_dgrams++;
    }
}

static void exec_and_queue_cmd(uint32_t seq, const char *body) {
    if (seq == 0 || seq != s_last_cmd_seq) {
        s_stat_cmds++;
        s_cmd_reply_len = 0;
        slaprf_diag_exec_net_commands(body, capture_cmd_bytes);
        if (strstr(body, "STATUS?") != NULL) {
            s_hello_req = true;
        }
        s_last_cmd_seq = seq;
    }
    s_cmd_send_seq = seq;
    s_cmd_frag_idx = 0;
    s_cmd_frag_cnt = s_cmd_reply_len == 0
                         ? 1
                         : (uint16_t)((s_cmd_reply_len + CMD_FRAG_MAX - 1) / CMD_FRAG_MAX);
    s_cmd_send_pending = true;
}

static void format_wifi_ip(char *out, size_t cap) {
    if (slaprf_wifi_is_sta_mode()) {
        slaprf_wifi_get_ip_str(out, cap);
    } else {
        snprintf(out, cap, "192.168.%u.1", (unsigned)s_subnet);
    }
}

static uint32_t current_wifi_ip_nbo(void) {
    char ip[16] = {0};
    format_wifi_ip(ip, sizeof(ip));
    if (ip[0] == '\0' || strcmp(ip, "0.0.0.0") == 0) return 0;
    const uint32_t a = inet_addr(ip);
    return a == INADDR_NONE ? 0 : a;
}

static uint8_t current_wifi_channel(void) {
    const uint8_t ch = slaprf_wifi_current_channel();
    return ch ? ch : s_channel;
}

static void handle_rx(char *msg, int len, const struct sockaddr_in *from) {
    s_stat_rx++;
    msg[len] = '\0';
    const int64_t now = esp_timer_get_time();

    if (strncmp(msg, "DISCOVER?", 9) == 0 || strncmp(msg, "SLAPRF_DISCOVER?", 16) == 0) {
        expire_stale_sub(now);
        char sub_peer[24] = {0};
        int active_subs = s_sub_count;
        if (s_sub.used) {
            char ip[16] = {0};
            inet_ntoa_r(s_sub.addr.sin_addr, ip, sizeof(ip));
            snprintf(sub_peer, sizeof(sub_peer), "%s:%u", ip, (unsigned)ntohs(s_sub.addr.sin_port));
        } else if (ws_link_active()) {
            ws_link_peer(sub_peer, sizeof(sub_peer));
            active_subs = 1;
        }
        char my_ip[16] = {0};
        format_wifi_ip(my_ip, sizeof(my_ip));
        char buf[360];
        snprintf(buf, sizeof(buf),
                 "{\"proto\":\"slaprf_wifi_udp\",\"ver\":1,\"transport\":\"wifi\",\"wifiMode\":\"%s\",\"board\":\"xiao_c5\","
                 "\"fp\":\"%08lX\",\"label\":\"%s\",\"fw\":\"v%u.%u.%u\","
                 "\"ip\":\"%s\",\"port\":%d,\"wsPort\":%d,\"ssid\":\"%s\",\"channel\":%u,"
                 "\"stations\":%d,\"subs\":%d,\"maxClients\":1,\"tcpPeer\":\"%s\"}\n",
                 slaprf_wifi_is_sta_mode() ? "sta" : "ap",
                 (unsigned long)s_fp, s_label,
                 (unsigned)s_fw_ver[0], (unsigned)s_fw_ver[1], (unsigned)s_fw_ver[2],
                 my_ip, WIFI_NET_PORT, WS_LINK_PORT, s_ssid, (unsigned)current_wifi_channel(),
                 slaprf_ap_station_count(), active_subs, sub_peer);
        reply_text(from, buf);
        return;
    }

    if (strncmp(msg, "SUB", 3) == 0 && (msg[3] == '\0' || msg[3] == ' ' || msg[3] == '\r' || msg[3] == '\n')) {
        bool newly = false;
        if (claim_or_refresh_sub(from, now, &newly)) {
            reply_text(from, "@{\"t\":\"sub\",\"ok\":true}\n");
        }
        return;
    }

    if (strncmp(msg, "UNSUB", 5) == 0 && (msg[5] == '\0' || msg[5] == ' ' || msg[5] == '\r' || msg[5] == '\n')) {
        if (s_sub.used && s_sub.addr.sin_addr.s_addr == from->sin_addr.s_addr) {
            s_sub.used = false;
            s_sub_count = 0;
            s_cmd_send_pending = false;
            ESP_LOGW(TAG, "bench subscriber unsubscribed");
        }
        return;
    }

    if (strncmp(msg, "CMD ", 4) == 0) {
        if (!claim_or_refresh_sub(from, now, NULL)) {
            return;
        }
        char *endp = NULL;
        const uint32_t seq = (uint32_t)strtoul(msg + 4, &endp, 10);
        if (endp == msg + 4) {
            reply_text(from, "@{\"t\":\"err\",\"code\":\"BAD_CMD\"}\n");
            return;
        }
        while (*endp == ' ') endp++;
        if (*endp == '\r') endp++;
        if (*endp == '\n') endp++;
        exec_and_queue_cmd(seq, endp);
        return;
    }

    // Raw console fallback for manual UDP tools (nc -u 192.168.4.1 5480)
    if (!claim_or_refresh_sub(from, now, NULL)) {
        return;
    }
    exec_and_queue_cmd(0, msg);
}

static void ws_exec_cmds(const char *cmds) {
    s_stat_cmds++;
    slaprf_diag_exec_net_commands(cmds, ws_link_push);
    if (strstr(cmds, "STATUS?") != NULL) {
        s_hello_req = true;
    }
}

static void ws_on_open(void) {
    s_hello_req = true; // Replay cached HELLO records so the browser learns the timer slot at once
    if (s_async_lock && xSemaphoreTake(s_async_lock, pdMS_TO_TICKS(2)) == pdTRUE) {
        s_async_len = 0;
        xSemaphoreGive(s_async_lock);
    }
}

static void net_task(void *arg) {
    (void)arg;
    for (;;) {
        uint32_t note = 0;
        xTaskNotifyWait(0, UINT32_MAX, &note, portMAX_DELAY);
        const int64_t t0 = esp_timer_get_time();
        const int idx = (int)note - 1;

        // 1. Telemetry datagram to the active bench subscriber (highest priority).
        if (idx == 0 && s_sub.used) {
            if (esp_timer_get_time() > s_tx_deadline_us) {
                s_stat_late_skip++;
            } else {
                put_u32(s_dgram + 4, s_dgram_seq + 1U);
                const int r = sendto(s_sock, s_dgram, s_dgram_len, MSG_DONTWAIT,
                                     (const struct sockaddr *)&s_sub.addr, sizeof(s_sub.addr));
                if (r < 0) {
                    s_stat_send_err++;
                } else {
                    s_dgram_seq++;
                    s_stat_dgrams++;
                }
            }
        }

        // 2. Bench RX (discovery, keepalives, CMD) in Gap 1 before sending SRWC replies so newly
        //    received commands answer inside the same superframe (< 20 ms RTT).
        for (int guard = 0; guard < 8; guard++) {
            struct sockaddr_in from;
            socklen_t flen = sizeof(from);
            const int n = recvfrom(s_sock, s_rx_buf, RX_DGRAM_MAX - 1, MSG_DONTWAIT,
                                   (struct sockaddr *)&from, &flen);
            if (n <= 0) break;
            handle_rx(s_rx_buf, n, &from);
        }

        // 3. Pending CMD reply fragments (up to 2 fragments per Gap 1 window).
        if (s_cmd_send_pending && s_sub.used) {
            for (int sent = 0; sent < 2 && s_cmd_send_pending; sent++) {
                if (esp_timer_get_time() > s_tx_deadline_us) {
                    break;
                }
                const uint32_t off = (uint32_t)s_cmd_frag_idx * CMD_FRAG_MAX;
                uint16_t plen = 0;
                if (off < s_cmd_reply_len) {
                    const uint32_t rem = (uint32_t)s_cmd_reply_len - off;
                    plen = rem > CMD_FRAG_MAX ? CMD_FRAG_MAX : (uint16_t)rem;
                }
                send_srwc_chunk(&s_sub.addr, s_cmd_send_seq, s_cmd_frag_idx, s_cmd_frag_cnt,
                                s_cmd_reply + off, plen);
                s_cmd_frag_idx++;
                if (s_cmd_frag_idx >= s_cmd_frag_cnt) {
                    s_cmd_send_pending = false;
                }
            }
        } else if (s_sub.used && s_async_len > 0 && esp_timer_get_time() <= s_tx_deadline_us) {
            // 4. Async console stream (1 Hz pushed STATUS?, SCAN, LIVE) when no CMD reply is queued.
            if (xSemaphoreTake(s_async_lock, 0) == pdTRUE) {
                if (s_async_len > 0) {
                    const uint16_t plen = s_async_len > CMD_FRAG_MAX ? CMD_FRAG_MAX : s_async_len;
                    send_srwc_chunk(&s_sub.addr, 0, 0, 1, s_async_buf, plen);
                    if (plen >= s_async_len) {
                        s_async_len = 0;
                    } else {
                        memmove(s_async_buf, s_async_buf + plen, s_async_len - plen);
                        s_async_len = (uint16_t)(s_async_len - plen);
                    }
                }
                xSemaphoreGive(s_async_lock);
            }
        }

        // 5. Browser WebSocket (accept, commands, stream flush) in what is left of the window.
        ws_link_service(s_tx_deadline_us);

        // 6. Expire silent subscriber lease.
        expire_stale_sub(esp_timer_get_time());

        const uint32_t took = (uint32_t)(esp_timer_get_time() - t0);
        if (took > s_stat_tx_us_max) s_stat_tx_us_max = took;
    }
}

void wifi_net_start(const char *ssid, uint8_t channel, uint8_t subnet_octet, uint32_t fp,
                    const char *label, const uint8_t fw_ver[3]) {
    strncpy(s_ssid, ssid ? ssid : "", sizeof(s_ssid) - 1);
    s_channel = channel;
    s_subnet = subnet_octet;
    s_fp = fp;
    memset(s_label, 0, sizeof(s_label));
    if (label) {
        for (int i = 0; i < 24 && label[i]; i++) {
            const char c = label[i];
            s_label[i] = (c == '"' || c == '\\' || c < 0x20) ? '?' : c;
        }
    }
    if (s_label[0] == '\0') {
        strcpy(s_label, "H1");
    }
    if (fw_ver) {
        memcpy(s_fw_ver, fw_ver, 3);
    }

    s_async_lock = xSemaphoreCreateMutex();
    s_cur_telem = malloc(SF_TELEM_BYTES);
    s_cur_fresh = malloc(SF_FRESH_BYTES);
    s_ring = malloc(sizeof(*s_ring) * REPLAY_DEPTH);
    s_dgram = malloc(DGRAM_MAX);
    s_cmd_reply = malloc(CMD_REPLY_MAX);
    s_async_buf = malloc(ASYNC_BUF_MAX);
    s_srwc_pkt = malloc(HEADER_LEN + CMD_FRAG_MAX);
    s_rx_buf = malloc(RX_DGRAM_MAX);
    if (!s_async_lock || !s_cur_telem || !s_cur_fresh || !s_ring || !s_dgram ||
        !s_cmd_reply || !s_async_buf || !s_srwc_pkt || !s_rx_buf) {
        ESP_LOGE(TAG, "out of memory for UDP buffers");
        free(s_cur_telem);
        free(s_cur_fresh);
        free(s_ring);
        free(s_dgram);
        free(s_cmd_reply);
        free(s_async_buf);
        free(s_srwc_pkt);
        free(s_rx_buf);
        s_cur_telem = NULL;
        return;
    }

    s_sock = socket(AF_INET, SOCK_DGRAM, IPPROTO_IP);
    if (s_sock < 0) {
        ESP_LOGE(TAG, "socket: errno %d", errno);
        return;
    }
    struct sockaddr_in addr = {0};
    addr.sin_family = AF_INET;
    addr.sin_port = htons(WIFI_NET_PORT);
    addr.sin_addr.s_addr = htonl(INADDR_ANY);
    if (bind(s_sock, (struct sockaddr *)&addr, sizeof(addr)) < 0) {
        ESP_LOGE(TAG, "bind :%d: errno %d", WIFI_NET_PORT, errno);
        close(s_sock);
        s_sock = -1;
        return;
    }
    const int flags = fcntl(s_sock, F_GETFL, 0);
    fcntl(s_sock, F_SETFL, flags | O_NONBLOCK);
    // DSCP CS5 / WMM Video (AC_VI) so crowded Wi-Fi APs prioritize SlapRF UDP over best-effort traffic.
    const int tos = 0xA0;
    setsockopt(s_sock, IPPROTO_IP, IP_TOS, &tos, sizeof(tos));
    if (!ws_link_start(ws_exec_cmds, ws_on_open, current_wifi_ip_nbo, udp_sub_active_fresh, fp)) {
        ESP_LOGE(TAG, "WebSocket link unavailable; UDP bench link only");
    }
    slaprf_diag_set_net_console(wifi_net_async_tx, wifi_net_has_sub);
    xTaskCreate(net_task, "wifi_net", NET_TASK_STACK, NULL, NET_TASK_PRIO, &s_task);
}

int wifi_net_status_json(char *out, size_t cap) {
    char my_ip[16] = {0};
    format_wifi_ip(my_ip, sizeof(my_ip));
    int n = snprintf(out, cap,
                    ",\"transport\":\"wifi\",\"wifi\":{\"mode\":\"%s\",\"ssid\":\"%s\",\"ip\":\"%s\",\"ch\":%u,"
                    "\"stations\":%d,\"staRssi\":%d,\"subs\":%d,\"dgrams\":%lu,\"dgramSeq\":%lu,"
                    "\"srwcDgrams\":%lu,\"cmds\":%lu,\"sendErr\":%lu,\"lateSkip\":%lu,\"sfOverflow\":%lu,"
                    "\"rx\":%lu,\"netUsMax\":%lu}",
                    slaprf_wifi_is_sta_mode() ? "sta" : "ap",
                    s_ssid, my_ip, (unsigned)current_wifi_channel(), slaprf_ap_station_count(),
                    slaprf_ap_station_rssi(), s_sub_count, (unsigned long)s_stat_dgrams,
                    (unsigned long)s_dgram_seq, (unsigned long)s_stat_srwc_dgrams,
                    (unsigned long)s_stat_cmds, (unsigned long)s_stat_send_err,
                    (unsigned long)s_stat_late_skip, (unsigned long)s_stat_sf_overflow,
                    (unsigned long)s_stat_rx, (unsigned long)s_stat_tx_us_max);
    if (n > 0 && (size_t)n < cap) {
        n += ws_link_status_json(out + n, cap - (size_t)n);
    }
    return n;
}
