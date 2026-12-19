idf_component_register(
    SRCS "c5_wifi6_kit_board.c" "slaprf_radio.c" "slaprf_rf58.c" "slaprf_diag.c" "slaprf_elrs_osd.c"
    INCLUDE_DIRS "include"
    REQUIRES esp_wifi esp_netif esp_event esp_timer nvs_flash lwip esp_driver_usb_serial_jtag esp_driver_uart esp_driver_gpio esp_driver_rmt heap esp_phy spi_flash
)

# Capture panic PC/cause into RTC memory (reported by the PANIC? USB command), and skip the
# redundant 300 us spin after phy_wait_rfpll_cal_end solely during 5.8 GHz RX sweeps.
target_link_libraries(${COMPONENT_LIB} INTERFACE "-Wl,--wrap=esp_panic_handler" "-Wl,--wrap=ets_delay_us")

# Bench diagnostics: build with the 5.8 GHz capture engine stubbed out (env SLAPRF_RF58_DISABLED=1).
if(DEFINED ENV{SLAPRF_RF58_DISABLED})
    target_compile_definitions(${COMPONENT_LIB} PRIVATE SLAPRF_RF58_DISABLED=1)
endif()
