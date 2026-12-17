idf_component_register(
    SRCS "main.c"
    PRIV_REQUIRES esp_eth esp_netif esp_event esp_timer nvs_flash esp_driver_gpio esp_driver_uart lwip
                  app_update esp_partition esp_app_format bootloader_support
    INCLUDE_DIRS "."
)
