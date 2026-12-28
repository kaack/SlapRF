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
