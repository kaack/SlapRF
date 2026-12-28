package firmware

import (
	"bytes"
	"fmt"
	"strings"
)

// SlapRF ships isolated per-board ESP-IDF projects under firmware/ (`slaprf_xiao_c5_usb`,
// `slaprf_xiao_c5_ble`, `slaprf_waveshare_c5_zero_usb`, `slaprf_waveshare_c5_zero_ble`,
// `slaprf_waveshare_c5_wifi6_kit_usb`, `slaprf_waveshare_c5_wifi6_kit_ble`,
// `slaprf_waveshare_c5_mini_kit_usb`, `slaprf_waveshare_c5_mini_kit_ble`) that share
// the exact same 160-byte SLAPRF02 config block and over-the-air 2.4 GHz ESP-NOW protocol.

const (
	// ImageName is the merged ESP-IDF flash image (bootloader + partition table + app) built from
	// firmware/slaprf_xiao_c5_usb and served to the browser flasher as web/firmware/<ImageName>.
	ImageName = "slaprf-xiao-c5.bin"

	// BLEImageName is the merged Bluetooth Hub flash image built from firmware/slaprf_xiao_c5_ble
	// and served as web/firmware/<BLEImageName>.
	BLEImageName = "slaprf-xiao-c5-ble.bin"

	// WiFiImageName is the merged 2.4 GHz Wi-Fi SoftAP Hub & protocol-v4 Spoke flash image
	// built from firmware/slaprf_xiao_c5_wifi and served as web/firmware/<WiFiImageName>.
	WiFiImageName = "slaprf-xiao-c5-wifi.bin"

	// WaveshareC5ZeroUSBImageName is the merged USB Hub & Spoke flash image built from
	// firmware/slaprf_waveshare_c5_zero_usb.
	WaveshareC5ZeroUSBImageName = "slaprf-waveshare-c5-zero-usb.bin"

	// WaveshareC5ZeroBLEImageName is the merged Bluetooth Hub flash image built from
	// firmware/slaprf_waveshare_c5_zero_ble.
	WaveshareC5ZeroBLEImageName = "slaprf-waveshare-c5-zero-ble.bin"

	// WaveshareC5ZeroWiFiImageName is the merged 2.4 GHz Wi-Fi SoftAP Hub & protocol-v4 Spoke
	// flash image built from firmware/slaprf_waveshare_c5_zero_wifi.
	WaveshareC5ZeroWiFiImageName = "slaprf-waveshare-c5-zero-wifi.bin"

	// WaveshareC5Wifi6KitUSBImageName is the merged USB Hub & Spoke flash image built from
	// firmware/slaprf_waveshare_c5_wifi6_kit_usb.
	WaveshareC5Wifi6KitUSBImageName = "slaprf-waveshare-c5-wifi6-kit-usb.bin"

	// WaveshareC5Wifi6KitBLEImageName is the merged Bluetooth Hub flash image built from
	// firmware/slaprf_waveshare_c5_wifi6_kit_ble.
	WaveshareC5Wifi6KitBLEImageName = "slaprf-waveshare-c5-wifi6-kit-ble.bin"

	// WaveshareC5Wifi6KitWiFiImageName is the merged 2.4 GHz Wi-Fi SoftAP Hub & protocol-v4 Spoke
	// flash image built from firmware/slaprf_waveshare_c5_wifi6_kit_wifi.
	WaveshareC5Wifi6KitWiFiImageName = "slaprf-waveshare-c5-wifi6-kit-wifi.bin"

	// WaveshareC5MiniKitUSBImageName is the merged USB Hub & Spoke flash image built from
	// firmware/slaprf_waveshare_c5_mini_kit_usb.
	WaveshareC5MiniKitUSBImageName = "slaprf-waveshare-c5-mini-kit-usb.bin"

	// WaveshareC5MiniKitBLEImageName is the merged Bluetooth Hub flash image built from
	// firmware/slaprf_waveshare_c5_mini_kit_ble.
	WaveshareC5MiniKitBLEImageName = "slaprf-waveshare-c5-mini-kit-ble.bin"

	// WaveshareC5MiniKitWiFiImageName is the merged 2.4 GHz Wi-Fi SoftAP Hub & protocol-v4 Spoke
	// flash image built from firmware/slaprf_waveshare_c5_mini_kit_wifi.
	WaveshareC5MiniKitWiFiImageName = "slaprf-waveshare-c5-mini-kit-wifi.bin"

	// WaveshareC5PicoUSBImageName is the merged USB Hub & Spoke flash image built from
	// firmware/slaprf_waveshare_c5_pico_usb.
	WaveshareC5PicoUSBImageName = "slaprf-waveshare-c5-pico-usb.bin"

	// WaveshareC5PicoBLEImageName is the merged Bluetooth Hub flash image built from
	// firmware/slaprf_waveshare_c5_pico_ble.
	WaveshareC5PicoBLEImageName = "slaprf-waveshare-c5-pico-ble.bin"

	// WaveshareC5PicoWiFiImageName is the merged 2.4 GHz Wi-Fi SoftAP Hub & protocol-v4 Spoke
	// flash image built from firmware/slaprf_waveshare_c5_pico_wifi.
	WaveshareC5PicoWiFiImageName = "slaprf-waveshare-c5-pico-wifi.bin"

	// WaveshareP4NanoWifi6DBUSBImageName is the merged 16 MB ESP32-P4 + ESP32-C5 wired (Ethernet/PoE
	// & USB) Hub and Spoke flash image built from firmware/slaprf_waveshare_p4_nano_wifi6_db_{usb,p4_host,p4_prov}.
	WaveshareP4NanoWifi6DBUSBImageName = "slaprf-waveshare-p4-nano-wifi6-db-usb.bin"

	// WaveshareP4NanoWifi6DBBLEImageName is the merged 16 MB ESP32-P4 + ESP32-C5 Bluetooth Hub flash
	// image built from firmware/slaprf_waveshare_p4_nano_wifi6_db_{ble,p4_host,p4_prov}.
	WaveshareP4NanoWifi6DBBLEImageName = "slaprf-waveshare-p4-nano-wifi6-db-ble.bin"

	// WaveshareP4NanoWifi6DBWiFiImageName is the merged 16 MB ESP32-P4 + ESP32-C5 2.4 GHz Wi-Fi Hub
	// flash image built from firmware/slaprf_waveshare_p4_nano_wifi6_db_{wifi,p4_host,p4_prov}.
	WaveshareP4NanoWifi6DBWiFiImageName = "slaprf-waveshare-p4-nano-wifi6-db-wifi.bin"

	// PoEBridgeImageName is the merged ESP32-P4 PoE Ethernet <-> USB Host bridge image built
	// from firmware/slaprf_p4_poe_bridge and served as web/firmware/<PoEBridgeImageName>.
	PoEBridgeImageName = "slaprf-p4-poe-bridge.bin"

	// S3PoEBridgeImageName is the merged ESP32-S3-ETH PoE Ethernet <-> 3.3V UART bridge image
	// built from firmware/slaprf_s3_poe_bridge and served as web/firmware/<S3PoEBridgeImageName>.
	S3PoEBridgeImageName = "slaprf-s3-eth-poe-bridge.bin"

	// RadioLinkBackpackImageName is the ESP8285 ExpressLRS TX Backpack image built from
	// firmware/slaprf_radio_link_backpack and served as web/firmware/<RadioLinkBackpackImageName>.
	RadioLinkBackpackImageName = "slaprf-radio-link-backpack-esp8285.bin"

	// RadioLinkBackpackC3ImageName is the merged ESP32-C3 ExpressLRS TX Backpack image built from
	// firmware/slaprf_radio_link_backpack and served as web/firmware/<RadioLinkBackpackC3ImageName>.
	RadioLinkBackpackC3ImageName = "slaprf-radio-link-backpack-c3.bin"

	// Patched ExpressLRS 3.6.4 & 4.1.0 Unified TX images with CRSF 0xCE TX Backpack bridging,
	// built reproducibly via firmware/tools/elrs_tx_bridge/build_elrs_tx_bridge.sh.
	ElrsTx364Esp322400ImageName   = "slaprf-elrs-tx-3.6.4-esp32-2400.bin"
	ElrsTx364Esp32Lr1121ImageName = "slaprf-elrs-tx-3.6.4-esp32-lr1121.bin"
	ElrsTx364Esp32S32400ImageName = "slaprf-elrs-tx-3.6.4-esp32s3-2400.bin"
	ElrsTx410Esp322400ImageName   = "slaprf-elrs-tx-4.1.0-esp32-2400.bin"
	ElrsTx410Esp32Lr1121ImageName = "slaprf-elrs-tx-4.1.0-esp32-lr1121.bin"
	ElrsTx410Esp32S32400ImageName = "slaprf-elrs-tx-4.1.0-esp32s3-2400.bin"

	// ElrsTxTargetsFilename maps SupportedRadioIds to Unified ExpressLRS TX pin layouts and metadata.
	ElrsTxTargetsFilename = "slaprf-elrs-tx-targets.json"

	// EdgeTXLuaBundleFilename is the JSON bundle of SlapRF.lua and SlapRF/*.lua modules
	// served as /firmware/<EdgeTXLuaBundleFilename> for the browser SD card installer.
	EdgeTXLuaBundleFilename = "slaprf-edgetx-lua.json"

	// ManifestFilename is the lightweight JSON catalog (size + SHA-256 per built .bin) embedded
	// in Portable and Android builds when the 33 MB firmware/*.bin blobs are fetched on demand.
	ManifestFilename = "manifest.json"

	// SweepHz is the 5.8 GHz sweep rate compiled into the USB/Spoke firmware (SWEEP_HZ in main.c).
	SweepHz = 100

	// MaxWindowSamples bounds the sliding-window frame size the laptop ingest accepts.
	MaxWindowSamples = 6
)

// TimerBoard identifies a supported ESP32-C5 gate timer board variant.
type TimerBoard string

const (
	BoardXiaoC5                 TimerBoard = "xiao_c5"
	BoardWaveshareC5Zero        TimerBoard = "waveshare_c5_zero"
	BoardWaveshareC5Wifi6Kit    TimerBoard = "waveshare_c5_wifi6_kit"
	BoardWaveshareC5MiniKit     TimerBoard = "waveshare_c5_mini_kit"
	BoardWaveshareC5Pico        TimerBoard = "waveshare_c5_pico"
	BoardWaveshareP4NanoWifi6DB TimerBoard = "waveshare_p4_nano_wifi6_db"
)

// ParseTimerBoard normalizes a board identifier string, defaulting to BoardXiaoC5.
func ParseTimerBoard(s string) TimerBoard {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case "waveshare_c5_zero", "waveshare-c5-zero", "c5_zero", "c5-zero":
		return BoardWaveshareC5Zero
	case "waveshare_c5_wifi6_kit", "waveshare-c5-wifi6-kit", "c5_wifi6_kit", "c5-wifi6-kit":
		return BoardWaveshareC5Wifi6Kit
	case "waveshare_c5_mini_kit", "waveshare-c5-mini-kit", "c5_mini_kit", "c5-mini-kit":
		return BoardWaveshareC5MiniKit
	case "waveshare_c5_pico", "waveshare-c5-pico", "c5_pico", "c5-pico":
		return BoardWaveshareC5Pico
	case "waveshare_p4_nano_wifi6_db", "waveshare-p4-nano-wifi6-db", "p4_nano_wifi6_db", "p4-nano-wifi6-db",
		"esp32_p4_nano_wifi6_db", "esp32-p4-nano-wifi6-db":
		return BoardWaveshareP4NanoWifi6DB
	default:
		return BoardXiaoC5
	}
}

// BoardDisplayName returns the human-readable hardware board name for a TimerBoard.
func BoardDisplayName(board TimerBoard) string {
	switch ParseTimerBoard(string(board)) {
	case BoardWaveshareC5Zero:
		return "Waveshare ESP32-C5-Zero"
	case BoardWaveshareC5Wifi6Kit:
		return "Waveshare ESP32-C5-WIFI6-KIT"
	case BoardWaveshareC5MiniKit:
		return "Waveshare ESP32-C5-MINI-KIT"
	case BoardWaveshareC5Pico:
		return "Waveshare ESP32-C5-Pico"
	case BoardWaveshareP4NanoWifi6DB:
		return "Waveshare ESP32-P4-NANO-WIFI6-DB"
	default:
		return "Seeed Studio XIAO ESP32-C5"
	}
}

// HubLink is how a Hub timer talks to the host: over the USB cable (default image), over
// Bluetooth LE (dedicated BLE Hub image), over Wi-Fi (dedicated SoftAP/Station Hub image),
// or over wired 100 Mbps Ethernet / PoE (on boards with onboard RMII Ethernet such as ESP32-P4-NANO-WIFI6-DB).
// All Spokes use the board's universal USB/Spoke protocol-v4 image regardless of HubLink.
type HubLink string

const (
	HubLinkUSB     HubLink = "usb"
	HubLinkBLE     HubLink = "ble"
	HubLinkWiFi    HubLink = "wifi"
	HubLinkNetwork HubLink = "network"
)

// ParseHubLink maps a user / API string to a HubLink. Anything unknown is USB.
func ParseHubLink(s string) HubLink {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case "ble", "bluetooth":
		return HubLinkBLE
	case "wifi", "wi-fi", "wifi_ap", "wifi-ap", "slaprf_wifi":
		return HubLinkWiFi
	case "network", "eth", "ethernet", "poe":
		return HubLinkNetwork
	default:
		return HubLinkUSB
	}
}

// BoardSupportsWiFi reports whether a dedicated 2.4 GHz Wi-Fi SoftAP / protocol-v4 Spoke
// firmware image exists for the given timer board variant.
func BoardSupportsWiFi(board TimerBoard) bool {
	switch ParseTimerBoard(string(board)) {
	case BoardXiaoC5, BoardWaveshareC5Zero, BoardWaveshareC5Wifi6Kit, BoardWaveshareC5MiniKit,
		BoardWaveshareC5Pico, BoardWaveshareP4NanoWifi6DB:
		return true
	default:
		return false
	}
}

// BoardSupportsNetwork reports whether the timer board has native onboard Ethernet / PoE Hub support.
func BoardSupportsNetwork(board TimerBoard) bool {
	return ParseTimerBoard(string(board)) == BoardWaveshareP4NanoWifi6DB
}

// ImageNames lists every firmware image file the web flasher may serve, primary XIAO USB image first.
func ImageNames() []string {
	return []string{
		ImageName,
		BLEImageName,
		WiFiImageName,
		WaveshareC5ZeroUSBImageName,
		WaveshareC5ZeroBLEImageName,
		WaveshareC5ZeroWiFiImageName,
		WaveshareC5Wifi6KitUSBImageName,
		WaveshareC5Wifi6KitBLEImageName,
		WaveshareC5Wifi6KitWiFiImageName,
		WaveshareC5MiniKitUSBImageName,
		WaveshareC5MiniKitBLEImageName,
		WaveshareC5MiniKitWiFiImageName,
		WaveshareC5PicoUSBImageName,
		WaveshareC5PicoBLEImageName,
		WaveshareC5PicoWiFiImageName,
		WaveshareP4NanoWifi6DBUSBImageName,
		WaveshareP4NanoWifi6DBBLEImageName,
		WaveshareP4NanoWifi6DBWiFiImageName,
		PoEBridgeImageName,
		S3PoEBridgeImageName,
		RadioLinkBackpackImageName,
		RadioLinkBackpackC3ImageName,
		ElrsTx364Esp322400ImageName,
		ElrsTx364Esp32Lr1121ImageName,
		ElrsTx364Esp32S32400ImageName,
		ElrsTx410Esp322400ImageName,
		ElrsTx410Esp32Lr1121ImageName,
		ElrsTx410Esp32S32400ImageName,
	}
}

// IsKnownImageName reports whether name is an allowlisted SlapRF firmware binary filename.
func IsKnownImageName(name string) bool {
	for _, candidate := range ImageNames() {
		if name == candidate {
			return true
		}
	}
	return false
}

// IsPoEBridgeImageName reports whether name is a standalone PoE Bridge firmware image
// (which does not carry a 160-byte SLAPRF02 timer config block).
func IsPoEBridgeImageName(name string) bool {
	return name == PoEBridgeImageName || name == S3PoEBridgeImageName
}

// IsRadioLinkBackpackImageName reports whether name is a SlapRF Link TX Backpack image (ESP8285 or ESP32-C3).
func IsRadioLinkBackpackImageName(name string) bool {
	return name == RadioLinkBackpackImageName || name == RadioLinkBackpackC3ImageName
}

// IsRadioElrsTxBridgeImageName reports whether name is a CRSF 0xCE-bridged ExpressLRS Unified TX image.
func IsRadioElrsTxBridgeImageName(name string) bool {
	switch name {
	case ElrsTx364Esp322400ImageName,
		ElrsTx364Esp32Lr1121ImageName,
		ElrsTx364Esp32S32400ImageName,
		ElrsTx410Esp322400ImageName,
		ElrsTx410Esp32Lr1121ImageName,
		ElrsTx410Esp32S32400ImageName:
		return true
	default:
		return false
	}
}

// ManifestEntry records build-time metadata for a single compiled firmware .bin asset.
type ManifestEntry struct {
	Filename  string `json:"filename"`
	SizeBytes int    `json:"sizeBytes"`
	SHA256    string `json:"sha256"`
}

// Manifest lists build-time hashes and byte sizes for compiled firmware images so Portable
// and Android builds can answer HEAD probes offline and verify on-demand CDN downloads.
type Manifest struct {
	Images map[string]ManifestEntry `json:"images"`
}

// ValidateBinaryImage verifies that raw bytes represent a plausible ESP firmware image for filename.
func ValidateBinaryImage(filename string, raw []byte) error {
	if !IsKnownImageName(filename) {
		return fmt.Errorf("unknown firmware image %q", filename)
	}
	if len(raw) < 4096 {
		return fmt.Errorf("firmware image %q is too small (%d bytes)", filename, len(raw))
	}
	hasMagic := raw[0] == 0xE9 ||
		(len(raw) > 0x1000 && raw[0x1000] == 0xE9) ||
		(len(raw) > 0x2000 && raw[0x2000] == 0xE9) ||
		(len(raw) > 0x10000 && raw[0x10000] == 0xE9)
	if !hasMagic {
		return fmt.Errorf("firmware image %q is missing Espressif 0xE9 image header", filename)
	}
	if !IsPoEBridgeImageName(filename) && !IsRadioLinkBackpackImageName(filename) && !IsRadioElrsTxBridgeImageName(filename) {
		off := bytes.Index(raw, []byte(ConfigMagic))
		if off < 0 || off+configLen > len(raw) {
			return fmt.Errorf("firmware image %q is missing SLAPRF02 config block", filename)
		}
	}
	return nil
}

// OptionalImageNames lists optional compiled `.bin` files copied when present in `web/firmware/`
// (with no synthetic placeholder written when absent).
func OptionalImageNames() []string {
	return []string{
		BLEImageName,
		WiFiImageName,
		WaveshareC5ZeroUSBImageName,
		WaveshareC5ZeroBLEImageName,
		WaveshareC5ZeroWiFiImageName,
		WaveshareC5Wifi6KitUSBImageName,
		WaveshareC5Wifi6KitBLEImageName,
		WaveshareC5Wifi6KitWiFiImageName,
		WaveshareC5MiniKitUSBImageName,
		WaveshareC5MiniKitBLEImageName,
		WaveshareC5MiniKitWiFiImageName,
		WaveshareC5PicoUSBImageName,
		WaveshareC5PicoBLEImageName,
		WaveshareC5PicoWiFiImageName,
		WaveshareP4NanoWifi6DBUSBImageName,
		WaveshareP4NanoWifi6DBBLEImageName,
		WaveshareP4NanoWifi6DBWiFiImageName,
		PoEBridgeImageName,
		S3PoEBridgeImageName,
		RadioLinkBackpackImageName,
		RadioLinkBackpackC3ImageName,
		ElrsTx364Esp322400ImageName,
		ElrsTx364Esp32Lr1121ImageName,
		ElrsTx364Esp32S32400ImageName,
		ElrsTx410Esp322400ImageName,
		ElrsTx410Esp32Lr1121ImageName,
		ElrsTx410Esp32S32400ImageName,
	}
}

// ImageNameForBoard returns the firmware image file for a specific ESP32-C5 board, role, and Hub link.
// Spokes always use the board's universal protocol-v4 USB/Spoke image across USB, Bluetooth, Wi-Fi,
// and PoE Bridge Hubs; only a Hub selects the dedicated Bluetooth or Wi-Fi Hub image.
func ImageNameForBoard(board TimerBoard, role uint8, link HubLink) string {
	isWiFi := role == RoleHubTimer && link == HubLinkWiFi
	isBLE := role == RoleHubTimer && link == HubLinkBLE
	switch ParseTimerBoard(string(board)) {
	case BoardWaveshareC5Zero:
		if isWiFi {
			return WaveshareC5ZeroWiFiImageName
		}
		if isBLE {
			return WaveshareC5ZeroBLEImageName
		}
		return WaveshareC5ZeroUSBImageName
	case BoardWaveshareC5Wifi6Kit:
		if isWiFi {
			return WaveshareC5Wifi6KitWiFiImageName
		}
		if isBLE {
			return WaveshareC5Wifi6KitBLEImageName
		}
		return WaveshareC5Wifi6KitUSBImageName
	case BoardWaveshareC5MiniKit:
		if isWiFi {
			return WaveshareC5MiniKitWiFiImageName
		}
		if isBLE {
			return WaveshareC5MiniKitBLEImageName
		}
		return WaveshareC5MiniKitUSBImageName
	case BoardWaveshareC5Pico:
		if isWiFi {
			return WaveshareC5PicoWiFiImageName
		}
		if isBLE {
			return WaveshareC5PicoBLEImageName
		}
		return WaveshareC5PicoUSBImageName
	case BoardWaveshareP4NanoWifi6DB:
		if isWiFi {
			return WaveshareP4NanoWifi6DBWiFiImageName
		}
		if isBLE {
			return WaveshareP4NanoWifi6DBBLEImageName
		}
		return WaveshareP4NanoWifi6DBUSBImageName
	default:
		if isWiFi {
			return WiFiImageName
		}
		if isBLE {
			return BLEImageName
		}
		return ImageName
	}
}

// ImageNameFor returns the XIAO ESP32-C5 firmware image file for a timer role and Hub link.
func ImageNameFor(role uint8, link HubLink) string {
	return ImageNameForBoard(BoardXiaoC5, role, link)
}

func boardDownloadPrefix(board TimerBoard) string {
	switch ParseTimerBoard(string(board)) {
	case BoardWaveshareC5Zero:
		return "slaprf-waveshare-c5-zero"
	case BoardWaveshareC5Wifi6Kit:
		return "slaprf-waveshare-c5-wifi6-kit"
	case BoardWaveshareC5MiniKit:
		return "slaprf-waveshare-c5-mini-kit"
	case BoardWaveshareC5Pico:
		return "slaprf-waveshare-c5-pico"
	case BoardWaveshareP4NanoWifi6DB:
		return "slaprf-waveshare-p4-nano-wifi6-db"
	default:
		return "slaprf-xiao-c5"
	}
}

// PatchImageForBoard stamps cfg into base for the given board and Hub link.
func PatchImageForBoard(base []byte, cfg TimerConfig, board TimerBoard, link HubLink) (*BuiltImage, error) {
	if link == HubLinkBLE {
		cfg.Role = RoleHubTimer
	}
	built, err := PatchImage(base, cfg)
	if err != nil {
		return nil, err
	}
	prefix := boardDownloadPrefix(board)
	roleSlug := "hub"
	if built.Config.Role == RoleSpokeTimer {
		roleSlug = "spoke"
	}
	if link == HubLinkBLE {
		built.Filename = fmt.Sprintf("%s-ble-hub-%s.bin", prefix, built.Config.FirmwareVersion)
	} else if link == HubLinkWiFi && built.Config.Role == RoleHubTimer {
		built.Filename = fmt.Sprintf("%s-wifi-hub-%s.bin", prefix, built.Config.FirmwareVersion)
	} else if link == HubLinkNetwork && built.Config.Role == RoleHubTimer {
		built.Filename = fmt.Sprintf("%s-network-hub-%s.bin", prefix, built.Config.FirmwareVersion)
	} else {
		built.Filename = fmt.Sprintf("%s-%s-%s.bin", prefix, roleSlug, built.Config.FirmwareVersion)
	}
	return built, nil
}

// PatchImageForLink is PatchImageForBoard for the default XIAO ESP32-C5 board.
func PatchImageForLink(base []byte, cfg TimerConfig, link HubLink) (*BuiltImage, error) {
	return PatchImageForBoard(base, cfg, BoardXiaoC5, link)
}
