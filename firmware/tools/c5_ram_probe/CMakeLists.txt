# Standalone RAM-only hardware probe for ESP32-C5 boards (`esptool --no-stub load_ram`)
cmake_minimum_required(VERSION 3.16)
include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(slaprf_c5_ram_probe)
