/**
 * c5_wifi6_kit_board.c — Hardware peripheral driver for the Waveshare ESP32-C5-WIFI6-KIT.
 */
#include "c5_wifi6_kit_board.h"

#include <string.h>

#include "driver/gpio.h"
#include "driver/rmt_tx.h"

#define C5_WIFI6_KIT_LED_GPIO   27
#define C5_WIFI6_KIT_BOOT_GPIO  28

static rmt_channel_handle_t s_led_chan;
static rmt_encoder_handle_t s_led_encoder;
static bool s_led_ready;
static uint8_t s_last_rgb[3] = {0xFF, 0xFF, 0xFF};

void c5_wifi6_kit_board_init(void) {
    // 1. BOOT tactile button (GPIO28, active-low)
    gpio_config_t boot_cfg = {
        .pin_bit_mask = 1ULL << C5_WIFI6_KIT_BOOT_GPIO,
        .mode = GPIO_MODE_INPUT,
        .pull_up_en = GPIO_PULLUP_ENABLE,
        .pull_down_en = GPIO_PULLDOWN_DISABLE,
        .intr_type = GPIO_INTR_DISABLE,
    };
    gpio_config(&boot_cfg);

    // 2. WS2812B-0807 (XL-0807RGBC-WS2812B) RGB status LED (GPIO27 via RMT TX at 10 MHz = 100 ns/tick)
    rmt_tx_channel_config_t tx_cfg = {
        .gpio_num = C5_WIFI6_KIT_LED_GPIO,
        .clk_src = RMT_CLK_SRC_DEFAULT,
        .resolution_hz = 10 * 1000 * 1000,
        .mem_block_symbols = 64,
        .trans_queue_depth = 1,
    };
    rmt_bytes_encoder_config_t enc_cfg = {
        .bit0 = {.duration0 = 4, .level0 = 1, .duration1 = 8, .level1 = 0},
        .bit1 = {.duration0 = 8, .level0 = 1, .duration1 = 4, .level1 = 0},
        .flags.msb_first = 1,
    };
    if (rmt_new_tx_channel(&tx_cfg, &s_led_chan) == ESP_OK &&
        rmt_new_bytes_encoder(&enc_cfg, &s_led_encoder) == ESP_OK &&
        rmt_enable(s_led_chan) == ESP_OK) {
        s_led_ready = true;
        c5_wifi6_kit_board_led_set(C5_WIFI6_KIT_LED_OFF);
    }
}

void c5_wifi6_kit_board_led_set(c5_wifi6_kit_led_color_t color) {
    if (!s_led_ready) {
        return;
    }
    // XL-0807RGBC-WS2812B uses RGB byte order (unlike WS2812B-1010 GRB on C5-Zero).
    uint8_t rgb[3] = {0, 0, 0};
    switch (color) {
    case C5_WIFI6_KIT_LED_HUB:
        rgb[0] = 0; rgb[1] = 36; rgb[2] = 2;     // Steady emerald green (Hub ready)
        break;
    case C5_WIFI6_KIT_LED_SPOKE:
        rgb[0] = 0; rgb[1] = 28; rgb[2] = 36;    // Steady cyan (Spoke synced)
        break;
    case C5_WIFI6_KIT_LED_WAITING:
        rgb[0] = 44; rgb[1] = 18; rgb[2] = 0;    // Warm amber (Waiting for wireless link)
        break;
    case C5_WIFI6_KIT_LED_BLE_PAIRING:
        rgb[0] = 0; rgb[1] = 8; rgb[2] = 52;     // Royal blue (Bluetooth pairing)
        break;
    case C5_WIFI6_KIT_LED_DIAG:
        rgb[0] = 28; rgb[1] = 0; rgb[2] = 44;    // Purple (Live spectrum / debug stream)
        break;
    case C5_WIFI6_KIT_LED_IDENTIFY:
        rgb[0] = 110; rgb[1] = 110; rgb[2] = 110; // Bright white strobe (Identify timer)
        break;
    case C5_WIFI6_KIT_LED_ERROR:
        rgb[0] = 68; rgb[1] = 0; rgb[2] = 0;     // Pure red (5.8 GHz radio fault)
        break;
    case C5_WIFI6_KIT_LED_OFF:
    default:
        break;
    }
    if (memcmp(rgb, s_last_rgb, sizeof(rgb)) == 0) {
        return;
    }
    memcpy(s_last_rgb, rgb, sizeof(rgb));
    const rmt_transmit_config_t tx_cfg = {.loop_count = 0};
    if (rmt_transmit(s_led_chan, s_led_encoder, rgb, sizeof(rgb), &tx_cfg) == ESP_OK) {
        rmt_tx_wait_all_done(s_led_chan, 20);
    }
}

bool c5_wifi6_kit_board_boot_pressed(void) {
    return gpio_get_level(C5_WIFI6_KIT_BOOT_GPIO) == 0;
}
