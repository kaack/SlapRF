package edgetx

import (
	"embed"
	"encoding/base64"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// EmbeddedFS bundles all EdgeTX Color-LCD Lua tools (`tools/edgetx/*.lua`) and PNG sprites
// into the SlapRF binary and WASM demo for the Virtual EdgeTX Simulator and SD card installer.
//
//go:embed *.lua SlapRF/*.lua SlapRF/img/*.png
var EmbeddedFS embed.FS

// ScriptAsset describes one EdgeTX `SCRIPTS/TOOLS/*.lua` app.
type ScriptAsset struct {
	Name   string `json:"name"`
	Title  string `json:"title"`
	Source string `json:"source"`
}

// ParseToolTitle extracts the EdgeTX `-- TNS|Title|TNE` header if present.
func ParseToolTitle(filename, src string) string {
	firstLine := src
	if nl := strings.IndexByte(src, '\n'); nl >= 0 {
		firstLine = src[:nl]
	}
	if start := strings.Index(firstLine, "TNS|"); start >= 0 {
		rest := firstLine[start+4:]
		if end := strings.Index(rest, "|TNE"); end >= 0 {
			if t := strings.TrimSpace(rest[:end]); t != "" {
				return t
			}
		}
	}
	return strings.TrimSuffix(filename, filepath.Ext(filename))
}

// LoadScripts reads `tools/edgetx/*.lua` from disk when running inside a local checkout (enabling
// instant zero-compile `.lua` hot-reload in `cmd/devserver`), falling back to `EmbeddedFS`.
func LoadScripts() []ScriptAsset {
	byName := make(map[string]ScriptAsset)

	if entries, err := fs.ReadDir(EmbeddedFS, "."); err == nil {
		for _, e := range entries {
			if e.IsDir() || !strings.HasSuffix(strings.ToLower(e.Name()), ".lua") {
				continue
			}
			if raw, rErr := EmbeddedFS.ReadFile(e.Name()); rErr == nil {
				src := string(raw)
				byName[e.Name()] = ScriptAsset{
					Name:   e.Name(),
					Title:  ParseToolTitle(e.Name(), src),
					Source: src,
				}
			}
		}
	}

	// Live disk override in dev mode (`./tools/edgetx` relative to working directory)
	for _, candidateDir := range []string{
		filepath.Join("tools", "edgetx"),
		filepath.Join("..", "..", "tools", "edgetx"),
	} {
		entries, err := os.ReadDir(candidateDir)
		if err != nil {
			continue
		}
		diskMap := make(map[string]ScriptAsset)
		for _, e := range entries {
			if e.IsDir() || !strings.HasSuffix(strings.ToLower(e.Name()), ".lua") {
				continue
			}
			raw, rErr := os.ReadFile(filepath.Join(candidateDir, e.Name()))
			if rErr != nil {
				continue
			}
			src := string(raw)
			diskMap[e.Name()] = ScriptAsset{
				Name:   e.Name(),
				Title:  ParseToolTitle(e.Name(), src),
				Source: src,
			}
		}
		if len(diskMap) > 0 {
			byName = diskMap
			break
		}
	}

	out := make([]ScriptAsset, 0, len(byName))
	for _, s := range byName {
		out = append(out, s)
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].Name < out[j].Name
	})
	return out
}

// LoadSupportModules returns support Lua modules under `tools/edgetx/SlapRF/*.lua`
// keyed by their EdgeTX SD card path (`/SCRIPTS/TOOLS/SlapRF/<name>`), enabling
// `loadScript(...)` in both `cmd/edgetx-sim` and real EdgeTX transmitters.
func LoadSupportModules() map[string]string {
	out := make(map[string]string)
	if entries, err := fs.ReadDir(EmbeddedFS, "SlapRF"); err == nil {
		for _, e := range entries {
			if e.IsDir() || !strings.HasSuffix(strings.ToLower(e.Name()), ".lua") {
				continue
			}
			if raw, rErr := EmbeddedFS.ReadFile("SlapRF/" + e.Name()); rErr == nil {
				out["/SCRIPTS/TOOLS/SlapRF/"+e.Name()] = string(raw)
			}
		}
	}
	if imgEntries, err := fs.ReadDir(EmbeddedFS, "SlapRF/img"); err == nil {
		for _, e := range imgEntries {
			if e.IsDir() || !strings.HasSuffix(strings.ToLower(e.Name()), ".png") {
				continue
			}
			if raw, rErr := EmbeddedFS.ReadFile("SlapRF/img/" + e.Name()); rErr == nil {
				out["/SCRIPTS/TOOLS/SlapRF/img/"+e.Name()] = "data:image/png;base64," + base64.StdEncoding.EncodeToString(raw)
			}
		}
	}
	for _, candidateDir := range []string{
		filepath.Join("tools", "edgetx", "SlapRF"),
		filepath.Join("..", "..", "tools", "edgetx", "SlapRF"),
	} {
		entries, err := os.ReadDir(candidateDir)
		if err != nil {
			continue
		}
		diskMap := make(map[string]string)
		for _, e := range entries {
			if e.IsDir() || !strings.HasSuffix(strings.ToLower(e.Name()), ".lua") {
				continue
			}
			if raw, rErr := os.ReadFile(filepath.Join(candidateDir, e.Name())); rErr == nil {
				diskMap["/SCRIPTS/TOOLS/SlapRF/"+e.Name()] = string(raw)
			}
		}
		if imgEntries, iErr := os.ReadDir(filepath.Join(candidateDir, "img")); iErr == nil {
			for _, e := range imgEntries {
				if e.IsDir() || !strings.HasSuffix(strings.ToLower(e.Name()), ".png") {
					continue
				}
				if raw, rErr := os.ReadFile(filepath.Join(candidateDir, "img", e.Name())); rErr == nil {
					diskMap["/SCRIPTS/TOOLS/SlapRF/img/"+e.Name()] = "data:image/png;base64," + base64.StdEncoding.EncodeToString(raw)
				}
			}
		}
		if len(diskMap) > 0 {
			return diskMap
		}
	}
	return out
}
