package firmware

import (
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
	if len(names) != 17 ||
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
		names[15] != PoEBridgeImageName ||
		names[16] != S3PoEBridgeImageName {
		t.Fatalf("ImageNames() = %v", names)
	}
}

func TestParseHubLinkAndBoard(t *testing.T) {
	for in, want := range map[string]HubLink{
		"ble": HubLinkBLE, "BLE": HubLinkBLE, " bluetooth ": HubLinkBLE,
		"wifi": HubLinkWiFi, "WIFI": HubLinkWiFi, "wi-fi": HubLinkWiFi, "wifi_ap": HubLinkWiFi, "slaprf_wifi": HubLinkWiFi,
		"usb": HubLinkUSB, "": HubLinkUSB, "unknown": HubLinkUSB,
	} {
		if got := ParseHubLink(in); got != want {
			t.Errorf("ParseHubLink(%q) = %q, want %q", in, got, want)
		}
	}
	for in, want := range map[string]TimerBoard{
		"waveshare_c5_zero":      BoardWaveshareC5Zero,
		"c5-zero":                BoardWaveshareC5Zero,
		"waveshare_c5_wifi6_kit": BoardWaveshareC5Wifi6Kit,
		"c5-wifi6-kit":           BoardWaveshareC5Wifi6Kit,
		"waveshare_c5_mini_kit":  BoardWaveshareC5MiniKit,
		"c5-mini-kit":            BoardWaveshareC5MiniKit,
		"waveshare_c5_pico":      BoardWaveshareC5Pico,
		"c5-pico":                BoardWaveshareC5Pico,
		"xiao_c5":                BoardXiaoC5,
		"":                       BoardXiaoC5,
	} {
		if got := ParseTimerBoard(in); got != want {
			t.Errorf("ParseTimerBoard(%q) = %q, want %q", in, got, want)
		}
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
