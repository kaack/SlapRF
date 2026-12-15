# SlapRF USB Hub & Spoke firmware for the Seeed Studio XIAO ESP32-C5
# Build: . ~/esp/esp-idf-v5.5.1/export.sh && idf.py build
#
# Protocol v4 (compact Gap 0 TDMA slots, required by the Wi-Fi Hub) is opt-in until every Hub image
# moves to it. Build it into a separate directory:
#   SLAPRF_PROTO_V4=1 idf.py -B build-v4 build
cmake_minimum_required(VERSION 3.16)

set(EXTRA_COMPONENT_DIRS "${CMAKE_CURRENT_LIST_DIR}/components")

include($ENV{IDF_PATH}/tools/cmake/project.cmake)
if(DEFINED ENV{SLAPRF_PROTO_V4})
    idf_build_set_property(COMPILE_OPTIONS "-DSLAPRF_PROTO_V4=1" APPEND)
endif()
project(slaprf)
