#!/usr/bin/env python3
"""Load the pre-generated SlapRF UX Verification Simulator Dataset.

Calls `POST /v1/sim:seedUx` on a running SlapRF server to instantly hydrate the
embedded, deterministic UX simulator dataset (full multi-lap heats, RSSI traces,
Confirmed & Review heats, Open Qualifier + Double Elimination races, and
Thursday Practice Night with `.rfbin` RSSI trace — all directed by OneEye).

To regenerate the embedded dataset assets after modifying `internal/tracker/ux_sim_gen.go`:
  go run -tags=demo_gen ./cmd/gen-ux-sim-assets -out internal/tracker/ux_sim_assets

Usage:
  python3 scripts/seed-ux-sim.py
  python3 scripts/seed-ux-sim.py --base http://127.0.0.1:8090
"""

import argparse
import json
import urllib.request


def main():
    parser = argparse.ArgumentParser(description="Hydrate pre-generated SlapRF UX verification simulator dataset")
    parser.add_argument("--base", default="http://127.0.0.1:8090", help="SlapRF server base URL")
    args = parser.parse_args()
    base = args.base.rstrip("/")

    req = urllib.request.Request(
        f"{base}/v1/sim:seedUx",
        data=b"{}",
        method="POST",
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=8) as resp:
        res = json.loads(resp.read().decode("utf-8"))
    print("Hydrated UX Simulator Dataset:", json.dumps(res, indent=2))

    uid_hex = "422F53CDCA5C"
    print("\nRadio Link Step 3 (Select event) preview:")
    for idx in range(3):
        raw = urllib.request.urlopen(f"{base}/v1/radio/frame?p=28&o={128 + idx}&uid={uid_hex}", timeout=3).read()
        nm = raw[21:54].decode("ascii", "ignore").strip("\x00 ")
        print(f"  [{idx + 1}] {nm}")


if __name__ == "__main__":
    main()
