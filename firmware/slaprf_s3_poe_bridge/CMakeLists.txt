# SlapRF PoE Ethernet <-> UART Bridge firmware (Waveshare ESP32-S3-ETH + W5500)
# Build: idf.py set-target esp32s3 && idf.py build
cmake_minimum_required(VERSION 3.16)

include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(slaprf_s3_poe_bridge)
