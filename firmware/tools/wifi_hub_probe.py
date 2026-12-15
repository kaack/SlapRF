#!/usr/bin/env python3
"""Phase 0 Wi-Fi Hub link probe (no SlapRF app needed).

Joins the Hub's UDP :5480 stream like the bench app will, and measures what matters for sensing:

  * datagram loss and the longest burst of consecutive lost datagrams (SRW1 dgram_seq gaps)
  * RSSI sample loss AFTER replay de-duplication, per timer slot (the pass/fail number: must be 0)
  * arrival jitter of datagrams vs the Hub clock (hub_us), p50 / p99 / max
  * per-slot sample rate (Hub and Spokes should all be 100 Hz)

Usage (laptop joined to the SlapRF-H1-xxxx network):
    python3 firmware/tools/wifi_hub_probe.py                    # 192.168.4.1, runs until Ctrl+C
    python3 firmware/tools/wifi_hub_probe.py --seconds 1800     # 30 min soak, then exits
    python3 firmware/tools/wifi_hub_probe.py --drop 0.3         # also simulate 30% bursty loss locally
"""
import argparse
import random
import socket
import struct
import sys
import time

HDR = struct.Struct("<4sIIHBB")
WINDOW_HDR = 7
SAMPLE_BYTES = 9


def seq_newer(a, b):
    """True if 8-bit sequence a is newer than b (same rule as Go isNewerSeq)."""
    return ((a - b) & 0xFF) != 0 and ((a - b) & 0xFF) < 128


class SlotStats:
    def __init__(self):
        self.last_seq = None
        self.samples = 0
        self.lost = 0
        self.dups = 0
        self.first_t = None
        self.last_t = None

    def add(self, seq, now):
        if self.first_t is None:
            self.first_t = now
        self.last_t = now
        if self.last_seq is None:
            self.last_seq = seq
            self.samples += 1
            return
        if not seq_newer(seq, self.last_seq):
            self.dups += 1
            return
        gap = (seq - self.last_seq) & 0xFF
        self.lost += gap - 1
        self.samples += 1
        self.last_seq = seq

    def rate_hz(self):
        if self.first_t is None or self.last_t == self.first_t:
            return 0.0
        return (self.samples - 1) / (self.last_t - self.first_t)


def parse_records(payload):
    i = 0
    while i + 2 <= len(payload):
        if payload[i] != 0x1E:
            i += 1
            continue
        n = payload[i + 1]
        frame = payload[i + 2:i + 2 + n]
        i += 2 + n
        if len(frame) == n:
            yield frame


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="192.168.4.1")
    ap.add_argument("--port", type=int, default=5480)
    ap.add_argument("--seconds", type=float, default=0)
    ap.add_argument("--drop", type=float, default=0.0, help="extra local drop probability (bursty) to test replay")
    args = ap.parse_args()

    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.bind(("0.0.0.0", 0))
    sock.settimeout(0.2)
    hub = (args.host, args.port)

    sock.sendto(b"DISCOVER?\n", hub)
    sock.sendto(b"SUB probe\n", hub)
    last_sub = time.monotonic()

    slots = {}
    dgrams = 0
    lost_dgrams = 0
    max_burst = 0
    burst_hist = {}
    last_dseq = None
    jitter = []
    offset_min = None
    drop_state = False
    t_start = time.monotonic()
    t_report = t_start

    try:
        while True:
            now = time.monotonic()
            if now - last_sub >= 1.0:
                sock.sendto(b"SUB probe\n", hub)
                last_sub = now
            if args.seconds and now - t_start >= args.seconds:
                break
            try:
                data, _ = sock.recvfrom(2048)
            except socket.timeout:
                continue
            now = time.monotonic()
            if data.startswith(b"{") or data.startswith(b"@"):
                print("hub:", data.decode(errors="replace").strip())
                continue
            if len(data) < HDR.size or data[:4] != b"SRW1":
                continue

            if args.drop > 0:
                # Gilbert-style bursty loss: stay in a drop burst with 60% probability
                drop_state = random.random() < (0.6 if drop_state else args.drop / 2)
                if drop_state:
                    continue

            _, dseq, hub_us, sf_seq, flags, replay = HDR.unpack_from(data)
            dgrams += 1
            if last_dseq is not None:
                gap = (dseq - last_dseq) & 0xFFFFFFFF
                if 1 < gap < 1000:
                    lost_dgrams += gap - 1
                    burst_hist[gap - 1] = burst_hist.get(gap - 1, 0) + 1
                    max_burst = max(max_burst, gap - 1)
            last_dseq = dseq

            # Arrival jitter vs Hub clock: lateness relative to the earliest seen offset.
            off = now * 1e6 - hub_us
            if offset_min is None or off < offset_min:
                offset_min = off
            jitter.append(off - offset_min)
            if len(jitter) > 200000:
                jitter = jitter[-100000:]

            for frame in parse_records(data[HDR.size:]):
                if len(frame) < 4 or frame[0] != 0xC5:
                    continue
                if frame[1] == 0x60:  # window frame
                    slot, count = frame[2], frame[3]
                    st = slots.setdefault(slot, SlotStats())
                    for k in range(count):
                        off_s = WINDOW_HDR + k * SAMPLE_BYTES
                        if off_s < len(frame):
                            st.add(frame[off_s], now)

            if now - t_report >= 5.0:
                t_report = now
                report(now - t_start, dgrams, lost_dgrams, max_burst, burst_hist, slots, jitter)
    except KeyboardInterrupt:
        pass
    finally:
        try:
            sock.sendto(b"UNSUB\n", hub)
        except OSError:
            pass
    report(time.monotonic() - t_start, dgrams, lost_dgrams, max_burst, burst_hist, slots, jitter, final=True)
    total_lost = sum(s.lost for s in slots.values())
    sys.exit(0 if total_lost == 0 else 1)


def pct(vals, p):
    if not vals:
        return 0.0
    s = sorted(vals)
    return s[min(len(s) - 1, int(len(s) * p))]


def report(elapsed, dgrams, lost, max_burst, hist, slots, jitter, final=False):
    total = dgrams + lost
    loss = 100.0 * lost / total if total else 0.0
    j = jitter[-15000:]
    print(f"{'FINAL ' if final else ''}t={elapsed:6.0f}s dgrams={dgrams} lost={lost} ({loss:.2f}%) "
          f"maxBurst={max_burst} bursts={dict(sorted(hist.items()))} "
          f"jitter p50={pct(j, .5) / 1000:.1f}ms p99={pct(j, .99) / 1000:.1f}ms max={max(j or [0]) / 1000:.1f}ms")
    for slot in sorted(slots):
        s = slots[slot]
        print(f"    slot {slot}: {s.rate_hz():6.1f} Hz samples={s.samples} LOST={s.lost} dupsDropped={s.dups}")


if __name__ == "__main__":
    main()
