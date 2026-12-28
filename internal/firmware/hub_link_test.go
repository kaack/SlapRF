package firmware

import (
	"crypto/sha256"
	"testing"

	"slaprf/internal/domain"
)

func TestImageNameFor(t *testing.T) {
	cases := []struct {
		board TimerBoard
		role  uint8
		link  HubLink
		want  string
	}{
		{BoardXiaoC5, RoleHubTimer, HubLinkUSB, ImageName},
		{BoardXiaoC5, RoleHubTimer, HubLinkBLE, BLEImageName},
		{BoardXiaoC5, RoleHubTimer, HubLinkWiFi, WiFiImageName},
		{BoardXiaoC5, RoleSpokeTimer, HubLinkUSB, ImageName},
		{BoardXiaoC5, RoleSpokeTimer, HubLinkBLE, ImageName},
		{BoardXiaoC5, RoleSpokeTimer, HubLinkWiFi, ImageName},
		{BoardWaveshareC5Zero, RoleHubTimer, HubLinkUSB, WaveshareC5ZeroUSBImageName},
		{BoardWaveshareC5Zero, RoleHubTimer, HubLinkBLE, WaveshareC5ZeroBLEImageName},
		{BoardWaveshareC5Zero, RoleHubTimer, HubLinkWiFi, WaveshareC5ZeroWiFiImageName},
		{BoardWaveshareC5Zero, RoleSpokeTimer, HubLinkUSB, WaveshareC5ZeroUSBImageName},
		{BoardWaveshareC5Zero, RoleSpokeTimer, HubLinkBLE, WaveshareC5ZeroUSBImageName},
		{BoardWaveshareC5Zero, RoleSpokeTimer, HubLinkWiFi, WaveshareC5ZeroUSBImageName},
		{BoardWaveshareC5Wifi6Kit, RoleHubTimer, HubLinkUSB, WaveshareC5Wifi6KitUSBImageName},
		{BoardWaveshareC5Wifi6Kit, RoleHubTimer, HubLinkBLE, WaveshareC5Wifi6KitBLEImageName},
		{BoardWaveshareC5Wifi6Kit, RoleHubTimer, HubLinkWiFi, WaveshareC5Wifi6KitWiFiImageName},
		{BoardWaveshareC5Wifi6Kit, RoleSpokeTimer, HubLinkUSB, WaveshareC5Wifi6KitUSBImageName},
		{BoardWaveshareC5Wifi6Kit, RoleSpokeTimer, HubLinkBLE, WaveshareC5Wifi6KitUSBImageName},
		{BoardWaveshareC5Wifi6Kit, RoleSpokeTimer, HubLinkWiFi, WaveshareC5Wifi6KitUSBImageName},
		{BoardWaveshareC5MiniKit, RoleHubTimer, HubLinkUSB, WaveshareC5MiniKitUSBImageName},
		{BoardWaveshareC5MiniKit, RoleHubTimer, HubLinkBLE, WaveshareC5MiniKitBLEImageName},
		{BoardWaveshareC5MiniKit, RoleHubTimer, HubLinkWiFi, WaveshareC5MiniKitWiFiImageName},
		{BoardWaveshareC5MiniKit, RoleSpokeTimer, HubLinkUSB, WaveshareC5MiniKitUSBImageName},
		{BoardWaveshareC5MiniKit, RoleSpokeTimer, HubLinkBLE, WaveshareC5MiniKitUSBImageName},
		{BoardWaveshareC5MiniKit, RoleSpokeTimer, HubLinkWiFi, WaveshareC5MiniKitUSBImageName},
		{BoardWaveshareC5Pico, RoleHubTimer, HubLinkUSB, WaveshareC5PicoUSBImageName},
		{BoardWaveshareC5Pico, RoleHubTimer, HubLinkBLE, WaveshareC5PicoBLEImageName},
		{BoardWaveshareC5Pico, RoleHubTimer, HubLinkWiFi, WaveshareC5PicoWiFiImageName},
		{BoardWaveshareC5Pico, RoleSpokeTimer, HubLinkUSB, WaveshareC5PicoUSBImageName},
		{BoardWaveshareC5Pico, RoleSpokeTimer, HubLinkBLE, WaveshareC5PicoUSBImageName},
		{BoardWaveshareC5Pico, RoleSpokeTimer, HubLinkWiFi, WaveshareC5PicoUSBImageName},
		{BoardWaveshareP4NanoWifi6DB, RoleHubTimer, HubLinkUSB, WaveshareP4NanoWifi6DBUSBImageName},
		{BoardWaveshareP4NanoWifi6DB, RoleHubTimer, HubLinkNetwork, WaveshareP4NanoWifi6DBUSBImageName},
		{BoardWaveshareP4NanoWifi6DB, RoleHubTimer, HubLinkBLE, WaveshareP4NanoWifi6DBBLEImageName},
		{BoardWaveshareP4NanoWifi6DB, RoleHubTimer, HubLinkWiFi, WaveshareP4NanoWifi6DBWiFiImageName},
		{BoardWaveshareP4NanoWifi6DB, RoleSpokeTimer, HubLinkUSB, WaveshareP4NanoWifi6DBUSBImageName},
		{BoardWaveshareP4NanoWifi6DB, RoleSpokeTimer, HubLinkNetwork, WaveshareP4NanoWifi6DBUSBImageName},
		{BoardWaveshareP4NanoWifi6DB, RoleSpokeTimer, HubLinkBLE, WaveshareP4NanoWifi6DBUSBImageName},
		{BoardWaveshareP4NanoWifi6DB, RoleSpokeTimer, HubLinkWiFi, WaveshareP4NanoWifi6DBUSBImageName},
	}
	for _, c := range cases {
		if got := ImageNameForBoard(c.board, c.role, c.link); got != c.want {
			t.Errorf("ImageNameForBoard(%q, %d, %q) = %q, want %q", c.board, c.role, c.link, got, c.want)
		}
	}
	if got := ImageNameFor(RoleHubTimer, HubLinkBLE); got != BLEImageName {
		t.Fatalf("ImageNameFor BLE = %q, want %q", got, BLEImageName)
	}
	if got := ImageNameFor(RoleHubTimer, HubLinkWiFi); got != WiFiImageName {
		t.Fatalf("ImageNameFor WiFi Hub = %q, want %q", got, WiFiImageName)
	}
	if got := ImageNameFor(RoleSpokeTimer, HubLinkWiFi); got != ImageName {
		t.Fatalf("ImageNameFor WiFi Spoke = %q, want universal Spoke %q", got, ImageName)
	}
	names := ImageNames()
	if len(names) != 28 ||
		names[0] != ImageName ||
		names[1] != BLEImageName ||
		names[2] != WiFiImageName ||
		names[3] != WaveshareC5ZeroUSBImageName ||
		names[4] != WaveshareC5ZeroBLEImageName ||
		names[5] != WaveshareC5ZeroWiFiImageName ||
		names[6] != WaveshareC5Wifi6KitUSBImageName ||
		names[7] != WaveshareC5Wifi6KitBLEImageName ||
		names[8] != WaveshareC5Wifi6KitWiFiImageName ||
		names[9] != WaveshareC5MiniKitUSBImageName ||
		names[10] != WaveshareC5MiniKitBLEImageName ||
		names[11] != WaveshareC5MiniKitWiFiImageName ||
		names[12] != WaveshareC5PicoUSBImageName ||
		names[13] != WaveshareC5PicoBLEImageName ||
		names[14] != WaveshareC5PicoWiFiImageName ||
		names[15] != WaveshareP4NanoWifi6DBUSBImageName ||
		names[16] != WaveshareP4NanoWifi6DBBLEImageName ||
		names[17] != WaveshareP4NanoWifi6DBWiFiImageName ||
		names[18] != PoEBridgeImageName ||
		names[19] != S3PoEBridgeImageName ||
		names[20] != RadioLinkBackpackImageName ||
		names[21] != RadioLinkBackpackC3ImageName ||
		names[22] != ElrsTx364Esp322400ImageName ||
		names[23] != ElrsTx364Esp32Lr1121ImageName ||
		names[24] != ElrsTx364Esp32S32400ImageName ||
		names[25] != ElrsTx410Esp322400ImageName ||
		names[26] != ElrsTx410Esp32Lr1121ImageName ||
		names[27] != ElrsTx410Esp32S32400ImageName {
		t.Fatalf("ImageNames() = %v", names)
	}
}

func TestParseHubLinkAndBoard(t *testing.T) {
	for in, want := range map[string]HubLink{
		"ble": HubLinkBLE, "BLE": HubLinkBLE, " bluetooth ": HubLinkBLE,
		"wifi": HubLinkWiFi, "WIFI": HubLinkWiFi, "wi-fi": HubLinkWiFi, "wifi_ap": HubLinkWiFi, "slaprf_wifi": HubLinkWiFi,
		"network": HubLinkNetwork, "NETWORK": HubLinkNetwork, "eth": HubLinkNetwork, "ethernet": HubLinkNetwork, "poe": HubLinkNetwork,
		"usb": HubLinkUSB, "": HubLinkUSB, "unknown": HubLinkUSB,
	} {
		if got := ParseHubLink(in); got != want {
			t.Errorf("ParseHubLink(%q) = %q, want %q", in, got, want)
		}
	}
	for in, want := range map[string]TimerBoard{
		"waveshare_c5_zero":            BoardWaveshareC5Zero,
		"c5-zero":                      BoardWaveshareC5Zero,
		"waveshare_c5_wifi6_kit":       BoardWaveshareC5Wifi6Kit,
		"c5-wifi6-kit":                 BoardWaveshareC5Wifi6Kit,
		"waveshare_c5_mini_kit":        BoardWaveshareC5MiniKit,
		"c5-mini-kit":                  BoardWaveshareC5MiniKit,
		"waveshare_c5_pico":            BoardWaveshareC5Pico,
		"c5-pico":                      BoardWaveshareC5Pico,
		"waveshare_p4_nano_wifi6_db":   BoardWaveshareP4NanoWifi6DB,
		"p4-nano-wifi6-db":             BoardWaveshareP4NanoWifi6DB,
		"esp32-p4-nano-wifi6-db":       BoardWaveshareP4NanoWifi6DB,
		"xiao_c5":                      BoardXiaoC5,
		"":                             BoardXiaoC5,
	} {
		if got := ParseTimerBoard(in); got != want {
			t.Errorf("ParseTimerBoard(%q) = %q, want %q", in, got, want)
		}
	}
	if !BoardSupportsNetwork(BoardWaveshareP4NanoWifi6DB) || BoardSupportsNetwork(BoardXiaoC5) {
		t.Fatalf("BoardSupportsNetwork mismatch")
	}
}

func TestPatchImageForBoardAndAntennaMode(t *testing.T) {
	cfg := TimerConfig{
		Role:        RoleSpokeTimer,
		Fingerprint: 0x01020304,
		TimerLabel:  "T3",
		AntennaMode: AntennaExternal,
	}
	built, err := PatchImageForBoard(SyntheticBase(), cfg, BoardWaveshareC5Zero, HubLinkBLE)
	if err != nil {
		t.Fatalf("PatchImageForBoard BLE: %v", err)
	}
	parsed, err := InspectConfig(built.Bytes)
	if err != nil {
		t.Fatalf("InspectConfig: %v", err)
	}
	if parsed.Role != RoleHubTimer {
		t.Fatalf("BLE image role = %d, want Hub", parsed.Role)
	}
	if parsed.Fingerprint != 0x01020304 {
		t.Fatalf("fingerprint = %08X", parsed.Fingerprint)
	}
	if parsed.AntennaMode != AntennaExternal {
		t.Fatalf("AntennaMode = %d, want %d", parsed.AntennaMode, AntennaExternal)
	}
	if want := "slaprf-waveshare-c5-zero-ble-hub-" + domain.LatestFirmwareVersion + ".bin"; built.Filename != want {
		t.Fatalf("filename = %q, want %q", built.Filename, want)
	}

	usb, err := PatchImageForLink(SyntheticBase(), cfg, HubLinkUSB)
	if err != nil {
		t.Fatalf("PatchImageForLink USB: %v", err)
	}
	if p, _ := InspectConfig(usb.Bytes); p.Role != RoleSpokeTimer || p.AntennaMode != AntennaExternal {
		t.Fatalf("USB spoke image role=%d ant=%d", p.Role, p.AntennaMode)
	}
	if want := "slaprf-xiao-c5-spoke-" + domain.LatestFirmwareVersion + ".bin"; usb.Filename != want {
		t.Fatalf("USB filename = %q, want %q", usb.Filename, want)
	}

	wifiSpoke, err := PatchImageForLink(SyntheticBase(), cfg, HubLinkWiFi)
	if err != nil {
		t.Fatalf("PatchImageForLink WiFi Spoke: %v", err)
	}
	if p, _ := InspectConfig(wifiSpoke.Bytes); p.Role != RoleSpokeTimer {
		t.Fatalf("WiFi spoke image role=%d, want Spoke (%d)", p.Role, RoleSpokeTimer)
	}
	if want := "slaprf-xiao-c5-spoke-" + domain.LatestFirmwareVersion + ".bin"; wifiSpoke.Filename != want {
		t.Fatalf("universal spoke filename = %q, want %q", wifiSpoke.Filename, want)
	}

	wifiHub, err := PatchImageForLink(SyntheticBase(), TimerConfig{Role: RoleHubTimer, TimerLabel: "H1"}, HubLinkWiFi)
	if err != nil {
		t.Fatalf("PatchImageForLink WiFi Hub: %v", err)
	}
	if p, _ := InspectConfig(wifiHub.Bytes); p.Role != RoleHubTimer {
		t.Fatalf("WiFi hub image role=%d, want Hub (%d)", p.Role, RoleHubTimer)
	}
	if want := "slaprf-xiao-c5-wifi-hub-" + domain.LatestFirmwareVersion + ".bin"; wifiHub.Filename != want {
		t.Fatalf("WiFi hub filename = %q, want %q", wifiHub.Filename, want)
	}
}

func TestPatchImageHubGroupStampAndInference(t *testing.T) {
	// Default Hub H1 and default Spoke normalize to HubGroup1 (byte [132] = 0).
	h1, err := PatchImage(SyntheticBase(), TimerConfig{Role: RoleHubTimer, TimerLabel: "H1"})
	if err != nil {
		t.Fatalf("PatchImage H1: %v", err)
	}
	pH1, err := InspectConfig(h1.Bytes)
	if err != nil || pH1.HubGroup != HubGroup1 {
		t.Fatalf("H1 HubGroup = %d (err=%v), want 1", pH1.HubGroup, err)
	}

	// Hub labeled H2 auto-infers HubGroup2 when HubGroup is omitted, and Spoke stamps explicit HubGroup3.
	h2, err := PatchImage(SyntheticBase(), TimerConfig{Role: RoleHubTimer, TimerLabel: "H2"})
	if err != nil {
		t.Fatalf("PatchImage H2: %v", err)
	}
	pH2, err := InspectConfig(h2.Bytes)
	if err != nil || pH2.HubGroup != HubGroup2 {
		t.Fatalf("H2 HubGroup = %d (err=%v), want 2", pH2.HubGroup, err)
	}

	s3, err := PatchImage(SyntheticBase(), TimerConfig{Role: RoleSpokeTimer, TimerLabel: "T4", HubGroup: HubGroup3})
	if err != nil {
		t.Fatalf("PatchImage T4->H3: %v", err)
	}
	pS3, err := InspectConfig(s3.Bytes)
	if err != nil || pS3.HubGroup != HubGroup3 {
		t.Fatalf("Spoke HubGroup = %d (err=%v), want 3", pS3.HubGroup, err)
	}
}

func TestPatchImageForP4NanoMergedOffset(t *testing.T) {
	// Simulate a merged 16 MB ESP32-P4-NANO-WIFI6-DB flash image: P4 host app at 0x20000 (no SLAPRF02),
	// P4 provisioner at 0x220000 (no SLAPRF02), and the staged ESP32-C5 app with appended SHA-256 at 0x420000.
	c5App := append([]byte(nil), SyntheticBase()...)
	c5App[23] = 1 // hash_appended = 1
	c5App = append(c5App, make([]byte, 32)...)

	const c5Off = 0x420000
	merged := make([]byte, c5Off+len(c5App))
	for i := range c5Off {
		merged[i] = 0xFF
	}
	merged[0x20000] = espImageMagic  // P4 factory app header
	merged[0x220000] = espImageMagic // P4 ota_0 provisioner header
	copy(merged[c5Off:], c5App)

	built, err := PatchImageForBoard(merged, TimerConfig{
		Role:        RoleHubTimer,
		Fingerprint: 0xCAFE5800,
		TimerLabel:  "H1",
	}, BoardWaveshareP4NanoWifi6DB, HubLinkNetwork)
	if err != nil {
		t.Fatalf("PatchImageForBoard P4-NANO Network: %v", err)
	}
	if want := "slaprf-waveshare-p4-nano-wifi6-db-network-hub-" + domain.LatestFirmwareVersion + ".bin"; built.Filename != want {
		t.Fatalf("filename = %q, want %q", built.Filename, want)
	}
	parsed, err := InspectConfig(built.Bytes)
	if err != nil || parsed.Fingerprint != 0xCAFE5800 || parsed.TimerLabel != "H1" {
		t.Fatalf("InspectConfig = %+v (err=%v)", parsed, err)
	}
	// Verify the C5 app's appended SHA-256 at 0x420000 was recomputed so the P4 host detects config changes.
	bodyLen := len(c5App) - 32
	wantSHA := sha256.Sum256(built.Bytes[c5Off : c5Off+bodyLen])
	gotSHA := built.Bytes[c5Off+bodyLen : c5Off+len(c5App)]
	if string(gotSHA) != string(wantSHA[:]) {
		t.Fatalf("appended C5 SHA-256 not updated: got %x, want %x", gotSHA, wantSHA)
	}
}
