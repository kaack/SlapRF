# SlapRF Wi-Fi Hub firmware for the Seeed Studio XIAO ESP32-C5 (Phase 0 RF/sensing spike)
# Build: . ~/esp/esp-idf-v5.5.1/export.sh && idf.py build
#
# Reuses the slaprf_radio component from slaprf_xiao_c5_usb (5.8 GHz engine, ESP-NOW, USB console)
# and always builds protocol v4 (compact Gap 0 Spoke slots). Pair it with Spokes built from
# slaprf_xiao_c5_usb using:  SLAPRF_PROTO_V4=1 idf.py -B build-v4 build
cmake_minimum_required(VERSION 3.16)

set(EXTRA_COMPONENT_DIRS "${CMAKE_CURRENT_LIST_DIR}/../slaprf_xiao_c5_usb/components")

include($ENV{IDF_PATH}/tools/cmake/project.cmake)
idf_build_set_property(COMPILE_OPTIONS "-DSLAPRF_PROTO_V4=1" APPEND)
idf_build_set_property(COMPILE_OPTIONS "-DSLAPRF_WIFI_HUB=1" APPEND)
project(slaprf_wifi)
