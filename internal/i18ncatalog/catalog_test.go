//go:build !js

package i18ncatalog

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLoadValidateAndCompileYAML(t *testing.T) {
	tmp := t.TempDir()
	i18nDir := filepath.Join(tmp, "i18n")
	if err := os.MkdirAll(i18nDir, 0o755); err != nil {
		t.Fatal(err)
	}

	enYAML := `# Canonical English catalog
common:
  no: "No"
  yes: "Yes"
races:
  heat:
    start: Start Heat
    start_named: "Start {heat}"
  roster:
    checked_in:
      one: "{count} pilot checked in"
      other: "{count} pilots checked in"
radiolink:
  flash_hint: "Open the <link>Radio Flasher</link> in docs."
`
	esYAML := `# Spanish catalog
common:
  no: "No"
  yes: "Sí"
races:
  heat:
    start: Iniciar manga
    start_named: "Iniciar {heat}"
  roster:
    checked_in:
      one: "{count} piloto registrado"
      other: "{count} pilotos registrados"
radiolink:
  flash_hint: "Abre el <link>Flasheador de Radio</link> en la documentación."
`
	if err := os.WriteFile(filepath.Join(i18nDir, "en.yaml"), []byte(enYAML), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(i18nDir, "es.yaml"), []byte(esYAML), 0o644); err != nil {
		t.Fatal(err)
	}

	if err := ValidateCatalogs(i18nDir); err != nil {
		t.Fatalf("ValidateCatalogs failed: %v", err)
	}

	rawJSON, err := CompileRuntimePayload(i18nDir, "es")
	if err != nil {
		t.Fatalf("CompileRuntimePayload(es) failed: %v", err)
	}
	var payload RuntimePayload
	if err := json.Unmarshal(rawJSON, &payload); err != nil {
		t.Fatalf("unmarshal payload: %v", err)
	}
	if payload.Locale != "es" {
		t.Fatalf("got locale %q, want es", payload.Locale)
	}
	if payload.Messages["races.heat.start"] != "Iniciar manga" {
		t.Fatalf("unexpected message races.heat.start: %#v", payload.Messages["races.heat.start"])
	}
	if payload.Phrases["Start Heat"] != "Iniciar manga" {
		t.Fatalf("expected phrase lookup Start Heat -> Iniciar manga, got %#v", payload.Phrases["Start Heat"])
	}

	if err := SyncGeneratedEnModule(tmp); err != nil {
		t.Fatalf("SyncGeneratedEnModule: %v", err)
	}
	genBytes, err := os.ReadFile(filepath.Join(tmp, "src", "i18n", "generated_en.ts"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(genBytes), `"races.heat.start": "Start Heat"`) {
		t.Fatalf("generated_en.ts missing races.heat.start:\n%s", string(genBytes))
	}

	// Verify placeholder mismatch is caught.
	badEs := strings.ReplaceAll(esYAML, "{heat}", "{manga}")
	if err := os.WriteFile(filepath.Join(i18nDir, "es.yaml"), []byte(badEs), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := ValidateCatalogs(i18nDir); err == nil || !strings.Contains(err.Error(), "placeholder mismatch") {
		t.Fatalf("expected placeholder mismatch error, got: %v", err)
	}
}

func TestRepositoryI18nCatalogsValid(t *testing.T) {
	webI18n := filepath.Join("..", "..", "web", "i18n")
	if _, err := os.Stat(filepath.Join(webI18n, "en.yaml")); err != nil {
		t.Skip("web/i18n/en.yaml not yet created")
	}
	if err := ValidateCatalogs(webI18n); err != nil {
		t.Fatalf("repository web/i18n validation failed:\n%v", err)
	}
	docsDir := filepath.Join("..", "..", "docs-site")
	if _, err := os.Stat(filepath.Join(docsDir, "content", "en")); err == nil {
		if err := ValidateDocsParity(docsDir, []string{"en", "es"}); err != nil {
			t.Fatalf("repository docs-site parity check failed:\n%v", err)
		}
	}
}
