idf_component_register(SRCS "main.c" "wifi_net.c" "ws_link.c" INCLUDE_DIRS "." REQUIRES slaprf_radio lwip esp_wifi esp_timer app_update mbedtls)
