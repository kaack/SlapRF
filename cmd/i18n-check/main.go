// Command i18n-check validates YAML 1.2 UI translation catalogs (`web/i18n/*.yaml`),
// regenerates `web/src/i18n/generated_en.ts`, and checks Markdown documentation file parity
// across enabled languages in `docs-site/content/<lang>/`.
package main

import (
	"flag"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"

	"slaprf/internal/i18ncatalog"
)

func main() {
	webDir := flag.String("web", "./web", "Path to web directory containing i18n/*.yaml")
	docsDir := flag.String("docs", "./docs-site", "Path to Hugo docs-site directory")
	langsFlag := flag.String("langs", "", "Comma-separated required language codes for docs parity (defaults to all discovered web locales)")
	syncGen := flag.Bool("sync", true, "Regenerate web/src/i18n/generated_en.ts from web/i18n/en.yaml")
	emitOut := flag.String("emit-out", "", "Optional directory to emit compiled <lang>.json payloads")
	flag.Parse()

	log.SetFlags(0)
	i18nDir := filepath.Join(*webDir, "i18n")

	if err := i18ncatalog.ValidateCatalogs(i18nDir); err != nil {
		fmt.Fprintf(os.Stderr, "[i18n-check] Web catalog validation failed:\n%v\n", err)
		os.Exit(1)
	}
	if *syncGen {
		if err := i18ncatalog.SyncGeneratedEnModule(*webDir); err != nil {
			fmt.Fprintf(os.Stderr, "[i18n-check] SyncGeneratedEnModule failed: %v\n", err)
			os.Exit(1)
		}
	}
	if strings.TrimSpace(*emitOut) != "" {
		written, err := i18ncatalog.EmitCompiledPayloads(i18nDir, *emitOut)
		if err != nil {
			fmt.Fprintf(os.Stderr, "[i18n-check] EmitCompiledPayloads failed: %v\n", err)
			os.Exit(1)
		}
		log.Printf("[i18n-check] Emitted compiled locale bundles (%s) -> %s", strings.Join(written, ", "), *emitOut)
	}

	locales, _ := i18ncatalog.DiscoverLocales(i18nDir)
	var reqLangs []string
	if strings.TrimSpace(*langsFlag) == "" {
		reqLangs = locales
	} else {
		for _, raw := range strings.Split(*langsFlag, ",") {
			if v := strings.TrimSpace(raw); v != "" {
				reqLangs = append(reqLangs, v)
			}
		}
	}
	if err := i18ncatalog.ValidateDocsParity(*docsDir, reqLangs); err != nil {
		fmt.Fprintf(os.Stderr, "[i18n-check] Docs parity check failed:\n%v\n", err)
		os.Exit(1)
	}

	enCat, _ := i18ncatalog.LoadLocale(i18nDir, "en")
	log.Printf("[i18n-check] OK: %d locales (%s), %d keys verified.", len(locales), strings.Join(locales, ", "), len(enCat.Entries))
}
