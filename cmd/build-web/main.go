package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"flag"
	"io"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"slaprf/internal/devbundle"
	"slaprf/internal/edgetxsim"
	"slaprf/internal/firmware"
	"slaprf/internal/i18ncatalog"
	"slaprf/internal/tutorialspec"
)

func main() {
	webDir := flag.String("web", "./web", "Source web directory")
	docsDir := flag.String("docs", "./docs-site", "Hugo documentation source directory")
	outDir := flag.String("out", "./_site", "Output static site directory for GitHub Pages")
	skipWasm := flag.Bool("skip-wasm", false, "Skip compiling and copying wasm/slaprf.wasm (for native Go server builds)")
	skipDocs := flag.Bool("skip-docs", false, "Skip building Hugo documentation into <out>/docs")
	skipFirmware := flag.Bool("skip-firmware", false, "Omit firmware/*.bin binaries (embed only firmware/manifest.json for on-demand CDN fetch)")
	preview := flag.Bool("preview", false, "Build isolated /preview/ bundle whose asset filenames bypass root service worker suffix matching")
	flag.Parse()

	log.SetFlags(log.LstdFlags)
	if *skipWasm {
		log.Printf("[build-web] Building WASM-free static SPA into %s...", *outDir)
	} else {
		log.Printf("[build-web] Building static SPA + WASM demo simulator into %s...", *outDir)
	}

	tutorialsDir := filepath.Join(filepath.Dir(*webDir), "tutorials")
	if _, err := os.Stat(filepath.Join(tutorialsDir, "catalog.json")); err == nil {
		webCat := filepath.Join(*webDir, "src", "data", "tutorials.json")
		docsCat := ""
		if *docsDir != "" {
			docsCat = filepath.Join(*docsDir, "data", "tutorials.json")
		}
		if err := tutorialspec.SyncPublicCatalogs(tutorialsDir, webCat, docsCat); err != nil {
			log.Fatalf("[build-web] sync tutorials catalog from %s: %v", tutorialsDir, err)
		}
	}

	if err := os.RemoveAll(*outDir); err != nil {
		log.Fatalf("failed to clean %s: %v", *outDir, err)
	}
	subdirs := []string{"styles", "dist", "firmware", "fly"}
	if !*skipWasm {
		subdirs = append(subdirs, "wasm")
	}
	for _, sub := range subdirs {
		if err := os.MkdirAll(filepath.Join(*outDir, sub), 0o755); err != nil {
			log.Fatalf("failed to create %s/%s: %v", *outDir, sub, err)
		}
	}

	// 0. Firmware images (or lightweight manifest.json when -skip-firmware is set for Portable / Android).
	fwManifest := firmware.Manifest{Images: make(map[string]firmware.ManifestEntry)}
	for _, name := range firmware.ImageNames() {
		srcPath := filepath.Join(*webDir, "firmware", name)
		if raw, err := os.ReadFile(srcPath); err == nil && len(raw) > 0 {
			sum := sha256.Sum256(raw)
			fwManifest.Images[name] = firmware.ManifestEntry{
				Filename:  name,
				SizeBytes: len(raw),
				SHA256:    hex.EncodeToString(sum[:]),
			}
		}
	}
	if manifestJSON, err := json.MarshalIndent(fwManifest, "", "  "); err == nil {
		manifestDst := filepath.Join(*outDir, "firmware", firmware.ManifestFilename)
		if err := os.WriteFile(manifestDst, append(manifestJSON, '\n'), 0o644); err != nil {
			log.Fatalf("failed to write %s: %v", manifestDst, err)
		}
	}
	elrsTargetsSrc := filepath.Join(*webDir, "firmware", firmware.ElrsTxTargetsFilename)
	if _, err := os.Stat(elrsTargetsSrc); err == nil {
		mustCopyFile(elrsTargetsSrc, filepath.Join(*outDir, "firmware", firmware.ElrsTxTargetsFilename))
	}
	edgetxDir := filepath.Join(filepath.Dir(*webDir), "tools", "edgetx")
	if _, err := os.Stat(filepath.Join(edgetxDir, "SlapRF.lua")); err == nil {
		luaJSON, bErr := firmware.BuildEdgeTXLuaBundleJSON(edgetxDir)
		if bErr != nil {
			log.Fatalf("[build-web] build %s: %v", firmware.EdgeTXLuaBundleFilename, bErr)
		}
		luaDst := filepath.Join(*outDir, "firmware", firmware.EdgeTXLuaBundleFilename)
		if err := os.WriteFile(luaDst, luaJSON, 0o644); err != nil {
			log.Fatalf("[build-web] write %s: %v", luaDst, err)
		}
		log.Printf("[build-web] Staged %s (%d bytes)", firmware.EdgeTXLuaBundleFilename, len(luaJSON))
	}
	if *skipFirmware {
		log.Printf("[build-web] Firmware: omitted .bin blobs (-skip-firmware); wrote manifest.json (%d images)", len(fwManifest.Images))
	} else {
		// Copy firmware images for browser-only deployments (https://slaprf.app) where no Go server runs.
		fwSrc := filepath.Join(*webDir, "firmware", firmware.ImageName)
		fwDst := filepath.Join(*outDir, "firmware", firmware.ImageName)
		if _, err := os.Stat(fwSrc); err == nil {
			mustCopyFile(fwSrc, fwDst)
			log.Printf("[build-web] Firmware: compiled %s", firmware.ImageName)
		} else {
			if err := os.WriteFile(fwDst, firmware.SyntheticBase(), 0o644); err != nil {
				log.Fatalf("failed to write %s: %v", fwDst, err)
			}
			log.Printf("[build-web] Firmware: %s not built, using the placeholder image", firmware.ImageName)
		}
		for _, optName := range firmware.OptionalImageNames() {
			optSrc := filepath.Join(*webDir, "firmware", optName)
			if _, err := os.Stat(optSrc); err == nil {
				mustCopyFile(optSrc, filepath.Join(*outDir, "firmware", optName))
				log.Printf("[build-web] Firmware: compiled %s", optName)
			} else {
				log.Printf("[build-web] Firmware: %s not built, option will be disabled until built", optName)
			}
		}
	}
	// 1. Copy index.html (and 404.html for GitHub Pages SPA fallback) and styles/*.css
	mustCopyFile(filepath.Join(*webDir, "index.html"), filepath.Join(*outDir, "index.html"))
	mustCopyFile(filepath.Join(*webDir, "index.html"), filepath.Join(*outDir, "404.html"))
	entries, err := os.ReadDir(filepath.Join(*webDir, "styles"))
	if err != nil {
		log.Fatalf("failed to read styles dir: %v", err)
	}
	for _, e := range entries {
		if !e.IsDir() && strings.HasSuffix(e.Name(), ".css") {
			mustCopyFile(filepath.Join(*webDir, "styles", e.Name()), filepath.Join(*outDir, "styles", e.Name()))
		}
	}

	// 2. Compile YAML 1.2 UI catalogs -> <outDir>/i18n/<lang>.json & bundle TypeScript -> dist/app.js
	if err := i18ncatalog.ValidateCatalogs(filepath.Join(*webDir, "i18n")); err != nil {
		log.Fatalf("[build-web] i18n catalog validation failed:\n%v", err)
	}
	if i18nLangs, err := i18ncatalog.EmitCompiledPayloads(filepath.Join(*webDir, "i18n"), filepath.Join(*outDir, "i18n")); err != nil {
		log.Fatalf("[build-web] emit i18n catalogs failed: %v", err)
	} else {
		log.Printf("[build-web] Compiled %d YAML locale bundles (%s) -> %s/i18n/", len(i18nLangs), strings.Join(i18nLangs, ", "), *outDir)
	}
	jsBytes, err := devbundle.BundleTypeScript(*webDir)
	if err != nil {
		log.Fatalf("TypeScript bundle failed: %v", err)
	}
	if err := os.WriteFile(filepath.Join(*outDir, "dist", "app.js"), jsBytes, 0o644); err != nil {
		log.Fatalf("failed to write dist/app.js: %v", err)
	}
	log.Printf("[build-web] Bundled dist/app.js (%d bytes)", len(jsBytes))

	// 2b. Bundle SlapRF Fly Pilot Companion -> <outDir>/fly/{index.html,fly.js,fly.webmanifest}
	flyJS, err := devbundle.BundleFlyTypeScript(*webDir)
	if err != nil {
		log.Fatalf("SlapRF Fly TypeScript bundle failed: %v", err)
	}
	if err := os.WriteFile(filepath.Join(*outDir, "fly", "fly.js"), flyJS, 0o644); err != nil {
		log.Fatalf("failed to write fly/fly.js: %v", err)
	}
	mustCopyFile(filepath.Join(*webDir, "fly", "fly.webmanifest"), filepath.Join(*outDir, "fly", "fly.webmanifest"))
	flyHTMLBytes, err := os.ReadFile(filepath.Join(*webDir, "fly", "index.html"))
	if err != nil {
		log.Fatalf("failed to read fly/index.html: %v", err)
	}
	flyHash := sha256.Sum256(flyJS)
	flyRev := hex.EncodeToString(flyHash[:])[:12]
	flyHTMLStamped := strings.Replace(
		string(flyHTMLBytes),
		`<script src="./fly.js"></script>`,
		`<script src="./fly.js?v=`+flyRev+`"></script>`,
		1,
	)
	if err := os.WriteFile(filepath.Join(*outDir, "fly", "index.html"), []byte(flyHTMLStamped), 0o644); err != nil {
		log.Fatalf("failed to write fly/index.html: %v", err)
	}
	log.Printf("[build-web] Bundled fly/fly.js (%d bytes, rev %s)", len(flyJS), flyRev)

	if !*skipWasm {
		// 3. Copy Go's wasm_exec.js -> wasm/wasm_exec.js
		gorootBytes, err := exec.Command("go", "env", "GOROOT").Output()
		if err != nil {
			log.Fatalf("failed to query GOROOT: %v", err)
		}
		goroot := strings.TrimSpace(string(gorootBytes))
		wasmExecSrc := filepath.Join(goroot, "lib", "wasm", "wasm_exec.js")
		if _, err := os.Stat(wasmExecSrc); err != nil {
			wasmExecSrc = filepath.Join(goroot, "misc", "wasm", "wasm_exec.js")
		}
		mustCopyFile(wasmExecSrc, filepath.Join(*outDir, "wasm", "wasm_exec.js"))

		// 4. Compile ./cmd/slaprf-wasm -> wasm/slaprf.wasm
		wasmOut := filepath.Join(*outDir, "wasm", "slaprf.wasm")
		cmd := exec.Command("go", "build", "-ldflags=-s -w", "-o", wasmOut, "./cmd/slaprf-wasm")
		cmd.Env = append(os.Environ(), "GOOS=js", "GOARCH=wasm", "CGO_ENABLED=0")
		cmd.Stdout = os.Stdout
		cmd.Stderr = os.Stderr
		if err := cmd.Run(); err != nil {
			log.Fatalf("WASM build failed: %v", err)
		}
		info, _ := os.Stat(wasmOut)
		log.Printf("[build-web] Built wasm/slaprf.wasm (%d bytes)", info.Size())

		// 5. Also sync wasm/wasm_exec.js and wasm/slaprf.wasm into <webDir>/wasm/ so the web/ tree
		// has the latest compiled WASM engine on disk (skipped for isolated -preview builds).
		if !*preview {
			webWasmDir := filepath.Join(*webDir, "wasm")
			if err := os.MkdirAll(webWasmDir, 0o755); err == nil {
				if filepath.Clean(webWasmDir) != filepath.Clean(filepath.Join(*outDir, "wasm")) {
					mustCopyFile(filepath.Join(*outDir, "wasm", "wasm_exec.js"), filepath.Join(webWasmDir, "wasm_exec.js"))
					mustCopyFile(wasmOut, filepath.Join(webWasmDir, "slaprf.wasm"))
				}
			}
		}
	}

	// 5b. Build interactive SlapRF Link Sim at <outDir>/link/ (https://slaprf.app/link and localhost:8090/link)
	{
		repoRoot := filepath.Dir(*webDir)
		linkOutDir := filepath.Join(*outDir, "link")
		if err := edgetxsim.BuildStaticLinkSite(repoRoot, linkOutDir); err != nil {
			log.Fatalf("[build-web] build /link sim failed: %v", err)
		}
		log.Printf("[build-web] Built SlapRF Link Sim at %s", linkOutDir)
	}

	// 6. Build static Hugo documentation into <outDir>/docs when docs-site exists.
	if !*skipDocs {
		if st, err := os.Stat(*docsDir); err == nil && st.IsDir() {
			if _, lookErr := exec.LookPath("hugo"); lookErr != nil {
				if os.Getenv("CI") != "" {
					log.Fatalf("[build-web] hugo is required in CI to build documentation: %v", lookErr)
				}
				log.Printf("[build-web] Warning: hugo not found on PATH; skipping %s build", *docsDir)
			} else {
				docsOut := filepath.Join(*outDir, "docs")
				docsArgs := []string{
					"run", "./cmd/build-docs",
					"-web", *webDir,
					"-docs", *docsDir,
					"-out", docsOut,
					"-base-url", "https://slaprf.app/docs/",
					"-skip-firmware",
				}
				if !*preview {
					docsArgs = append(docsArgs, "-site-root", *outDir)
				}
				docsCmd := exec.Command("go", docsArgs...)
				docsCmd.Stdout = os.Stdout
				docsCmd.Stderr = os.Stderr
				if err := docsCmd.Run(); err != nil {
					log.Fatalf("[build-web] build-docs failed: %v", err)
				}
			}
		}
	}

	// 7. Write .nojekyll so GitHub Pages serves all files unaltered
	_ = os.WriteFile(filepath.Join(*outDir, ".nojekyll"), []byte{}, 0o644)
	if !*preview {
		_ = os.WriteFile(filepath.Join(*outDir, "CNAME"), []byte("slaprf.app\n"), 0o644)
		if _, err := os.Stat(filepath.Join(*outDir, "robots.txt")); err != nil {
			const fallbackRobots = "User-agent: *\nAllow: /\nDisallow: /preview/\n\nSitemap: https://slaprf.app/sitemap.xml\nSitemap: https://slaprf.app/docs/sitemap.xml\n"
			_ = os.WriteFile(filepath.Join(*outDir, "robots.txt"), []byte(fallbackRobots), 0o644)
		}
		if _, err := os.Stat(filepath.Join(*outDir, "sitemap.xml")); err != nil {
			const fallbackSitemap = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n  <url>\n    <loc>https://slaprf.app/</loc>\n  </url>\n</urlset>\n"
			_ = os.WriteFile(filepath.Join(*outDir, "sitemap.xml"), []byte(fallbackSitemap), 0o644)
		}
	}
	// 7. Offline shell assets: web manifest (display:browser), icons, sounds, then the service worker
	// (last, so its content-hashed precache manifest covers every file written above).
	mustCopyFile(filepath.Join(*webDir, "manifest.webmanifest"), filepath.Join(*outDir, "manifest.webmanifest"))
	if err := os.MkdirAll(filepath.Join(*outDir, "icons"), 0o755); err != nil {
		log.Fatalf("failed to create %s/icons: %v", *outDir, err)
	}
	iconEntries, err := os.ReadDir(filepath.Join(*webDir, "icons"))
	if err != nil {
		log.Fatalf("failed to read icons dir: %v", err)
	}
	for _, e := range iconEntries {
		if !e.IsDir() {
			mustCopyFile(filepath.Join(*webDir, "icons", e.Name()), filepath.Join(*outDir, "icons", e.Name()))
		}
	}
	if !*skipWasm && !*preview {
		if err := writeAltStoreAssets(*outDir); err != nil {
			log.Fatalf("altstore-source.json generation failed: %v", err)
		}
		log.Printf("[build-web] Generated altstore-source.json")
	}
	if soundEntries, err := os.ReadDir(filepath.Join(*webDir, "sounds")); err == nil {
		if err := os.MkdirAll(filepath.Join(*outDir, "sounds"), 0o755); err != nil {
			log.Fatalf("failed to create %s/sounds: %v", *outDir, err)
		}
		for _, e := range soundEntries {
			if !e.IsDir() {
				mustCopyFile(filepath.Join(*webDir, "sounds", e.Name()), filepath.Join(*outDir, "sounds", e.Name()))
			}
		}
	}
	for _, tree := range []string{"models", "vendor"} {
		srcTree := filepath.Join(*webDir, tree)
		if st, err := os.Stat(srcTree); err == nil && st.IsDir() {
			mustCopyDir(srcTree, filepath.Join(*outDir, tree))
			log.Printf("[build-web] Copied embedded %s/", tree)
		}
	}
	if *preview {
		previewRev, err := finalizePreviewBundle(*outDir)
		if err != nil {
			log.Fatalf("preview bundle finalization failed: %v", err)
		}
		log.Printf("[build-web] Finalized isolated /preview/ bundle (revision %s)", previewRev)
	} else {
		swVersion, swCount, err := writeServiceWorker(*webDir, *outDir)
		if err != nil {
			log.Fatalf("service worker generation failed: %v", err)
		}
		log.Printf("[build-web] Generated sw.js (cache version %s, %d precached files)", swVersion, swCount)
	}

	log.Printf("[build-web] Static site ready in %s", *outDir)
}

func mustCopyFile(src, dst string) {
	in, err := os.Open(src)
	if err != nil {
		log.Fatalf("open %s: %v", src, err)
	}
	defer in.Close()

	out, err := os.Create(dst)
	if err != nil {
		log.Fatalf("create %s: %v", dst, err)
	}
	defer out.Close()

	if _, err := io.Copy(out, in); err != nil {
		log.Fatalf("copy %s -> %s: %v", src, dst, err)
	}
}

func mustCopyDir(srcDir, dstDir string) {
	entries, err := os.ReadDir(srcDir)
	if err != nil {
		log.Fatalf("read dir %s: %v", srcDir, err)
	}
	if err := os.MkdirAll(dstDir, 0o755); err != nil {
		log.Fatalf("mkdir %s: %v", dstDir, err)
	}
	for _, e := range entries {
		srcPath := filepath.Join(srcDir, e.Name())
		dstPath := filepath.Join(dstDir, e.Name())
		if e.IsDir() {
			mustCopyDir(srcPath, dstPath)
		} else {
			mustCopyFile(srcPath, dstPath)
		}
	}
}
