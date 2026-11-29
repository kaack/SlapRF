package main

import (
	"strings"
	"testing"
	"unicode/utf8"
)

func TestFormatReleaseAnnouncementConvertsTablesAndAlerts(t *testing.T) {
	sample := `### ✨ What's New

| Feature | What Changed |
| :--- | :--- |
| **Video Tutorials** | Watch 12 narrated 1080p60 walkthroughs in **Tutorials**. |
| **Unified Run Tab** | Run Race Control and review from one tab. |

---

### 🛠️ Improvements

- **Heat Labels** · Clear short codes across **Races**.

---

> [!TIP]
> **No reflash needed** · Existing timers are 100% compatible with ` + "`v0.0.22`" + `.

**Full Changelog**: https://github.com/kaack/SlapRF/compare/v0.0.21...v0.0.22
`
	got := formatReleaseAnnouncement("v0.0.22", sample, "kaack/SlapRF")
	if !strings.HasPrefix(got, "## 🚀 SlapRF v0.0.22 Released") {
		t.Fatalf("unexpected header: %s", got)
	}
	if strings.Contains(got, "| :---") || strings.Contains(got, "| Feature |") {
		t.Fatalf("expected Markdown table pipes stripped, got:\n%s", got)
	}
	if strings.Contains(got, "[!TIP]") || strings.Contains(got, "---") {
		t.Fatalf("expected GitHub alert marker and horizontal rules stripped, got:\n%s", got)
	}
	if !strings.Contains(got, "- **Video Tutorials** · Watch 12 narrated 1080p60 walkthroughs in **Tutorials**.") {
		t.Fatalf("expected table row converted to bullet, got:\n%s", got)
	}
	if !strings.Contains(got, "> **No reflash needed**") {
		t.Fatalf("expected blockquote callout preserved, got:\n%s", got)
	}
	if utf8.RuneCountInString(got) > discordMaxMessageRunes {
		t.Fatalf("expected <= %d runes, got %d", discordMaxMessageRunes, utf8.RuneCountInString(got))
	}
}

func TestFormatReleaseAnnouncementTruncatesOver2000Runes(t *testing.T) {
	longNotes := "### 🛠️ Improvements\n\n" + strings.Repeat("- **Item** · Very detailed improvement line for testing truncation.\n", 60)
	got := formatReleaseAnnouncement("v0.9.9", longNotes, "kaack/SlapRF")
	if utf8.RuneCountInString(got) > discordMaxMessageRunes {
		t.Fatalf("expected <= %d runes, got %d", discordMaxMessageRunes, utf8.RuneCountInString(got))
	}
	if !strings.Contains(got, "Full release notes: <https://github.com/kaack/SlapRF/releases/tag/v0.9.9>") {
		t.Fatalf("expected full release notes footer on truncation, got:\n%s", got)
	}
}
