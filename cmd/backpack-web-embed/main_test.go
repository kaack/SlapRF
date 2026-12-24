package main

import (
	"bytes"
	"compress/gzip"
	"io"
	"path/filepath"
	"strings"
	"testing"
)

func TestBundleWebDirAndGzipHeader(t *testing.T) {
	webDir := filepath.Join("..", "..", "firmware", "slaprf_radio_link_backpack", "web")
	raw, err := bundleWebDir(webDir)
	if err != nil {
		t.Fatalf("bundleWebDir failed: %v", err)
	}
	html := string(raw)
	if strings.Contains(html, `href="./styles.css"`) {
		t.Fatalf("expected styles.css link tag to be inlined")
	}
	if strings.Contains(html, `src="./app.js"`) {
		t.Fatalf("expected app.js script tag to be inlined")
	}
	if !strings.Contains(html, "<style>") || !strings.Contains(html, "<script>") {
		t.Fatalf("expected inlined <style> and <script> blocks")
	}

	gz1, err := compressDeterministic(raw)
	if err != nil {
		t.Fatalf("compressDeterministic #1: %v", err)
	}
	gz2, err := compressDeterministic(raw)
	if err != nil {
		t.Fatalf("compressDeterministic #2: %v", err)
	}
	if !bytes.Equal(gz1, gz2) {
		t.Fatalf("expected deterministic gzip output")
	}

	zr, err := gzip.NewReader(bytes.NewReader(gz1))
	if err != nil {
		t.Fatalf("gzip reader: %v", err)
	}
	defer zr.Close()
	roundTrip, err := io.ReadAll(zr)
	if err != nil {
		t.Fatalf("gzip read: %v", err)
	}
	if !bytes.Equal(roundTrip, raw) {
		t.Fatalf("gzip round-trip mismatch")
	}

	hdr := formatCHeader(gz1)
	if !strings.Contains(hdr, "INDEX_HTML_GZ_LEN") || !strings.Contains(hdr, "INDEX_HTML_GZ[] PROGMEM") {
		t.Fatalf("unexpected header format")
	}
}
