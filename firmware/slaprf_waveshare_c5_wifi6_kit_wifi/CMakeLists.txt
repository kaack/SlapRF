# SlapRF 2.4 GHz Wi-Fi SoftAP Hub & protocol-v4 Spoke firmware for the Waveshare ESP32-C5-WIFI6-KIT
# Build: . ~/esp/esp-idf-v5.5.1/export.sh && idf.py build
cmake_minimum_required(VERSION 3.16)

set(EXTRA_COMPONENT_DIRS "${CMAKE_CURRENT_LIST_DIR}/components")

include($ENV{IDF_PATH}/tools/cmake/project.cmake)
if(DEFINED ENV{SLAPRF_HUB_CHANNEL})
    idf_build_set_property(COMPILE_OPTIONS "-DSLAPRF_HUB_CHANNEL_OVERRIDE=$ENV{SLAPRF_HUB_CHANNEL}" APPEND)
endif()
project(slaprf_waveshare_c5_wifi6_kit_wifi)
