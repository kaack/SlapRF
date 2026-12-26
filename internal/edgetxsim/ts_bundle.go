package edgetxsim

import (
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/evanw/esbuild/pkg/api"
)

type simBundleCache struct {
	mu       sync.Mutex
	embedded []byte
}

func BundleSimTypeScriptFromDisk(assetsDir string) ([]byte, error) {
	entry := filepath.Join(assetsDir, "src", "sim.ts")
	res := api.Build(api.BuildOptions{
		EntryPoints: []string{entry},
		Bundle:      true,
		Write:       false,
		Format:      api.FormatIIFE,
		Target:      api.ES2022,
		Sourcemap:   api.SourceMapInline,
		LogLevel:    api.LogLevelSilent,
	})
	if len(res.Errors) > 0 {
		return nil, formatEsbuildErrors(res.Errors)
	}
	if len(res.OutputFiles) == 0 {
		return nil, fmt.Errorf("esbuild produced no output for %s", entry)
	}
	return res.OutputFiles[0].Contents, nil
}

func BundleSimTypeScriptFromEmbed(subFS fs.FS) ([]byte, error) {
	embedPlugin := api.Plugin{
		Name: "edgetx-sim-embed-fs",
		Setup: func(build api.PluginBuild) {
			build.OnResolve(api.OnResolveOptions{Filter: `.*`}, func(args api.OnResolveArgs) (api.OnResolveResult, error) {
				p := args.Path
				if args.Importer != "" && strings.HasPrefix(p, ".") {
					dir := filepath.ToSlash(filepath.Dir(args.Importer))
					p = filepath.ToSlash(filepath.Clean(dir + "/" + p))
				}
				p = strings.TrimPrefix(p, "/")
				if !strings.HasSuffix(p, ".ts") && !strings.HasSuffix(p, ".js") {
					p += ".ts"
				}
				return api.OnResolveResult{Path: p, Namespace: "embed-sim"}, nil
			})
			build.OnLoad(api.OnLoadOptions{Filter: `.*`, Namespace: "embed-sim"}, func(args api.OnLoadArgs) (api.OnLoadResult, error) {
				b, err := fs.ReadFile(subFS, args.Path)
				if err != nil {
					return api.OnLoadResult{}, err
				}
				contents := string(b)
				return api.OnLoadResult{Contents: &contents, Loader: api.LoaderTS}, nil
			})
		},
	}

	res := api.Build(api.BuildOptions{
		EntryPoints: []string{"src/sim.ts"},
		Bundle:      true,
		Write:       false,
		Format:      api.FormatIIFE,
		Target:      api.ES2022,
		LogLevel:    api.LogLevelSilent,
		Plugins:     []api.Plugin{embedPlugin},
	})
	if len(res.Errors) > 0 {
		return nil, formatEsbuildErrors(res.Errors)
	}
	if len(res.OutputFiles) == 0 {
		return nil, fmt.Errorf("esbuild produced no output for embedded src/sim.ts")
	}
	return res.OutputFiles[0].Contents, nil
}

func formatEsbuildErrors(errs []api.Message) error {
	var sb strings.Builder
	sb.WriteString("esbuild TypeScript bundle failed:\n")
	for _, e := range errs {
		if e.Location != nil {
			fmt.Fprintf(&sb, "  %s:%d:%d: %s\n", e.Location.File, e.Location.Line, e.Location.Column, e.Text)
		} else {
			fmt.Fprintf(&sb, "  %s\n", e.Text)
		}
	}
	return fmt.Errorf("%s", sb.String())
}

func MakeSimJSHandler(assetsDir string, subFS fs.FS) http.HandlerFunc {
	cache := &simBundleCache{}
	return func(w http.ResponseWriter, r *http.Request) {
		var js []byte
		var err error

		if assetsDir != "" {
			if info, statErr := os.Stat(filepath.Join(assetsDir, "src", "sim.ts")); statErr == nil && !info.IsDir() {
				js, err = BundleSimTypeScriptFromDisk(assetsDir)
			}
		}
		if js == nil && err == nil && subFS != nil {
			cache.mu.Lock()
			if cache.embedded == nil {
				cache.embedded, err = BundleSimTypeScriptFromEmbed(subFS)
			}
			js = cache.embedded
			cache.mu.Unlock()
		}
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write(js)
	}
}
