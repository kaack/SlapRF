#!/usr/bin/env python3
"""
Non-destructive ESP32-C5 board identifier using `esptool --no-stub load_ram`.
Reads security_info + JEDEC flash_id in ROM mode, then loads `slaprf_c5_ram_probe.bin`
directly into SRAM (`--no-stub`) to measure ADC1_CH5 (GPIO6 BAT_ADC), GPIO pull-ups,
eFuse die fields, and I2C peripherals without modifying SPI flash.

Usage:
    python3 firmware/tools/probe_c5_ram.py [/dev/ttyACM0]
"""
import glob
import os
import subprocess
import sys
import time
import serial


def find_port() -> str:
    if len(sys.argv) > 1:
        return sys.argv[1]
    ports = sorted(glob.glob("/dev/ttyACM*") + glob.glob("/dev/ttyUSB*"))
    if not ports:
        raise SystemExit("No /dev/ttyACM* or /dev/ttyUSB* port found.")
    return ports[0]


def main() -> None:
    root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
    probe_dir = os.path.join(root, "firmware", "tools", "c5_ram_probe")
    probe_bin = os.path.join(probe_dir, "build", "slaprf_c5_ram_probe.bin")
    py = os.path.expanduser("~/.espressif/python_env/idf5.5_py3.14_env/bin/python")
    if not os.path.exists(py):
        py = sys.executable

    if not os.path.exists(probe_bin):
        raise SystemExit(
            f"Missing {probe_bin} — build first with:\n"
            f"  bash -c 'source ~/esp/esp-idf-v5.5.1/export.sh && cd {probe_dir} && idf.py build'"
        )

    port = find_port()
    print(f"=== 1. ROM flash_id & eFuse summary on {port} ===")
    subprocess.run([py, "-m", "esptool", "--chip", "esp32c5", "-p", port, "flash_id"], check=True)

    print(f"\n=== 2. Loading RAM probe (--no-stub load_ram) on {port} ===")
    subprocess.run(
        [py, "-m", "esptool", "--chip", "esp32c5", "-p", port, "--no-stub", "load_ram", probe_bin],
        check=True,
    )

    time.sleep(0.4)
    deadline = time.time() + 5.0
    with serial.Serial(port, 115200, timeout=0.5) as s:
        while time.time() < deadline:
            raw = s.readline().decode("utf-8", errors="replace").strip()
            if "@{" in raw:
                print("\n=== 3. RAM Probe Output ===")
                print(raw[raw.index("@{") + 1 :])
                return
    raise SystemExit("Timed out waiting for @{\"t\":\"ram_probe\",...} line over USB-Serial-JTAG.")


if __name__ == "__main__":
    main()
