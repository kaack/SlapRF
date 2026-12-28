package firmware

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"slaprf/tools/edgetx"
)

// EdgeTXLuaFile is one Lua source or binary sprite file destined for the EdgeTX SD card.
type EdgeTXLuaFile struct {
	Path     string `json:"path"`
	Content  string `json:"content"`
	Encoding string `json:"encoding,omitempty"`
}

// EdgeTXLuaBundle packages SlapRF.lua and all SlapRF/*.lua modules for browser SD-card installation.
type EdgeTXLuaBundle struct {
	Version string          `json:"version"`
	Files   []EdgeTXLuaFile `json:"files"`
}

// BuildEdgeTXLuaBundleJSON reads tools/edgetx/SlapRF.lua and tools/edgetx/SlapRF/*.lua,
// minifies the distributed Lua scripts through official `luamin` (preserving human-readable
// sources on disk and line 1 `-- TNS|SlapRF Link|TNE`), and returns a deterministic JSON
// payload for /firmware/slaprf-edgetx-lua.json.
func BuildEdgeTXLuaBundleJSON(edgetxDir string) ([]byte, error) {
	mainPath := filepath.Join(edgetxDir, "SlapRF.lua")
	mainBytes, err := os.ReadFile(mainPath)
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", mainPath, err)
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

	luaOrderedPaths := make([]string, 0, 1+len(names))
	luaSources := make(map[string]string, 1+len(names))
	const mainSDPath = "SCRIPTS/TOOLS/SlapRF.lua"
	luaOrderedPaths = append(luaOrderedPaths, mainSDPath)
	luaSources[mainSDPath] = string(mainBytes)

	for _, name := range names {
		raw, rErr := os.ReadFile(filepath.Join(modDir, name))
		if rErr != nil {
			return nil, fmt.Errorf("read %s: %w", name, rErr)
		}
		sdPath := "SCRIPTS/TOOLS/SlapRF/" + name
		luaOrderedPaths = append(luaOrderedPaths, sdPath)
		luaSources[sdPath] = string(raw)
	}

	minifiedSources, minErr := edgetx.MinifyLuaFiles(luaSources)
	if minErr != nil {
		if !errors.Is(minErr, edgetx.ErrNodeUnavailable) {
			return nil, fmt.Errorf("minify edgetx lua bundle: %w", minErr)
		}
		minifiedSources = luaSources
	}

	files := make([]EdgeTXLuaFile, 0, len(luaOrderedPaths)+32)
	for _, sdPath := range luaOrderedPaths {
		files = append(files, EdgeTXLuaFile{
			Path:    sdPath,
			Content: minifiedSources[sdPath],
		})
	}
	imgDir := filepath.Join(modDir, "img")
	if imgEntries, imgErr := os.ReadDir(imgDir); imgErr == nil {
		imgNames := make([]string, 0, len(imgEntries))
		for _, e := range imgEntries {
			if e.IsDir() || !strings.HasSuffix(strings.ToLower(e.Name()), ".png") || strings.HasPrefix(e.Name(), "._") {
				continue
			}
			imgNames = append(imgNames, e.Name())
		}
		sort.Strings(imgNames)
		for _, name := range imgNames {
			raw, rErr := os.ReadFile(filepath.Join(imgDir, name))
			if rErr != nil {
				return nil, fmt.Errorf("read img/%s: %w", name, rErr)
			}
			files = append(files, EdgeTXLuaFile{
				Path:     "SCRIPTS/TOOLS/SlapRF/img/" + name,
				Content:  base64.StdEncoding.EncodeToString(raw),
				Encoding: "base64",
			})
		}
	}
	sndDir := filepath.Join(modDir, "snd")
	if sndEntries, sndErr := os.ReadDir(sndDir); sndErr == nil {
		sndNames := make([]string, 0, len(sndEntries))
		for _, e := range sndEntries {
			if e.IsDir() || !strings.HasSuffix(strings.ToLower(e.Name()), ".wav") || strings.HasPrefix(e.Name(), "._") {
				continue
			}
			sndNames = append(sndNames, e.Name())
		}
		sort.Strings(sndNames)
		for _, name := range sndNames {
			raw, rErr := os.ReadFile(filepath.Join(sndDir, name))
			if rErr != nil {
				return nil, fmt.Errorf("read snd/%s: %w", name, rErr)
			}
			files = append(files, EdgeTXLuaFile{
				Path:     "SCRIPTS/TOOLS/SlapRF/snd/" + name,
				Content:  base64.StdEncoding.EncodeToString(raw),
				Encoding: "base64",
			})
		}
	}
	bundle := EdgeTXLuaBundle{
		Version: "0.1.0",
		Files:   files,
	}
	return json.Marshal(bundle)
}
