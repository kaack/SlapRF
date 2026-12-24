// Command backpack-web-embed bundles firmware/slaprf_radio_link_backpack/web/{index.html,styles.css,app.js}
// into a single self-contained gzipped PROGMEM C header at compile time.
package main

import (
	"bytes"
	"compress/gzip"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

func bundleWebDir(webDir string) ([]byte, error) {
	htmlBytes, err := os.ReadFile(filepath.Join(webDir, "index.html"))
	if err != nil {
		return nil, fmt.Errorf("read index.html: %w", err)
	}
	cssBytes, err := os.ReadFile(filepath.Join(webDir, "styles.css"))
	if err != nil {
		return nil, fmt.Errorf("read styles.css: %w", err)
	}
	jsBytes, err := os.ReadFile(filepath.Join(webDir, "app.js"))
	if err != nil {
		return nil, fmt.Errorf("read app.js: %w", err)
	}

	out := string(htmlBytes)
	cssTag := `<link rel="stylesheet" href="./styles.css" />`
	if !strings.Contains(out, cssTag) {
		return nil, fmt.Errorf("index.html missing %s", cssTag)
	}
	out = strings.Replace(out, cssTag, "<style>\n"+string(cssBytes)+"\n</style>", 1)

	jsTag := `<script src="./app.js"></script>`
	if !strings.Contains(out, jsTag) {
		return nil, fmt.Errorf("index.html missing %s", jsTag)
	}
	out = strings.Replace(out, jsTag, "<script>\n"+string(jsBytes)+"\n</script>", 1)

	return []byte(out), nil
}

func compressDeterministic(raw []byte) ([]byte, error) {
	var buf bytes.Buffer
	zw, err := gzip.NewWriterLevel(&buf, gzip.BestCompression)
	if err != nil {
		return nil, err
	}
	zw.ModTime = time.Time{}
	if _, err := zw.Write(raw); err != nil {
		return nil, err
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func formatCHeader(gz []byte) string {
	var sb strings.Builder
	sb.WriteString("// Auto-generated at compile time from web/{index.html,styles.css,app.js} by cmd/backpack-web-embed\n")
	sb.WriteString("#pragma once\n")
	sb.WriteString("#include <Arduino.h>\n")
	fmt.Fprintf(&sb, "static constexpr size_t INDEX_HTML_GZ_LEN = %d;\n", len(gz))
	sb.WriteString("static const uint8_t INDEX_HTML_GZ[] PROGMEM = {\n")
	for i := 0; i < len(gz); i += 16 {
		end := i + 16
		if end > len(gz) {
			end = len(gz)
		}
		sb.WriteString("  ")
		for j := i; j < end; j++ {
			if j > i {
				sb.WriteString(", ")
			}
			fmt.Fprintf(&sb, "0x%02X", gz[j])
		}
		sb.WriteString(",\n")
	}
	sb.WriteString("};\n")
	return sb.String()
}

func main() {
	webDir := flag.String("web", "firmware/slaprf_radio_link_backpack/web", "Directory containing index.html, styles.css, app.js")
	outPath := flag.String("out", "firmware/slaprf_radio_link_backpack/include/web_portal_gz.h", "Output PROGMEM C header path")
	flag.Parse()

	raw, err := bundleWebDir(*webDir)
	if err != nil {
		fmt.Fprintf(os.Stderr, "[backpack-web-embed] %v\n", err)
		os.Exit(1)
	}
	gz, err := compressDeterministic(raw)
	if err != nil {
		fmt.Fprintf(os.Stderr, "[backpack-web-embed] gzip: %v\n", err)
		os.Exit(1)
	}
	hdr := formatCHeader(gz)

	if err := os.MkdirAll(filepath.Dir(*outPath), 0o755); err != nil {
		fmt.Fprintf(os.Stderr, "[backpack-web-embed] mkdir: %v\n", err)
		os.Exit(1)
	}
	if prev, err := os.ReadFile(*outPath); err == nil && string(prev) == hdr {
		return
	}
	if err := os.WriteFile(*outPath, []byte(hdr), 0o644); err != nil {
		fmt.Fprintf(os.Stderr, "[backpack-web-embed] write: %v\n", err)
		os.Exit(1)
	}
	fmt.Printf("[backpack-web-embed] %s (%d B) -> %s (%d B gzip)\n", *webDir, len(raw), *outPath, len(gz))
}
