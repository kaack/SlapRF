//go:build !js

// Package i18ncatalog parses, validates, and compiles SlapRF's YAML 1.2 UI translation
// catalogs (`web/i18n/<lang>.yaml`) into TypeScript key definitions (`generated_en.ts`)
// and zero-overhead browser JSON payloads (`_site/i18n/<lang>.json`), and verifies
// documentation translation parity under `docs-site/content/<lang>/`.
package i18ncatalog

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	"gopkg.in/yaml.v3"
)

var pluralCategories = map[string]bool{
	"zero":  true,
	"one":   true,
	"two":   true,
	"few":   true,
	"many":  true,
	"other": true,
}

var (
	placeholderRe = regexp.MustCompile(`\{([a-zA-Z0-9_]+)\}`)
	richTagRe     = regexp.MustCompile(`</?([a-zA-Z0-9_]+)>`)
)

// Entry represents a single flattened translation entry (either a scalar string or an Intl.PluralRules map).
type Entry struct {
	Key    string
	Scalar string
	Plural map[string]string // non-nil when this entry is a plural block (must include "other")
}

// Catalog holds the ordered flattened entries for a single locale (`en`, `es`, ...).
type Catalog struct {
	Locale  string
	Order   []string
	Entries map[string]Entry
}

// RuntimePayload is the compiled JSON served at `/i18n/<lang>.json`.
type RuntimePayload struct {
	Locale   string            `json:"locale"`
	Messages map[string]any    `json:"messages"`
	Phrases  map[string]string `json:"phrases,omitempty"`
}

// DiscoverLocales lists all `<lang>` codes present as `<lang>.yaml` in `webI18nDir`.
func DiscoverLocales(webI18nDir string) ([]string, error) {
	dirEntries, err := os.ReadDir(webI18nDir)
	if err != nil {
		return nil, fmt.Errorf("read i18n dir %s: %w", webI18nDir, err)
	}
	seen := make(map[string]bool)
	var locales []string
	for _, de := range dirEntries {
		name := de.Name()
		if de.IsDir() {
			if name == "fragments" || strings.HasPrefix(name, ".") {
				continue
			}
			// Directory locale only if it contains .yaml files.
			sub, sErr := os.ReadDir(filepath.Join(webI18nDir, name))
			if sErr == nil {
				for _, sf := range sub {
					if !sf.IsDir() && strings.HasSuffix(sf.Name(), ".yaml") {
						if !seen[name] {
							seen[name] = true
							locales = append(locales, name)
						}
						break
					}
				}
			}
			continue
		}
		if strings.HasSuffix(name, ".yaml") {
			lang := strings.TrimSuffix(name, ".yaml")
			if lang != "" && !seen[lang] {
				seen[lang] = true
				locales = append(locales, lang)
			}
		}
	}
	sort.Slice(locales, func(i, j int) bool {
		if locales[i] == "en" {
			return true
		}
		if locales[j] == "en" {
			return false
		}
		return locales[i] < locales[j]
	})
	return locales, nil
}

// LoadLocale loads `web/i18n/<lang>.yaml` plus any optional `web/i18n/<lang>/*.yaml` fragments.
func LoadLocale(webI18nDir, lang string) (*Catalog, error) {
	cat := &Catalog{
		Locale:  lang,
		Entries: make(map[string]Entry),
	}
	var files []string
	mainFile := filepath.Join(webI18nDir, lang+".yaml")
	if st, err := os.Stat(mainFile); err == nil && !st.IsDir() {
		files = append(files, mainFile)
	}
	subDir := filepath.Join(webI18nDir, lang)
	if st, err := os.Stat(subDir); err == nil && st.IsDir() {
		des, err := os.ReadDir(subDir)
		if err != nil {
			return nil, err
		}
		var subFiles []string
		for _, de := range des {
			if !de.IsDir() && strings.HasSuffix(de.Name(), ".yaml") {
				subFiles = append(subFiles, filepath.Join(subDir, de.Name()))
			}
		}
		sort.Strings(subFiles)
		files = append(files, subFiles...)
	}
	if len(files) == 0 {
		return nil, fmt.Errorf("no YAML catalog found for locale %q in %s", lang, webI18nDir)
	}

	for _, f := range files {
		raw, err := os.ReadFile(f)
		if err != nil {
			return nil, fmt.Errorf("read %s: %w", f, err)
		}
		if len(bytes.TrimSpace(raw)) == 0 {
			continue
		}
		var doc yaml.Node
		if err := yaml.Unmarshal(raw, &doc); err != nil {
			return nil, fmt.Errorf("parse YAML %s: %w", f, err)
		}
		if len(doc.Content) == 0 {
			continue
		}
		root := doc.Content[0]
		if root.Kind != yaml.MappingNode {
			return nil, fmt.Errorf("%s: root YAML node must be a mapping", f)
		}
		if err := flattenMappingNode(f, root, "", cat); err != nil {
			return nil, err
		}
	}
	return cat, nil
}

func flattenMappingNode(file string, node *yaml.Node, prefix string, cat *Catalog) error {
	if isPluralMappingNode(node) && prefix != "" {
		pl := make(map[string]string, len(node.Content)/2)
		for i := 0; i+1 < len(node.Content); i += 2 {
			kNode := node.Content[i]
			vNode := node.Content[i+1]
			if vNode.Kind != yaml.ScalarNode || (vNode.Tag != "!!str" && vNode.Tag != "") {
				return fmt.Errorf("%s:%d: plural form %q of %q must be a string (got tag %s)", file, vNode.Line, kNode.Value, prefix, vNode.Tag)
			}
			if _, dup := pl[kNode.Value]; dup {
				return fmt.Errorf("%s:%d: duplicate plural form %q in %q", file, kNode.Line, kNode.Value, prefix)
			}
			pl[kNode.Value] = vNode.Value
		}
		if _, hasOther := pl["other"]; !hasOther {
			return fmt.Errorf("%s:%d: plural entry %q must define an 'other' form", file, node.Line, prefix)
		}
		if _, exists := cat.Entries[prefix]; exists {
			return fmt.Errorf("%s:%d: duplicate translation key %q", file, node.Line, prefix)
		}
		cat.Order = append(cat.Order, prefix)
		cat.Entries[prefix] = Entry{Key: prefix, Plural: pl}
		return nil
	}

	seenLocal := make(map[string]int, len(node.Content)/2)
	for i := 0; i+1 < len(node.Content); i += 2 {
		kNode := node.Content[i]
		vNode := node.Content[i+1]
		seg := strings.TrimSpace(kNode.Value)
		if seg == "" {
			return fmt.Errorf("%s:%d: empty YAML key", file, kNode.Line)
		}
		if prevLine, dup := seenLocal[seg]; dup {
			return fmt.Errorf("%s:%d: duplicate YAML key %q (first defined at line %d)", file, kNode.Line, seg, prevLine)
		}
		seenLocal[seg] = kNode.Line

		fullKey := seg
		if prefix != "" {
			fullKey = prefix + "." + seg
		}

		switch vNode.Kind {
		case yaml.MappingNode:
			if err := flattenMappingNode(file, vNode, fullKey, cat); err != nil {
				return err
			}
		case yaml.ScalarNode:
			if vNode.Tag != "!!str" && vNode.Tag != "" {
				return fmt.Errorf("%s:%d: key %q must be a string value (got YAML tag %s; quote it if intentional)", file, vNode.Line, fullKey, vNode.Tag)
			}
			if _, exists := cat.Entries[fullKey]; exists {
				return fmt.Errorf("%s:%d: duplicate translation key %q", file, kNode.Line, fullKey)
			}
			cat.Order = append(cat.Order, fullKey)
			cat.Entries[fullKey] = Entry{Key: fullKey, Scalar: vNode.Value}
		default:
			return fmt.Errorf("%s:%d: key %q has unsupported YAML node kind %v (only nested maps and strings are allowed)", file, vNode.Line, fullKey, vNode.Kind)
		}
	}
	return nil
}

func isPluralMappingNode(node *yaml.Node) bool {
	if node.Kind != yaml.MappingNode || len(node.Content) == 0 {
		return false
	}
	hasOther := false
	for i := 0; i+1 < len(node.Content); i += 2 {
		k := node.Content[i].Value
		v := node.Content[i+1]
		if !pluralCategories[k] || v.Kind != yaml.ScalarNode {
			return false
		}
		if k == "other" {
			hasOther = true
		}
	}
	return hasOther
}

func extractSortedTokens(re *regexp.Regexp, s string) []string {
	matches := re.FindAllStringSubmatch(s, -1)
	if len(matches) == 0 {
		return nil
	}
	seen := make(map[string]bool, len(matches))
	out := make([]string, 0, len(matches))
	for _, m := range matches {
		if !seen[m[1]] {
			seen[m[1]] = true
			out = append(out, m[1])
		}
	}
	sort.Strings(out)
	return out
}

// ValidateCatalogs verifies that `en` exists and every other locale in `webI18nDir` has
// 100% key parity, matching scalar/plural structure, and matching `{placeholder}` & `<tag>` tokens.
func ValidateCatalogs(webI18nDir string) error {
	locales, err := DiscoverLocales(webI18nDir)
	if err != nil {
		return err
	}
	enCat, err := LoadLocale(webI18nDir, "en")
	if err != nil {
		return fmt.Errorf("load canonical en catalog: %w", err)
	}
	if len(enCat.Entries) == 0 {
		return errors.New("canonical en catalog has zero keys")
	}

	var errs []string
	for _, lang := range locales {
		if lang == "en" {
			continue
		}
		trCat, err := LoadLocale(webI18nDir, lang)
		if err != nil {
			errs = append(errs, fmt.Sprintf("[%s] %v", lang, err))
			continue
		}
		for _, k := range enCat.Order {
			enE := enCat.Entries[k]
			trE, ok := trCat.Entries[k]
			if !ok {
				errs = append(errs, fmt.Sprintf("[%s] missing key %q", lang, k))
				continue
			}
			if (enE.Plural != nil) != (trE.Plural != nil) {
				errs = append(errs, fmt.Sprintf("[%s] key %q plural/scalar mismatch with en", lang, k))
				continue
			}
			if enE.Plural != nil {
				enVars := unionPluralTokens(placeholderRe, enE.Plural)
				enTags := unionPluralTokens(richTagRe, enE.Plural)
				for form, txt := range trE.Plural {
					if form == "other" {
						trVars := extractSortedTokens(placeholderRe, txt)
						if strings.Join(enVars, ",") != strings.Join(trVars, ",") {
							errs = append(errs, fmt.Sprintf("[%s] key %q (other) placeholder mismatch: want {%s}, got {%s}", lang, k, strings.Join(enVars, "},{"), strings.Join(trVars, "},{")))
						}
					} else {
						// Non-other plural forms (e.g. "one: A pilot checked in") may omit {count} if natural,
						// so only forbid unknown placeholders not present in en.
						for _, v := range extractSortedTokens(placeholderRe, txt) {
							if !containsStr(enVars, v) {
								errs = append(errs, fmt.Sprintf("[%s] key %q (%s) has unknown placeholder {%s}", lang, k, form, v))
							}
						}
					}
					trTags := extractSortedTokens(richTagRe, txt)
					if strings.Join(enTags, ",") != strings.Join(trTags, ",") {
						errs = append(errs, fmt.Sprintf("[%s] key %q (%s) rich tag mismatch: want <%s>, got <%s>", lang, k, form, strings.Join(enTags, ">,<"), strings.Join(trTags, ">,<")))
					}
				}
			} else {
				enVars := extractSortedTokens(placeholderRe, enE.Scalar)
				trVars := extractSortedTokens(placeholderRe, trE.Scalar)
				if strings.Join(enVars, ",") != strings.Join(trVars, ",") {
					errs = append(errs, fmt.Sprintf("[%s] key %q placeholder mismatch: want {%s}, got {%s}", lang, k, strings.Join(enVars, "},{"), strings.Join(trVars, "},{")))
				}
				enTags := extractSortedTokens(richTagRe, enE.Scalar)
				trTags := extractSortedTokens(richTagRe, trE.Scalar)
				if strings.Join(enTags, ",") != strings.Join(trTags, ",") {
					errs = append(errs, fmt.Sprintf("[%s] key %q rich tag mismatch: want <%s>, got <%s>", lang, k, strings.Join(enTags, ">,<"), strings.Join(trTags, ">,<")))
				}
			}
		}
		for _, k := range trCat.Order {
			if _, ok := enCat.Entries[k]; !ok {
				errs = append(errs, fmt.Sprintf("[%s] orphan key %q not present in en", lang, k))
			}
		}
	}
	if len(errs) > 0 {
		if len(errs) > 25 {
			extra := len(errs) - 25
			errs = append(errs[:25], fmt.Sprintf("... and %d more i18n validation errors", extra))
		}
		return errors.New(strings.Join(errs, "\n"))
	}
	return nil
}

func unionPluralTokens(re *regexp.Regexp, pl map[string]string) []string {
	seen := make(map[string]bool)
	var out []string
	for _, s := range pl {
		for _, tok := range extractSortedTokens(re, s) {
			if !seen[tok] {
				seen[tok] = true
				out = append(out, tok)
			}
		}
	}
	sort.Strings(out)
	return out
}

func containsStr(list []string, target string) bool {
	for _, s := range list {
		if s == target {
			return true
		}
	}
	return false
}

// CompileRuntimePayload compiles `lang` into its flat JSON runtime bundle, including the
// `en -> lang` phrase table for automatic DOM/template localization when `lang != "en"`.
func CompileRuntimePayload(webI18nDir, lang string) ([]byte, error) {
	cat, err := LoadLocale(webI18nDir, lang)
	if err != nil {
		return nil, err
	}
	msgs := make(map[string]any, len(cat.Entries))
	for _, k := range cat.Order {
		e := cat.Entries[k]
		if e.Plural != nil {
			msgs[k] = e.Plural
		} else {
			msgs[k] = e.Scalar
		}
	}

	var phrases map[string]string
	if lang != "en" {
		enCat, err := LoadLocale(webI18nDir, "en")
		if err != nil {
			return nil, err
		}
		phrases = make(map[string]string, len(enCat.Entries))
		for _, k := range enCat.Order {
			enE := enCat.Entries[k]
			trE, ok := cat.Entries[k]
			if !ok || enE.Plural != nil || trE.Plural != nil {
				continue
			}
			src := strings.TrimSpace(enE.Scalar)
			dst := strings.TrimSpace(trE.Scalar)
			if src == "" || dst == "" || src == dst {
				continue
			}
			// First-registered semantic translation wins if multiple keys share identical English text.
			if _, exists := phrases[src]; !exists {
				phrases[src] = dst
			}
		}
	}

	payload := RuntimePayload{
		Locale:   lang,
		Messages: msgs,
		Phrases:  phrases,
	}
	b, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	return append(b, '\n'), nil
}

// EmitCompiledPayloads compiles all discovered locales in `webI18nDir` to `<outI18nDir>/<lang>.json`.
func EmitCompiledPayloads(webI18nDir, outI18nDir string) ([]string, error) {
	locales, err := DiscoverLocales(webI18nDir)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(outI18nDir, 0o755); err != nil {
		return nil, err
	}
	var written []string
	for _, lang := range locales {
		b, err := CompileRuntimePayload(webI18nDir, lang)
		if err != nil {
			return nil, err
		}
		dst := filepath.Join(outI18nDir, lang+".json")
		if err := os.WriteFile(dst, b, 0o644); err != nil {
			return nil, err
		}
		written = append(written, lang)
	}
	return written, nil
}

// SyncGeneratedEnModule writes `web/src/i18n/generated_en.ts` from `web/i18n/en.yaml`
// whenever its content changes (avoiding unnecessary disk mtime churn if identical).
func SyncGeneratedEnModule(webRootDir string) error {
	i18nDir := filepath.Join(webRootDir, "i18n")
	enCat, err := LoadLocale(i18nDir, "en")
	if err != nil {
		return err
	}

	var buf bytes.Buffer
	buf.WriteString("// Code generated from web/i18n/en.yaml by internal/i18ncatalog; DO NOT EDIT.\n\n")
	buf.WriteString("export type PluralTranslation = {\n")
	buf.WriteString("  zero?: string;\n  one?: string;\n  two?: string;\n  few?: string;\n  many?: string;\n  other: string;\n")
	buf.WriteString("};\n\n")
	buf.WriteString("export const EN_MESSAGES = {\n")
	for _, k := range enCat.Order {
		e := enCat.Entries[k]
		keyJSON, _ := json.Marshal(k)
		if e.Plural != nil {
			valJSON, _ := json.Marshal(e.Plural)
			fmt.Fprintf(&buf, "  %s: %s,\n", keyJSON, valJSON)
		} else {
			valJSON, _ := json.Marshal(e.Scalar)
			fmt.Fprintf(&buf, "  %s: %s,\n", keyJSON, valJSON)
		}
	}
	buf.WriteString("} as const;\n\n")
	buf.WriteString("export type TranslationKey = keyof typeof EN_MESSAGES;\n")

	outPath := filepath.Join(webRootDir, "src", "i18n", "generated_en.ts")
	if err := os.MkdirAll(filepath.Dir(outPath), 0o755); err != nil {
		return err
	}
	next := buf.Bytes()
	if cur, err := os.ReadFile(outPath); err == nil && bytes.Equal(cur, next) {
		return nil
	}
	return os.WriteFile(outPath, next, 0o644)
}

// ServeHTTPHandler serves `/i18n/<lang>.json` compiled on the fly from `webI18nDir`.
func ServeHTTPHandler(webI18nDir string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimPrefix(r.URL.Path, "/i18n/")
		name = strings.TrimPrefix(name, "/")
		if !strings.HasSuffix(name, ".json") || strings.Contains(name, "/") || strings.Contains(name, "..") {
			http.NotFound(w, r)
			return
		}
		lang := strings.TrimSuffix(name, ".json")
		b, err := CompileRuntimePayload(webI18nDir, lang)
		if err != nil {
			http.Error(w, err.Error(), http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write(b)
	})
}

// ValidateDocsParity verifies that `docs-site/i18n/*.yaml` catalogs maintain 100% key parity
// with `docs-site/i18n/en.yaml`, and that when `docs-site/content/en` exists, every required
// language folder (`docs-site/content/<lang>`) contains 100% of the relative `.md` files in `en`.
func ValidateDocsParity(docsDir string, requiredLangs []string) error {
	docsI18nDir := filepath.Join(docsDir, "i18n")
	if st, err := os.Stat(filepath.Join(docsI18nDir, "en.yaml")); err == nil && !st.IsDir() {
		if err := ValidateCatalogs(docsI18nDir); err != nil {
			return fmt.Errorf("docs-site/i18n validation failed:\n%w", err)
		}
	}
	enRoot := filepath.Join(docsDir, "content", "en")
	st, err := os.Stat(enRoot)
	if err != nil || !st.IsDir() {
		// Docs have not been migrated into content/en/ yet.
		return nil
	}
	enFiles, err := collectMarkdownRelPaths(enRoot)
	if err != nil {
		return err
	}
	if len(enFiles) == 0 {
		return fmt.Errorf("no markdown files found under %s", enRoot)
	}
	enSet := make(map[string]bool, len(enFiles))
	for _, f := range enFiles {
		enSet[f] = true
	}

	var errs []string
	for _, lang := range requiredLangs {
		if lang == "en" {
			continue
		}
		langRoot := filepath.Join(docsDir, "content", lang)
		if lst, err := os.Stat(langRoot); err != nil || !lst.IsDir() {
			errs = append(errs, fmt.Sprintf("[docs/%s] missing directory %s", lang, langRoot))
			continue
		}
		langFiles, err := collectMarkdownRelPaths(langRoot)
		if err != nil {
			errs = append(errs, fmt.Sprintf("[docs/%s] %v", lang, err))
			continue
		}
		langSet := make(map[string]bool, len(langFiles))
		for _, f := range langFiles {
			langSet[f] = true
		}
		for _, f := range enFiles {
			if !langSet[f] {
				errs = append(errs, fmt.Sprintf("[docs/%s] missing translated doc page content/%s/%s", lang, lang, f))
			}
		}
		for _, f := range langFiles {
			if !enSet[f] {
				errs = append(errs, fmt.Sprintf("[docs/%s] orphan doc page content/%s/%s not in content/en", lang, lang, f))
			}
		}
	}
	if len(errs) > 0 {
		return errors.New(strings.Join(errs, "\n"))
	}
	return nil
}

func collectMarkdownRelPaths(root string) ([]string, error) {
	var rels []string
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if d.IsDir() {
			return nil
		}
		if strings.HasSuffix(d.Name(), ".md") {
			rel, err := filepath.Rel(root, p)
			if err != nil {
				return err
			}
			rels = append(rels, filepath.ToSlash(rel))
		}
		return nil
	})
	sort.Strings(rels)
	return rels, err
}
