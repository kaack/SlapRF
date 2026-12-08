idf_component_register(
    SRCS "main.c"
    PRIV_REQUIRES esp_eth esp_netif esp_event esp_timer nvs_flash driver esp_driver_uart esp_driver_usb_serial_jtag esp_driver_spi esp_driver_gpio lwip vfs
    INCLUDE_DIRS "."
)
