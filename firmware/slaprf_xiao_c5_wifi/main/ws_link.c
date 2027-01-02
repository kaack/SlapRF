#include "ws_link.h"

#include <ctype.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "lwip/inet.h"
#include "lwip/sockets.h"
#include "mbedtls/base64.h"
#include "mbedtls/sha1.h"

static const char *TAG = "ws_link";

// Sized to leave >20 KB of free internal SRAM even on RMT RGB LED boards (Waveshare C5-Zero).
#define WS_OUT_CAP    2560  // ~0.8 s of 100 Hz Hub telemetry (3.2 KB/s) or a full STATUS?/BOOTLOG? line
#define WS_RX_CAP     896   // Browser HTTP Upgrade headers (~420 B) or masked client command frames
#define WS_CMD_CAP    320   // Assembled console command batch
#define WS_FRAME_MAX  512   // Compact TCP segments for reliable delivery even at -70 dBm STA RSSI
#define WS_MAX_FRAMES_PER_GAP 2 // Max 1 KB/superframe (50 KB/s) so esp_wifi TX buffers never starve
#define WS_PEND_CAP   (WS_FRAME_MAX + 4)
#define WS_GUID       "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
#define MDNS_PORT     5353
#define MDNS_GROUP    "224.0.0.251"

static int s_listen = -1;
static int s_cli = -1;
static int s_mdns = -1;
static uint32_t s_mdns_joined_ip;
static char s_fp_host[16]; // "slaprf-xxxx"
static char s_peer_ip[16];
static int64_t s_accept_us;
static volatile int64_t s_fast_until_us;
static bool s_open;
static volatile bool s_active;
static volatile bool s_handshaking;

static uint8_t *s_rx;
static uint16_t s_rx_len;
static char *s_cmd;
static uint16_t s_cmd_len;

static SemaphoreHandle_t s_out_lock;
static uint8_t *s_out;
static uint16_t s_out_len;

static uint8_t *s_pend;
static uint16_t s_pend_len;
static uint16_t s_pend_off;

static ws_link_cmd_fn s_on_cmd;
static ws_link_open_fn s_on_open;
static ws_link_ip_fn s_get_ip;
static ws_link_busy_fn s_is_udp_busy;
static TaskHandle_t s_service_task;

static volatile uint32_t s_stat_clients;
static volatile uint32_t s_stat_tx_bytes;
static volatile uint32_t s_stat_drops;
static volatile uint32_t s_stat_cmds;
static volatile int s_listen_err;

static void set_nonblock(int fd) {
    const int flags = fcntl(fd, F_GETFL, 0);
    fcntl(fd, F_SETFL, flags | O_NONBLOCK);
}

static void drop_client(const char *why) {
    if (s_cli >= 0) {
        struct linger lg = { .l_onoff = 1, .l_linger = 0 }; // RST immediately so lwIP frees TCP_PCB without TIME_WAIT buildup
        setsockopt(s_cli, SOL_SOCKET, SO_LINGER, &lg, sizeof(lg));
        close(s_cli);
        ESP_LOGW(TAG, "browser disconnected (%s)", why);
    }
    s_cli = -1;
    s_peer_ip[0] = '\0';
    s_accept_us = 0;
    s_fast_until_us = 0;
    s_open = false;
    s_active = false;
    s_handshaking = false;
    s_rx_len = 0;
    s_cmd_len = 0;
    s_pend_len = 0;
    s_pend_off = 0;
    if (s_out_lock && xSemaphoreTake(s_out_lock, pdMS_TO_TICKS(2)) == pdTRUE) {
        s_out_len = 0;
        xSemaphoreGive(s_out_lock);
    }
}

static void init_mdns_socket(void) {
    s_mdns = socket(AF_INET, SOCK_DGRAM, IPPROTO_IP);
    if (s_mdns < 0) return;
    const int one = 1;
    setsockopt(s_mdns, SOL_SOCKET, SO_REUSEADDR, &one, sizeof(one));
    struct sockaddr_in addr = {0};
    addr.sin_family = AF_INET;
    addr.sin_port = htons(MDNS_PORT);
    addr.sin_addr.s_addr = htonl(INADDR_ANY);
    if (bind(s_mdns, (struct sockaddr *)&addr, sizeof(addr)) < 0) {
        close(s_mdns);
        s_mdns = -1;
        return;
    }
    set_nonblock(s_mdns);
}

static void ensure_mdns_membership(uint32_t ip_nbo) {
    if (s_mdns < 0 || ip_nbo == 0 || ip_nbo == s_mdns_joined_ip) return;
    struct ip_mreq mreq = {0};
    mreq.imr_multiaddr.s_addr = inet_addr(MDNS_GROUP);
    mreq.imr_interface.s_addr = ip_nbo;
    setsockopt(s_mdns, IPPROTO_IP, IP_ADD_MEMBERSHIP, &mreq, sizeof(mreq));
    s_mdns_joined_ip = ip_nbo;
}

/** Decode a DNS QNAME (supporting RFC 1035 0xC0 compression pointers) into lowercase dotted text. */
static int read_dns_name(const uint8_t *pkt, int pkt_len, int pos, char *out, size_t out_cap) {
    size_t w = 0;
    int cur = pos, next_pos = -1, hops = 0;
    while (cur < pkt_len && hops < 8) {
        const uint8_t c = pkt[cur];
        if (c == 0) {
            if (next_pos < 0) next_pos = cur + 1;
            out[w] = '\0';
            return next_pos;
        }
        if ((c & 0xC0) == 0xC0) {
            if (cur + 1 >= pkt_len) return -1;
            if (next_pos < 0) next_pos = cur + 2;
            cur = ((c & 0x3F) << 8) | pkt[cur + 1];
            hops++;
            continue;
        }
        if ((c & 0xC0) != 0 || cur + 1 + c > pkt_len) return -1;
        if (w > 0 && w + 1 < out_cap) out[w++] = '.';
        for (uint8_t i = 0; i < c; i++) {
            if (w + 1 < out_cap) out[w++] = (char)tolower((unsigned char)pkt[cur + 1 + i]);
        }
        cur += 1 + c;
    }
    return -1;
}

static int encode_dns_local_name(uint8_t *dst, const char *host_label) {
    const size_t hlen = strlen(host_label);
    int w = 0;
    dst[w++] = (uint8_t)hlen;
    memcpy(dst + w, host_label, hlen);
    w += (int)hlen;
    dst[w++] = 5;
    memcpy(dst + w, "local", 5);
    w += 5;
    dst[w++] = 0;
    return w;
}

static void service_mdns(void) {
    if (s_mdns < 0 || s_get_ip == NULL) return;
    const uint32_t my_ip = s_get_ip();
    if (my_ip == 0) return;
    ensure_mdns_membership(my_ip);

    uint8_t q[320];
    for (int guard = 0; guard < 4; guard++) {
        struct sockaddr_in from;
        socklen_t flen = sizeof(from);
        const int n = recvfrom(s_mdns, q, sizeof(q), MSG_DONTWAIT, (struct sockaddr *)&from, &flen);
        if (n < 18) break;
        const uint16_t flags = ((uint16_t)q[2] << 8) | q[3];
        const uint16_t qdcount = ((uint16_t)q[4] << 8) | q[5];
        if ((flags & 0x8000U) != 0 || qdcount == 0) continue;

        const char *matched_label = NULL;
        bool unicast_reply = (ntohs(from.sin_port) != MDNS_PORT);
        int pos = 12;
        for (uint16_t qi = 0; qi < qdcount && qi < 8 && pos < n; qi++) {
            char qname[64] = {0};
            pos = read_dns_name(q, n, pos, qname, sizeof(qname));
            if (pos < 0 || pos + 4 > n) break;
            const uint16_t qtype = ((uint16_t)q[pos] << 8) | q[pos + 1];
            const uint16_t qclass = ((uint16_t)q[pos + 2] << 8) | q[pos + 3];
            pos += 4;
            if (strcmp(qname, "slaprf.local") == 0) {
                if (qtype == 1 || qtype == 28 || qtype == 255) {
                    matched_label = "slaprf";
                    if (qclass & 0x8000U) unicast_reply = true;
                }
            } else {
                char fp_full[24];
                snprintf(fp_full, sizeof(fp_full), "%s.local", s_fp_host);
                if (strcmp(qname, fp_full) == 0 && (qtype == 1 || qtype == 28 || qtype == 255)) {
                    matched_label = s_fp_host;
                    if (qclass & 0x8000U) unicast_reply = true;
                }
            }
        }
        if (matched_label == NULL) continue;

        // Reply with A record + RFC 6762 §6.1 NSEC record (stating only TYPE A exists) so dual-stack
        // resolvers (macOS mDNSResponder, Chrome, Node, Android) never stall waiting for AAAA!
        uint8_t ans[160];
        int a = 0;
        ans[a++] = q[0]; ans[a++] = q[1];
        ans[a++] = 0x84; ans[a++] = 0x00; // QR=1, AA=1
        ans[a++] = 0; ans[a++] = 0;       // QDCOUNT = 0
        ans[a++] = 0; ans[a++] = 1;       // ANCOUNT = 1 (A)
        ans[a++] = 0; ans[a++] = 0;       // NSCOUNT = 0
        ans[a++] = 0; ans[a++] = 1;       // ARCOUNT = 1 (NSEC)

        const int name_off = a;
        a += encode_dns_local_name(ans + a, matched_label);
        ans[a++] = 0x00; ans[a++] = 0x01; // TYPE A
        ans[a++] = 0x80; ans[a++] = 0x01; // CLASS IN + cache-flush
        ans[a++] = 0; ans[a++] = 0; ans[a++] = 0; ans[a++] = 120; // TTL 120 s
        ans[a++] = 0; ans[a++] = 4;       // RDLENGTH 4
        memcpy(ans + a, &my_ip, 4);
        a += 4;

        // Additional NSEC RR pointing to name_off (0xC000 | name_off), bitmap: window 0, len 1, 0x40 (bit 1 = A)
        ans[a++] = (uint8_t)(0xC0 | (name_off >> 8));
        ans[a++] = (uint8_t)(name_off & 0xFF);
        ans[a++] = 0x00; ans[a++] = 47;   // TYPE NSEC
        ans[a++] = 0x80; ans[a++] = 0x01; // CLASS IN + cache-flush
        ans[a++] = 0; ans[a++] = 0; ans[a++] = 0; ans[a++] = 120; // TTL 120 s
        ans[a++] = 0; ans[a++] = 5;       // RDLENGTH = 2 (next domain ptr) + 3 (bitmap)
        ans[a++] = (uint8_t)(0xC0 | (name_off >> 8));
        ans[a++] = (uint8_t)(name_off & 0xFF);
        ans[a++] = 0x00; ans[a++] = 0x01; ans[a++] = 0x40;

        struct sockaddr_in mcast = {0};
        mcast.sin_family = AF_INET;
        mcast.sin_port = htons(MDNS_PORT);
        mcast.sin_addr.s_addr = inet_addr(MDNS_GROUP);
        sendto(s_mdns, ans, (size_t)a, MSG_DONTWAIT, (const struct sockaddr *)&mcast, sizeof(mcast));
        if (unicast_reply) {
            sendto(s_mdns, ans, (size_t)a, MSG_DONTWAIT, (const struct sockaddr *)&from, sizeof(from));
        }
    }
}

bool ws_link_start(ws_link_cmd_fn on_cmd, ws_link_open_fn on_open, ws_link_ip_fn get_ip,
                   ws_link_busy_fn is_udp_busy, uint32_t fp) {
    s_on_cmd = on_cmd;
    s_on_open = on_open;
    s_get_ip = get_ip;
    s_is_udp_busy = is_udp_busy;
    snprintf(s_fp_host, sizeof(s_fp_host), "slaprf-%04lx", (unsigned long)(fp & 0xFFFFUL));

    s_out_lock = xSemaphoreCreateMutex();
    s_rx = malloc(WS_RX_CAP);
    s_cmd = malloc(WS_CMD_CAP);
    s_out = malloc(WS_OUT_CAP);
    s_pend = malloc(WS_PEND_CAP);
    if (!s_out_lock || !s_rx || !s_cmd || !s_out || !s_pend) {
        ESP_LOGE(TAG, "out of memory for WebSocket buffers");
        free(s_rx);
        free(s_cmd);
        free(s_out);
        free(s_pend);
        s_rx = NULL;
        s_cmd = NULL;
        s_out = NULL;
        s_pend = NULL;
        s_listen_err = -1;
        return false;
    }

    s_listen = socket(AF_INET, SOCK_STREAM, IPPROTO_IP);
    if (s_listen < 0) {
        s_listen_err = errno;
        ESP_LOGE(TAG, "socket: errno %d", s_listen_err);
        return false;
    }
    const int one = 1;
    setsockopt(s_listen, SOL_SOCKET, SO_REUSEADDR, &one, sizeof(one));
    struct sockaddr_in addr = {0};
    addr.sin_family = AF_INET;
    addr.sin_port = htons(WS_LINK_PORT);
    addr.sin_addr.s_addr = htonl(INADDR_ANY);
    if (bind(s_listen, (struct sockaddr *)&addr, sizeof(addr)) < 0 || listen(s_listen, 3) < 0) {
        s_listen_err = errno;
        ESP_LOGE(TAG, "bind/listen :%d: errno %d", WS_LINK_PORT, s_listen_err);
        close(s_listen);
        s_listen = -1;
        return false;
    }
    set_nonblock(s_listen);
    init_mdns_socket();
    return true;
}

bool ws_link_active(void) {
    return s_active;
}

bool ws_link_handshaking(void) {
    return s_handshaking || (s_active && esp_timer_get_time() < s_fast_until_us);
}

void ws_link_peer(char *out, size_t cap) {
    if (!out || cap == 0) return;
    if (s_active && s_peer_ip[0] != '\0') {
        snprintf(out, cap, "%s:ws", s_peer_ip);
    } else {
        out[0] = '\0';
    }
}

void ws_link_push(const void *data, size_t len) {
    if (!s_active || data == NULL || len == 0 || s_out == NULL) return;
    const TickType_t wait = (xTaskGetCurrentTaskHandle() == s_service_task) ? pdMS_TO_TICKS(2) : 0;
    if (xSemaphoreTake(s_out_lock, wait) != pdTRUE) {
        s_stat_drops++;
        return;
    }
    if ((size_t)s_out_len + len <= WS_OUT_CAP) {
        memcpy(s_out + s_out_len, data, len);
        s_out_len = (uint16_t)(s_out_len + len);
    } else {
        s_stat_drops++;
    }
    xSemaphoreGive(s_out_lock);
}

static void send_control(uint8_t opcode, const uint8_t *payload, uint8_t plen) {
    if (s_cli < 0 || s_pend_off < s_pend_len || plen > 125) return;
    uint8_t f[2 + 125];
    f[0] = (uint8_t)(0x80 | opcode);
    f[1] = plen;
    if (plen) memcpy(f + 2, payload, plen);
    send(s_cli, f, (size_t)2 + plen, MSG_DONTWAIT);
}

static const char *find_header(const char *req, const char *name) {
    const size_t nlen = strlen(name);
    for (const char *p = strstr(req, "\r\n"); p != NULL; p = strstr(p + 2, "\r\n")) {
        const char *line = p + 2;
        if (strncasecmp(line, name, nlen) == 0 && line[nlen] == ':') {
            line += nlen + 1;
            while (*line == ' ' || *line == '\t') line++;
            return line;
        }
    }
    return NULL;
}

static void reply_plain_and_close(const char *status, const char *body) {
    char resp[384];
    const int n = snprintf(resp, sizeof(resp),
                           "HTTP/1.1 %s\r\nContent-Type: text/plain\r\nContent-Length: %u\r\n"
                           "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Private-Network: true\r\n"
                           "Cache-Control: no-store\r\nConnection: close\r\n\r\n%s",
                           status, (unsigned)strlen(body), body);
    if (n > 0) send(s_cli, resp, (size_t)n, MSG_DONTWAIT);
    drop_client("plain HTTP request");
}

static bool handle_handshake(void) {
    s_rx[s_rx_len < WS_RX_CAP ? s_rx_len : WS_RX_CAP - 1] = '\0';
    char *req = (char *)s_rx;
    char *end = strstr(req, "\r\n\r\n");
    if (end == NULL) {
        if (s_rx_len >= WS_RX_CAP - 1) drop_client("oversized HTTP request");
        return false;
    }
    end[2] = '\0';

    if (strncmp(req, "OPTIONS ", 8) == 0) {
        const char *resp =
            "HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\n"
            "Access-Control-Allow-Methods: GET, OPTIONS\r\nAccess-Control-Allow-Headers: *\r\n"
            "Access-Control-Allow-Private-Network: true\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
        send(s_cli, resp, strlen(resp), MSG_DONTWAIT);
        drop_client("CORS preflight");
        return true;
    }

    const char *key = find_header(req, "Sec-WebSocket-Key");
    if (strncmp(req, "GET ", 4) != 0 || key == NULL) {
        reply_plain_and_close("200 OK",
                              "SlapRF gate timer. Open https://slaprf.fly and choose SlapRF (Wi-Fi) on the Timer page.\n");
        return true;
    }
    if (s_is_udp_busy && s_is_udp_busy()) {
        reply_plain_and_close("409 Conflict", "Timer is already in use by a UDP client.\n");
        return true;
    }
    char key_buf[64];
    size_t klen = 0;
    while (key[klen] && key[klen] != '\r' && key[klen] != ' ' && klen < 40) klen++;
    memcpy(key_buf, key, klen);
    memcpy(key_buf + klen, WS_GUID, sizeof(WS_GUID) - 1);
    klen += sizeof(WS_GUID) - 1;

    uint8_t digest[20];
    mbedtls_sha1((const unsigned char *)key_buf, klen, digest);
    unsigned char accept[32];
    size_t alen = 0;
    mbedtls_base64_encode(accept, sizeof(accept) - 1, &alen, digest, sizeof(digest));
    accept[alen] = '\0';

    char resp[220];
    const int n = snprintf(resp, sizeof(resp),
                           "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                           "Sec-WebSocket-Accept: %s\r\n\r\n",
                           (const char *)accept);
    if (send(s_cli, resp, (size_t)n, MSG_DONTWAIT) != n) {
        drop_client("handshake send failed");
        return true;
    }
    s_rx_len = 0;
    s_cmd_len = 0;
    s_pend_len = 0;
    s_pend_off = 0;
    if (xSemaphoreTake(s_out_lock, pdMS_TO_TICKS(2)) == pdTRUE) {
        s_out_len = 0;
        xSemaphoreGive(s_out_lock);
    }
    s_open = true;
    s_active = true;
    s_handshaking = false;
    s_fast_until_us = esp_timer_get_time() + 400000LL; // Fast 2.4 GHz window for initial STATUS?/initCmds() burst
    s_stat_clients++;
    ESP_LOGW(TAG, "browser connected over WebSocket");
    if (s_on_open) s_on_open();
    return true;
}

static void handle_frames(void) {
    uint16_t off = 0;
    while (s_cli >= 0 && s_rx_len - off >= 2) {
        const uint8_t *f = s_rx + off;
        const bool fin = (f[0] & 0x80) != 0;
        const uint8_t opcode = f[0] & 0x0F;
        const bool masked = (f[1] & 0x80) != 0;
        uint32_t plen = f[1] & 0x7F;
        uint16_t hdr = 2;
        if (plen == 126) {
            if (s_rx_len - off < 4) break;
            plen = ((uint32_t)f[2] << 8) | f[3];
            hdr = 4;
        } else if (plen == 127) {
            drop_client("frame too large");
            return;
        }
        if (!masked) {
            drop_client("unmasked client frame");
            return;
        }
        if (plen > WS_RX_CAP - 8) {
            drop_client("frame too large");
            return;
        }
        if ((uint32_t)(s_rx_len - off) < hdr + 4U + plen) break;
        const uint8_t *mask = f + hdr;
        uint8_t *p = (uint8_t *)f + hdr + 4;
        for (uint32_t i = 0; i < plen; i++) p[i] ^= mask[i & 3];

        if (opcode == 0x8) {
            send_control(0x8, NULL, 0);
            drop_client("close frame");
            return;
        }
        if (opcode == 0x9) {
            send_control(0xA, p, (uint8_t)(plen > 125 ? 125 : plen));
        } else if (opcode == 0x0 || opcode == 0x1 || opcode == 0x2) {
            if (s_cmd_len + plen < WS_CMD_CAP) {
                memcpy(s_cmd + s_cmd_len, p, plen);
                s_cmd_len = (uint16_t)(s_cmd_len + plen);
            } else {
                s_cmd_len = 0;
            }
            if (fin && s_cmd_len > 0) {
                s_cmd[s_cmd_len] = '\0';
                s_stat_cmds++;
                s_fast_until_us = esp_timer_get_time() + 220000LL;
                if (s_on_cmd) s_on_cmd(s_cmd);
                s_cmd_len = 0;
            }
        }
        off = (uint16_t)(off + hdr + 4 + plen);
    }
    if (s_cli >= 0 && off > 0) {
        memmove(s_rx, s_rx + off, s_rx_len - off);
        s_rx_len = (uint16_t)(s_rx_len - off);
    }
}

static void flush_out(int64_t deadline_us) {
    int frames_sent = 0;
    while (s_cli >= 0 && s_open && frames_sent < WS_MAX_FRAMES_PER_GAP && esp_timer_get_time() < deadline_us) {
        if (s_pend_off >= s_pend_len) {
            s_pend_len = 0;
            s_pend_off = 0;
            if (xSemaphoreTake(s_out_lock, 0) != pdTRUE) return;
            const uint16_t take = s_out_len > WS_FRAME_MAX ? WS_FRAME_MAX : s_out_len;
            if (take > 0) {
                uint16_t h = 0;
                s_pend[h++] = 0x82;
                if (take < 126) {
                    s_pend[h++] = (uint8_t)take;
                } else {
                    s_pend[h++] = 126;
                    s_pend[h++] = (uint8_t)(take >> 8);
                    s_pend[h++] = (uint8_t)take;
                }
                memcpy(s_pend + h, s_out, take);
                memmove(s_out, s_out + take, s_out_len - take);
                s_out_len = (uint16_t)(s_out_len - take);
                s_pend_len = (uint16_t)(h + take);
            }
            xSemaphoreGive(s_out_lock);
            if (take == 0) return;
        }
        const int r = send(s_cli, s_pend + s_pend_off, s_pend_len - s_pend_off, MSG_DONTWAIT);
        if (r > 0) {
            s_pend_off = (uint16_t)(s_pend_off + r);
            s_stat_tx_bytes += (uint32_t)r;
            if (s_pend_off >= s_pend_len) frames_sent++;
        } else if (r < 0 && (errno == EAGAIN || errno == EWOULDBLOCK || errno == ENOMEM || errno == EINTR)) {
            return; // lwIP returns ENOMEM (ERR_MEM) on MSG_DONTWAIT when TCP_SND_BUF is waiting for an ACK
        } else {
            drop_client("send failed");
            return;
        }
    }
}

void ws_link_service(int64_t deadline_us) {
    service_mdns();
    if (s_listen < 0) return;
    s_service_task = xTaskGetCurrentTaskHandle();

    for (int guard = 0; guard < 2; guard++) {
        struct sockaddr_in from;
        socklen_t flen = sizeof(from);
        const int fd = accept(s_listen, (struct sockaddr *)&from, &flen);
        if (fd < 0) break;
        if (s_cli >= 0) drop_client("replaced by a new browser");
        s_cli = fd;
        inet_ntoa_r(from.sin_addr, s_peer_ip, sizeof(s_peer_ip));
        s_accept_us = esp_timer_get_time();
        set_nonblock(s_cli);
        const int one = 1;
        setsockopt(s_cli, IPPROTO_TCP, TCP_NODELAY, &one, sizeof(one));
        const int tos = 0xA0;
        setsockopt(s_cli, IPPROTO_IP, IP_TOS, &tos, sizeof(tos));
        s_rx_len = 0;
        s_open = false;
        s_active = false;
        s_handshaking = true;
    }
    if (s_cli < 0) return;
    if (!s_open && s_accept_us > 0 && esp_timer_get_time() - s_accept_us > 3000000LL) {
        drop_client("handshake timeout");
        return;
    }

    if (s_rx_len < WS_RX_CAP - 1) {
        const int n = recv(s_cli, s_rx + s_rx_len, (size_t)(WS_RX_CAP - 1 - s_rx_len), MSG_DONTWAIT);
        if (n == 0) {
            drop_client("peer closed");
            return;
        }
        if (n < 0 && errno != EAGAIN && errno != EWOULDBLOCK) {
            drop_client("recv failed");
            return;
        }
        if (n > 0) s_rx_len = (uint16_t)(s_rx_len + n);
    }

    if (!s_open) {
        if (s_rx_len > 0) handle_handshake();
        if (!s_open) return;
    } else if (s_rx_len > 0) {
        handle_frames();
    }

    flush_out(deadline_us);
}

int ws_link_status_json(char *out, size_t cap) {
    return snprintf(out, cap,
                    ",\"ws\":{\"port\":%d,\"listen\":%s,\"err\":%d,\"open\":%s,\"clients\":%lu,\"txBytes\":%lu,\"drops\":%lu,\"cmds\":%lu}",
                    WS_LINK_PORT, s_listen >= 0 ? "true" : "false", s_listen_err,
                    s_active ? "true" : "false", (unsigned long)s_stat_clients,
                    (unsigned long)s_stat_tx_bytes, (unsigned long)s_stat_drops, (unsigned long)s_stat_cmds);
}
