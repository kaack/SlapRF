package firmware

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestBuildEdgeTXLuaBundleJSONMinifiesDistributedLua(t *testing.T) {
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("node not available in PATH")
	}
	edgetxDir := filepath.Join("..", "..", "tools", "edgetx")
	rawJSON, err := BuildEdgeTXLuaBundleJSON(edgetxDir)
	if err != nil {
		t.Fatalf("BuildEdgeTXLuaBundleJSON failed: %v", err)
	}

	var bundle EdgeTXLuaBundle
	if err := json.Unmarshal(rawJSON, &bundle); err != nil {
		t.Fatalf("unmarshal bundle JSON: %v", err)
	}

	luaCount := 0
	for _, f := range bundle.Files {
		if !strings.HasSuffix(f.Path, ".lua") {
			continue
		}
		luaCount++
		relDisk := strings.TrimPrefix(f.Path, "SCRIPTS/TOOLS/")
		diskBytes, rErr := os.ReadFile(filepath.Join(edgetxDir, filepath.FromSlash(relDisk)))
		if rErr != nil {
			t.Fatalf("read disk source %s: %v", relDisk, rErr)
		}
		if len(f.Content) >= len(diskBytes) {
			t.Errorf("bundle Lua entry %s was not minified (%d >= %d bytes)", f.Path, len(f.Content), len(diskBytes))
		}
		if f.Path == "SCRIPTS/TOOLS/SlapRF.lua" {
			if !strings.HasPrefix(f.Content, "-- TNS|SlapRF Link|TNE\n") {
				t.Errorf("SCRIPTS/TOOLS/SlapRF.lua missing leading TNS header; got %q", f.Content[:min(64, len(f.Content))])
			}
			body := strings.TrimPrefix(f.Content, "-- TNS|SlapRF Link|TNE\n")
			if strings.Contains(body, "\n") {
				t.Errorf("SCRIPTS/TOOLS/SlapRF.lua body still contains newlines after luamin")
			}
		} else if strings.Contains(f.Content, "\n--") {
			t.Errorf("bundle Lua entry %s still contains comment lines after luamin", f.Path)
		}
	}
	if luaCount < 30 {
		t.Fatalf("expected >= 30 .lua entries in bundle, got %d", luaCount)
	}
}
