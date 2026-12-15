/**
 * c5_zero_board.c — Hardware peripheral driver for the Waveshare ESP32-C5-Zero.
 */
#include "c5_zero_board.h"

#include <string.h>

#include "driver/gpio.h"
#include "driver/rmt_tx.h"
#include "esp_log.h"
#include "nvs.h"

#define C5_ZERO_LED_GPIO   27
#define C5_ZERO_ANT_GPIO   26
#define C5_ZERO_BOOT_GPIO  28

#define BOARD_NVS_NS       "slaprf_board"
#define BOARD_NVS_KEY_ANT  "ant"

static const char *TAG = "c5_zero_board";

static rmt_channel_handle_t s_led_chan;
static rmt_encoder_handle_t s_led_encoder;
static bool s_led_ready;
static uint8_t s_last_grb[3] = {0xFF, 0xFF, 0xFF};

static volatile uint8_t s_active_ant;
static volatile bool s_ant_saved;

static void apply_antenna_gpio(uint8_t mode) {
    const uint8_t clean = (mode == C5_ZERO_ANTENNA_EXTERNAL) ? C5_ZERO_ANTENNA_EXTERNAL : C5_ZERO_ANTENNA_CERAMIC;
    s_active_ant = clean;
    gpio_set_level(C5_ZERO_ANT_GPIO, clean ? 1 : 0);
}

void c5_zero_board_init(uint8_t cfg_antenna_mode) {
    // 1. RF antenna switch (GPIO26: LOW = onboard ceramic J2, HIGH = external IPEX-1 J3)
    gpio_config_t ant_cfg = {
        .pin_bit_mask = 1ULL << C5_ZERO_ANT_GPIO,
        .mode = GPIO_MODE_OUTPUT,
        .pull_up_en = GPIO_PULLUP_DISABLE,
        .pull_down_en = GPIO_PULLDOWN_DISABLE,
        .intr_type = GPIO_INTR_DISABLE,
    };
    gpio_config(&ant_cfg);
    apply_antenna_gpio(cfg_antenna_mode);

    // 2. BOOT tactile button (GPIO28, active-low)
    gpio_config_t boot_cfg = {
        .pin_bit_mask = 1ULL << C5_ZERO_BOOT_GPIO,
        .mode = GPIO_MODE_INPUT,
        .pull_up_en = GPIO_PULLUP_ENABLE,
        .pull_down_en = GPIO_PULLDOWN_DISABLE,
        .intr_type = GPIO_INTR_DISABLE,
    };
    gpio_config(&boot_cfg);

    // 3. WS2812B-1010 RGB status LED (GPIO27 via RMT TX at 10 MHz = 100 ns/tick)
    rmt_tx_channel_config_t tx_cfg = {
        .gpio_num = C5_ZERO_LED_GPIO,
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
        c5_zero_board_led_set(C5_ZERO_LED_OFF);
    }
}

void c5_zero_board_load_antenna_nvs(uint8_t cfg_antenna_mode) {
    uint8_t ant = (cfg_antenna_mode == C5_ZERO_ANTENNA_EXTERNAL) ? C5_ZERO_ANTENNA_EXTERNAL : C5_ZERO_ANTENNA_CERAMIC;
    bool saved = false;
    nvs_handle_t h;
    if (nvs_open(BOARD_NVS_NS, NVS_READONLY, &h) == ESP_OK) {
        uint8_t stored = 0;
        if (nvs_get_u8(h, BOARD_NVS_KEY_ANT, &stored) == ESP_OK && stored <= 1U) {
            ant = stored;
            saved = true;
        }
        nvs_close(h);
    }
    s_ant_saved = saved;
    apply_antenna_gpio(ant);
    ESP_LOGI(TAG, "antenna: %s (%s)", ant ? "external IPEX-1" : "onboard ceramic",
             saved ? "NVS override" : "SLAPRF02 config");
}

bool c5_zero_board_set_antenna(int mode, bool persist, uint8_t cfg_antenna_mode) {
    if (mode == -1) {
        nvs_handle_t h;
        if (nvs_open(BOARD_NVS_NS, NVS_READWRITE, &h) == ESP_OK) {
            nvs_erase_key(h, BOARD_NVS_KEY_ANT);
            nvs_commit(h);
            nvs_close(h);
        }
        s_ant_saved = false;
        apply_antenna_gpio(cfg_antenna_mode);
        return true;
    }
    if (mode != 0 && mode != 1) {
        return false;
    }
    apply_antenna_gpio((uint8_t)mode);
    if (persist) {
        nvs_handle_t h;
        if (nvs_open(BOARD_NVS_NS, NVS_READWRITE, &h) == ESP_OK) {
            nvs_set_u8(h, BOARD_NVS_KEY_ANT, (uint8_t)mode);
            nvs_commit(h);
            nvs_close(h);
        }
        s_ant_saved = true;
    }
    return true;
}

uint8_t c5_zero_board_antenna_mode(bool *saved_out) {
    if (saved_out) {
        *saved_out = s_ant_saved;
    }
    return s_active_ant;
}

void c5_zero_board_led_set(c5_zero_led_color_t color) {
    if (!s_led_ready) {
        return;
    }
    uint8_t grb[3] = {0, 0, 0};
    switch (color) {
    case C5_ZERO_LED_HUB:
        grb[0] = 36; grb[1] = 0; grb[2] = 2;    // Steady emerald green (Hub ready)
        break;
    case C5_ZERO_LED_SPOKE:
        grb[0] = 28; grb[1] = 0; grb[2] = 36;   // Steady cyan (Spoke synced)
        break;
    case C5_ZERO_LED_WAITING:
        grb[0] = 18; grb[1] = 44; grb[2] = 0;   // Warm amber (Waiting for wireless link)
        break;
    case C5_ZERO_LED_BLE_PAIRING:
        grb[0] = 8; grb[1] = 0; grb[2] = 52;    // Royal blue (Bluetooth pairing)
        break;
    case C5_ZERO_LED_DIAG:
        grb[0] = 0; grb[1] = 28; grb[2] = 44;   // Purple (Live spectrum / debug stream)
        break;
    case C5_ZERO_LED_IDENTIFY:
        grb[0] = 110; grb[1] = 110; grb[2] = 110; // Bright white strobe (Identify timer)
        break;
    case C5_ZERO_LED_ERROR:
        grb[0] = 0; grb[1] = 68; grb[2] = 0;    // Pure red (5.8 GHz radio fault)
        break;
    case C5_ZERO_LED_OFF:
    default:
        break;
    }
    if (memcmp(grb, s_last_grb, sizeof(grb)) == 0) {
        return;
    }
    memcpy(s_last_grb, grb, sizeof(grb));
    const rmt_transmit_config_t tx_cfg = {.loop_count = 0};
    if (rmt_transmit(s_led_chan, s_led_encoder, grb, sizeof(grb), &tx_cfg) == ESP_OK) {
        rmt_tx_wait_all_done(s_led_chan, 20);
    }
}

bool c5_zero_board_boot_pressed(void) {
    return gpio_get_level(C5_ZERO_BOOT_GPIO) == 0;
}
