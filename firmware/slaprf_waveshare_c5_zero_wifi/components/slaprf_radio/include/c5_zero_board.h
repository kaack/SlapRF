/**
 * c5_zero_board.h — Hardware bring-up for the Waveshare ESP32-C5-Zero (V1.0 schematic):
 *   - GPIO27: WS2812B-1010 RGB status LED driven via ESP-IDF RMT TX (800 kHz, 10 MHz ticks)
 *   - GPIO26: Active SPDT RF switch (0 = onboard OA-W03 ceramic antenna, 1 = external IPEX-1 / U.FL)
 *   - GPIO28: Active-low BOOT tactile button (10K pull-up to 3.3 V)
 */
#pragma once

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define C5_ZERO_ANTENNA_CERAMIC   0U
#define C5_ZERO_ANTENNA_EXTERNAL  1U

typedef enum {
    C5_ZERO_LED_OFF = 0,
    C5_ZERO_LED_HUB,         // Solid green: Hub ready & active
    C5_ZERO_LED_SPOKE,       // Solid cyan: Spoke synced to Hub
    C5_ZERO_LED_WAITING,     // Amber 1 Hz blink: Spoke searching or paired BLE Hub waiting
    C5_ZERO_LED_BLE_PAIRING, // Blue 2 Hz blink: Unclaimed BLE Hub in pairing mode (or solid blue while holding BOOT)
    C5_ZERO_LED_DIAG,        // Purple 2 Hz blink: Live spectrum / debug stream active
    C5_ZERO_LED_IDENTIFY,    // Bright white 5 Hz strobe: Identify timer
    C5_ZERO_LED_ERROR,       // Red 5 Hz fast blink: 5.8 GHz radio fault
} c5_zero_led_color_t;

/** Configure GPIO27 (WS2812 RMT), GPIO26 (RF switch), and GPIO28 (BOOT button). */
void c5_zero_board_init(uint8_t cfg_antenna_mode);

/** Load any saved NVS antenna override ("slaprf_board" / "ant"), falling back to cfg_antenna_mode. */
void c5_zero_board_load_antenna_nvs(uint8_t cfg_antenna_mode);

/**
 * Set RF antenna path (0 = onboard ceramic, 1 = external IPEX-1, -1 = erase NVS override and
 * restore cfg_antenna_mode). Returns true when applied.
 */
bool c5_zero_board_set_antenna(int mode, bool persist, uint8_t cfg_antenna_mode);

/** Active RF antenna mode (0 = onboard ceramic, 1 = external IPEX-1) and whether NVS overrides flash cfg. */
uint8_t c5_zero_board_antenna_mode(bool *saved_out);

/** Update WS2812 status pixel (transmits over RMT only when color changes). */
void c5_zero_board_led_set(c5_zero_led_color_t color);

/** True while physical BOOT button (GPIO28, active-low) is pressed. */
bool c5_zero_board_boot_pressed(void);

#ifdef __cplusplus
}
#endif
