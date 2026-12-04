package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestWriteRootRobotsAndSitemap(t *testing.T) {
	dir := t.TempDir()
	docsDir := filepath.Join(dir, "docs")
	if err := os.MkdirAll(docsDir, 0o755); err != nil {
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

	n, err := WriteRootRobotsAndSitemap(dir, docsSitemap, "https://slaprf.app")
	if err != nil {
		t.Fatalf("WriteRootRobotsAndSitemap failed: %v", err)
	}
	if n != 3 {
		t.Fatalf("expected 3 total URLs (root + 2 docs), got %d", n)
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
		"Sitemap: https://slaprf.app/sitemap.xml",
		"Sitemap: https://slaprf.app/docs/sitemap.xml",
	} {
		if !strings.Contains(robots, want) {
			t.Fatalf("robots.txt missing %q:\n%s", want, robots)
		}
	}

	rootSitemapBytes, err := os.ReadFile(filepath.Join(dir, "sitemap.xml"))
	if err != nil {
		t.Fatal(err)
	}
	rootSitemap := string(rootSitemapBytes)
	for _, want := range []string{
		"<loc>https://slaprf.app/</loc>",
		"<loc>https://slaprf.app/docs/</loc>",
		"<loc>https://slaprf.app/docs/hardware/parts-and-assembly/</loc>",
		"<lastmod>2026-12-03T18:00:00-08:00</lastmod>",
	} {
		if !strings.Contains(rootSitemap, want) {
			t.Fatalf("root sitemap.xml missing %q:\n%s", want, rootSitemap)
		}
	}
}
