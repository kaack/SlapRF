package api

import (
	_ "embed"
	"encoding/json"
	"net/http"
	"runtime/debug"
	"strings"
	"sync"
)

//go:embed generated/version.json
var embeddedVersionJSON []byte

// VersionInfo describes the backend release tag, git commit hash, and branch name.
type VersionInfo struct {
	ReleaseTag string `json:"release_tag"`
	CommitHash string `json:"commit_hash"`
	BranchName string `json:"branch_name"`
}

var (
	versionOnce    sync.Once
	versionMu      sync.RWMutex
	overrideRelTag string
	cachedVer      VersionInfo
)

// SetReleaseTag sets the canonical release tag (e.g. "v0.2.0") stamped by the native host build.
func SetReleaseTag(tag string) {
	clean := strings.TrimSpace(tag)
	clean = strings.TrimSuffix(clean, "+dirty")
	clean = strings.TrimSuffix(clean, "-dirty")
	if clean == "" || clean == "dev" || clean == "(devel)" {
		return
	}
	versionMu.Lock()
	overrideRelTag = clean
	versionMu.Unlock()
}

// GetVersionInfo returns the embedded or VCS-stamped backend version metadata.
func GetVersionInfo() VersionInfo {
	versionOnce.Do(func() {
		cachedVer = VersionInfo{
			ReleaseTag: "(devel)",
			CommitHash: "unknown",
			BranchName: "main",
		}
		_ = json.Unmarshal(embeddedVersionJSON, &cachedVer)

		if info, ok := debug.ReadBuildInfo(); ok {
			v := strings.TrimSuffix(strings.TrimSuffix(info.Main.Version, "+dirty"), "-dirty")
			if v != "" && v != "(devel)" && !strings.HasPrefix(v, "v0.0.0-") {
				cachedVer.ReleaseTag = v
			}
			for _, s := range info.Settings {
				if s.Key == "vcs.revision" && len(s.Value) >= 7 {
					cachedVer.CommitHash = s.Value
				}
			}
		}
	})
	ver := cachedVer
	versionMu.RLock()
	if overrideRelTag != "" {
		ver.ReleaseTag = overrideRelTag
	}
	versionMu.RUnlock()
	return ver
}

func (s *Server) handleGetVersion(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	writeJSON(w, http.StatusOK, GetVersionInfo())
}
