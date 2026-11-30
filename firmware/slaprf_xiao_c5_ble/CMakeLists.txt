# SlapRF Bluetooth Hub firmware for the Seeed Studio XIAO ESP32-C5
# Build: . ~/esp/esp-idf-v5.5.1/export.sh && idf.py build
cmake_minimum_required(VERSION 3.16)

set(EXTRA_COMPONENT_DIRS "${CMAKE_CURRENT_LIST_DIR}/components")

include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(slaprf_ble)
