/**
 * c5_mini_kit_board.c — ESP32-C5-MINI-1U coprocessor on the Waveshare ESP32-P4-NANO-WIFI6-DB.
 *
 * The C5 module on this board has no status LED (GPIO27 only carries a 10 k pull-up) and its BOOT
 * strap (GPIO28) is only reachable on header P2, so the LED calls are no-ops.
 */
#include "c5_mini_kit_board.h"

#include <string.h>

#include "driver/gpio.h"

#define C5_MINI_KIT_BOOT_GPIO  28


void c5_mini_kit_board_init(void) {
    // 1. BOOT tactile button (GPIO28, active-low)
    gpio_config_t boot_cfg = {
        .pin_bit_mask = 1ULL << C5_MINI_KIT_BOOT_GPIO,
        .mode = GPIO_MODE_INPUT,
        .pull_up_en = GPIO_PULLUP_ENABLE,
        .pull_down_en = GPIO_PULLDOWN_DISABLE,
        .intr_type = GPIO_INTR_DISABLE,
    };
    gpio_config(&boot_cfg);

    // 2. No status LED on this board.
}

void c5_mini_kit_board_led_set(c5_mini_kit_led_color_t color) {
    (void)color;
}

bool c5_mini_kit_board_boot_pressed(void) {
    return gpio_get_level(C5_MINI_KIT_BOOT_GPIO) == 0;
}
