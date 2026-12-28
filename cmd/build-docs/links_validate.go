package main

import (
	"errors"
	"fmt"
	"html"
	"io/fs"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
)

var (
	htmlIDAttrRe     = regexp.MustCompile(`\bid\s*=\s*"([^"]+)"`)
	htmlAnchorTagRe  = regexp.MustCompile(`(?is)<a\b[^>]*\bhref\s*=\s*"([^"]*)"[^>]*>`)
	htmlArticleBlkRe = regexp.MustCompile(`(?is)<article\b[^>]*>(.*?)</article>`)
)

type parsedDocsHTMLPage struct {
	relFile     string
	baseURLPath string
	lang        string
	ids         map[string]bool
	allHrefs    []string
	bodyHrefs   []string
}

var rootStaticPrefixes = []string{
	"/docs/images/",
	"/docs/models/",
	"/docs/specs/",
	"/docs/skills/",
	"/docs/firmware/",
	"/docs/js/",
	"/docs/css/",
	"/docs/i18n/",
}

func isRootStaticDocsURL(u string) bool {
	for _, p := range rootStaticPrefixes {
		if strings.HasPrefix(u, p) {
			return true
		}
	}
	return false
}

// ValidateBuiltDocsLinks scans every generated `.html` file inside `docsOutDir` (mounted at `/docs/`),
// verifying that:
//  1. Every internal `<a href="...">` resolves to an existing HTML page or static asset file (catching
//     accidentally translated page slugs, missing pages, or `/docs/docs/...` double prefixes).
//  2. Every `#fragment` on an internal `<a href="...">` matches a real `id="..."` on the target HTML
//     page (catching stale English `#anchor` fragments or misspelled localized heading slugs).
//  3. Inside `<article>` on non-default language pages (`/docs/<lang>/...`), no internal page link
//     accidentally escapes back to unlocalized default-language `/docs/<page>/`.
func ValidateBuiltDocsLinks(docsOutDir string, nonDefaultLangs []string) (int, error) {
	langSet := make(map[string]bool, len(nonDefaultLangs))
	for _, lg := range nonDefaultLangs {
		lg = strings.TrimSpace(lg)
		if lg != "" && lg != "en" {
			langSet[lg] = true
		}
	}

	var htmlFiles []string
	err := filepath.WalkDir(docsOutDir, func(p string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if !d.IsDir() && strings.HasSuffix(d.Name(), ".html") {
			htmlFiles = append(htmlFiles, p)
		}
		return nil
	})
	if err != nil {
		return 0, err
	}
	sort.Strings(htmlFiles)

	pagesByURL := make(map[string]*parsedDocsHTMLPage, len(htmlFiles)*3)
	var allPages []*parsedDocsHTMLPage

	for _, fp := range htmlFiles {
		rawBytes, rErr := os.ReadFile(fp)
		if rErr != nil {
			return 0, rErr
		}
		rawStr := string(rawBytes)
		// Hugo alias redirect stubs (`<meta http-equiv="refresh" ...>`) have no `<article>` or links to audit.
		relSlash := filepath.ToSlash(mustRel(docsOutDir, fp))
		fullURL := "/docs/" + relSlash
		baseURL := fullURL
		if strings.HasSuffix(fullURL, "/index.html") {
			baseURL = strings.TrimSuffix(fullURL, "index.html")
		} else if fullURL == "/docs/index.html" {
			baseURL = "/docs/"
		}

		pageLang := "en"
		for lg := range langSet {
			if strings.HasPrefix(baseURL, "/docs/"+lg+"/") || baseURL == "/docs/"+lg {
				pageLang = lg
				break
			}
		}

		ids := make(map[string]bool)
		for _, m := range htmlIDAttrRe.FindAllStringSubmatch(rawStr, -1) {
			val := html.UnescapeString(m[1])
			ids[val] = true
			if dec, dErr := url.PathUnescape(val); dErr == nil {
				ids[dec] = true
			}
		}

		var allHrefs []string
		for _, m := range htmlAnchorTagRe.FindAllStringSubmatch(rawStr, -1) {
			h := strings.TrimSpace(html.UnescapeString(m[1]))
			if h != "" {
				allHrefs = append(allHrefs, h)
			}
		}

		var bodyHrefs []string
		for _, blk := range htmlArticleBlkRe.FindAllStringSubmatch(rawStr, -1) {
			for _, m := range htmlAnchorTagRe.FindAllStringSubmatch(blk[1], -1) {
				h := strings.TrimSpace(html.UnescapeString(m[1]))
				if h != "" {
					bodyHrefs = append(bodyHrefs, h)
				}
			}
		}

		pg := &parsedDocsHTMLPage{
			relFile:     relSlash,
			baseURLPath: baseURL,
			lang:        pageLang,
			ids:         ids,
			allHrefs:    allHrefs,
			bodyHrefs:   bodyHrefs,
		}
		allPages = append(allPages, pg)
		pagesByURL[fullURL] = pg
		if strings.HasSuffix(fullURL, "/index.html") {
			withSlash := strings.TrimSuffix(fullURL, "index.html")
			withoutSlash := strings.TrimSuffix(withSlash, "/")
			pagesByURL[withSlash] = pg
			if withoutSlash != "" {
				pagesByURL[withoutSlash] = pg
			}
		}
	}

	staticExists := func(docsURLPath string) bool {
		if !strings.HasPrefix(docsURLPath, "/docs/") {
			return false
		}
		rel := strings.TrimPrefix(docsURLPath, "/docs/")
		fsPath := filepath.Join(docsOutDir, filepath.FromSlash(rel))
		if st, sErr := os.Stat(fsPath); sErr == nil && !st.IsDir() {
			return true
		}
		if st, sErr := os.Stat(filepath.Join(fsPath, "index.html")); sErr == nil && !st.IsDir() {
			return true
		}
		if st, sErr := os.Stat(fsPath + ".html"); sErr == nil && !st.IsDir() {
			return true
		}
		return false
	}

	resolveInternal := func(baseURLPath, rawHref string) (resolvedPath, rawFrag, decodedFrag string, isDocsInternal bool) {
		if strings.HasPrefix(rawHref, "http://") ||
			strings.HasPrefix(rawHref, "https://") ||
			strings.HasPrefix(rawHref, "mailto:") ||
			strings.HasPrefix(rawHref, "tel:") ||
			strings.HasPrefix(rawHref, "javascript:") ||
			strings.HasPrefix(rawHref, "data:") {
			return "", "", "", false
		}
		u, uErr := url.Parse(rawHref)
		if uErr != nil {
			return "", "", "", false
		}
		rawFrag = u.Fragment
		decodedFrag = rawFrag
		if dec, dErr := url.PathUnescape(rawFrag); dErr == nil {
			decodedFrag = dec
		}
		if u.Path == "" {
			resolvedPath = baseURLPath
		} else if strings.HasPrefix(u.Path, "/") {
			resolvedPath = u.Path
		} else {
			baseDir := baseURLPath
			if !strings.HasSuffix(baseDir, "/") {
				baseDir = path.Dir(baseDir) + "/"
			}
			joined := path.Clean(path.Join(baseDir, u.Path))
			if strings.HasSuffix(u.Path, "/") && !strings.HasSuffix(joined, "/") {
				joined += "/"
			}
			resolvedPath = joined
		}
		if resolvedPath == "/docs" || strings.HasPrefix(resolvedPath, "/docs/") {
			return resolvedPath, rawFrag, decodedFrag, true
		}
		return resolvedPath, rawFrag, decodedFrag, false
	}

	checkedLinks := 0
	var errs []string

	for _, pg := range allPages {
		for _, href := range pg.allHrefs {
			resPath, rawFrag, decFrag, ok := resolveInternal(pg.baseURLPath, href)
			if !ok {
				continue
			}
			checkedLinks++
			if strings.Contains(resPath, "/docs/docs/") {
				errs = append(errs, fmt.Sprintf("[%s] double /docs/docs/ prefix in href %q -> %s", pg.relFile, href, resPath))
				continue
			}
			target := pagesByURL[resPath]
			if target == nil && !strings.HasSuffix(resPath, "/") {
				target = pagesByURL[resPath+"/"]
			}
			if target == nil {
				if !staticExists(resPath) {
					errs = append(errs, fmt.Sprintf("[%s] broken internal link %q (resolved to missing %s)", pg.relFile, href, resPath))
				}
				continue
			}
			if rawFrag != "" {
				if !target.ids[rawFrag] && !target.ids[decFrag] {
					errs = append(errs, fmt.Sprintf("[%s] broken #anchor in %q -> %s#%s (id not found on %s)", pg.relFile, href, resPath, decFrag, target.relFile))
				}
			}
		}

		if pg.lang != "en" {
			wantPrefix := "/docs/" + pg.lang + "/"
			for _, href := range pg.bodyHrefs {
				resPath, _, _, ok := resolveInternal(pg.baseURLPath, href)
				if !ok || isRootStaticDocsURL(resPath) {
					continue
				}
				if resPath == "/docs/"+pg.lang || strings.HasPrefix(resPath, wantPrefix) {
					continue
				}
				// Allow explicit cross-language links only if none are unintended; inside <article>, all doc links must stay in pg.lang.
				errs = append(errs, fmt.Sprintf("[%s] localized article link %q escaped /docs/%s/ to %s", pg.relFile, href, pg.lang, resPath))
			}
		}
	}

	if len(errs) > 0 {
		sort.Strings(errs)
		// Deduplicate identical messages on the same page
		var dedup []string
		for i, e := range errs {
			if i == 0 || e != errs[i-1] {
				dedup = append(dedup, e)
			}
		}
		if len(dedup) > 30 {
			extra := len(dedup) - 30
			dedup = append(dedup[:30], fmt.Sprintf("... and %d more broken docs links/anchors", extra))
		}
		return checkedLinks, errors.New(strings.Join(dedup, "\n"))
	}
	return checkedLinks, nil
}

func mustRel(base, target string) string {
	r, err := filepath.Rel(base, target)
	if err != nil {
		return target
	}
	return r
}
