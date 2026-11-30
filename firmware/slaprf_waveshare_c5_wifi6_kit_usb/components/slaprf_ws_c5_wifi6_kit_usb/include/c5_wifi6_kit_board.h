/**
 * c5_wifi6_kit_board.h — Hardware peripheral driver for the Waveshare ESP32-C5-WIFI6-KIT:
 *   - GPIO27: Onboard WS2812B RGB status LED (`IO27` / `RGB`)
 *   - GPIO28: BOOT tactile button (active-low; hold 3 s on BLE Hub to clear pairing)
 *   - Antenna: Fixed RF path inside ESP32-C5-WROOM-1 (PCB) or WROOM-1U (U.FL); GPIO26 is untouched.
 */
#pragma once

#include <stdbool.h>
#include <stdint.h>

typedef enum {
    C5_WIFI6_KIT_LED_OFF = 0,
    C5_WIFI6_KIT_LED_HUB,         // Solid green
    C5_WIFI6_KIT_LED_SPOKE,       // Solid cyan
    C5_WIFI6_KIT_LED_WAITING,     // Amber 1 Hz blink
    C5_WIFI6_KIT_LED_BLE_PAIRING, // Blue 2 Hz blink (solid while holding BOOT)
    C5_WIFI6_KIT_LED_DIAG,        // Purple 2 Hz blink
    C5_WIFI6_KIT_LED_IDENTIFY,    // Bright white 5 Hz strobe
    C5_WIFI6_KIT_LED_ERROR,       // Red 5 Hz fast blink
} c5_wifi6_kit_led_color_t;

void c5_wifi6_kit_board_init(void);
void c5_wifi6_kit_board_led_set(c5_wifi6_kit_led_color_t color);
bool c5_wifi6_kit_board_boot_pressed(void);
