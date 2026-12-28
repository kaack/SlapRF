package edgetx

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"
)

// ErrNodeUnavailable indicates that the `node` runtime or vendored `luamin` helper
// is not present on the current machine (for example, on an end-user portable host).
var ErrNodeUnavailable = errors.New("node/luamin runtime unavailable")

var (
	luaminCacheMu     sync.Mutex
	luaminCacheDigest string
	luaminCacheResult map[string]string
)

func findLuaminScriptPath() (string, error) {
	var candidates []string
	if _, callerFile, _, ok := runtime.Caller(0); ok {
		repoRoot := filepath.Clean(filepath.Join(filepath.Dir(callerFile), "..", ".."))
		candidates = append(candidates, filepath.Join(repoRoot, "scripts", "minify-edgetx-lua.cjs"))
	}
	candidates = append(candidates,
		filepath.Join("scripts", "minify-edgetx-lua.cjs"),
		filepath.Join("..", "..", "scripts", "minify-edgetx-lua.cjs"),
	)
	for _, p := range candidates {
		if st, err := os.Stat(p); err == nil && !st.IsDir() {
			return p, nil
		}
	}
	return "", fmt.Errorf("%w: scripts/minify-edgetx-lua.cjs not found", ErrNodeUnavailable)
}

func cloneStringMap(m map[string]string) map[string]string {
	out := make(map[string]string, len(m))
	for k, v := range m {
		out[k] = v
	}
	return out
}

// MinifyLuaFiles minifies a batch of EdgeTX Lua source files in one pass using the
// vendored third-party `luamin` + `luaparse` minifier (`scripts/minify-edgetx-lua.cjs`),
// preserving any leading `-- TNS|...|TNE` EdgeTX Tools menu header. Results are cached
// in memory by SHA-256 content digest.
func MinifyLuaFiles(files map[string]string) (map[string]string, error) {
	if len(files) == 0 {
		return map[string]string{}, nil
	}

	keys := make([]string, 0, len(files))
	for k := range files {
		keys = append(keys, k)
	}
	sort.Strings(keys)

	h := sha256.New()
	var lenBuf [8]byte
	for _, k := range keys {
		v := files[k]
		binary.LittleEndian.PutUint64(lenBuf[:], uint64(len(k)))
		_, _ = h.Write(lenBuf[:])
		_, _ = h.Write([]byte(k))
		binary.LittleEndian.PutUint64(lenBuf[:], uint64(len(v)))
		_, _ = h.Write(lenBuf[:])
		_, _ = h.Write([]byte(v))
	}
	digest := hex.EncodeToString(h.Sum(nil))

	luaminCacheMu.Lock()
	if digest == luaminCacheDigest && luaminCacheResult != nil {
		cached := cloneStringMap(luaminCacheResult)
		luaminCacheMu.Unlock()
		return cached, nil
	}
	luaminCacheMu.Unlock()

	nodePath, err := exec.LookPath("node")
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrNodeUnavailable, err)
	}
	scriptPath, err := findLuaminScriptPath()
	if err != nil {
		return nil, err
	}

	inJSON, err := json.Marshal(files)
	if err != nil {
		return nil, fmt.Errorf("marshal luamin input: %w", err)
	}

	var stdout, stderr bytes.Buffer
	cmd := exec.Command(nodePath, scriptPath, "--json-stdin")
	cmd.Stdin = bytes.NewReader(inJSON)
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if runErr := cmd.Run(); runErr != nil {
		return nil, fmt.Errorf("luamin batch failed: %w (%s)", runErr, strings.TrimSpace(stderr.String()))
	}

	var out map[string]string
	if err := json.Unmarshal(stdout.Bytes(), &out); err != nil {
		return nil, fmt.Errorf("unmarshal luamin output: %w", err)
	}
	if len(out) != len(files) {
		return nil, fmt.Errorf("luamin returned %d files, want %d", len(out), len(files))
	}

	luaminCacheMu.Lock()
	luaminCacheDigest = digest
	luaminCacheResult = cloneStringMap(out)
	luaminCacheMu.Unlock()

	return out, nil
}
