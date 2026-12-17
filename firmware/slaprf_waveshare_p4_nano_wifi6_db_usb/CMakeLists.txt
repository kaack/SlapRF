# SlapRF ESP32-C5 coprocessor firmware for the Waveshare ESP32-P4-NANO-WIFI6-DB (Hub over the P4 UART link)
# Build: . ~/esp/esp-idf-v5.5.1/export.sh && idf.py build
cmake_minimum_required(VERSION 3.16)

set(EXTRA_COMPONENT_DIRS "${CMAKE_CURRENT_LIST_DIR}/components")

include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(slaprf_p4nano_c5_usb)
