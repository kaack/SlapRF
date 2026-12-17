/*
 * SlapRF C5 provisioner for the Waveshare ESP32-P4-NANO-WIFI6-DB.
 *
 * Runs from the P4 `ota_0` partition. The SlapRF host app (`factory`) boots into this app only when
 * the onboard ESP32-C5 does not answer on the SlapRF UART link (for example the C5 still runs the
 * factory ESP-Hosted slave firmware). The ESP32-C5 download pins (BOOT, U0TXD, U0RXD) are not wired
 * to the P4, so the only zero-wire path onto a factory C5 is the ESP-Hosted slave OTA over SDIO:
 *
 *   1. ESP-Hosted host starts from its constructor (resets the C5 through GPIO54, brings up SDIO).
 *   2. Read the SlapRF C5 image from the `c5_usb` data partition (written by the web flasher).
 *   3. esp_hosted_slave_ota_begin / write / end / activate (the C5 reboots into the SlapRF image).
 *   4. Erase otadata (boot partition = factory) and restart into the SlapRF host app.
 *
 * Whatever happens, the app always returns to `factory` so a failed provisioning never strands the
 * board in this app. Progress is printed on UART0 (the USB-C CH343 port) as `@{"t":"c5prov",...}` lines.
 */
#include <inttypes.h>
#include <stdio.h>
#include <string.h>

#include "esp_app_desc.h"
#include "esp_app_format.h"
#include "esp_check.h"
#include "esp_err.h"
#include "esp_hosted.h"
#include "esp_hosted_api_types.h"
#include "esp_hosted_ota.h"
#include "esp_log.h"
#include "esp_ota_ops.h"
#include "esp_partition.h"
#include "esp_rom_sys.h"
#include "esp_system.h"
#include "esp_timer.h"
#include "driver/gpio.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "nvs_flash.h"

static const char *TAG = "c5prov";

#define C5_FW_PARTITION_SUBTYPE  0x40 /* c5_usb */
#define OTA_CHUNK                1500
#define MAX_C5_IMAGE_BYTES       0x1E0000
#define P4_C5_EN_GPIO            GPIO_NUM_54
#define P4_C5_IO2_GPIO           GPIO_NUM_6

/*
 * Must run BEFORE esp_hosted_host_init() (default constructor priority 65535), which calls
 * sdmmc_host_init_slot() and binds SDMMC Slot 1 to GPIOs 14..19. Resetting those pins later inside
 * app_main() detaches SDMMC from the pads (`sdmmc_io_reset: 0x108`), whereas leaving stale UART1
 * routing across a software reset blocks SDIO enumeration (`send_op_cond: 0x107`).
 */
static void __attribute__((constructor(120))) pre_hosted_clean_bus(void)
{
    gpio_reset_pin(P4_C5_EN_GPIO);
    gpio_set_direction(P4_C5_EN_GPIO, GPIO_MODE_OUTPUT);
    gpio_set_level(P4_C5_EN_GPIO, 0);

    gpio_reset_pin(P4_C5_IO2_GPIO);
    gpio_set_direction(P4_C5_IO2_GPIO, GPIO_MODE_INPUT);

    for (int pin = 14; pin <= 19; pin++) {
        gpio_reset_pin((gpio_num_t)pin);
        gpio_set_direction((gpio_num_t)pin, GPIO_MODE_INPUT);
        gpio_set_pull_mode((gpio_num_t)pin, GPIO_PULLUP_ONLY);
    }
    /* Hold C5 EN low long enough to discharge the 10k + 1uF RC network on the schematic. */
    esp_rom_delay_us(200000);
    gpio_set_level(P4_C5_EN_GPIO, 1);
    esp_rom_delay_us(50000);
}

static void report(const char *stage, const char *detail)
{
    printf("@{\"t\":\"c5prov\",\"stage\":\"%s\",\"detail\":\"%s\",\"ms\":%" PRIu64 "}\n", stage,
           detail ? detail : "", (uint64_t)(esp_timer_get_time() / 1000));
    fflush(stdout);
}

static void return_to_host_app(const char *why)
{
    report("return", why);
    const esp_partition_t *running = esp_ota_get_running_partition();
    if (running != NULL && running->subtype == ESP_PARTITION_SUBTYPE_APP_FACTORY) {
        /* Bench build flashed straight into `factory`: idle instead of reboot-looping. */
        report("idle", "running from factory");
        for (;;) {
            vTaskDelay(pdMS_TO_TICKS(1000));
        }
    }
    const esp_partition_t *factory =
        esp_partition_find_first(ESP_PARTITION_TYPE_APP, ESP_PARTITION_SUBTYPE_APP_FACTORY, NULL);
    if (factory != NULL) {
        /* Selecting `factory` erases otadata, so the bootloader always lands back on the host app. */
        esp_err_t err = esp_ota_set_boot_partition(factory);
        if (err != ESP_OK) {
            ESP_LOGE(TAG, "set_boot_partition(factory) failed: %s", esp_err_to_name(err));
        }
    }
    vTaskDelay(pdMS_TO_TICKS(300));
    esp_restart();
}

/* Total length of an ESP app image (header + segments + padding + checksum + optional SHA-256). */
static esp_err_t image_length(const esp_partition_t *part, size_t *out_len, esp_app_desc_t *out_desc)
{
    esp_image_header_t hdr;
    ESP_RETURN_ON_ERROR(esp_partition_read(part, 0, &hdr, sizeof(hdr)), TAG, "read header");
    if (hdr.magic != ESP_IMAGE_HEADER_MAGIC) {
        return ESP_ERR_NOT_FOUND;
    }
    if (hdr.chip_id != ESP_CHIP_ID_ESP32C5) {
        ESP_LOGE(TAG, "c5 image chip_id=0x%04x is not an ESP32-C5 image", (unsigned)hdr.chip_id);
        return ESP_ERR_INVALID_VERSION;
    }
    size_t off = sizeof(hdr);
    for (int i = 0; i < hdr.segment_count; i++) {
        esp_image_segment_header_t seg;
        ESP_RETURN_ON_ERROR(esp_partition_read(part, off, &seg, sizeof(seg)), TAG, "read segment");
        if (i == 0 && out_desc != NULL) {
            esp_partition_read(part, off + sizeof(seg), out_desc, sizeof(*out_desc));
        }
        off += sizeof(seg) + seg.data_len;
        if (off > MAX_C5_IMAGE_BYTES) {
            return ESP_ERR_INVALID_SIZE;
        }
    }
    /* ESP image layout: pad + 1 checksum byte align to a 16-byte boundary, followed by optional SHA-256. */
    off = (off + 16U) & ~(size_t)15U;
    if (hdr.hash_appended == 1) {
        off += 32;
    }
    *out_len = off;
    return ESP_OK;
}

static esp_err_t push_image(const esp_partition_t *part, size_t len)
{
    static uint8_t buf[OTA_CHUNK];
    ESP_RETURN_ON_ERROR(esp_hosted_slave_ota_begin(), TAG, "ota_begin");
    size_t done = 0;
    int last_pct = -1;
    while (done < len) {
        const size_t n = (len - done) > sizeof(buf) ? sizeof(buf) : (len - done);
        esp_err_t err = esp_partition_read(part, done, buf, n);
        if (err == ESP_OK) {
            err = esp_hosted_slave_ota_write(buf, (uint32_t)n);
        }
        if (err != ESP_OK) {
            ESP_LOGE(TAG, "ota_write at %u failed: %s", (unsigned)done, esp_err_to_name(err));
            esp_hosted_slave_ota_end();
            return err;
        }
        done += n;
        const int pct = (int)((done * 100U) / len);
        if (pct / 10 != last_pct / 10) {
            char d[32];
            snprintf(d, sizeof(d), "%d%%", pct);
            report("write", d);
            last_pct = pct;
        }
    }
    ESP_RETURN_ON_ERROR(esp_hosted_slave_ota_end(), TAG, "ota_end");
    return ESP_OK;
}

void app_main(void)
{
    report("start", "esp-hosted sdio");
    esp_err_t nvs_err = nvs_flash_init();
    if (nvs_err == ESP_ERR_NVS_NO_FREE_PAGES || nvs_err == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        nvs_flash_erase();
        nvs_flash_init();
    }

    if (esp_hosted_connect_to_slave() != ESP_OK) {
        return_to_host_app("sdio link down");
    }
    char d[96];
    esp_hosted_coprocessor_fwver_t ver = {0};
    if (esp_hosted_get_coprocessor_fwversion(&ver) == ESP_OK) {
        snprintf(d, sizeof(d), "esp-hosted %" PRIu32 ".%" PRIu32 ".%" PRIu32, ver.major1, ver.minor1, ver.patch1);
        report("slave", d);
    } else {
        /* esp_hosted_connect_to_slave() returns OK even when SDIO card init failed. */
        return_to_host_app("esp-hosted slave not answering");
    }

    const esp_partition_t *img =
        esp_partition_find_first(ESP_PARTITION_TYPE_DATA, C5_FW_PARTITION_SUBTYPE, "c5_usb");
    if (img == NULL) {
        return_to_host_app("no c5_usb partition");
    }
    size_t img_len = 0;
    esp_app_desc_t desc = {0};
    esp_err_t err = image_length(img, &img_len, &desc);
    if (err != ESP_OK) {
        return_to_host_app("no c5 image staged");
    }
    snprintf(d, sizeof(d), "%s %s %u bytes", desc.project_name, desc.version, (unsigned)img_len);
    report("image", d);

    err = push_image(img, img_len);
    if (err != ESP_OK) {
        return_to_host_app(esp_err_to_name(err));
    }
    report("activate", "c5 reboots into slaprf");
    err = esp_hosted_slave_ota_activate();
    if (err != ESP_OK) {
        /* Older slaves (< 2.6) switch partitions in ota_end and only need a reset. */
        ESP_LOGW(TAG, "ota_activate: %s", esp_err_to_name(err));
    }
    vTaskDelay(pdMS_TO_TICKS(1500));
    return_to_host_app("done");
}
