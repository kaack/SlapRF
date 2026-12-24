package main

import (
	"io/fs"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestSimTypeScriptBundleDiskAndEmbed(t *testing.T) {
	diskJS, err := bundleSimTypeScriptFromDisk("./assets")
	if err != nil {
		t.Fatalf("bundleSimTypeScriptFromDisk failed: %v", err)
	}
	if len(diskJS) < 50000 || !strings.Contains(string(diskJS), "VirtualEdgeTXHandsetVM") {
		t.Fatalf("unexpected disk bundle size=%d", len(diskJS))
	}

	subFS, err := fs.Sub(embeddedAssets, "assets")
	if err != nil {
		t.Fatalf("fs.Sub assets: %v", err)
	}
	embedJS, err := bundleSimTypeScriptFromEmbed(subFS)
	if err != nil {
		t.Fatalf("bundleSimTypeScriptFromEmbed failed: %v", err)
	}
	if len(embedJS) < 50000 || !strings.Contains(string(embedJS), "VirtualEdgeTXHandsetVM") {
		t.Fatalf("unexpected embed bundle size=%d", len(embedJS))
	}

	h := makeSimJSHandler("./assets", subFS)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/sim.js", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /sim.js: got %d, want 200", rec.Code)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.Contains(ct, "javascript") {
		t.Fatalf("unexpected Content-Type %q", ct)
	}
}
