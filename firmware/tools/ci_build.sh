#!/usr/bin/env bash
# CI build of an ESP32-C5 SlapRF firmware project (run from firmware/<project> inside the ESP-IDF container).
# Usage: bash ../tools/ci_build.sh [output-merged-bin-name]
# Compiler / linker errors are echoed as GitHub annotations so they're readable without log access.
set -uo pipefail

out_bin="${1:-slaprf-xiao-c5.bin}"

idf.py build > build.log 2>&1
status=$?
if [ $status -ne 0 ]; then
  grep -E "in function|first defined|error:|undefined reference|multiple definition|region .* overflowed|Error [0-9]|CMake Error|warning: .*\[-Werror" build.log \
    | head -40 | while IFS= read -r line; do echo "::error title=firmware build::$line"; done
  tail -n 25 build.log
  exit $status
fi

bash ../tools/check_image.sh || exit 1

cd build
python -m esptool --chip esp32c5 merge_bin -o "$out_bin" @flash_args
