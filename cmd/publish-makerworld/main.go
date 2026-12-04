// Command publish-makerworld validates and uploads/updates SlapRF 3D-printed case models on
// MakerWorld (@oneeyefpv) over Chrome DevTools Protocol (CDP) using a persistent desktop Chrome
// profile (~/.config/slaprf/chrome-makerworld-profile on 127.0.0.1:9224).
//
// Works from any terminal or coding agent on Linux, macOS, or Windows without built-in browser tools:
//
//  1. Launch persistent desktop Chrome & sign in once:
//     go run ./cmd/publish-makerworld -launch-chrome
//
//  2. Validate case spec, assets, and rich HTML description offline (zero em-dashes / AI slop):
//     go run ./cmd/publish-makerworld -case waveshare_esp32_c5_pico -dry-run
//
//  3. Create or update a MakerWorld draft (or publish when >= 3 real print photos are attached):
//     go run ./cmd/publish-makerworld -case waveshare_esp32_c5_pico
package main

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"html"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"unicode/utf8"
)

const (
	defaultCDPPort  = 9224
	maxTitleRunes   = 50
	minRealPhotos   = 3
	defaultCasesDir = "./cases"
)

// MakerWorldSpec is the declarative per-case manifest stored at `cases/<board_id>/makerworld.json`.
type MakerWorldSpec struct {
	Title               string   `json:"title"`
	Category            string   `json:"category"`
	Tags                []string `json:"tags"`
	DescriptionHTMLFile string   `json:"descriptionHtmlFile"`
	RawModelFiles       []string `json:"rawModelFiles"`
	OpenSource          bool     `json:"openSource"`
	Cover4x3            string   `json:"cover4x3"`
	Cover3x4            string   `json:"cover3x4,omitempty"`
	ModelPictures       []string `json:"modelPictures"`
	RealLifePhotos      []string `json:"realLifePhotos"`
	DraftID             string   `json:"draftId,omitempty"`
	ModelURL            string   `json:"modelUrl,omitempty"`
}

var (
	bannedSlopWords = regexp.MustCompile(`(?i)\b(seamless|seamlessly|effortless|effortlessly|robust|cutting-edge|next-generation|leverage|utilize|delve|dive into|unlock|supercharge|empower|streamline|elevate|game-changer|ecosystem|comprehensive|battle-tested|under the hood|first-class)\b`)
	htmlTagStripper = regexp.MustCompile(`<[^>]+>`)
	rawMarkdownBold = regexp.MustCompile(`\*\*[^*]+\*\*`)
	rawMarkdownHead = regexp.MustCompile(`(?m)^\s*#{1,6}\s+\S`)
	rawMarkdownList = regexp.MustCompile(`(?m)^\s*-\s+\S`)
)

func defaultConfigDir() string {
	if runtime.GOOS == "windows" {
		if appData := os.Getenv("APPDATA"); appData != "" {
			return filepath.Join(appData, "SlapRF")
		}
	}
	if home, err := os.UserHomeDir(); err == nil && home != "" {
		return filepath.Join(home, ".config", "slaprf")
	}
	return ".slaprf"
}

// LoadAndValidateSpec loads `cases/<id>/makerworld.json` and its rich HTML description, enforcing
// MakerWorld's 50-char title cap, asset existence, and SlapRF's STE / anti-AI-slop rules.
func LoadAndValidateSpec(caseDir string) (MakerWorldSpec, string, error) {
	specPath := filepath.Join(caseDir, "makerworld.json")
	raw, err := os.ReadFile(specPath)
	if err != nil {
		return MakerWorldSpec{}, "", fmt.Errorf("read %s: %w", specPath, err)
	}
	var spec MakerWorldSpec
	if err := json.Unmarshal(raw, &spec); err != nil {
		return MakerWorldSpec{}, "", fmt.Errorf("parse %s: %w", specPath, err)
	}

	title := strings.TrimSpace(spec.Title)
	if title == "" {
		return spec, "", fmt.Errorf("%s: title is required", specPath)
	}
	if n := utf8.RuneCountInString(title); n > maxTitleRunes {
		return spec, "", fmt.Errorf("%s: title %q is %d chars (MakerWorld max is %d)", specPath, title, n, maxTitleRunes)
	}
	if strings.ContainsRune(title, '\u2014') || strings.ContainsRune(title, '\u2013') {
		return spec, "", fmt.Errorf("%s: title contains banned em/en-dash", specPath)
	}

	if strings.TrimSpace(spec.DescriptionHTMLFile) == "" {
		return spec, "", fmt.Errorf("%s: descriptionHtmlFile is required", specPath)
	}
	descPath := filepath.Join(caseDir, spec.DescriptionHTMLFile)
	descBytes, err := os.ReadFile(descPath)
	if err != nil {
		return spec, "", fmt.Errorf("read description %s: %w", descPath, err)
	}
	descHTML := strings.TrimSpace(string(descBytes))
	if err := ValidateRichDescriptionHTML(descHTML); err != nil {
		return spec, "", fmt.Errorf("%s: %w", descPath, err)
	}

	if len(spec.RawModelFiles) == 0 {
		return spec, "", fmt.Errorf("%s: rawModelFiles must list at least one .3mf/.stl/.scad file", specPath)
	}
	checkRelFile := func(rel, field string) error {
		p := filepath.Join(caseDir, rel)
		st, statErr := os.Stat(p)
		if statErr != nil {
			return fmt.Errorf("%s: %s file %q missing (%v)", specPath, field, p, statErr)
		}
		if st.IsDir() || st.Size() == 0 {
			return fmt.Errorf("%s: %s file %q is empty or a directory", specPath, field, p)
		}
		return nil
	}
	for _, f := range spec.RawModelFiles {
		if err := checkRelFile(f, "rawModelFiles"); err != nil {
			return spec, "", err
		}
	}
	checkImageFile := func(rel, field string) error {
		if err := checkRelFile(rel, field); err != nil {
			return err
		}
		return ValidateImageMetadataClean(filepath.Join(caseDir, rel))
	}
	if strings.TrimSpace(spec.Cover4x3) == "" {
		return spec, "", fmt.Errorf("%s: cover4x3 is required", specPath)
	}
	if err := checkImageFile(spec.Cover4x3, "cover4x3"); err != nil {
		return spec, "", err
	}
	if strings.TrimSpace(spec.Cover3x4) != "" {
		if err := checkImageFile(spec.Cover3x4, "cover3x4"); err != nil {
			return spec, "", err
		}
	}
	for _, f := range spec.ModelPictures {
		if err := checkImageFile(f, "modelPictures"); err != nil {
			return spec, "", err
		}
	}
	cleanCover4x3 := filepath.ToSlash(filepath.Clean(spec.Cover4x3))
	seenReal := make(map[string]bool, len(spec.RealLifePhotos))
	for _, f := range spec.RealLifePhotos {
		if err := checkImageFile(f, "realLifePhotos"); err != nil {
			return spec, "", err
		}
		norm := filepath.ToSlash(filepath.Clean(f))
		if norm == cleanCover4x3 {
			return spec, "", fmt.Errorf("%s: realLifePhotos repeats cover4x3 (%q); MakerWorld prepends cover4x3 as Thumbnail #1 without deduplicating realLifePhotos, so use 3 distinct realLifePhotos (e.g. closed, usb, cradle close-up)", specPath, f)
		}
		if seenReal[norm] {
			return spec, "", fmt.Errorf("%s: duplicate entry %q in realLifePhotos", specPath, f)
		}
		seenReal[norm] = true
	}
	return spec, descHTML, nil
}

// ValidateImageMetadataClean verifies at the binary container level that a JPEG or PNG image has
// been scrubbed of EXIF, GPS, XMP, IPTC, ICC/MPF, C2PA, comments, and trailing MotionPhoto/GainMap
// streams before entering git or MakerWorld.
func ValidateImageMetadataClean(imgPath string) error {
	data, err := os.ReadFile(imgPath)
	if err != nil {
		return err
	}
	if bytes.HasPrefix(data, []byte{0xFF, 0xD8}) {
		i := 2
		for i < len(data)-1 {
			if data[i] != 0xFF {
				break
			}
			for i < len(data) && data[i] == 0xFF {
				i++
			}
			if i >= len(data) {
				break
			}
			m := data[i]
			i++
			if m == 0xD8 || m == 0xD9 || (m >= 0xD0 && m <= 0xD7) || m == 0x01 {
				continue
			}
			if m == 0xDA {
				eoi := bytes.Index(data[i:], []byte{0xFF, 0xD9})
				if eoi < 0 {
					return fmt.Errorf("%s: truncated JPEG scan (missing FFD9 EOI)", imgPath)
				}
				trailing := len(data) - (i + eoi + 2)
				if trailing > 0 {
					return fmt.Errorf("%s: JPEG contains %d trailing metadata/MotionPhoto/GainMap bytes after FFD9; scrub via PIL re-encode before staging", imgPath, trailing)
				}
				break
			}
			if i+2 > len(data) {
				return fmt.Errorf("%s: malformed JPEG segment header", imgPath)
			}
			segLen := int(binary.BigEndian.Uint16(data[i : i+2]))
			if segLen < 2 || i+segLen > len(data) {
				return fmt.Errorf("%s: invalid JPEG segment length %d", imgPath, segLen)
			}
			if (m >= 0xE1 && m <= 0xEF) || m == 0xFE {
				return fmt.Errorf("%s: JPEG contains un-scrubbed metadata marker 0xFF%02X (%d bytes, e.g. EXIF/GPS/XMP/ICC); scrub via PIL re-encode before staging", imgPath, m, segLen)
			}
			i += segLen
		}
		return nil
	}
	if bytes.HasPrefix(data, []byte("\x89PNG\r\n\x1a\n")) {
		i := 8
		for i+8 <= len(data) {
			chunkLen := int(binary.BigEndian.Uint32(data[i : i+4]))
			chunkType := string(data[i+4 : i+8])
			if i+12+chunkLen > len(data) {
				return fmt.Errorf("%s: malformed PNG chunk %q", imgPath, chunkType)
			}
			switch chunkType {
			case "eXIf", "tEXt", "zTXt", "iTXt", "tIME":
				return fmt.Errorf("%s: PNG contains un-scrubbed metadata chunk %q (%d bytes); strip metadata before staging", imgPath, chunkType, chunkLen)
			}
			i += 12 + chunkLen
		}
	}
	return nil
}

// ValidateRichDescriptionHTML verifies that a MakerWorld description uses genuine rich HTML tags
// (`<p>`, `<h3>`/`<h2>`, `<ul>`/`<ol>`) and contains zero em-dashes, unparsed Markdown, or AI slop.
func ValidateRichDescriptionHTML(descHTML string) error {
	if descHTML == "" {
		return errors.New("description HTML is empty")
	}
	if !strings.Contains(descHTML, "<p>") || (!strings.Contains(descHTML, "<ul>") && !strings.Contains(descHTML, "<ol>")) {
		return errors.New("description HTML must use rich HTML tags (<p> and <ul>/<ol>) rather than plain text")
	}
	if !strings.Contains(descHTML, "<h2>") && !strings.Contains(descHTML, "<h3>") {
		return errors.New("description HTML must include section headings (<h2> or <h3>)")
	}
	if strings.ContainsRune(descHTML, '\u2014') || strings.Contains(descHTML, "&mdash;") || strings.Contains(descHTML, "&#8212;") {
		return errors.New("description HTML contains a banned em-dash (rewrite with colon, comma, or parentheses)")
	}
	if strings.ContainsRune(descHTML, '\u2013') || strings.Contains(descHTML, "&ndash;") || strings.Contains(descHTML, "&#8211;") {
		return errors.New("description HTML contains an en-dash (use ASCII '-' or 'to')")
	}
	plain := html.UnescapeString(htmlTagStripper.ReplaceAllString(descHTML, " "))
	if rawMarkdownBold.MatchString(plain) || strings.Contains(plain, "`") || rawMarkdownHead.MatchString(plain) || rawMarkdownList.MatchString(plain) {
		return errors.New("description HTML contains raw unparsed Markdown syntax (**, `, #, or '- '); use HTML tags instead")
	}
	if m := bannedSlopWords.FindString(plain); m != "" {
		return fmt.Errorf("description HTML contains banned AI-slop word %q", m)
	}
	return nil
}

// PlainTextFromHTML produces a clean plain-text fallback for `ClipboardData` (`text/plain`).
func PlainTextFromHTML(descHTML string) string {
	s := descHTML
	for _, br := range []string{"</p>", "</h2>", "</h3>", "</li>", "</tr>"} {
		s = strings.ReplaceAll(s, br, "\n")
	}
	s = strings.ReplaceAll(s, "</td>", "\t")
	s = strings.ReplaceAll(s, "</th>", "\t")
	s = html.UnescapeString(htmlTagStripper.ReplaceAllString(s, ""))
	var lines []string
	for _, ln := range strings.Split(s, "\n") {
		clean := strings.TrimSpace(ln)
		if clean != "" {
			lines = append(lines, clean)
		}
	}
	return strings.Join(lines, "\n")
}

func saveSpec(caseDir string, spec MakerWorldSpec) error {
	specPath := filepath.Join(caseDir, "makerworld.json")
	out, err := json.MarshalIndent(spec, "", "  ")
	if err != nil {
		return err
	}
	out = append(out, '\n')
	return os.WriteFile(specPath, out, 0o644)
}

func main() {
	casesDir := flag.String("cases-dir", defaultCasesDir, "Root cases directory")
	caseID := flag.String("case", "", "Case directory name under -cases-dir (e.g. waveshare_esp32_c5_pico)")
	launchChrome := flag.Bool("launch-chrome", false, "Launch visible desktop Chrome with persistent MakerWorld profile and CDP")
	cdpPort := flag.Int("port", defaultCDPPort, "Chrome remote debugging port used with -launch-chrome")
	profileDir := flag.String("profile", "", "Chrome user-data-dir (default: ~/.config/slaprf/chrome-makerworld-profile)")
	cdpURL := flag.String("cdp", fmt.Sprintf("http://127.0.0.1:%d", defaultCDPPort), "CDP HTTP endpoint of running Chrome instance")
	draftOverride := flag.String("draft", "", "Override MakerWorld draft ID to update an existing draft")
	updateOnlyDesc := flag.Bool("description-only", false, "Only update Description + Title on an existing open/specified MakerWorld draft (skip re-uploading files)")
	copyClipboard := flag.Bool("copy-clipboard", false, "Copy validated rich HTML (text/html + text/plain) to the system clipboard via Chrome CDP")
	inspectDOM := flag.Bool("inspect", false, "Inspect the currently open MakerWorld tab over Chrome CDP")
	replaceFiles := flag.Bool("replace-files", false, "Replace Raw Model Files (.3mf/.scad) on an existing draft or published model without touching covers or photos")
	changelogNote := flag.String("changelog", "Updated 3MF plates and OpenSCAD model geometry.", "Update note submitted if MakerWorld prompts 'Model Data Changed?' when replacing files on a published model")
	replaceCovers := flag.Bool("replace-covers", false, "Re-upload only 4:3 and 3:4 covers on an existing draft/model without re-uploading gallery or real-life photos")
	replaceRealPhotos := flag.Bool("replace-real-photos", false, "Replace all Real life photos on an existing draft/model with the exact realLifePhotos list in makerworld.json")
	replaceModelPics := flag.Bool("replace-model-pictures", false, "Replace all Model Pictures (CAD renders) on an existing draft/model with the exact modelPictures list in makerworld.json")
	replaceMedia := flag.Bool("replace-media", false, "Re-upload covers on an existing draft and top up any missing realLifePhotos up to spec count")
	uploadProfile := flag.String("upload-profile", "", "Path to a Bambu Studio .3mf Print Profile file to upload onto the published model (https://makerworld.com/en/my/profiles/publish?designId=<id>)")
	profileTitle := flag.String("profile-title", "0.20mm PLA, 15% infill, No Supports (All Variants)", "Print Profile Name (<= 60 chars) used with -upload-profile")
	profileDesc := flag.String("profile-desc", "<p>Standard 0.4 mm nozzle, 0.20 mm layer height, 15% infill, no supports. Works with PLA or PETG. Select the plate that matches your board and antenna variant.</p>", "Rich HTML Print Profile Description used with -upload-profile")
	screenshotPath := flag.String("screenshot", "", "Optional PNG file path to capture a CDP screenshot after saving")
	publishNow := flag.Bool("publish", false, "Click Publish after saving (requires >= 3 realLifePhotos)")
	dryRun := flag.Bool("dry-run", false, "Validate makerworld.json, assets, and rich HTML offline without connecting to Chrome")
	flag.Parse()

	if *launchChrome {
		startURL := "https://makerworld.com/en/my/models/drafts"
		if err := LaunchVisibleChromeWithCDP(*cdpPort, *profileDir, startURL); err != nil {
			fmt.Fprintf(os.Stderr, "publish-makerworld: %v\n", err)
			os.Exit(1)
		}
		if strings.TrimSpace(*caseID) == "" && !*inspectDOM {
			return
		}
	}

	if *inspectDOM {
		if err := InspectMakerWorldOverCDP(*cdpURL); err != nil {
			fmt.Fprintf(os.Stderr, "publish-makerworld: %v\n", err)
			os.Exit(1)
		}
		return
	}

	if strings.TrimSpace(*caseID) == "" {
		fmt.Fprintln(os.Stderr, "publish-makerworld: pass -case <board_id> (for example -case waveshare_esp32_c5_pico) or -launch-chrome")
		os.Exit(2)
	}

	caseDir := filepath.Join(*casesDir, strings.TrimSpace(*caseID))
	spec, descHTML, err := LoadAndValidateSpec(caseDir)
	if err != nil {
		fmt.Fprintf(os.Stderr, "publish-makerworld: validation failed: %v\n", err)
		os.Exit(1)
	}
	if strings.TrimSpace(*draftOverride) != "" {
		spec.DraftID = strings.TrimSpace(*draftOverride)
	}

	if *dryRun {
		fmt.Printf("[publish-makerworld] OK %s\n", caseDir)
		fmt.Printf("  Title (%d/%d): %s\n", utf8.RuneCountInString(spec.Title), maxTitleRunes, spec.Title)
		fmt.Printf("  Category:      %s\n", spec.Category)
		fmt.Printf("  Tags (%d):     %s\n", len(spec.Tags), strings.Join(spec.Tags, ", "))
		fmt.Printf("  Raw files:     %s\n", strings.Join(spec.RawModelFiles, ", "))
		fmt.Printf("  Cover 4:3:     %s\n", spec.Cover4x3)
		fmt.Printf("  Pictures:      %d render(s), %d real photo(s)\n", len(spec.ModelPictures), len(spec.RealLifePhotos))
		fmt.Printf("  HTML length:   %d bytes (STE & rich-HTML validated)\n", len(descHTML))
		if spec.DraftID != "" {
			fmt.Printf("  Draft ID:      %s (https://makerworld.com/en/my/models/drafts/%s/edit)\n", spec.DraftID, spec.DraftID)
		}
		return
	}

	if *copyClipboard {
		if err := CopyRichHTMLToClipboardOverCDP(*cdpURL, descHTML); err != nil {
			fmt.Fprintf(os.Stderr, "publish-makerworld: %v\n", err)
			os.Exit(1)
		}
		return
	}

	if *publishNow && len(spec.RealLifePhotos) < minRealPhotos {
		fmt.Fprintf(os.Stderr, "publish-makerworld: -publish requires at least %d entries in realLifePhotos (MakerWorld enforces >= 3 real print photos); omit -publish to save as draft\n", minRealPhotos)
		os.Exit(1)
	}

	if strings.TrimSpace(*uploadProfile) != "" {
		if err := UploadPrintProfileOverCDP(spec, PrintProfileOptions{
			CDPEndpoint:     *cdpURL,
			CaseDir:         caseDir,
			Profile3MFPath:  strings.TrimSpace(*uploadProfile),
			ProfileTitle:    strings.TrimSpace(*profileTitle),
			ProfileDescHTML: strings.TrimSpace(*profileDesc),
			Publish:         *publishNow,
		}); err != nil {
			fmt.Fprintf(os.Stderr, "publish-makerworld: %v\n", err)
			os.Exit(1)
		}
		return
	}

	opts := PublishOptions{
		CDPEndpoint:          *cdpURL,
		CaseDir:              caseDir,
		DescriptionHTML:      descHTML,
		DescriptionOnly:      *updateOnlyDesc,
		ReplaceRawFiles:      *replaceFiles,
		ChangelogNote:        *changelogNote,
		ReplaceCovers:        *replaceCovers,
		ReplaceRealPhotos:    *replaceRealPhotos,
		ReplaceModelPictures: *replaceModelPics,
		ReplaceMedia:         *replaceMedia,
		Publish:              *publishNow,
		ScreenshotPath:       *screenshotPath,
	}
	updatedSpec, err := ExecuteMakerWorldOverCDP(spec, opts)
	if err != nil {
		fmt.Fprintf(os.Stderr, "publish-makerworld: %v\n", err)
		os.Exit(1)
	}
	if err := saveSpec(caseDir, updatedSpec); err != nil {
		fmt.Fprintf(os.Stderr, "publish-makerworld: warning: failed to update makerworld.json: %v\n", err)
	}
}
