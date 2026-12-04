// Command build-docs bundles the standalone Docs WebSerial Flasher (`docs-flasher.js` + `docs-flasher.css`),
// stages the compiled XIAO ESP32-C5 firmware `.bin` images into `docs-site/static/firmware/`,
// and optionally runs Hugo to emit static documentation HTML into `-out`.
package main

import (
	"encoding/xml"
	"flag"
	"fmt"
	"io"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"

	"slaprf/internal/devbundle"
	"slaprf/internal/firmware"
	"slaprf/internal/tutorialspec"
)

const canonicalSiteOrigin = "https://slaprf.app"

func main() {
	webDir := flag.String("web", "./web", "Source web directory")
	docsDir := flag.String("docs", "./docs-site", "Hugo documentation source directory")
	outDir := flag.String("out", "", "Optional output directory for `hugo --destination` (e.g. ./_site/docs)")
	baseURL := flag.String("base-url", canonicalSiteOrigin+"/docs/", "Base URL passed to Hugo when -out is set")
	siteRoot := flag.String("site-root", "", "Optional site root directory (e.g. ./_site) where root robots.txt and unified sitemap.xml are written")
	skipFirmware := flag.Bool("skip-firmware", false, "Omit duplicate firmware/*.bin inside -out when /firmware is already served at site root")
	flag.Parse()

	log.SetFlags(log.LstdFlags)

	jsDir := filepath.Join(*docsDir, "static", "js")
	fwDir := filepath.Join(*docsDir, "static", "firmware")
	modelsDir := filepath.Join(*docsDir, "static", "models")
	dataDir := filepath.Join(*docsDir, "data")
	if err := os.MkdirAll(jsDir, 0o755); err != nil {
		log.Fatalf("[build-docs] mkdir %s: %v", jsDir, err)
	}
	if err := os.MkdirAll(fwDir, 0o755); err != nil {
		log.Fatalf("[build-docs] mkdir %s: %v", fwDir, err)
	}
	_ = os.RemoveAll(modelsDir)
	if err := os.MkdirAll(modelsDir, 0o755); err != nil {
		log.Fatalf("[build-docs] mkdir %s: %v", modelsDir, err)
	}
	if err := os.MkdirAll(dataDir, 0o755); err != nil {
		log.Fatalf("[build-docs] mkdir %s: %v", dataDir, err)
	}
	tutorialsDir := filepath.Join(filepath.Dir(*webDir), "tutorials")
	tutorialsSrc := filepath.Join(*webDir, "src", "data", "tutorials.json")
	if _, err := os.Stat(filepath.Join(tutorialsDir, "catalog.json")); err == nil {
		if err := tutorialspec.SyncPublicCatalogs(tutorialsDir, tutorialsSrc, filepath.Join(dataDir, "tutorials.json")); err != nil {
			log.Fatalf("[build-docs] sync tutorials catalog from %s: %v", tutorialsDir, err)
		}
	} else if _, err := os.Stat(tutorialsSrc); err == nil {
		mustCopy(tutorialsSrc, filepath.Join(dataDir, "tutorials.json"))
	}

	flasherJS, err := devbundle.BundleDocsFlasher(*webDir)
	if err != nil {
		log.Fatalf("[build-docs] bundle docs_flasher.ts failed: %v", err)
	}
	jsPath := filepath.Join(jsDir, "docs-flasher.js")
	if err := os.WriteFile(jsPath, flasherJS, 0o644); err != nil {
		log.Fatalf("[build-docs] write %s: %v", jsPath, err)
	}
	log.Printf("[build-docs] Bundled %s (%d bytes)", jsPath, len(flasherJS))

	voiceTesterJS, err := devbundle.BundleDocsVoiceTester(*webDir)
	if err != nil {
		log.Fatalf("[build-docs] bundle docs_voice_tester.ts failed: %v", err)
	}
	vtJSPath := filepath.Join(jsDir, "docs-voice-tester.js")
	if err := os.WriteFile(vtJSPath, voiceTesterJS, 0o644); err != nil {
		log.Fatalf("[build-docs] write %s: %v", vtJSPath, err)
	}
	log.Printf("[build-docs] Bundled %s (%d bytes)", vtJSPath, len(voiceTesterJS))

	caseViewerJS, err := devbundle.BundleDocsCaseViewer(*webDir)
	if err != nil {
		log.Fatalf("[build-docs] bundle docs_case_viewer.ts failed: %v", err)
	}
	cvJSPath := filepath.Join(jsDir, "docs-case-viewer.js")
	if err := os.WriteFile(cvJSPath, caseViewerJS, 0o644); err != nil {
		log.Fatalf("[build-docs] write %s: %v", cvJSPath, err)
	}
	log.Printf("[build-docs] Bundled %s (%d bytes)", cvJSPath, len(caseViewerJS))

	caseModels, _ := filepath.Glob(filepath.Join(filepath.Dir(*webDir), "cases", "*", "*.3mf"))
	previewModels, _ := filepath.Glob(filepath.Join(filepath.Dir(*webDir), "cases", "*", "preview", "*.3mf"))
	for _, srcModel := range append(caseModels, previewModels...) {
		name := filepath.Base(srcModel)
		mustCopy(srcModel, filepath.Join(modelsDir, name))
		log.Printf("[build-docs] Staged 3D model %s", name)
	}

	flasherCSS := buildShadowFlasherCSS(*webDir, *docsDir)
	cssPath := filepath.Join(jsDir, "docs-flasher.css")
	if err := os.WriteFile(cssPath, []byte(flasherCSS), 0o644); err != nil {
		log.Fatalf("[build-docs] write %s: %v", cssPath, err)
	}
	log.Printf("[build-docs] Built %s (%d bytes)", cssPath, len(flasherCSS))

	if !*skipFirmware {
		usbSrc := filepath.Join(*webDir, "firmware", firmware.ImageName)
		usbDst := filepath.Join(fwDir, firmware.ImageName)
		if _, err := os.Stat(usbSrc); err == nil {
			mustCopy(usbSrc, usbDst)
			log.Printf("[build-docs] Staged %s", firmware.ImageName)
		} else {
			if err := os.WriteFile(usbDst, firmware.SyntheticBase(), 0o644); err != nil {
				log.Fatalf("[build-docs] write placeholder %s: %v", usbDst, err)
			}
			log.Printf("[build-docs] Staged synthetic placeholder %s", firmware.ImageName)
		}

		for _, optName := range firmware.OptionalImageNames() {
			optSrc := filepath.Join(*webDir, "firmware", optName)
			if _, err := os.Stat(optSrc); err == nil {
				mustCopy(optSrc, filepath.Join(fwDir, optName))
				log.Printf("[build-docs] Staged %s", optName)
			}
		}
	}

	if *outDir != "" {
		absOut, err := filepath.Abs(*outDir)
		if err != nil {
			absOut = *outDir
		}
		cmd := exec.Command("hugo", "--source", *docsDir, "--destination", absOut, "--baseURL", *baseURL)
		cmd.Stdout = os.Stdout
		cmd.Stderr = os.Stderr
		if err := cmd.Run(); err != nil {
			log.Fatalf("[build-docs] hugo build failed: %v", err)
		}
		if *skipFirmware {
			_ = os.RemoveAll(filepath.Join(absOut, "firmware"))
		}
		for _, unwanted := range []string{
			"site.webmanifest",
			"favicon.ico",
			"favicon-16x16.png",
			"favicon-32x32.png",
			"apple-touch-icon.png",
			"android-chrome-192x192.png",
			"android-chrome-512x512.png",
			filepath.Join("images", "logo.svg"),
		} {
			_ = os.Remove(filepath.Join(absOut, unwanted))
		}
		_ = os.Remove(filepath.Join(absOut, "categories"))
		_ = os.Remove(filepath.Join(absOut, "tags"))
		log.Printf("[build-docs] Built Hugo docs into %s", absOut)

		if strings.TrimSpace(*siteRoot) != "" {
			urlCount, err := WriteRootRobotsAndSitemap(*siteRoot, filepath.Join(absOut, "sitemap.xml"), canonicalSiteOrigin)
			if err != nil {
				log.Fatalf("[build-docs] write root robots.txt / sitemap.xml: %v", err)
			}
			log.Printf("[build-docs] Wrote %s/robots.txt and %s/sitemap.xml (%d URLs)", *siteRoot, *siteRoot, urlCount)
		}
	}
}

type sitemapURLSet struct {
	XMLName xml.Name       `xml:"http://www.sitemaps.org/schemas/sitemap/0.9 urlset"`
	URLs    []sitemapEntry `xml:"url"`
}

type sitemapEntry struct {
	Loc     string `xml:"loc"`
	LastMod string `xml:"lastmod,omitempty"`
}

// WriteRootRobotsAndSitemap writes `<siteRoot>/robots.txt` and `<siteRoot>/sitemap.xml`, combining
// the root web app (`<origin>/`) with all canonical documentation URLs from Hugo's `docs/sitemap.xml`.
func WriteRootRobotsAndSitemap(siteRoot, docsSitemapPath, origin string) (int, error) {
	origin = strings.TrimRight(strings.TrimSpace(origin), "/")
	if err := os.MkdirAll(siteRoot, 0o755); err != nil {
		return 0, err
	}

	var docEntries []sitemapEntry
	if raw, err := os.ReadFile(docsSitemapPath); err == nil && len(raw) > 0 {
		var parsed sitemapURLSet
		if err := xml.Unmarshal(raw, &parsed); err != nil {
			return 0, fmt.Errorf("parse %s: %w", docsSitemapPath, err)
		}
		docEntries = parsed.URLs
	}

	seen := make(map[string]bool, len(docEntries)+1)
	var latestMod string
	var cleanedDocs []sitemapEntry
	for _, e := range docEntries {
		loc := strings.TrimSpace(e.Loc)
		if loc == "" {
			continue
		}
		if strings.HasPrefix(loc, "/") {
			loc = origin + loc
		}
		if seen[loc] {
			continue
		}
		seen[loc] = true
		mod := strings.TrimSpace(e.LastMod)
		if mod > latestMod {
			latestMod = mod
		}
		cleanedDocs = append(cleanedDocs, sitemapEntry{Loc: loc, LastMod: mod})
	}
	sort.Slice(cleanedDocs, func(i, j int) bool {
		return cleanedDocs[i].Loc < cleanedDocs[j].Loc
	})

	rootLoc := origin + "/"
	all := make([]sitemapEntry, 0, len(cleanedDocs)+1)
	if !seen[rootLoc] {
		all = append(all, sitemapEntry{Loc: rootLoc, LastMod: latestMod})
	}
	all = append(all, cleanedDocs...)

	outSet := sitemapURLSet{URLs: all}
	xmlBody, err := xml.MarshalIndent(outSet, "", "  ")
	if err != nil {
		return 0, err
	}
	xmlFull := append([]byte(xml.Header), xmlBody...)
	xmlFull = append(xmlFull, '\n')
	if err := os.WriteFile(filepath.Join(siteRoot, "sitemap.xml"), xmlFull, 0o644); err != nil {
		return 0, err
	}

	robots := fmt.Sprintf("User-agent: *\nAllow: /\nDisallow: /preview/\n\nSitemap: %s/sitemap.xml\nSitemap: %s/docs/sitemap.xml\n", origin, origin)
	if err := os.WriteFile(filepath.Join(siteRoot, "robots.txt"), []byte(robots), 0o644); err != nil {
		return 0, err
	}
	return len(all), nil
}

func buildShadowFlasherCSS(webDir, docsDir string) string {
	appStyleFiles := []string{"tokens.css", "base.css", "components.css", "layout.css", "views.css"}
	var sb strings.Builder
	for _, name := range appStyleFiles {
		raw, err := os.ReadFile(filepath.Join(webDir, "styles", name))
		if err != nil {
			log.Fatalf("[build-docs] read style %s: %v", name, err)
		}
		s := string(raw)
		s = strings.ReplaceAll(s, ":root {", ":host, .docs-flasher-theme-root {")
		s = strings.ReplaceAll(s, `html[data-theme="light"]`, `.docs-flasher-theme-root[data-theme="light"]`)
		sb.WriteString(s)
		sb.WriteString("\n")
	}

	modalCSSPath := filepath.Join(docsDir, "assets", "css", "docs-flasher-modal.css")
	modalCSS, err := os.ReadFile(modalCSSPath)
	if err != nil {
		log.Fatalf("[build-docs] read modal style %s: %v", modalCSSPath, err)
	}
	sb.Write(modalCSS)
	sb.WriteString("\n")
	return sb.String()
}

func mustCopy(src, dst string) {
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
