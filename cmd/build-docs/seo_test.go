package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestWriteRootRobotsTXT(t *testing.T) {
	dir := t.TempDir()
	docsDir := filepath.Join(dir, "docs")
	if err := os.MkdirAll(docsDir, 0o755); err != nil {
		t.Fatal(err)
	}
	// Seed a stale root sitemap.xml to verify WriteRootRobotsTXT removes it.
	if err := os.WriteFile(filepath.Join(dir, "sitemap.xml"), []byte("<urlset/>"), 0o644); err != nil {
		t.Fatal(err)
	}
	docsSitemap := filepath.Join(docsDir, "sitemap.xml")
	raw := `<?xml version="1.0" encoding="utf-8" standalone="yes"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://slaprf.app/docs/</loc>
    <lastmod>2026-12-02T10:00:00-08:00</lastmod>
  </url>
  <url>
    <loc>https://slaprf.app/docs/hardware/parts-and-assembly/</loc>
    <lastmod>2026-12-03T18:00:00-08:00</lastmod>
  </url>
</urlset>`
	if err := os.WriteFile(docsSitemap, []byte(raw), 0o644); err != nil {
		t.Fatal(err)
	}

	n, err := WriteRootRobotsTXT(dir, docsSitemap, "https://slaprf.app")
	if err != nil {
		t.Fatalf("WriteRootRobotsTXT failed: %v", err)
	}
	if n != 2 {
		t.Fatalf("expected 2 docs URLs, got %d", n)
	}

	if _, err := os.Stat(filepath.Join(dir, "sitemap.xml")); !os.IsNotExist(err) {
		t.Fatalf("expected root sitemap.xml to be absent, stat err = %v", err)
	}

	robotsBytes, err := os.ReadFile(filepath.Join(dir, "robots.txt"))
	if err != nil {
		t.Fatal(err)
	}
	robots := string(robotsBytes)
	for _, want := range []string{
		"User-agent: *",
		"Allow: /",
		"Disallow: /preview/",
		"Sitemap: https://slaprf.app/docs/sitemap.xml",
	} {
		if !strings.Contains(robots, want) {
			t.Fatalf("robots.txt missing %q:\n%s", want, robots)
		}
	}
	if strings.Contains(robots, "https://slaprf.app/sitemap.xml") {
		t.Fatalf("robots.txt must not advertise a root sitemap.xml:\n%s", robots)
	}
}

func TestWriteRootRobotsTXT_MultilingualSitemapIndex(t *testing.T) {
	dir := t.TempDir()
	docsDir := filepath.Join(dir, "docs")
	for _, lang := range []string{"en", "es"} {
		if err := os.MkdirAll(filepath.Join(docsDir, lang), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	enRaw := `<?xml version="1.0" encoding="utf-8" standalone="yes"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://slaprf.app/docs/</loc></url>
  <url><loc>https://slaprf.app/docs/slaprf-link/</loc></url>
</urlset>`
	esRaw := `<?xml version="1.0" encoding="utf-8" standalone="yes"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://slaprf.app/docs/es/</loc></url>
  <url><loc>https://slaprf.app/docs/es/slaprf-link/</loc></url>
</urlset>`
	idxRaw := `<?xml version="1.0" encoding="utf-8" standalone="yes"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap><loc>https://slaprf.app/docs/en/sitemap.xml</loc></sitemap>
  <sitemap><loc>https://slaprf.app/docs/es/sitemap.xml</loc></sitemap>
</sitemapindex>`
	if err := os.WriteFile(filepath.Join(docsDir, "en", "sitemap.xml"), []byte(enRaw), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(docsDir, "es", "sitemap.xml"), []byte(esRaw), 0o644); err != nil {
		t.Fatal(err)
	}
	docsSitemap := filepath.Join(docsDir, "sitemap.xml")
	if err := os.WriteFile(docsSitemap, []byte(idxRaw), 0o644); err != nil {
		t.Fatal(err)
	}

	n, err := WriteRootRobotsTXT(dir, docsSitemap, "https://slaprf.app")
	if err != nil {
		t.Fatalf("WriteRootRobotsTXT multilingual failed: %v", err)
	}
	if n != 4 {
		t.Fatalf("expected 4 multilingual docs URLs, got %d", n)
	}
}

func TestValidateBuiltDocsLinks_CatchesBrokenSlugsAnchorsAndLanguageEscapes(t *testing.T) {
	docsOut := t.TempDir()
	mustWrite := func(rel, content string) {
		t.Helper()
		dst := filepath.Join(docsOut, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(dst, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	mustWrite("models/case.3mf", "3mf-bytes")
	mustWrite("hardware/poe-ethernet/index.html", `<html><body><article><span id="setup"></span><a href="/docs/models/case.3mf">3MF</a></article></body></html>`)
	mustWrite("de/hardware/poe-ethernet/index.html", `<html><body><nav><a href="/docs/hardware/poe-ethernet/">English</a></nav><article><span id="einrichtung"></span><a href="/docs/models/case.3mf">3MF</a></article></body></html>`)
	mustWrite("de/hardware/parts-and-assembly/index.html", `<html><body><article><span id="empfohlene-gehäuse"></span><a href="#empfohlene-geh%C3%A4use">Self</a><a href="../poe-ethernet/#einrichtung">PoE</a></article></body></html>`)

	if n, err := ValidateBuiltDocsLinks(docsOut, []string{"de"}); err != nil || n == 0 {
		t.Fatalf("expected valid localized docs links to pass, got n=%d err=%v", n, err)
	}

	// 1. Accidentally translated page slug (../poe-netzwerk/) + stale English #setup anchor + escaped /docs/hardware/... link
	mustWrite("de/hardware/broken/index.html", `<html><body><article>
		<a href="../poe-netzwerk/">Translated page slug</a>
		<a href="../poe-ethernet/#setup">Stale English anchor</a>
		<a href="/docs/hardware/poe-ethernet/">Escaped to English</a>
		<a href="/docs/docs/models/case.3mf">Double prefix</a>
	</article></body></html>`)

	_, err := ValidateBuiltDocsLinks(docsOut, []string{"de"})
	if err == nil {
		t.Fatalf("expected ValidateBuiltDocsLinks to fail on broken slug, stale anchor, language escape, and double /docs/docs/")
	}
	msg := err.Error()
	for _, want := range []string{
		"broken internal link \"../poe-netzwerk/\"",
		"broken #anchor in \"../poe-ethernet/#setup\"",
		"escaped /docs/de/ to /docs/hardware/poe-ethernet/",
		"double /docs/docs/ prefix",
	} {
		if !strings.Contains(msg, want) {
			t.Fatalf("expected error output to contain %q, got:\n%s", want, msg)
		}
	}
}
