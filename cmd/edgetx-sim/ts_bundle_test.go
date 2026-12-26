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
	if len(diskJS) < 50000 || !strings.Contains(string(diskJS), "VirtualEdgeTXHandsetVM") || !strings.Contains(string(diskJS), "custom-select-trigger") || !strings.Contains(string(diskJS), "boxer-studio-rig") || !strings.Contains(string(diskJS), "__etxE2E") || !strings.Contains(string(diskJS), "getScreenTextSnapshot") {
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
}
