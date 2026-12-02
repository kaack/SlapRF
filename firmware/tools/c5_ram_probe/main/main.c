/**
 * slaprf_c5_ram_probe — Non-destructive RAM-only (`esptool --no-stub load_ram`) hardware probe
 * for ESP32-C5 gate timer boards. Touches zero bytes of SPI flash and emits `@{"t":"ram_probe",...}`
 * over native USB-Serial-JTAG with eFuse die metadata, GPIO6/26/27 pull-up/down RC curves, ADC1 mV,
 * and I2C scan results.
 */
#include <stdio.h>
#include <inttypes.h>

#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "driver/gpio.h"
#include "driver/i2c_master.h"
#include "esp_adc/adc_oneshot.h"
#include "esp_timer.h"
#include "soc/soc.h"

#define EFUSE_BLK1_W0_REG 0x600B4844U
#define EFUSE_BLK1_W1_REG 0x600B4848U
#define EFUSE_BLK1_W2_REG 0x600B484CU

static int measure_pullup_level(gpio_num_t pin, uint32_t settle_us) {
    gpio_reset_pin(pin);
    gpio_set_direction(pin, GPIO_MODE_INPUT);
    gpio_set_pull_mode(pin, GPIO_PULLDOWN_ONLY);
    esp_rom_delay_us(4000);
    gpio_set_pull_mode(pin, GPIO_PULLUP_ONLY);
    esp_rom_delay_us(settle_us);
    int lvl = gpio_get_level(pin);
    gpio_set_pull_mode(pin, GPIO_FLOATING);
    return lvl;
}

static uint32_t measure_decay_after_pullup_us(gpio_num_t pin, uint32_t max_wait_us) {
    gpio_reset_pin(pin);
    gpio_set_direction(pin, GPIO_MODE_INPUT);
    gpio_set_pull_mode(pin, GPIO_PULLUP_ONLY);
    esp_rom_delay_us(8000);
    gpio_set_pull_mode(pin, GPIO_FLOATING);
    int64_t t0 = esp_timer_get_time();
    while ((uint32_t)(esp_timer_get_time() - t0) < max_wait_us) {
        if (gpio_get_level(pin) == 0) {
            return (uint32_t)(esp_timer_get_time() - t0);
        }
    }
    return max_wait_us;
}

void app_main(void) {
    const uint32_t w0 = REG_READ(EFUSE_BLK1_W0_REG);
    const uint32_t w1 = REG_READ(EFUSE_BLK1_W1_REG);
    const uint32_t w2 = REG_READ(EFUSE_BLK1_W2_REG);

    const uint8_t mac[6] = {
        (uint8_t)((w1 >> 8) & 0xFF),
        (uint8_t)(w1 & 0xFF),
        (uint8_t)((w0 >> 24) & 0xFF),
        (uint8_t)((w0 >> 16) & 0xFF),
        (uint8_t)((w0 >> 8) & 0xFF),
        (uint8_t)(w0 & 0xFF),
    };
    const unsigned wafer_minor = w2 & 0x0FU;
    const unsigned wafer_major = (w2 >> 4) & 0x03U;
    const unsigned flash_cap = (w2 >> 13) & 0x07U;
    const unsigned flash_vendor = (w2 >> 16) & 0x07U;
    const unsigned psram_cap = (w2 >> 19) & 0x07U;
    const unsigned temp_grade = (w2 >> 24) & 0x03U;
    const unsigned pkg_ver = (w2 >> 26) & 0x07U;

    const int gpio6_pu_fast = measure_pullup_level(GPIO_NUM_6, 250);
    const int gpio6_pu_slow = measure_pullup_level(GPIO_NUM_6, 15000);
    const uint32_t gpio6_decay_us = measure_decay_after_pullup_us(GPIO_NUM_6, 40000);
    const int gpio26_pu = measure_pullup_level(GPIO_NUM_26, 500);
    const uint32_t gpio26_decay_us = measure_decay_after_pullup_us(GPIO_NUM_26, 20000);
    const int gpio27_float = ({
        gpio_reset_pin(GPIO_NUM_27);
        gpio_set_direction(GPIO_NUM_27, GPIO_MODE_INPUT);
        gpio_set_pull_mode(GPIO_NUM_27, GPIO_FLOATING);
        esp_rom_delay_us(2000);
        gpio_get_level(GPIO_NUM_27);
    });

    int adc_gpio6_raw = -1;
    adc_oneshot_unit_handle_t adc = NULL;
    adc_oneshot_unit_init_cfg_t unit_cfg = {.unit_id = ADC_UNIT_1};
    if (adc_oneshot_new_unit(&unit_cfg, &adc) == ESP_OK) {
        adc_oneshot_chan_cfg_t ch_cfg = {.atten = ADC_ATTEN_DB_12, .bitwidth = ADC_BITWIDTH_DEFAULT};
        if (adc_oneshot_config_channel(adc, ADC_CHANNEL_5, &ch_cfg) == ESP_OK) { // GPIO6 = ADC1_CH5 on ESP32-C5
            adc_oneshot_read(adc, ADC_CHANNEL_5, &adc_gpio6_raw);
        }
        adc_oneshot_del_unit(adc);
    }

    int i2c_found[8];
    int i2c_count = 0;
    i2c_master_bus_handle_t bus = NULL;
    i2c_master_bus_config_t bus_cfg = {
        .i2c_port = I2C_NUM_0,
        .sda_io_num = GPIO_NUM_23,
        .scl_io_num = GPIO_NUM_24,
        .clk_source = I2C_CLK_SRC_DEFAULT,
        .glitch_ignore_cnt = 7,
        .flags.enable_internal_pullup = true,
    };
    if (i2c_new_master_bus(&bus_cfg, &bus) == ESP_OK) {
        for (uint8_t addr = 0x08; addr < 0x78 && i2c_count < 8; addr++) {
            if (i2c_master_probe(bus, addr, 10) == ESP_OK) {
                i2c_found[i2c_count++] = addr;
            }
        }
        i2c_del_master_bus(bus);
    }

    char i2c_json[64] = "[]";
    if (i2c_count > 0) {
        int off = snprintf(i2c_json, sizeof(i2c_json), "[");
        for (int i = 0; i < i2c_count && off < (int)sizeof(i2c_json) - 8; i++) {
            off += snprintf(i2c_json + off, sizeof(i2c_json) - (size_t)off, "%s\"0x%02X\"", i ? "," : "", i2c_found[i]);
        }
        snprintf(i2c_json + off, sizeof(i2c_json) - (size_t)off, "]");
    }

    bool has_tca9554 = false;
    for (int i = 0; i < i2c_count; i++) {
        if (i2c_found[i] == 0x20) has_tca9554 = true;
    }

    const char *guess = "xiao_c5";
    if (psram_cap == 2) {
        guess = "xiao_c5";
    } else if (has_tca9554) {
        guess = "waveshare_c5_pico";
    } else if (flash_cap == 1 && temp_grade == 1 && gpio6_pu_fast == 1) {
        guess = "waveshare_c5_zero";
    } else if (flash_cap == 0 || gpio6_pu_fast == 0) {
        guess = "waveshare_c5_mini_kit_or_wifi6_kit";
    }

    for (;;) {
        printf("@{\"t\":\"ram_probe\",\"mac\":\"%02X:%02X:%02X:%02X:%02X:%02X\","
               "\"wafer\":\"v%u.%u\",\"pkg\":%u,\"efuseFlashCap\":%u,\"efuseFlashVendor\":%u,"
               "\"efusePsramCap\":%u,\"efuseTemp\":%u,"
               "\"gpio6\":{\"puFast\":%d,\"puSlow\":%d,\"decayUs\":%" PRIu32 ",\"adcRaw\":%d},"
               "\"gpio26\":{\"pu\":%d,\"decayUs\":%" PRIu32 "},"
               "\"gpio27Float\":%d,\"i2cCount\":%d,\"i2c\":%s,\"guess\":\"%s\"}\n",
               mac[0], mac[1], mac[2], mac[3], mac[4], mac[5],
               wafer_major, wafer_minor, pkg_ver, flash_cap, flash_vendor,
               psram_cap, temp_grade,
               gpio6_pu_fast, gpio6_pu_slow, gpio6_decay_us, adc_gpio6_raw,
               gpio26_pu, gpio26_decay_us,
               gpio27_float, i2c_count, i2c_json, guess);
        fflush(stdout);
        vTaskDelay(pdMS_TO_TICKS(500));
    }
}
