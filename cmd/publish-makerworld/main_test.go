package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestValidateRichDescriptionHTML(t *testing.T) {
	valid := `<p>Two-part enclosure for the <a href="https://slaprf.app">SlapRF</a> timer.</p>
<h3>Features</h3>
<ul><li><strong>Supportless print:</strong> Prints flat in PETG or PLA.</li></ul>`
	if err := ValidateRichDescriptionHTML(valid); err != nil {
		t.Fatalf("expected valid HTML to pass, got: %v", err)
	}

	cases := []struct {
		name    string
		html    string
		wantSub string
	}{
		{
			name:    "rejects plain text without html lists or headings",
			html:    "Just plain text without tags",
			wantSub: "rich HTML tags",
		},
		{
			name:    "rejects em-dash",
			html:    `<p>Pico-U — internal antenna.</p><h3>Specs</h3><ul><li>PETG</li></ul>`,
			wantSub: "em-dash",
		},
		{
			name:    "rejects en-dash",
			html:    `<p>Layer height 0.16–0.20 mm.</p><h3>Specs</h3><ul><li>PETG</li></ul>`,
			wantSub: "en-dash",
		},
		{
			name:    "rejects leaked markdown bold",
			html:    `<p>**Included Variants** for Bambu Studio.</p><h3>Specs</h3><ul><li>PETG</li></ul>`,
			wantSub: "Markdown",
		},
		{
			name:    "rejects AI slop vocabulary",
			html:    `<p>This seamless enclosure unlocks next-generation protection.</p><h3>Specs</h3><ul><li>PETG</li></ul>`,
			wantSub: "AI-slop",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			err := ValidateRichDescriptionHTML(tc.html)
			if err == nil {
				t.Fatalf("expected error containing %q, got nil", tc.wantSub)
			}
			if !strings.Contains(err.Error(), tc.wantSub) {
				t.Fatalf("expected error containing %q, got %q", tc.wantSub, err.Error())
			}
		})
	}
}

func TestLoadAndValidatePicoSpec(t *testing.T) {
	caseDir := filepath.Join("..", "..", "cases", "waveshare_esp32_c5_pico")
	spec, descHTML, err := LoadAndValidateSpec(caseDir)
	if err != nil {
		t.Fatalf("LoadAndValidateSpec(%s) failed: %v", caseDir, err)
	}
	if spec.Title == "" || len([]rune(spec.Title)) > maxTitleRunes {
		t.Fatalf("unexpected title %q", spec.Title)
	}
	if !strings.Contains(descHTML, "<table>") || !strings.Contains(descHTML, "<ol>") {
		t.Fatalf("expected rich table and ordered assembly list in description.html")
	}
}

func TestLoadAndValidateXiaoSpec(t *testing.T) {
	caseDir := filepath.Join("..", "..", "cases", "seeed_xiao_esp32c5")
	spec, descHTML, err := LoadAndValidateSpec(caseDir)
	if err != nil {
		t.Fatalf("LoadAndValidateSpec(%s) failed: %v", caseDir, err)
	}
	if spec.Title == "" || len([]rune(spec.Title)) > maxTitleRunes {
		t.Fatalf("unexpected title %q", spec.Title)
	}
	if !strings.Contains(descHTML, "<table>") || !strings.Contains(descHTML, "<ol>") {
		t.Fatalf("expected rich table and ordered assembly list in description.html")
	}
}

func TestLoadAndValidateZeroSpec(t *testing.T) {
	caseDir := filepath.Join("..", "..", "cases", "waveshare_esp32_c5_zero")
	spec, descHTML, err := LoadAndValidateSpec(caseDir)
	if err != nil {
		t.Fatalf("LoadAndValidateSpec(%s) failed: %v", caseDir, err)
	}
	if spec.Title == "" || len([]rune(spec.Title)) > maxTitleRunes {
		t.Fatalf("unexpected title %q", spec.Title)
	}
	if !strings.Contains(descHTML, "<table>") || !strings.Contains(descHTML, "<ol>") {
		t.Fatalf("expected rich table and ordered assembly list in description.html")
	}
}

func TestLoadAndValidateMiniKitSpec(t *testing.T) {
	caseDir := filepath.Join("..", "..", "cases", "waveshare_esp32_c5_mini_kit")
	spec, descHTML, err := LoadAndValidateSpec(caseDir)
	if err != nil {
		t.Fatalf("LoadAndValidateSpec(%s) failed: %v", caseDir, err)
	}
	if spec.Title == "" || len([]rune(spec.Title)) > maxTitleRunes {
		t.Fatalf("unexpected title %q", spec.Title)
	}
	if !strings.Contains(descHTML, "<table>") || !strings.Contains(descHTML, "<ol>") {
		t.Fatalf("expected rich table and ordered assembly list in description.html")
	}
}

func TestLoadAndValidateWifi6KitSpec(t *testing.T) {
	caseDir := filepath.Join("..", "..", "cases", "waveshare_esp32_c5_wifi6_kit")
	spec, descHTML, err := LoadAndValidateSpec(caseDir)
	if err != nil {
		t.Fatalf("LoadAndValidateSpec(%s) failed: %v", caseDir, err)
	}
	if spec.Title == "" || len([]rune(spec.Title)) > maxTitleRunes {
		t.Fatalf("unexpected title %q", spec.Title)
	}
	if !strings.Contains(descHTML, "<table>") || !strings.Contains(descHTML, "<ol>") {
		t.Fatalf("expected rich table and ordered assembly list in description.html")
	}
}

func TestSelectMissingRealPhotosNeverDuplicates(t *testing.T) {
	spec := MakerWorldSpec{
		Cover4x3: "photos/xiao-c5-print-cover-4x3.jpg",
		Cover3x4: "photos/xiao-c5-print-open.jpg",
		RealLifePhotos: []string{
			"photos/xiao-c5-print-open.jpg",
			"photos/xiao-c5-print-closed.jpg",
			"photos/xiao-c5-print-usb.jpg",
		},
	}

	// When MakerWorld auto-adds the 4:3 cover into Real life photos slot #1 (`postCoverRealCount == 1`),
	// only the 2 non-cover views (`closed` and `usb`) should be uploaded so total is 3 (never 4 or 8).
	got := SelectMissingRealPhotos(spec, 1)
	if len(got) != 2 || got[0] != "photos/xiao-c5-print-closed.jpg" || got[1] != "photos/xiao-c5-print-usb.jpg" {
		t.Fatalf("expected [closed, usb] when postCoverRealCount=1, got %v", got)
	}

	// When all 3 real photos are already present (`>= 3`), 0 photos should be uploaded.
	if gotFull := SelectMissingRealPhotos(spec, 3); len(gotFull) != 0 {
		t.Fatalf("expected 0 uploads when postCoverRealCount=3, got %v", gotFull)
	}
	if gotOver := SelectMissingRealPhotos(spec, 5); len(gotOver) != 0 {
		t.Fatalf("expected 0 uploads when postCoverRealCount=5, got %v", gotOver)
	}
}

func TestValidateImageMetadataClean(t *testing.T) {
	dir := t.TempDir()

	// Clean minimal JPEG (SOI + JFIF APP0 + SOS + scan + EOI)
	cleanJPG := filepath.Join(dir, "clean.jpg")
	cleanBytes := []byte{
		0xFF, 0xD8,
		0xFF, 0xE0, 0x00, 0x07, 'J', 'F', 'I', 'F', 0x00,
		0xFF, 0xDA, 0x00, 0x02, 0x12, 0x34,
		0xFF, 0xD9,
	}
	if err := os.WriteFile(cleanJPG, cleanBytes, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := ValidateImageMetadataClean(cleanJPG); err != nil {
		t.Fatalf("expected clean JPEG to pass, got: %v", err)
	}

	// Dirty JPEG with APP1 EXIF marker
	exifJPG := filepath.Join(dir, "exif.jpg")
	exifBytes := []byte{
		0xFF, 0xD8,
		0xFF, 0xE1, 0x00, 0x08, 'E', 'x', 'i', 'f', 0x00, 0x00,
		0xFF, 0xDA, 0x00, 0x02, 0x12, 0x34,
		0xFF, 0xD9,
	}
	if err := os.WriteFile(exifJPG, exifBytes, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := ValidateImageMetadataClean(exifJPG); err == nil || !strings.Contains(err.Error(), "0xFFE1") {
		t.Fatalf("expected APP1 EXIF rejection, got: %v", err)
	}

	// Dirty JPEG with trailing UltraHDR / MotionPhoto stream after EOI
	trailingJPG := filepath.Join(dir, "trailing.jpg")
	if err := os.WriteFile(trailingJPG, append(append([]byte{}, cleanBytes...), []byte("GainMap")...), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := ValidateImageMetadataClean(trailingJPG); err == nil || !strings.Contains(err.Error(), "trailing") {
		t.Fatalf("expected trailing-bytes rejection, got: %v", err)
	}
}
