package firmware

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// EdgeTXLuaFile is one Lua source file destined for the EdgeTX SD card.
type EdgeTXLuaFile struct {
	Path    string `json:"path"`
	Content string `json:"content"`
}

// EdgeTXLuaBundle packages SlapRF.lua and all SlapRF/*.lua modules for browser SD-card installation.
type EdgeTXLuaBundle struct {
	Version string          `json:"version"`
	Files   []EdgeTXLuaFile `json:"files"`
}

// BuildEdgeTXLuaBundleJSON reads tools/edgetx/SlapRF.lua and tools/edgetx/SlapRF/*.lua
// and returns a deterministic JSON payload for /firmware/slaprf-edgetx-lua.json.
func BuildEdgeTXLuaBundleJSON(edgetxDir string) ([]byte, error) {
	mainPath := filepath.Join(edgetxDir, "SlapRF.lua")
	mainBytes, err := os.ReadFile(mainPath)
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", mainPath, err)
	}
	files := []EdgeTXLuaFile{
		{Path: "SCRIPTS/TOOLS/SlapRF.lua", Content: string(mainBytes)},
	}
	modDir := filepath.Join(edgetxDir, "SlapRF")
	entries, err := os.ReadDir(modDir)
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", modDir, err)
	}
	names := make([]string, 0, len(entries))
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".lua") || strings.HasPrefix(e.Name(), "._") {
			continue
		}
		names = append(names, e.Name())
	}
	sort.Strings(names)
	for _, name := range names {
		raw, err := os.ReadFile(filepath.Join(modDir, name))
		if err != nil {
			return nil, fmt.Errorf("read %s: %w", name, err)
		}
		files = append(files, EdgeTXLuaFile{
			Path:    "SCRIPTS/TOOLS/SlapRF/" + name,
			Content: string(raw),
		})
	}
	bundle := EdgeTXLuaBundle{
		Version: "1.14",
		Files:   files,
	}
	return json.Marshal(bundle)
}
