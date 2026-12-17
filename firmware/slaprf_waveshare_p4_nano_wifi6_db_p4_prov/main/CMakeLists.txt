idf_component_register(
    SRCS "main.c"
    PRIV_REQUIRES esp_partition app_update nvs_flash esp_timer esp_app_format bootloader_support
    INCLUDE_DIRS "."
)
