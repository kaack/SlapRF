package main

import (
	"io/fs"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"slaprf/internal/edgetxsim"
)

func TestSimTypeScriptBundleDiskAndEmbed(t *testing.T) {
	diskJS, err := edgetxsim.BundleSimTypeScriptFromDisk("./assets")
	if err != nil {
		t.Fatalf("BundleSimTypeScriptFromDisk failed: %v", err)
	}
	if len(diskJS) < 50000 || !strings.Contains(string(diskJS), "VirtualEdgeTXHandsetVM") || !strings.Contains(string(diskJS), "custom-select-trigger") || !strings.Contains(string(diskJS), "boxer-studio-rig") || !strings.Contains(string(diskJS), "iphone_16_pro") || !strings.Contains(string(diskJS), "pixel_9") || !strings.Contains(string(diskJS), "ipad_air") || !strings.Contains(string(diskJS), "mrig-dynamic-island") || !strings.Contains(string(diskJS), "__etxE2E") || !strings.Contains(string(diskJS), "getScreenTextSnapshot") {
		t.Fatalf("unexpected disk bundle size=%d", len(diskJS))
	}

	subFS, err := fs.Sub(embeddedAssets, "assets")
	if err != nil {
		t.Fatalf("fs.Sub assets: %v", err)
	}
	embedJS, err := edgetxsim.BundleSimTypeScriptFromEmbed(subFS)
	if err != nil {
		t.Fatalf("BundleSimTypeScriptFromEmbed failed: %v", err)
	}
	if len(embedJS) < 50000 || !strings.Contains(string(embedJS), "VirtualEdgeTXHandsetVM") {
		t.Fatalf("unexpected embed bundle size=%d", len(embedJS))
	}

	h := edgetxsim.MakeSimJSHandler("./assets", subFS)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/sim.js", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /sim.js: got %d, want 200", rec.Code)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.Contains(ct, "javascript") {
		t.Fatalf("unexpected Content-Type %q", ct)
	}

	vmSrc, err := fs.ReadFile(subFS, "src/vm.ts")
	if err != nil {
		t.Fatalf("read assets/src/vm.ts: %v", err)
	}
	if strings.Contains(string(vmSrc), "state.modules") {
		t.Fatalf("assets/src/vm.ts must not reference out-of-scope state.modules; pass getModules via VMOptions")
	}

	if idx := strings.Index(string(vmSrc), "\n  stepFrame() {"); idx >= 0 {
		stepBody := string(vmSrc)[idx:]
		if nextMethod := strings.Index(stepBody, "\n  drawFatalErrorOverlay("); nextMethod > 0 {
			stepBody = stepBody[:nextMethod]
		}
		if strings.Contains(stepBody, "this.bitmapById =") || strings.Contains(stepBody, "this.bitmapByPath =") {
			t.Fatalf("stepFrame() must not reset bitmapById or bitmapByPath across frames")
		}
	} else {
		t.Fatalf("expected stepFrame() method in assets/src/vm.ts")
	}

	if !strings.Contains(string(diskJS), "renderColorOsScreen") || !strings.Contains(string(diskJS), "renderMonoOsScreen") || !strings.Contains(string(diskJS), "exitAppToTools") || !strings.Contains(string(diskJS), "ETX_TOOLS_BACK") {
		t.Fatalf("expected EdgeTX OS Main View & SYS->Tools renderers and script-exit hooks in disk bundle")
	}

	// Regression: pressing SYS while inside a running Lua app (bootScreen === "app") must be a strict no-op
	// (never emit VIRTUAL_PREV_PAGE into the running app).
	if idx := strings.Index(string(vmSrc), "pressSysKey()"); idx >= 0 {
		sysBody := string(vmSrc)[idx:]
		if endIdx := strings.Index(sysBody, "\n  exitAppToTools()"); endIdx > 0 {
			sysBody = sysBody[:endIdx]
		}
		if strings.Contains(sysBody, "VIRTUAL_PREV_PAGE") {
			t.Fatalf("pressSysKey() must not forward VIRTUAL_PREV_PAGE when bootScreen === 'app'")
		}
	} else {
		t.Fatalf("expected pressSysKey() in assets/src/vm.ts")
	}

	// Regression: ETX_FONT_4X6 (EdgeTX font_04x06.png via encode-font.py step=7) must preserve row-6 (bit 6 = 0x40)
	// descender pixels for lowercase 'g' [40,84,84,76,255] and 'y' [12,80,32,28,255] so descenders aren't chopped off.
	fontSrc, err := fs.ReadFile(subFS, "src/etx_std_fonts.ts")
	if err != nil {
		t.Fatalf("read assets/src/etx_std_fonts.ts: %v", err)
	}
	for _, wantSeq := range []string{"40,84,84,76,255", "12,80,32,28,255", "124,36,36,24,255", "24,36,36,124,255"} {
		if !strings.Contains(string(fontSrc), wantSeq) {
			t.Fatalf("etx_std_fonts.ts missing 7-row descender byte sequence %q (row 6 bit 0x40 clipped)", wantSeq)
		}
	}

	// Regression: interactive SlapRF Link simulator (slaprf.link) must have radio audio/beeps unmuted by default.
	simSrc, err := fs.ReadFile(subFS, "src/sim.ts")
	if err != nil {
		t.Fatalf("read assets/src/sim.ts: %v", err)
	}
	if !strings.Contains(string(simSrc), "soundMuted: false,") || !strings.Contains(string(simSrc), "soundVersion: 2,") || !strings.Contains(string(simSrc), "installSimAudioGestureUnlock(") {
		t.Fatalf("assets/src/sim.ts must default soundMuted to false with gesture WebAudio unlock")
	}
	if !strings.Contains(string(simSrc), "hydratePilotsFromFullState(") || !strings.Contains(string(simSrc), "link_sim.tag_director") || !strings.Contains(string(simSrc), "etx-select-locale") {
		t.Fatalf("assets/src/sim.ts must label director profiles in the Pilot dropdown and expose etx-select-locale")
	}
	if !strings.Contains(string(simSrc), "const val: LinkLocalePref = isLinkLocaleCode(t.value) ? t.value : \"auto\";") || !strings.Contains(string(simSrc), "syncCustomSelect(sel)") {
		t.Fatalf("assets/src/sim.ts must support all Link locales in etx-select-locale and sync pilot options in place without tearing down sibling dropdowns")
	}

	if !strings.Contains(string(vmSrc), "this.requestedPageId = 0x1c;") || !strings.Contains(string(vmSrc), "this.bpWifiState !== 1") {
		t.Fatalf("assets/src/vm.ts must default requestedPageId to onboarding 0x1c and block HTTP BFF polling while bpWifiState !== 1")
	}

	customSelectSrc, err := fs.ReadFile(subFS, "src/custom_select.ts")
	if err != nil {
		t.Fatalf("read assets/src/custom_select.ts: %v", err)
	}
	if !strings.Contains(string(customSelectSrc), "if (activeTrigger && !activeTrigger.isConnected)") || !strings.Contains(string(customSelectSrc), "wrap.append(trigger, selectEl)") {
		t.Fatalf("assets/src/custom_select.ts must preserve open popovers when scanning connected DOM and place trigger before selectEl inside <label>")
	}
}
