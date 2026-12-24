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

	"slaprf/internal/backpackweb"
)

func bundleWebDir(webDir string) ([]byte, error) {
	return backpackweb.BundlePage(webDir)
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
	jsOut := flag.String("js-out", "", "If set, only write the unminified bundled app.js to this path (used by web/index.test.mjs)")
	flag.Parse()

	if *jsOut != "" {
		js, err := backpackweb.BundleAppJS(*webDir, false)
		if err != nil {
			fmt.Fprintf(os.Stderr, "[backpack-web-embed] %v\n", err)
			os.Exit(1)
		}
		if err := os.WriteFile(*jsOut, js, 0o644); err != nil {
			fmt.Fprintf(os.Stderr, "[backpack-web-embed] write js: %v\n", err)
			os.Exit(1)
		}
		return
	}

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
