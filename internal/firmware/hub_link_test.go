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
		{BoardXiaoC5, RoleSpokeTimer, HubLinkUSB, ImageName},
		{BoardXiaoC5, RoleSpokeTimer, HubLinkBLE, ImageName},
		{BoardWaveshareC5Zero, RoleHubTimer, HubLinkUSB, WaveshareC5ZeroUSBImageName},
		{BoardWaveshareC5Zero, RoleHubTimer, HubLinkBLE, WaveshareC5ZeroBLEImageName},
		{BoardWaveshareC5Zero, RoleSpokeTimer, HubLinkUSB, WaveshareC5ZeroUSBImageName},
		{BoardWaveshareC5Zero, RoleSpokeTimer, HubLinkBLE, WaveshareC5ZeroUSBImageName},
		{BoardWaveshareC5Wifi6Kit, RoleHubTimer, HubLinkUSB, WaveshareC5Wifi6KitUSBImageName},
		{BoardWaveshareC5Wifi6Kit, RoleHubTimer, HubLinkBLE, WaveshareC5Wifi6KitBLEImageName},
		{BoardWaveshareC5Wifi6Kit, RoleSpokeTimer, HubLinkUSB, WaveshareC5Wifi6KitUSBImageName},
		{BoardWaveshareC5Wifi6Kit, RoleSpokeTimer, HubLinkBLE, WaveshareC5Wifi6KitUSBImageName},
	}
	for _, c := range cases {
		if got := ImageNameForBoard(c.board, c.role, c.link); got != c.want {
			t.Errorf("ImageNameForBoard(%q, %d, %q) = %q, want %q", c.board, c.role, c.link, got, c.want)
		}
	}
	if got := ImageNameFor(RoleHubTimer, HubLinkBLE); got != BLEImageName {
		t.Fatalf("ImageNameFor BLE = %q, want %q", got, BLEImageName)
	}
	names := ImageNames()
	if len(names) != 7 ||
		names[0] != ImageName ||
		names[1] != BLEImageName ||
		names[2] != WaveshareC5ZeroUSBImageName ||
		names[3] != WaveshareC5ZeroBLEImageName ||
		names[4] != WaveshareC5Wifi6KitUSBImageName ||
		names[5] != WaveshareC5Wifi6KitBLEImageName ||
		names[6] != PoEBridgeImageName {
		t.Fatalf("ImageNames() = %v", names)
	}
}

func TestParseHubLinkAndBoard(t *testing.T) {
	for in, want := range map[string]HubLink{
		"ble": HubLinkBLE, "BLE": HubLinkBLE, " bluetooth ": HubLinkBLE,
		"usb": HubLinkUSB, "": HubLinkUSB, "wifi": HubLinkUSB,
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
}
