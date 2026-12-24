// Package backpackweb bundles the SlapRF Link backpack portal (firmware/slaprf_radio_link_backpack/web).
//
// app.js is an ES module entry that imports shared helpers from the main web app
// (for example web/src/core/elrs_uid.ts), so it is bundled with esbuild instead of copied.
// The firmware embed (cmd/backpack-web-embed) and the simulator (cmd/edgetx-sim) both use this
// package so the browser always runs the same code that ships on the ESP8285.
package backpackweb

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/evanw/esbuild/pkg/api"
)

// BundleAppJS bundles web/app.js and its imports into one IIFE script.
// minify is used for the firmware image; the simulator serves an unminified bundle with an inline sourcemap.
func BundleAppJS(webDir string, minify bool) ([]byte, error) {
	entry := filepath.Join(webDir, "app.js")
	opts := api.BuildOptions{
		EntryPoints: []string{entry},
		Bundle:      true,
		Write:       false,
		Format:      api.FormatIIFE,
		Target:      api.ES2020,
		LogLevel:    api.LogLevelSilent,
	}
	if minify {
		opts.MinifySyntax = true
		opts.MinifyWhitespace = true
		opts.MinifyIdentifiers = true
	} else {
		opts.Sourcemap = api.SourceMapInline
	}
	res := api.Build(opts)
	if len(res.Errors) > 0 {
		var sb strings.Builder
		sb.WriteString("esbuild bundle of backpack app.js failed:\n")
		for _, e := range res.Errors {
			if e.Location != nil {
				fmt.Fprintf(&sb, "  %s:%d:%d: %s\n", e.Location.File, e.Location.Line, e.Location.Column, e.Text)
			} else {
				fmt.Fprintf(&sb, "  %s\n", e.Text)
			}
		}
		return nil, fmt.Errorf("%s", sb.String())
	}
	if len(res.OutputFiles) == 0 {
		return nil, fmt.Errorf("esbuild produced no output for %s", entry)
	}
	return res.OutputFiles[0].Contents, nil
}

// BundlePage returns index.html with styles.css and the bundled, minified app.js inlined.
func BundlePage(webDir string) ([]byte, error) {
	htmlBytes, err := os.ReadFile(filepath.Join(webDir, "index.html"))
	if err != nil {
		return nil, fmt.Errorf("read index.html: %w", err)
	}
	cssBytes, err := os.ReadFile(filepath.Join(webDir, "styles.css"))
	if err != nil {
		return nil, fmt.Errorf("read styles.css: %w", err)
	}
	jsBytes, err := BundleAppJS(webDir, true)
	if err != nil {
		return nil, err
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
