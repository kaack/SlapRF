idf_component_register(
    SRCS "c5_mini_kit_board.c" "slaprf_ble_link.c" "slaprf_ble_console.c" "slaprf_ble_espnow.c" "slaprf_rf58.c" "slaprf_elrs_osd.c"
    INCLUDE_DIRS "include"
    REQUIRES esp_wifi esp_event esp_timer nvs_flash esp_driver_usb_serial_jtag esp_driver_uart esp_driver_gpio heap app_update esp_phy spi_flash bt
)

# Capture panic PC/cause into RTC memory (PANIC?), skip redundant 300 us PLL spin during 5.8 GHz
# sweeps, and timestamp HCI Number Of Completed Packets events for BLE connection-event phase lock.
target_link_libraries(${COMPONENT_LIB} INTERFACE
    "-Wl,--wrap=esp_panic_handler"
    "-Wl,--wrap=ets_delay_us"
    "-Wl,--wrap=ble_transport_to_hs_evt_impl")

if(DEFINED ENV{SLAPRF_RF58_DISABLED})
    target_compile_definitions(${COMPONENT_LIB} PRIVATE SLAPRF_RF58_DISABLED=1)
endif()
