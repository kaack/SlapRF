package main

import (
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
