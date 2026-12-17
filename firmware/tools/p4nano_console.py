#!/usr/bin/env python3
"""Bench console capture for the Waveshare ESP32-P4-NANO-WIFI6-DB.

The P4 ROM, bootloader and the C5 provisioner log at 115200 baud, while the SlapRF host app switches
UART0 to 921600 baud for the USB pass-through right after it prints its "SlapRF P4-NANO host" banner.
This script follows those switches automatically and can send a command after the host comes up.

Usage: p4nano_console.py /dev/ttyACM0 [seconds] [--reset] [--send "STATUS?"] [--send "BRIDGE?"]
"""
import argparse
import os
import sys
import termios
import time

import serial


def printable_ratio(b: bytes) -> float:
    if not b:
        return 1.0
    # 0x1E pack64 and 0xC5 binary RF frames are valid 921600 wire bytes; only flag true baud mismatch
    # when neither 0x1E/0xC5 framing nor printable ASCII is present.
    if 0x1E in b or b"@{" in b:
        return 1.0
    ok = sum(1 for c in b if c in (9, 10, 13) or 32 <= c < 127)
    return ok / len(b)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("port")
    ap.add_argument("seconds", nargs="?", type=float, default=30.0)
    ap.add_argument("--reset", action="store_true", help="pulse EN through RTS before capturing")
    ap.add_argument("--send", action="append", default=[], help="line to send once the host app is up")
    args = ap.parse_args()

    s = serial.Serial()
    s.port = args.port
    s.baudrate = 115200
    s.timeout = 0.1
    s.dtr = False
    s.rts = False
    s.open()
    attrs = termios.tcgetattr(s.fd)
    attrs[2] &= ~termios.HUPCL
    termios.tcsetattr(s.fd, termios.TCSANOW, attrs)
    if args.reset:
        s.rts = True
        time.sleep(0.1)
        s.rts = False

    end = time.time() + args.seconds
    pending = list(args.send)
    line = b""
    garbage = b""
    host_up_at = None
    while time.time() < end:
        if host_up_at and pending and time.time() - host_up_at > 1.0:
            cmd = pending.pop(0)
            sys.stdout.write(f"\n>>> {cmd}\n")
            s.write(("\n" + cmd + "\n").encode())
            host_up_at = time.time()
        chunk = s.read(512)
        if not chunk:
            continue
        if s.baudrate == 921600:
            garbage = (garbage + chunk)[-256:]
            if len(garbage) >= 128 and printable_ratio(garbage) < 0.6:
                s.baudrate = 115200  # P4 rebooted (ROM / bootloader / provisioner)
                sys.stdout.write("\n[console: back to 115200]\n")
                garbage = b""
                host_up_at = None
                continue
        for c in chunk:
            if c == 10:
                text = line.decode("utf-8", "replace")
                sys.stdout.write(text + "\n")
                if "SlapRF P4-NANO host" in text and s.baudrate != 921600:
                    s.flush()
                    time.sleep(0.08)
                    s.baudrate = 921600
                    sys.stdout.write("[console: switched to 921600]\n")
                    host_up_at = time.time()
                line = b""
            elif c != 13 and (32 <= c < 127 or c == 9):
                line += bytes([c])
            elif c == 0x1E:
                line += b"<1E>"
        sys.stdout.flush()
    if line:
        sys.stdout.write(line.decode("utf-8", "replace") + "\n")
    s.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
