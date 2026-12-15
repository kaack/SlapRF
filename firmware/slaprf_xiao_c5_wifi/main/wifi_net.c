#include "wifi_net.h"

#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "lwip/inet.h"
#include "lwip/sockets.h"
#include "slaprf_radio.h"

static const char *TAG = "wifi_net";

#define REPLAY_DEPTH     3
#define SF_TELEM_BYTES   512   // Hub + 6 Spokes 6-sample window frames (7 x 64 B = 448 B) per superframe
#define SF_FRESH_BYTES   320   // HELLO records (7 x 38 B = 266 B), sent once, never replayed
#define DGRAM_MAX        1460  // Stay below one 1472 B UDP MTU: never IP-fragmented
#define HEADER_LEN       16
#define MAX_SUBS         2
#define LEASE_US         5000000LL
#define NET_TASK_PRIO    10
#define NET_TASK_STACK   4096
#define FRAME_MAGIC_HELLO 0x5A

typedef struct {
    struct sockaddr_in addr;
    int64_t last_us;
    bool used;
} sub_t;

// ---- Superframe task side ----
// Large buffers live on the heap: static .bss must stay below the 0x40820000 IQ capture bank.
static uint8_t *s_cur_telem;   // [SF_TELEM_BYTES]
static uint16_t s_cur_telem_len;
static uint8_t *s_cur_fresh;   // [SF_FRESH_BYTES]
static uint16_t s_cur_fresh_len;
static uint8_t (*s_ring)[SF_TELEM_BYTES]; // [REPLAY_DEPTH]
static uint16_t s_ring_len[REPLAY_DEPTH];
static uint8_t s_ring_filled;
static uint32_t s_dgram_seq;
static uint8_t (*s_dgram)[DGRAM_MAX];     // [2]
static uint16_t s_dgram_len[2];
static uint8_t s_dgram_w;

// ---- Net task side ----
static TaskHandle_t s_task;
static int s_sock = -1;
static sub_t s_subs[MAX_SUBS];
static volatile int s_sub_count;
static volatile bool s_hello_req;
static volatile int64_t s_tx_deadline_us;
static char s_ssid[33];
static uint8_t s_channel;
static uint8_t s_subnet;

// ---- Stats ----
static volatile uint32_t s_stat_dgrams;
static volatile uint32_t s_stat_send_err;
static volatile uint32_t s_stat_late_skip;
static volatile uint32_t s_stat_sf_overflow;
static volatile uint32_t s_stat_rx;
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

static void put_u32(uint8_t *p, uint32_t v) {
    p[0] = (uint8_t)v;
    p[1] = (uint8_t)(v >> 8);
    p[2] = (uint8_t)(v >> 16);
    p[3] = (uint8_t)(v >> 24);
}

void wifi_net_end_superframe(uint16_t sf_seq, int64_t tx_deadline_us) {
    if (s_cur_telem == NULL) return;
    // Close this superframe into the replay ring (free-running head, independent of sf_seq wrap).
    static uint8_t head = REPLAY_DEPTH - 1;
    head = (uint8_t)((head + 1) % REPLAY_DEPTH);
    memcpy(s_ring[head], s_cur_telem, s_cur_telem_len);
    s_ring_len[head] = s_cur_telem_len;
    if (s_ring_filled < REPLAY_DEPTH) s_ring_filled++;

    const bool have_subs = s_sub_count > 0;
    int idx = -1;
    if (have_subs) {
        uint8_t *d = s_dgram[s_dgram_w];
        uint16_t n = HEADER_LEN;
        uint8_t replay = 0;
        // Oldest first so every timer's sequence numbers stay increasing inside the datagram.
        for (int age = s_ring_filled - 1; age >= 0; age--) {
            const uint8_t r = (uint8_t)((head + REPLAY_DEPTH - age) % REPLAY_DEPTH);
            if (n + s_ring_len[r] + s_cur_fresh_len > DGRAM_MAX) continue; // Drop oldest replay if too big
            memcpy(d + n, s_ring[r], s_ring_len[r]);
            n += s_ring_len[r];
            replay++;
        }
        if (n + s_cur_fresh_len <= DGRAM_MAX) {
            memcpy(d + n, s_cur_fresh, s_cur_fresh_len);
            n += s_cur_fresh_len;
        }
        d[0] = 'S'; d[1] = 'R'; d[2] = 'W'; d[3] = '1';
        put_u32(d + 4, ++s_dgram_seq);
        put_u32(d + 8, (uint32_t)esp_timer_get_time());
        d[12] = (uint8_t)sf_seq;
        d[13] = (uint8_t)(sf_seq >> 8);
        d[14] = s_cur_fresh_len > 0 ? 1 : 0;
        d[15] = replay;
        s_dgram_len[s_dgram_w] = n;
        idx = s_dgram_w;
        s_dgram_w ^= 1;
    }
    s_cur_telem_len = 0;
    s_cur_fresh_len = 0;

    // Wake the net task every superframe (even with no subscriber) so bench RX is only ever
    // serviced in Gap 1.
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

static void reply(const struct sockaddr_in *to, const char *msg) {
    if (esp_timer_get_time() > s_tx_deadline_us) {
        s_stat_late_skip++;
        return;
    }
    sendto(s_sock, msg, strlen(msg), 0, (const struct sockaddr *)to, sizeof(*to));
}

static int find_sub(const struct sockaddr_in *a) {
    for (int i = 0; i < MAX_SUBS; i++) {
        if (s_subs[i].used && s_subs[i].addr.sin_addr.s_addr == a->sin_addr.s_addr &&
            s_subs[i].addr.sin_port == a->sin_port) {
            return i;
        }
    }
    return -1;
}

static void recount_subs(void) {
    int n = 0;
    for (int i = 0; i < MAX_SUBS; i++) n += s_subs[i].used ? 1 : 0;
    s_sub_count = n;
}

static void handle_rx(const char *msg, int len, const struct sockaddr_in *from) {
    s_stat_rx++;
    char line[64];
    const int n = len < (int)sizeof(line) - 1 ? len : (int)sizeof(line) - 1;
    memcpy(line, msg, n);
    line[n] = 0;
    char *nl = strpbrk(line, "\r\n");
    if (nl) *nl = 0;

    if (strcmp(line, "DISCOVER?") == 0 || strcmp(line, "SLAPRF_DISCOVER?") == 0) {
        char buf[256];
        snprintf(buf, sizeof(buf),
                 "{\"proto\":\"slaprf_wifi_udp\",\"ver\":1,\"transport\":\"wifi\",\"board\":\"xiao_c5\","
                 "\"ip\":\"192.168.%u.1\",\"port\":%d,\"ssid\":\"%s\",\"channel\":%u,\"stations\":%d,\"subs\":%d}\n",
                 s_subnet, WIFI_NET_PORT, s_ssid, s_channel, slaprf_ap_station_count(), s_sub_count);
        reply(from, buf);
        return;
    }
    if (strncmp(line, "SUB", 3) == 0) {
        const int64_t now = esp_timer_get_time();
        int i = find_sub(from);
        if (i < 0) {
            for (int k = 0; k < MAX_SUBS; k++) {
                if (!s_subs[k].used) { i = k; break; }
            }
            if (i < 0) {
                reply(from, "@{\"t\":\"err\",\"code\":\"BUSY\"}\n");
                return;
            }
            s_subs[i].used = true;
            s_subs[i].addr = *from;
            s_hello_req = true; // Replay cached HELLOs so every slot maps at once
            char ip[16];
            inet_ntoa_r(from->sin_addr, ip, sizeof(ip));
            ESP_LOGW(TAG, "bench subscriber %s:%u joined", ip, (unsigned)ntohs(from->sin_port));
            reply(from, "@{\"t\":\"sub\",\"ok\":true}\n");
        }
        s_subs[i].last_us = now;
        recount_subs();
        return;
    }
    if (strcmp(line, "UNSUB") == 0) {
        const int i = find_sub(from);
        if (i >= 0) s_subs[i].used = false;
        recount_subs();
        return;
    }
    reply(from, "@{\"t\":\"err\",\"code\":\"UNKNOWN\"}\n");
}

static void net_task(void *arg) {
    (void)arg;
    uint8_t rxbuf[128];
    for (;;) {
        uint32_t note = 0;
        xTaskNotifyWait(0, UINT32_MAX, &note, portMAX_DELAY);
        const int64_t t0 = esp_timer_get_time();
        const int idx = (int)note - 1;

        // 1. Telemetry datagram to every live subscriber.
        if (idx >= 0 && idx < 2) {
            for (int i = 0; i < MAX_SUBS; i++) {
                if (!s_subs[i].used) continue;
                if (esp_timer_get_time() > s_tx_deadline_us) {
                    s_stat_late_skip++;
                    continue;
                }
                const int r = sendto(s_sock, s_dgram[idx], s_dgram_len[idx], 0,
                                     (const struct sockaddr *)&s_subs[i].addr, sizeof(s_subs[i].addr));
                if (r < 0) {
                    s_stat_send_err++;
                } else {
                    s_stat_dgrams++;
                }
            }
        }

        // 2. Bench RX (keepalives, discovery), Gap 1 only.
        for (int guard = 0; guard < 8; guard++) {
            struct sockaddr_in from;
            socklen_t flen = sizeof(from);
            const int n = recvfrom(s_sock, rxbuf, sizeof(rxbuf), MSG_DONTWAIT, (struct sockaddr *)&from, &flen);
            if (n <= 0) break;
            handle_rx((const char *)rxbuf, n, &from);
        }

        // 3. Expire silent subscribers.
        const int64_t now = esp_timer_get_time();
        bool changed = false;
        for (int i = 0; i < MAX_SUBS; i++) {
            if (s_subs[i].used && now - s_subs[i].last_us > LEASE_US) {
                s_subs[i].used = false;
                changed = true;
                ESP_LOGW(TAG, "bench subscriber %d lease expired", i);
            }
        }
        if (changed) recount_subs();

        const uint32_t took = (uint32_t)(esp_timer_get_time() - t0);
        if (took > s_stat_tx_us_max) s_stat_tx_us_max = took;
    }
}

void wifi_net_start(const char *ssid, uint8_t channel, uint8_t subnet_octet) {
    strncpy(s_ssid, ssid, sizeof(s_ssid) - 1);
    s_channel = channel;
    s_subnet = subnet_octet;

    s_cur_telem = malloc(SF_TELEM_BYTES);
    s_cur_fresh = malloc(SF_FRESH_BYTES);
    s_ring = malloc(sizeof(*s_ring) * REPLAY_DEPTH);
    s_dgram = malloc(sizeof(*s_dgram) * 2);
    if (!s_cur_telem || !s_cur_fresh || !s_ring || !s_dgram) {
        ESP_LOGE(TAG, "out of memory for UDP buffers");
        free(s_cur_telem);
        free(s_cur_fresh);
        free(s_ring);
        free(s_dgram);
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
    xTaskCreate(net_task, "wifi_net", NET_TASK_STACK, NULL, NET_TASK_PRIO, &s_task);
}

int wifi_net_status_json(char *out, size_t cap) {
    return snprintf(out, cap,
                    ",\"wifi\":{\"ssid\":\"%s\",\"ip\":\"192.168.%u.1\",\"ch\":%u,\"stations\":%d,\"staRssi\":%d,"
                    "\"subs\":%d,\"dgrams\":%lu,\"dgramSeq\":%lu,\"sendErr\":%lu,\"lateSkip\":%lu,\"sfOverflow\":%lu,"
                    "\"rx\":%lu,\"netUsMax\":%lu}",
                    s_ssid, s_subnet, s_channel, slaprf_ap_station_count(), slaprf_ap_station_rssi(), s_sub_count,
                    (unsigned long)s_stat_dgrams, (unsigned long)s_dgram_seq, (unsigned long)s_stat_send_err,
                    (unsigned long)s_stat_late_skip, (unsigned long)s_stat_sf_overflow, (unsigned long)s_stat_rx,
                    (unsigned long)s_stat_tx_us_max);
}
