# SlapRF Wi-Fi Hub firmware for the Seeed Studio XIAO ESP32-C5 (Phase 0 RF/sensing spike)
# Build: . ~/esp/esp-idf-v5.5.1/export.sh && idf.py build
#
# Fully independent variant: its own copy of the slaprf_radio component, so changes here can never
# regress the USB or Bluetooth images. It runs protocol v4 (all 6 Spoke slots packed into Gap 0) in
# both roles: flash Role = Hub for the Wi-Fi Hub, Role = Spoke for the matching v4 Spokes.
cmake_minimum_required(VERSION 3.16)

set(EXTRA_COMPONENT_DIRS "${CMAKE_CURRENT_LIST_DIR}/components")

include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(slaprf_wifi)
