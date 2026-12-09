package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"
)

// PublishOptions configures a MakerWorld CDP session.
type PublishOptions struct {
	CDPEndpoint          string
	CaseDir              string
	DescriptionHTML      string
	DescriptionOnly      bool
	ReplaceRawFiles      bool
	ChangelogNote        string
	ReplaceCovers        bool
	ReplaceRealPhotos    bool
	ReplaceModelPictures bool
	ReplaceMedia         bool
	Publish              bool
	ScreenshotPath       string
}

// SelectMissingRealPhotos returns the exact subset of `spec.RealLifePhotos` that still needs to be
// uploaded so `Real life photos` lands at `len(unique(spec.RealLifePhotos))` without duplicating
// entries already uploaded or auto-copied by MakerWorld when `Web/App cover 4:3` is submitted.
func SelectMissingRealPhotos(spec MakerWorldSpec, postCoverRealCount int) []string {
	seen := make(map[string]bool, len(spec.RealLifePhotos))
	var unique []string
	for _, rel := range spec.RealLifePhotos {
		norm := filepath.Clean(strings.TrimSpace(rel))
		if norm == "" || norm == "." || seen[norm] {
			continue
		}
		seen[norm] = true
		unique = append(unique, rel)
	}
	if postCoverRealCount >= len(unique) {
		return nil
	}
	if postCoverRealCount <= 0 {
		return unique
	}
	// MakerWorld automatically inserts the submitted 4:3 cover as photo #1 in `Real life photos`.
	// Place the cover view (`*-open.jpg`) first in `realLifePhotos` so `unique[postCoverRealCount:]`
	// uploads only the remaining distinct angles (`*-closed.jpg`, `*-usb.jpg`).
	c43 := filepath.Clean(strings.TrimSpace(spec.Cover4x3))
	c34 := filepath.Clean(strings.TrimSpace(spec.Cover3x4))
	var nonCover []string
	for _, rel := range unique {
		norm := filepath.Clean(strings.TrimSpace(rel))
		if norm == c43 || (c34 != "." && norm == c34) {
			continue
		}
		nonCover = append(nonCover, rel)
	}
	needed := len(unique) - postCoverRealCount
	if len(nonCover) >= needed {
		return nonCover[len(nonCover)-needed:]
	}
	return unique[postCoverRealCount:]
}

// LaunchVisibleChromeWithCDP spawns a regular desktop Chrome window with remote debugging on `port`
// and a persistent profile directory (`~/.config/slaprf/chrome-makerworld-profile`) without
// `--enable-automation`, so Bambu Lab / MakerWorld login and Cloudflare checks behave normally.
func LaunchVisibleChromeWithCDP(port int, profileDir, startURL string) error {
	if strings.TrimSpace(profileDir) == "" {
		profileDir = filepath.Join(defaultConfigDir(), "chrome-makerworld-profile")
	}
	if err := os.MkdirAll(profileDir, 0o700); err != nil {
		return err
	}
	chromeBin := findDesktopChromeBinary()
	if chromeBin == "" {
		return fmt.Errorf("could not locate google-chrome or chromium binary on PATH")
	}
	if strings.TrimSpace(startURL) == "" {
		startURL = "https://makerworld.com/en/my/models/drafts"
	}

	checkURL := fmt.Sprintf("http://127.0.0.1:%d/json/version", port)
	if resp, err := http.Get(checkURL); err == nil {
		resp.Body.Close()
		if resp.StatusCode == http.StatusOK {
			fmt.Printf("[publish-makerworld] Chrome CDP already active at http://127.0.0.1:%d\n", port)
			return nil
		}
	}

	args := []string{
		"--user-data-dir=" + profileDir,
		"--remote-debugging-address=127.0.0.1",
		fmt.Sprintf("--remote-debugging-port=%d", port),
		"--no-first-run",
		"--no-default-browser-check",
		"--new-window",
		startURL,
	}
	cmd := exec.Command(chromeBin, args...)
	detachChromeProcess(cmd)
	if devNull, err := os.OpenFile(os.DevNull, os.O_RDWR, 0); err == nil {
		cmd.Stdin = devNull
		cmd.Stdout = devNull
		cmd.Stderr = devNull
		defer devNull.Close()
	}
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("start %s: %w", chromeBin, err)
	}

	deadline := time.Now().Add(12 * time.Second)
	for time.Now().Before(deadline) {
		if resp, err := http.Get(checkURL); err == nil {
			resp.Body.Close()
			if resp.StatusCode == http.StatusOK {
				fmt.Printf("[publish-makerworld] Launched visible Chrome (PID %d) with CDP at http://127.0.0.1:%d\n", cmd.Process.Pid, port)
				fmt.Printf("[publish-makerworld] Sign in once to @oneeyefpv in that window; session cookies persist in %s\n", profileDir)
				return nil
			}
		}
		time.Sleep(250 * time.Millisecond)
	}
	return fmt.Errorf("launched Chrome (PID %d), timed out waiting for %s", cmd.Process.Pid, checkURL)
}

type discardWriter struct{}

func (discardWriter) Write(p []byte) (int, error) { return len(p), nil }

func findDesktopChromeBinary() string {
	var candidates []string
	switch runtime.GOOS {
	case "darwin":
		candidates = []string{
			"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
			"google-chrome",
			"chromium",
		}
	case "windows":
		candidates = []string{
			filepath.Join(os.Getenv("ProgramFiles"), "Google", "Chrome", "Application", "chrome.exe"),
			filepath.Join(os.Getenv("ProgramFiles(x86)"), "Google", "Chrome", "Application", "chrome.exe"),
			filepath.Join(os.Getenv("LocalAppData"), "Google", "Chrome", "Application", "chrome.exe"),
			"chrome.exe",
		}
	default:
		candidates = []string{
			"google-chrome",
			"google-chrome-stable",
			"chromium-browser",
			"chromium",
		}
	}
	for _, c := range candidates {
		if filepath.IsAbs(c) {
			if _, err := os.Stat(c); err == nil {
				return c
			}
			continue
		}
		if p, err := exec.LookPath(c); err == nil {
			return p
		}
	}
	return ""
}

type cdpTargetInfo struct {
	ID                   string `json:"id"`
	Type                 string `json:"type"`
	Title                string `json:"title"`
	URL                  string `json:"url"`
	WebSocketDebuggerURL string `json:"webSocketDebuggerUrl"`
}

type cdpPageClient struct {
	conn      *websocket.Conn
	sessionID string
	nextID    atomic.Int64
}

func connectMakerWorldCDP(ctx context.Context, cdpEndpoint string) (*cdpPageClient, cdpTargetInfo, error) {
	base := strings.TrimRight(strings.TrimSpace(cdpEndpoint), "/")
	if !strings.HasPrefix(base, "http://") && !strings.HasPrefix(base, "https://") {
		base = "http://" + base
	}
	var ver struct {
		WebSocketDebuggerURL string `json:"webSocketDebuggerUrl"`
	}
	vResp, err := http.Get(base + "/json/version")
	if err != nil {
		return nil, cdpTargetInfo{}, fmt.Errorf("fetch %s/json/version (run with -launch-chrome first): %w", base, err)
	}
	_ = json.NewDecoder(vResp.Body).Decode(&ver)
	vResp.Body.Close()
	if ver.WebSocketDebuggerURL == "" {
		return nil, cdpTargetInfo{}, fmt.Errorf("%s/json/version missing webSocketDebuggerUrl", base)
	}

	resp, err := http.Get(base + "/json/list")
	if err != nil {
		return nil, cdpTargetInfo{}, fmt.Errorf("fetch %s/json/list: %w", base, err)
	}
	defer resp.Body.Close()
	var targets []cdpTargetInfo
	if err := json.NewDecoder(resp.Body).Decode(&targets); err != nil {
		return nil, cdpTargetInfo{}, fmt.Errorf("decode /json/list: %w", err)
	}

	var chosen *cdpTargetInfo
	for i := range targets {
		if targets[i].Type == "page" && strings.Contains(targets[i].URL, "makerworld.com") {
			chosen = &targets[i]
			break
		}
	}
	if chosen == nil {
		for i := range targets {
			if targets[i].Type == "page" && !strings.HasPrefix(targets[i].URL, "chrome://") && !strings.HasPrefix(targets[i].URL, "devtools://") {
				chosen = &targets[i]
				break
			}
		}
	}
	if chosen == nil {
		return nil, cdpTargetInfo{}, fmt.Errorf("no open browser tab found on %s", base)
	}

	dialCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	ws, _, err := websocket.Dial(dialCtx, ver.WebSocketDebuggerURL, &websocket.DialOptions{
		CompressionMode: websocket.CompressionDisabled,
	})
	if err != nil {
		return nil, *chosen, fmt.Errorf("dial browser CDP %s: %w", ver.WebSocketDebuggerURL, err)
	}
	ws.SetReadLimit(64 * 1024 * 1024)

	c := &cdpPageClient{conn: ws}
	attRaw, err := c.callBrowser(ctx, "Target.attachToTarget", map[string]any{
		"targetId": chosen.ID,
		"flatten":  true,
	})
	if err != nil {
		ws.CloseNow()
		return nil, *chosen, fmt.Errorf("attachToTarget(%s): %w", chosen.ID, err)
	}
	var att struct {
		SessionID string `json:"sessionId"`
	}
	if err := json.Unmarshal(attRaw, &att); err != nil || att.SessionID == "" {
		ws.CloseNow()
		return nil, *chosen, fmt.Errorf("attachToTarget missing sessionId: %s", string(attRaw))
	}
	c.sessionID = att.SessionID

	for _, domain := range []string{"Page.enable", "DOM.enable", "Runtime.enable"} {
		if _, err := c.call(ctx, domain, nil); err != nil {
			ws.CloseNow()
			return nil, *chosen, err
		}
	}
	return c, *chosen, nil
}

func (c *cdpPageClient) close() {
	if c != nil && c.conn != nil {
		if c.sessionID != "" {
			ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
			_, _ = c.callBrowser(ctx, "Target.detachFromTarget", map[string]any{"sessionId": c.sessionID})
			cancel()
		}
		_ = c.conn.Close(websocket.StatusNormalClosure, "done")
	}
}

func (c *cdpPageClient) callBrowser(ctx context.Context, method string, params map[string]any) (json.RawMessage, error) {
	return c.callInternal(ctx, "", method, params)
}

func (c *cdpPageClient) call(ctx context.Context, method string, params map[string]any) (json.RawMessage, error) {
	return c.callInternal(ctx, c.sessionID, method, params)
}

func (c *cdpPageClient) callInternal(ctx context.Context, sessionID, method string, params map[string]any) (json.RawMessage, error) {
	id := c.nextID.Add(1)
	req := map[string]any{
		"id":     id,
		"method": method,
	}
	if sessionID != "" {
		req["sessionId"] = sessionID
	}
	if params != nil {
		req["params"] = params
	}
	reqBytes, err := json.Marshal(req)
	if err != nil {
		return nil, err
	}
	callCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	if err := c.conn.Write(callCtx, websocket.MessageText, reqBytes); err != nil {
		return nil, fmt.Errorf("cdp write %s: %w", method, err)
	}
	for {
		_, msg, err := c.conn.Read(callCtx)
		if err != nil {
			return nil, fmt.Errorf("cdp read %s: %w", method, err)
		}
		var env struct {
			ID     int64           `json:"id"`
			Method string          `json:"method"`
			Result json.RawMessage `json:"result"`
			Error  *struct {
				Code    int    `json:"code"`
				Message string `json:"message"`
			} `json:"error"`
		}
		if err := json.Unmarshal(msg, &env); err != nil {
			continue
		}
		if env.ID != id {
			continue
		}
		if env.Error != nil {
			return nil, fmt.Errorf("cdp %s error (%d): %s", method, env.Error.Code, env.Error.Message)
		}
		return env.Result, nil
	}
}

func (c *cdpPageClient) evalValue(ctx context.Context, jsExpr string) (any, error) {
	res, err := c.call(ctx, "Runtime.evaluate", map[string]any{
		"expression":    jsExpr,
		"returnByValue": true,
		"awaitPromise":  true,
		"userGesture":   true,
	})
	if err != nil {
		return nil, err
	}
	var parsed struct {
		Result struct {
			Value any `json:"value"`
		} `json:"result"`
		ExceptionDetails *struct {
			Text string `json:"text"`
		} `json:"exceptionDetails"`
	}
	if err := json.Unmarshal(res, &parsed); err != nil {
		return nil, err
	}
	if parsed.ExceptionDetails != nil {
		return nil, fmt.Errorf("js exception: %s", parsed.ExceptionDetails.Text)
	}
	return parsed.Result.Value, nil
}

func (c *cdpPageClient) evalString(ctx context.Context, jsExpr string) (string, error) {
	v, err := c.evalValue(ctx, jsExpr)
	if err != nil || v == nil {
		return "", err
	}
	if s, ok := v.(string); ok {
		return s, nil
	}
	b, _ := json.Marshal(v)
	return string(b), nil
}

func (c *cdpPageClient) evalBool(ctx context.Context, jsExpr string) bool {
	v, err := c.evalValue(ctx, jsExpr)
	if err != nil {
		return false
	}
	b, ok := v.(bool)
	return ok && b
}

func (c *cdpPageClient) setFilesOnJSInput(ctx context.Context, jsFindInputExpr string, absPaths []string) error {
	res, err := c.call(ctx, "Runtime.evaluate", map[string]any{
		"expression":    jsFindInputExpr,
		"returnByValue": false,
	})
	if err != nil {
		return err
	}
	var parsed struct {
		Result struct {
			Subtype  string `json:"subtype"`
			ObjectID string `json:"objectId"`
		} `json:"result"`
	}
	if err := json.Unmarshal(res, &parsed); err != nil {
		return err
	}
	if parsed.Result.ObjectID == "" || parsed.Result.Subtype == "null" {
		return fmt.Errorf("file input not found for expression: %s", jsFindInputExpr)
	}
	_, err = c.call(ctx, "DOM.setFileInputFiles", map[string]any{
		"files":    absPaths,
		"objectId": parsed.Result.ObjectID,
	})
	return err
}

var draftIDRegex = regexp.MustCompile(`/drafts/(\d+)/edit`)
var modelURLRegex = regexp.MustCompile(`https://makerworld\.com/[a-z-]+/models/\d+[^\s"']*`)

// RichHTMLPasteJS builds the in-page script that replaces MakerWorld's CKEditor 5
// (`.ck-editor__editable[contenteditable="true"]`) Description editor with genuine formatted HTML
// nodes via `ed.ckeditorInstance.setData(html)` (with synthetic `ClipboardEvent("paste")` fallback).
func RichHTMLPasteJS(descHTML string) string {
	htmlJSON, _ := json.Marshal(descHTML)
	plainJSON, _ := json.Marshal(PlainTextFromHTML(descHTML))
	return fmt.Sprintf(`(() => {
		const editors = Array.from(document.querySelectorAll('.ck-editor__editable[contenteditable="true"], .ProseMirror[contenteditable="true"], [contenteditable="true"]'));
		const ed = editors.find(el => el.offsetParent !== null) || editors[0];
		if (!ed) return { ok: false, reason: "no contenteditable editor found" };
		ed.scrollIntoView({ block: "center" });
		ed.focus();

		const html = %s;
		let method = "paste";
		if (ed.ckeditorInstance) {
			const ck = ed.ckeditorInstance;
			// Use CKEditor 5 model transaction (processor.toView -> data.toModel -> model.insertContent)
			// rather than ck.setData(html), because @ckeditor/ckeditor5-react suppresses React onChange
			// callbacks during setData()! A real model.change transaction fires change:data -> React state.
			const viewFrag = ck.data.processor.toView(html);
			const modelFrag = ck.data.toModel(viewFrag);
			ck.model.change(writer => {
				const root = ck.model.document.getRoot();
				writer.remove(writer.createRangeIn(root));
				ck.model.insertContent(modelFrag, writer.createPositionAt(root, 0));
			});
			ed.dispatchEvent(new Event("input", { bubbles: true }));
			ed.dispatchEvent(new Event("blur", { bubbles: true }));
			method = "ckeditor5.model.insertContent";
		} else {
			const sel = window.getSelection();
			const range = document.createRange();
			range.selectNodeContents(ed);
			sel.removeAllRanges();
			sel.addRange(range);
			document.execCommand("delete", false, null);

			const dt = new DataTransfer();
			dt.setData("text/html", html);
			dt.setData("text/plain", %s);
			const pasteEv = new ClipboardEvent("paste", {
				bubbles: true,
				cancelable: true,
				clipboardData: dt,
			});
			ed.dispatchEvent(pasteEv);
			if (ed.textContent.trim().length < 20) {
				ed.innerHTML = html;
				ed.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertFromPaste" }));
				method = "innerHTML";
			}
		}
		return {
			ok: true,
			method,
			headings: ed.querySelectorAll("h2, h3").length,
			tables: ed.querySelectorAll("table").length,
			lists: ed.querySelectorAll("ul, ol").length,
			links: ed.querySelectorAll("a[href]").length,
			textLen: ed.innerText.length,
		};
	})()`, string(htmlJSON), string(plainJSON))
}

func resolveAbsFiles(baseDir string, rels []string) ([]string, error) {
	out := make([]string, 0, len(rels))
	for _, r := range rels {
		abs, err := filepath.Abs(filepath.Join(baseDir, r))
		if err != nil {
			return nil, err
		}
		out = append(out, abs)
	}
	return out, nil
}

// CopyRichHTMLToClipboardOverCDP writes both `text/html` and `text/plain` onto the desktop OS
// clipboard via the connected Chrome CDP window so the user (or any window) can Ctrl+V rich text.
func CopyRichHTMLToClipboardOverCDP(cdpEndpoint, descHTML string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	cdp, _, err := connectMakerWorldCDP(ctx, cdpEndpoint)
	if err != nil {
		return err
	}
	defer cdp.close()

	_, _ = cdp.call(ctx, "Page.bringToFront", nil)
	htmlJSON, _ := json.Marshal(descHTML)
	plainJSON, _ := json.Marshal(PlainTextFromHTML(descHTML))
	js := fmt.Sprintf(`(() => {
		let fired = false;
		const onCopy = (e) => {
			e.clipboardData.setData("text/html", %s);
			e.clipboardData.setData("text/plain", %s);
			e.preventDefault();
			fired = true;
		};
		document.addEventListener("copy", onCopy, { once: true });
		const tmp = document.createElement("textarea");
		tmp.value = "copy";
		tmp.style.position = "fixed";
		tmp.style.opacity = "0";
		document.body.appendChild(tmp);
		tmp.focus();
		tmp.select();
		const execOk = document.execCommand("copy");
		tmp.remove();
		document.removeEventListener("copy", onCopy);
		return { execOk, fired };
	})()`, string(htmlJSON), string(plainJSON))
	res, err := cdp.evalString(ctx, js)
	if err != nil {
		return err
	}
	if !strings.Contains(res, `"fired":true`) {
		return fmt.Errorf("clipboard copy did not fire in Chrome (%s)", res)
	}
	fmt.Printf("[publish-makerworld] Copied rich HTML (%d bytes) + plain text to system clipboard\n", len(descHTML))
	return nil
}

// InspectMakerWorldOverCDP dumps a structured JSON snapshot of the active MakerWorld page over CDP.
func InspectMakerWorldOverCDP(cdpEndpoint string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	cdp, _, err := connectMakerWorldCDP(ctx, cdpEndpoint)
	if err != nil {
		return err
	}
	defer cdp.close()

	out, err := cdp.evalValue(ctx, `(() => {
		const fileInputs = Array.from(document.querySelectorAll('input[type="file"]')).map((inp, idx) => {
			let p = inp.parentElement;
			let label = "";
			for (let d = 0; d < 6 && p; d++, p = p.parentElement) {
				const t = (p.innerText || "").trim().replace(/\s+/g, " ");
				if (t.length > 0 && t.length < 220) label = t;
			}
			return { idx, accept: inp.accept, multiple: inp.multiple, context: label };
		});
		const ed = document.querySelector('.ck-editor__editable[contenteditable="true"], [contenteditable="true"]');
		const rawNames = Array.from(document.querySelectorAll('input[type="text"], span, div'))
			.map(el => (el.value || (el.children?.length === 0 ? el.textContent : "") || "").trim())
			.filter(t => /\.(3mf|scad|stl|step)$/i.test(t) || /slaprf-case|pico/i.test(t))
			.slice(0, 20);
		const imgs = Array.from(document.querySelectorAll('img')).map(im => ({ src: im.src.slice(0, 120), w: im.naturalWidth, h: im.naturalHeight })).filter(im => im.src.includes("makerworld") || im.src.startsWith("blob:") || im.src.startsWith("https://"));
		const links = Array.from(document.querySelectorAll('a[href]')).map(a => a.href).filter(h => /\/models\/\d+|@oneeyefpv/i.test(h)).slice(0, 20);
		const nextDataEl = document.getElementById("__NEXT_DATA__");
		let nextSnippet = "";
		if (nextDataEl) {
			const raw = nextDataEl.textContent || "";
			const idx = raw.indexOf("Waveshare ESP32-C5-Pico");
			nextSnippet = idx >= 0 ? raw.slice(Math.max(0, idx - 400), idx + 800) : raw.slice(0, 800);
		}
		const bodyHead = document.body.innerText.slice(0, 1200);
		return {
			url: location.href,
			title: document.title,
			bodyHead,
			nextSnippet,
			links,
			rawNames,
			imgCount: imgs.length,
			imgs: imgs.slice(0, 15),
			buttons: Array.from(document.querySelectorAll('button')).map(b => ({ text: (b.innerText || "").trim(), disabled: b.disabled })).filter(b => b.text),
			fileInputs,
			hasCkEditor: Boolean(ed),
			hasCkInstance: Boolean(ed && ed.ckeditorInstance),
			editorHTMLSample: ed ? ed.innerHTML.slice(0, 500) : "",
		};
	})()`)
	if err != nil {
		return err
	}
	b, _ := json.MarshalIndent(out, "", "  ")
	fmt.Println(string(b))
	return nil
}

// ExecuteMakerWorldOverCDP creates or updates a MakerWorld model draft (and optionally publishes it)
// using direct Chrome DevTools Protocol commands against a persistent logged-in Chrome window.
func ExecuteMakerWorldOverCDP(spec MakerWorldSpec, opts PublishOptions) (MakerWorldSpec, error) {
	ctx := context.Background()
	cdp, _, err := connectMakerWorldCDP(ctx, opts.CDPEndpoint)
	if err != nil {
		return spec, err
	}
	defer cdp.close()

	targetURL := "https://makerworld.com/en/my/models/publish"
	publishedModelID := ""
	if m := regexp.MustCompile(`/models/(\d+)`).FindStringSubmatch(spec.ModelURL); len(m) == 2 {
		publishedModelID = m[1]
	}
	isExistingDraft := publishedModelID != "" || strings.TrimSpace(spec.DraftID) != ""
	if publishedModelID != "" {
		targetURL = fmt.Sprintf("https://makerworld.com/en/my/models/%s/edit", publishedModelID)
	} else if strings.TrimSpace(spec.DraftID) != "" {
		targetURL = fmt.Sprintf("https://makerworld.com/en/my/models/drafts/%s/edit", strings.TrimSpace(spec.DraftID))
	}

	// Wake Blink's compositor on background tabs without calling Page.bringToFront (so we never steal
	// tab focus from the user while preventing Chromium from freezing requestAnimationFrame / uploads).
	pumpCompositor := func() {
		_, _ = cdp.call(ctx, "Page.captureScreenshot", map[string]any{
			"format":  "jpeg",
			"quality": 5,
		})
	}

	curURL, _ := cdp.evalString(ctx, `window.location.href`)
	if !isExistingDraft || !strings.Contains(curURL, targetURL) {
		fmt.Printf("[publish-makerworld] Navigating to %s ...\n", targetURL)
		if _, err := cdp.call(ctx, "Page.navigate", map[string]any{"url": targetURL}); err != nil {
			return spec, err
		}
		time.Sleep(2000 * time.Millisecond)
		pumpCompositor()
		time.Sleep(1800 * time.Millisecond)
		pumpCompositor()
	} else {
		pumpCompositor()
	}

	// Verify login state & ensure no Cloudflare challenge is blocking.
	curURL, _ = cdp.evalString(ctx, `window.location.href`)
	pageTitle, _ := cdp.evalString(ctx, `document.title`)
	if strings.Contains(curURL, "bambulab.com") || strings.Contains(curURL, "/sign-in") {
		return spec, fmt.Errorf("not signed in to MakerWorld (redirected to %s); sign into @oneeyefpv in the Chrome window and re-run", curURL)
	}
	if strings.Contains(strings.ToLower(pageTitle), "just a moment") {
		return spec, fmt.Errorf("Cloudflare verification challenge active on %s; complete or wait for it in the visible Chrome window and re-run", curURL)
	}

	// Step 1: If creating a brand-new draft on /publish, select Raw Model Files, attach .3mf/.scad, and advance to Step 2.
	if !isExistingDraft {
		fmt.Println("[publish-makerworld] Creating new Raw Model Files draft...")
		rawAbs, err := resolveAbsFiles(opts.CaseDir, spec.RawModelFiles)
		if err != nil {
			return spec, err
		}
		_ = cdp.evalBool(ctx, `(() => {
			const opt = Array.from(document.querySelectorAll('*')).find(el => el.children.length === 0 && /STL\/CAD files or other types of 3MF/i.test(el.textContent || ''));
			if (opt) { opt.click(); return true; }
			return false;
		})()`)
		time.Sleep(500 * time.Millisecond)
		_ = cdp.evalBool(ctx, `(() => {
			const btn = Array.from(document.querySelectorAll('button')).find(b => /Next Step/i.test(b.textContent || ''));
			if (btn) { btn.click(); return true; }
			return false;
		})()`)
		time.Sleep(1500 * time.Millisecond)

		for i, singleRaw := range rawAbs {
			inputExpr := `document.querySelector('input[type="file"]')`
			if i > 0 {
				inputExpr = `(() => { const ins = Array.from(document.querySelectorAll('input[type="file"][accept*="scad"]')); return ins[ins.length - 1] || document.querySelector('input[type="file"]'); })()`
			}
			if err := cdp.setFilesOnJSInput(ctx, inputExpr, []string{singleRaw}); err != nil {
				return spec, fmt.Errorf("upload rawModelFile %s: %w", singleRaw, err)
			}
			time.Sleep(1500 * time.Millisecond)
			pumpCompositor()
		}
		fmt.Printf("[publish-makerworld] Uploaded %d raw model file(s); waiting for MakerWorld processing...\n", len(rawAbs))

		nextWait := time.Now().Add(35 * time.Second)
		for time.Now().Before(nextWait) {
			pumpCompositor()
			if cdp.evalBool(ctx, `(() => {
				const btn = Array.from(document.querySelectorAll('button')).find(b => /Next Step/i.test(b.textContent || '') && !b.disabled);
				if (btn) { btn.click(); return true; }
				return false;
			})()`) {
				break
			}
			time.Sleep(700 * time.Millisecond)
		}
		deadline := time.Now().Add(20 * time.Second)
		for time.Now().Before(deadline) {
			u, _ := cdp.evalString(ctx, `window.location.href`)
			if m := draftIDRegex.FindStringSubmatch(u); len(m) == 2 {
				spec.DraftID = m[1]
				fmt.Printf("[publish-makerworld] Created MakerWorld draft ID %s\n", spec.DraftID)
				break
			}
			time.Sleep(500 * time.Millisecond)
		}
	}

	// Wait for the Draft Edit form (CKEditor 5 `.ck-editor__editable` description editor) to mount.
	deadline := time.Now().Add(20 * time.Second)
	editorReady := false
	for time.Now().Before(deadline) {
		if cdp.evalBool(ctx, `Boolean(document.querySelector('.ck-editor__editable[contenteditable="true"], [contenteditable="true"]'))`) {
			editorReady = true
			break
		}
		time.Sleep(400 * time.Millisecond)
	}
	if !editorReady {
		return spec, fmt.Errorf("timed out waiting for MakerWorld draft editor at %s", targetURL)
	}

	// Dismiss cookie banner if present so buttons/editors are unobstructed.
	_ = cdp.evalBool(ctx, `(() => {
		const btn = Array.from(document.querySelectorAll('button')).find(b => /^(Reject All|Accept All)$/i.test((b.innerText || '').trim()));
		if (btn) { btn.click(); return true; }
		return false;
	})()`)

	findVisibleAction := `(pattern) => {
		const re = new RegExp(pattern, "i");
		const candidates = Array.from(document.querySelectorAll('button, [role="button"], div, span'));
		return candidates.find(el => {
			if (el.getClientRects().length === 0) return false;
			if (el.disabled) return false;
			const direct = (el.textContent || '').trim();
			if (!re.test(direct)) return false;
			// Prefer leaf-most interactive element matching the label:
			const hasMatchingChild = Array.from(el.children || []).some(ch => re.test((ch.textContent || '').trim()));
			return !hasMatchingChild;
		}) || null;
	}`

	confirmCropModal := func() {
		waitUntil := time.Now().Add(8 * time.Second)
		clickedSubmit := false
		for time.Now().Before(waitUntil) {
			if cdp.evalBool(ctx, fmt.Sprintf(`(() => {
				const find = %s;
				const submit = find("^(Submit|Confirm)$");
				if (submit) { submit.click(); return true; }
				return false;
			})()`, findVisibleAction)) {
				clickedSubmit = true
				break
			}
			time.Sleep(350 * time.Millisecond)
		}
		if clickedSubmit {
			closeUntil := time.Now().Add(6 * time.Second)
			for time.Now().Before(closeUntil) {
				stillOpen := cdp.evalBool(ctx, fmt.Sprintf(`Boolean((%s)("^(Submit|Confirm)$"))`, findVisibleAction))
				if !stillOpen {
					break
				}
				time.Sleep(300 * time.Millisecond)
			}
			time.Sleep(800 * time.Millisecond)
		}
	}
	// Close any leftover open crop modal before proceeding.
	confirmCropModal()

	// Step 1b: Replace Raw Model Files (.3mf/.scad) on an existing draft/published model when -replace-files is set.
	if isExistingDraft && opts.ReplaceRawFiles {
		rawAbs, err := resolveAbsFiles(opts.CaseDir, spec.RawModelFiles)
		if err != nil {
			return spec, err
		}
		readRawDragIDs := func() []string {
			pumpCompositor()
			val, evalErr := cdp.evalValue(ctx, `Array.from(document.querySelectorAll('[data-rbd-draggable-id]'))
				.filter(el => el.querySelectorAll('[data-rbd-draggable-id]').length === 0 && el.querySelector('[data-testid="DeleteOutlinedIcon"]'))
				.map(el => el.getAttribute('data-rbd-draggable-id') || '')
				.filter(Boolean)`)
			if evalErr != nil {
				return nil
			}
			arr, _ := val.([]any)
			ids := make([]string, 0, len(arr))
			for _, v := range arr {
				if s, ok := v.(string); ok && s != "" {
					ids = append(ids, s)
				}
			}
			return ids
		}

		// Scroll to top + pump compositor so all Raw Model Files `[data-rbd-draggable-id]` rows hydrate.
		_ = cdp.evalBool(ctx, `(() => { window.scrollTo(0, 0); return true; })()`)
		time.Sleep(400 * time.Millisecond)

		// Wait up to 12s for existing raw file rows (`[data-rbd-draggable-id]`) to hydrate on `/edit`.
		hydrateDeadline := time.Now().Add(12 * time.Second)
		var staleIDs []string
		for time.Now().Before(hydrateDeadline) {
			staleIDs = readRawDragIDs()
			if len(staleIDs) > 0 {
				break
			}
			time.Sleep(400 * time.Millisecond)
		}
		oldN := len(staleIDs)

		// Upload new raw files onto the Raw Model Files dropzone input first so raw file count never hits 0!
		if err := cdp.setFilesOnJSInput(ctx, `(() => {
			const hdr = Array.from(document.querySelectorAll("*")).find(el => el.children.length === 0 && /^Raw Model Files$/i.test((el.textContent || "").trim()));
			let sec = hdr ? hdr.parentElement : null;
			for (let d = 0; d < 4 && sec; d++, sec = sec.parentElement) {
				const inputs = Array.from(sec.querySelectorAll('input[type="file"]'));
				if (inputs.length > 0) return inputs[inputs.length - 1];
			}
			return null;
		})()`, rawAbs); err != nil {
			return spec, fmt.Errorf("replace rawModelFiles: %w", err)
		}
		fmt.Printf("[publish-makerworld] Uploaded %d replacement raw model file(s) alongside %d existing row(s); waiting for upload & SCAD validation...\n", len(rawAbs), oldN)

		// Wait until all new rows mount (`oldN + len(rawAbs)`) AND no "Cancel" / "Validating" spinner remains.
		waitUp := time.Now().Add(35 * time.Second)
		for time.Now().Before(waitUp) {
			curIDs := readRawDragIDs()
			inProgress := cdp.evalBool(ctx, `Array.from(document.querySelectorAll('[data-rbd-draggable-id]'))
				.filter(el => el.querySelectorAll('[data-rbd-draggable-id]').length === 0)
				.some(el => /\b(Validating|Uploading|Cancel)\b/i.test(el.innerText || ''))`)
			if len(curIDs) >= oldN+len(rawAbs) && !inProgress {
				break
			}
			time.Sleep(600 * time.Millisecond)
		}
		time.Sleep(800 * time.Millisecond)

		// Because MakerWorld regenerates `data-rbd-draggable-id` UUIDs on upload and always appends
		// newly uploaded files at the end of the list (`indices [oldN .. oldN+len(rawAbs)-1]`), remove
		// leaf row `[0]` repeatedly until only the `len(rawAbs)` newly uploaded files remain!
		delGuard := time.Now().Add(30 * time.Second)
		for len(readRawDragIDs()) > len(rawAbs) && time.Now().Before(delGuard) {
			beforeCnt := len(readRawDragIDs())
			_ = cdp.evalBool(ctx, `(() => {
				const rows = Array.from(document.querySelectorAll('[data-rbd-draggable-id]'))
					.filter(el => el.querySelectorAll('[data-rbd-draggable-id]').length === 0 && el.querySelector('[data-testid="DeleteOutlinedIcon"]'));
				const row = rows[0];
				if (!row) return false;
				const icon = row.querySelector('[data-testid="DeleteOutlinedIcon"]');
				const btn = icon ? (icon.closest('button, [role="button"]') || icon) : null;
				if (!btn) return false;
				btn.scrollIntoView({ block: "center" });
				btn.click();
				return true;
			})()`)
			time.Sleep(650 * time.Millisecond)
			pumpCompositor()
			_ = cdp.evalBool(ctx, `(() => {
				const btns = Array.from(document.querySelectorAll('button')).filter(b => /^(Delete|Confirm)$/i.test((b.textContent || '').trim()) && !b.disabled);
				const modalBtn = btns[btns.length - 1];
				if (modalBtn) { modalBtn.click(); return true; }
				return false;
			})()`)
			rowWait := time.Now().Add(4 * time.Second)
			for time.Now().Before(rowWait) {
				time.Sleep(350 * time.Millisecond)
				if len(readRawDragIDs()) < beforeCnt {
					break
				}
			}
			time.Sleep(450 * time.Millisecond)
		}

		// Wait up to 15s for any remaining OpenSCAD "Validating" badge to turn "Passed" so Publish enables!
		valWait := time.Now().Add(15 * time.Second)
		for time.Now().Before(valWait) {
			pumpCompositor()
			if !cdp.evalBool(ctx, `Array.from(document.querySelectorAll('[data-rbd-draggable-id]'))
				.filter(el => el.querySelectorAll('[data-rbd-draggable-id]').length === 0)
				.some(el => /\b(Validating|Uploading|Cancel)\b/i.test(el.innerText || ''))`) {
				break
			}
			time.Sleep(500 * time.Millisecond)
		}
		fmt.Printf("[publish-makerworld] Replaced %d old raw model file(s) -> %d active raw file(s)\n", oldN, len(readRawDragIDs()))
		time.Sleep(1000 * time.Millisecond)
	}

	readRealPhotoCount := func() int {
		s, _ := cdp.evalString(ctx, `(() => {
			const m = document.body.innerText.match(/Real life photos\s*\(\s*(\d+)\s*\//i);
			return m ? m[1] : "0";
		})()`)
		var n int
		_, _ = fmt.Sscanf(strings.TrimSpace(s), "%d", &n)
		return n
	}

	// Step 2: Upload 4:3 cover, 3:4 cover, real-life photos, and gallery renders.
	// IMPORTANT: Never use positional `inputs[1]` for 3:4 cover! Once 4:3 cover is submitted, MakerWorld
	// unmounts its `<input type="file">`, shifting `inputs[1]` onto `[data-testid="publish-real-pictures"]`
	// (which previously dumped the uncropped 3:4 portrait into `Real life photos`!). Always scope cover
	// inputs strictly to the `Model Covers` card and `Real life photos` to `[data-testid="publish-real-pictures"]`.
	if !opts.DescriptionOnly {
		if !isExistingDraft || opts.ReplaceCovers || opts.ReplaceMedia {
			coverAbs, err := resolveAbsFiles(opts.CaseDir, []string{spec.Cover4x3})
			if err != nil {
				return spec, err
			}
			if err := cdp.setFilesOnJSInput(ctx, `(() => {
				const hdr = Array.from(document.querySelectorAll('*')).find(el => el.children.length === 0 && /^Model Covers$/i.test((el.textContent || '').trim()));
				let card = hdr ? hdr.parentElement : null;
				while (card && card.querySelectorAll('input[type="file"][accept*="image"]').length === 0) {
					card = card.parentElement;
					if (card && card.querySelector('[data-testid="publish-real-pictures"]')) return null;
				}
				if (!card) return null;
				const inputs = Array.from(card.querySelectorAll('input[type="file"][accept*="image"]'));
				return inputs.find(i => /4\s*:\s*3/i.test(i.parentElement?.innerText || '')) || inputs[0] || null;
			})()`, coverAbs); err == nil {
				fmt.Printf("[publish-makerworld] Uploaded 4:3 cover (%s)\n", spec.Cover4x3)
				confirmCropModal()
			}

			if strings.TrimSpace(spec.Cover3x4) != "" {
				c34Abs, err := resolveAbsFiles(opts.CaseDir, []string{spec.Cover3x4})
				if err != nil {
					return spec, err
				}
				if err := cdp.setFilesOnJSInput(ctx, `(() => {
					const hdr = Array.from(document.querySelectorAll('*')).find(el => el.children.length === 0 && /^Model Covers$/i.test((el.textContent || '').trim()));
					let card = hdr ? hdr.parentElement : null;
					while (card && card.querySelectorAll('input[type="file"][accept*="image"]').length === 0) {
						card = card.parentElement;
						if (card && card.querySelector('[data-testid="publish-real-pictures"]')) return null;
					}
					if (!card) return null;
					const inputs = Array.from(card.querySelectorAll('input[type="file"][accept*="image"]'));
					return inputs.find(i => /3\s*:\s*4/i.test(i.parentElement?.innerText || '')) || (inputs.length === 1 ? inputs[0] : null);
				})()`, c34Abs); err == nil {
					fmt.Printf("[publish-makerworld] Uploaded 3:4 cover (%s)\n", spec.Cover3x4)
					confirmCropModal()
				}
			}
		}

		uploadRealPhotosSequentially := func(files []string) error {
			for _, f := range files {
				before := readRealPhotoCount()
				if err := cdp.setFilesOnJSInput(ctx, `document.querySelector('[data-testid="publish-real-pictures"] input[type="file"]')`, []string{f}); err != nil {
					return err
				}
				// Wait for count to increment by 1 AND all `img` inside publish-real-pictures to finish OSS upload (https://, not blob:).
				upDeadline := time.Now().Add(20 * time.Second)
				for time.Now().Before(upDeadline) {
					pumpCompositor()
					ready := cdp.evalBool(ctx, fmt.Sprintf(`(() => {
						const sec = document.querySelector('[data-testid="publish-real-pictures"]');
						if (!sec) return false;
						const m = document.body.innerText.match(/Real life photos\s*\(\s*(\d+)\s*\//i);
						const cnt = m ? parseInt(m[1], 10) : 0;
						if (cnt < %d) return false;
						const imgs = Array.from(sec.querySelectorAll('img'));
						return imgs.length >= %d && imgs.every(im => im.src && im.src.startsWith("https://"));
					})()`, before+1, before+1))
					if ready {
						break
					}
					time.Sleep(350 * time.Millisecond)
				}
				time.Sleep(300 * time.Millisecond)
			}
			return nil
		}

		// Re-read the live `Real life photos ( N / 16 )` count from `[data-testid="publish-real-pictures"]`.
		if opts.ReplaceRealPhotos && len(spec.RealLifePhotos) > 0 {
			realAbs, err := resolveAbsFiles(opts.CaseDir, spec.RealLifePhotos)
			if err != nil {
				return spec, err
			}
			oldReal := readRealPhotoCount()
			// Upload replacement photos ONE BY ONE first (appended after indices 0..oldReal-1) so:
			// 1) MakerWorld's OSS uploader never races concurrent multi-file FormData uploads, and
			// 2) total photo count never drops below MakerWorld's >= 3 floor during replacement.
			if err := uploadRealPhotosSequentially(realAbs); err != nil {
				return spec, fmt.Errorf("replace realLifePhotos: %w", err)
			}
			fmt.Printf("[publish-makerworld] Uploaded %d replacement real-life photo(s) sequentially (%d -> %d); removing %d front stale tile(s)...\n", len(realAbs), oldReal, readRealPhotoCount(), oldReal)

			// Because React keys tiles by index (`key={idx}`) and appends new uploads at the end,
			// removing tile[0] `oldReal` times shifts and removes every stale tile cleanly.
			for i := 0; i < oldReal; i++ {
				beforeDel := readRealPhotoCount()
				clicked := cdp.evalBool(ctx, `(() => {
					const sec = document.querySelector('[data-testid="publish-real-pictures"]');
					if (!sec) return false;
					const svgs = sec.querySelectorAll('svg[viewBox="0 0 16 16"]');
					const btn = svgs[0] ? svgs[0].parentElement : null;
					if (!btn) return false;
					btn.scrollIntoView({ block: "center" });
					btn.click();
					return true;
				})()`)
				if !clicked {
					break
				}
				delDeadline := time.Now().Add(5 * time.Second)
				for time.Now().Before(delDeadline) {
					if readRealPhotoCount() < beforeDel {
						break
					}
					_ = cdp.evalBool(ctx, `(() => {
						const btns = Array.from(document.querySelectorAll('button')).filter(b => /^(Delete|Confirm)$/i.test((b.innerText || '').trim()) && !b.disabled);
						const modalBtn = btns[btns.length - 1];
						if (modalBtn) { modalBtn.click(); return true; }
						return false;
					})()`)
					time.Sleep(250 * time.Millisecond)
				}
				time.Sleep(250 * time.Millisecond)
			}
			fmt.Printf("[publish-makerworld] Replaced real-life photos -> %d / 16 active\n", readRealPhotoCount())
			time.Sleep(800 * time.Millisecond)
		} else if !opts.ReplaceCovers && !opts.ReplaceRawFiles && !opts.ReplaceModelPictures {
			existingReal := readRealPhotoCount()
			missingRels := SelectMissingRealPhotos(spec, existingReal)
			if len(missingRels) > 0 {
				realAbs, err := resolveAbsFiles(opts.CaseDir, missingRels)
				if err != nil {
					return spec, err
				}
				targetTotal := existingReal + len(realAbs)
				if err := uploadRealPhotosSequentially(realAbs); err == nil {
					fmt.Printf("[publish-makerworld] Uploaded %d real-life print photo(s) sequentially (%d -> %d)\n", len(realAbs), existingReal, targetTotal)
				}
			}
		}

		readModelPicCount := func() int {
			s, _ := cdp.evalString(ctx, `(() => {
				const m = document.body.innerText.match(/Model Pictures\s*\(\s*(\d+)\s*\//i);
				return m ? m[1] : "0";
			})()`)
			var n int
			_, _ = fmt.Sscanf(strings.TrimSpace(s), "%d", &n)
			return n
		}
		findModelPicInputJS := `(() => {
			const inputs = Array.from(document.querySelectorAll('input[type="file"][accept*="image"]'));
			return inputs.find(inp => {
				let p = inp.parentElement;
				for (let d = 0; d < 6 && p; d++, p = p.parentElement) {
					const t = (p.innerText || '');
					if (/Model Pictures\s*\(/i.test(t) && !/Real life photos/i.test(t)) return true;
				}
				return false;
			}) || null;
		})()`

		if len(spec.ModelPictures) > 0 && (!isExistingDraft || opts.ReplaceModelPictures) {
			picAbs, err := resolveAbsFiles(opts.CaseDir, spec.ModelPictures)
			if err != nil {
				return spec, err
			}
			if isExistingDraft && opts.ReplaceModelPictures {
				oldPics := readModelPicCount()
				// Clear existing Model Pictures down to 0 first so replacing e.g. 6 -> 12 renders
				// never overflows MakerWorld's 16-image gallery cap (Model Pictures has no >= 3 floor).
				delGuard := time.Now().Add(30 * time.Second)
				for readModelPicCount() > 0 && time.Now().Before(delGuard) {
					beforeDel := readModelPicCount()
					clicked := cdp.evalBool(ctx, `(() => {
						const inputs = Array.from(document.querySelectorAll('input[type="file"][accept*="image"]'));
						const inp = inputs.find(el => {
							let p = el.parentElement;
							for (let d = 0; d < 6 && p; d++, p = p.parentElement) {
								const t = p.innerText || '';
								if (/Model Pictures\s*\(/i.test(t) && !/Real life photos/i.test(t)) return true;
							}
							return false;
						});
						if (!inp) return false;
						let sec = inp.parentElement;
						for (let d = 0; d < 6 && sec; d++, sec = sec.parentElement) {
							const t = sec.innerText || '';
							if (/Model Pictures\s*\(/i.test(t) && !/Real life photos/i.test(t)) break;
						}
						if (!sec) return false;
						const tileSvg = Array.from(sec.querySelectorAll('svg[viewBox="0 0 16 16"]'))
							.find(s => s.parentElement?.parentElement?.querySelectorAll('img').length === 1);
						const btn = tileSvg ? tileSvg.parentElement : null;
						if (!btn) return false;
						btn.scrollIntoView({ block: "center" });
						btn.click();
						return true;
					})()`)
					if !clicked {
						break
					}
					delWait := time.Now().Add(4 * time.Second)
					for time.Now().Before(delWait) {
						if readModelPicCount() < beforeDel {
							break
						}
						_ = cdp.evalBool(ctx, `(() => {
							const btns = Array.from(document.querySelectorAll('button')).filter(b => /^(Delete|Confirm)$/i.test((b.innerText || '').trim()) && !b.disabled);
							const modalBtn = btns[btns.length - 1];
							if (modalBtn) { modalBtn.click(); return true; }
							return false;
						})()`)
						time.Sleep(200 * time.Millisecond)
					}
					time.Sleep(200 * time.Millisecond)
				}
				fmt.Printf("[publish-makerworld] Cleared %d old model picture(s); uploading %d replacement render(s)...\n", oldPics, len(picAbs))
			}

			for _, f := range picAbs {
				before := readModelPicCount()
				if err := cdp.setFilesOnJSInput(ctx, findModelPicInputJS, []string{f}); err != nil {
					return spec, fmt.Errorf("upload modelPictures (%s): %w", filepath.Base(f), err)
				}
				upDeadline := time.Now().Add(20 * time.Second)
				for time.Now().Before(upDeadline) {
					pumpCompositor()
					ready := cdp.evalBool(ctx, fmt.Sprintf(`(() => {
						const m = document.body.innerText.match(/Model Pictures\s*\(\s*(\d+)\s*\//i);
						const cnt = m ? parseInt(m[1], 10) : 0;
						if (cnt < %d) return false;
						const inputs = Array.from(document.querySelectorAll('input[type="file"][accept*="image"]'));
						const inp = inputs.find(el => {
							let p = el.parentElement;
							for (let d = 0; d < 6 && p; d++, p = p.parentElement) {
								const t = p.innerText || '';
								if (/Model Pictures\s*\(/i.test(t) && !/Real life photos/i.test(t)) return true;
							}
							return false;
						});
						let sec = inp ? inp.parentElement : null;
						for (let d = 0; d < 6 && sec; d++, sec = sec.parentElement) {
							const t = sec.innerText || '';
							if (/Model Pictures\s*\(/i.test(t) && !/Real life photos/i.test(t)) break;
						}
						if (!sec) return false;
						const imgs = Array.from(sec.querySelectorAll('img'));
						return imgs.length >= %d && imgs.every(im => im.src && im.src.startsWith("https://"));
					})()`, before+1, before+1))
					if ready {
						break
					}
					time.Sleep(300 * time.Millisecond)
				}
				time.Sleep(200 * time.Millisecond)
			}
			fmt.Printf("[publish-makerworld] Uploaded %d model picture(s) -> %d / 16 active\n", len(picAbs), readModelPicCount())
			time.Sleep(600 * time.Millisecond)
		}
	}

	// Step 3: Set Model Origin ("Original"), Model Name, Category, and Tags.
	// MakerWorld uses MUI floating labels (empty HTML `placeholder`), so match inputs by ancestor label text.
	findInputByContext := `(reSource) => {
		const re = new RegExp(reSource, "i");
		const inputs = Array.from(document.querySelectorAll('input:not([type="file"]):not([type="checkbox"]):not([type="radio"])'));
		return inputs.find(inp => {
			if (inp.closest("header")) return false;
			let p = inp.parentElement;
			for (let d = 0; d < 5 && p; d++, p = p.parentElement) {
				const t = (p.innerText || "").trim().replace(/\s+/g, " ");
				if (t.length > 0 && t.length < 180 && re.test(t)) return true;
			}
			return false;
		}) || null;
	}`

	// Select "Original" model origin radio if unchecked.
	_ = cdp.evalBool(ctx, `(() => {
		const r = document.querySelector('input[type="radio"][name="modelSource"][value="original"]');
		if (r && !r.checked) {
			r.scrollIntoView({ block: "center" });
			(r.parentElement || r).click();
			return true;
		}
		return false;
	})()`)

	// Clear navbar search box if anything strayed into it, then set Model Name.
	titleJSON, _ := json.Marshal(spec.Title)
	_ = cdp.evalBool(ctx, fmt.Sprintf(`(() => {
		const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
		if (!setter) return false;
		const navInp = document.querySelector('header input[type="text"]');
		if (navInp && navInp.value) {
			setter.call(navInp, "");
			navInp.dispatchEvent(new Event("input", { bubbles: true }));
		}
		const findInp = %s;
		const nameBox = findInp("Model Name\\s+\\d+\\/50|^\\*?\\s*Model Name");
		if (!nameBox) return false;
		nameBox.scrollIntoView({ block: "center" });
		nameBox.focus();
		setter.call(nameBox, %s);
		nameBox.dispatchEvent(new Event("input", { bubbles: true }));
		nameBox.dispatchEvent(new Event("change", { bubbles: true }));
		nameBox.blur();
		return true;
	})()`, findInputByContext, string(titleJSON)))

	// Ensure Open Source checkboxes on Raw Model Files are checked when spec.OpenSource is true.
	if spec.OpenSource && !opts.DescriptionOnly {
		_ = cdp.evalBool(ctx, `(() => {
			const boxes = Array.from(document.querySelectorAll('input[type="checkbox"]'));
			let changed = false;
			for (const cb of boxes) {
				const ctxText = (cb.parentElement?.parentElement?.innerText || '');
				if (/Open Source/i.test(ctxText) && !cb.checked) {
					cb.click();
					changed = true;
				}
			}
			return changed;
		})()`)
	}

	// Select Category (e.g. "Electronics" -> "Hobby & DIY > Electronics") if not yet selected.
	if strings.TrimSpace(spec.Category) != "" && !opts.DescriptionOnly {
		catJSON, _ := json.Marshal(strings.TrimSpace(spec.Category))
		typedCat := cdp.evalBool(ctx, fmt.Sprintf(`(() => {
			const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
			const findInp = %s;
			const inp = findInp("Quick search by entering category keywords|^\\*?\\s*Category");
			if (!inp || !setter) return false;
			if (inp.value && inp.value.toLowerCase().includes(%s.toLowerCase())) return false;
			inp.scrollIntoView({ block: "center" });
			inp.focus();
			inp.click();
			setter.call(inp, %s);
			inp.dispatchEvent(new Event("input", { bubbles: true }));
			inp.dispatchEvent(new Event("change", { bubbles: true }));
			return true;
		})()`, findInputByContext, string(catJSON), string(catJSON)))
		if typedCat {
			time.Sleep(900 * time.Millisecond)
			_ = cdp.evalBool(ctx, fmt.Sprintf(`(() => {
				const target = %s.toLowerCase();
				const items = Array.from(document.querySelectorAll('[role="option"], li, div, span')).filter(el => el.getClientRects().length > 0 && !el.closest("header"));
				const opt = items.find(el => {
					const t = (el.textContent || '').trim().toLowerCase();
					return (t.endsWith(target) || t.includes("> " + target)) && t.length < 80 && el.children.length <= 2;
				});
				if (opt) { opt.click(); return true; }
				return false;
			})()`, string(catJSON)))
			time.Sleep(400 * time.Millisecond)
		}
	}

	// Add Tags if current tag count is 0 (`0/50` or `Tags (0 / 50)`).
	if len(spec.Tags) > 0 && !opts.DescriptionOnly && cdp.evalBool(ctx, `/Tags\s*\(\s*0\s*\/|Tags[\s\S]{0,140}0\/50/i.test(document.body.innerText)`) {
		for _, tag := range spec.Tags {
			tag = strings.TrimSpace(tag)
			if tag == "" {
				continue
			}
			tagJSON, _ := json.Marshal(tag)
			if cdp.evalBool(ctx, fmt.Sprintf(`(() => {
				const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
				const findInp = %s;
				const inp = findInp('separate tags|^\\*?\\s*Tags');
				if (!inp || !setter) return false;
				inp.scrollIntoView({ block: "center" });
				inp.focus();
				setter.call(inp, %s);
				inp.dispatchEvent(new Event("input", { bubbles: true }));
				return true;
			})()`, findInputByContext, string(tagJSON))) {
				time.Sleep(120 * time.Millisecond)
				_, _ = cdp.call(ctx, "Input.dispatchKeyEvent", map[string]any{
					"type":                  "keyDown",
					"key":                   "Enter",
					"code":                  "Enter",
					"windowsVirtualKeyCode": 13,
					"nativeVirtualKeyCode":  13,
				})
				_, _ = cdp.call(ctx, "Input.dispatchKeyEvent", map[string]any{
					"type":                  "keyUp",
					"key":                   "Enter",
					"code":                  "Enter",
					"windowsVirtualKeyCode": 13,
					"nativeVirtualKeyCode":  13,
				})
				time.Sleep(150 * time.Millisecond)
			}
		}
	}

	// Step 4: Set formatted rich HTML in MakerWorld's CKEditor 5 Description editor.
	pasteRes, err := cdp.evalValue(ctx, RichHTMLPasteJS(opts.DescriptionHTML))
	if err != nil {
		return spec, fmt.Errorf("paste rich HTML description: %w", err)
	}
	resBytes, _ := json.Marshal(pasteRes)
	fmt.Printf("[publish-makerworld] Rich HTML description applied: %s\n", string(resBytes))
	time.Sleep(800 * time.Millisecond)

	// Step 5: Save to draft (or Publish when explicitly requested).
	btnPattern := "Save to draft"
	if opts.Publish {
		btnPattern = "^Publish$"
	}
	clicked := false
	btnDeadline := time.Now().Add(12 * time.Second)
	for time.Now().Before(btnDeadline) {
		pumpCompositor()
		if cdp.evalBool(ctx, fmt.Sprintf(`(() => {
			const re = new RegExp(%q, "i");
			const btn = Array.from(document.querySelectorAll("button")).find(b => re.test((b.innerText || b.textContent || "").trim()) && !b.disabled);
			if (!btn) return false;
			btn.scrollIntoView({ block: "center" });
			btn.click();
			return true;
		})()`, btnPattern)) {
			clicked = true
			break
		}
		time.Sleep(400 * time.Millisecond)
	}
	if !clicked {
		return spec, fmt.Errorf("could not find enabled %q button on page", btnPattern)
	}
	if opts.Publish {
		pubDeadline := time.Now().Add(18 * time.Second)
		for time.Now().Before(pubDeadline) {
			time.Sleep(800 * time.Millisecond)
			pumpCompositor()
			// Confirm any publish confirmation dialog (including MakerWorld's "Model Data Changed?" modal
			// when replacing .3mf/.scad files on an already-published model):
			noteJSON, _ := json.Marshal(strings.TrimSpace(opts.ChangelogNote))
			_ = cdp.evalBool(ctx, fmt.Sprintf(`(() => {
				const dlg = document.querySelector('[role="dialog"]');
				if (dlg) {
					const ta = dlg.querySelector('textarea');
					if (ta && !ta.value.trim()) {
						const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
						if (setter) {
							ta.focus();
							setter.call(ta, %s || "Updated 3MF plates and OpenSCAD model geometry.");
							ta.dispatchEvent(new Event("input", { bubbles: true }));
							ta.dispatchEvent(new Event("change", { bubbles: true }));
						}
					}
					const dlgBtn = Array.from(dlg.querySelectorAll('button')).find(b => /^(Confirm|Continue|Publish Now|OK)$/i.test((b.textContent || '').trim()) && !b.disabled);
					if (dlgBtn) { dlgBtn.click(); return true; }
				}
				const btn = Array.from(document.querySelectorAll('button')).find(b => /^(Confirm|Continue|Publish Now|OK)$/i.test((b.textContent || '').trim()) && !b.disabled);
				if (btn) { btn.click(); return true; }
				const find = %s;
				const confirmBtn = find("^(Confirm|Continue|Publish Now|OK)$");
				if (confirmBtn) { confirmBtn.click(); return true; }
				return false;
			})()`, string(noteJSON), findVisibleAction))
			u, _ := cdp.evalString(ctx, `window.location.href`)
			if !strings.Contains(u, "/drafts/") && !strings.HasSuffix(u, "/edit") {
				break
			}
		}
	} else {
		time.Sleep(3500 * time.Millisecond)
	}

	if strings.TrimSpace(opts.ScreenshotPath) != "" {
		_ = cdp.evalBool(ctx, `(() => {
			const ed = document.querySelector('.ck-editor__editable[contenteditable="true"], [contenteditable="true"]');
			if (ed) ed.scrollIntoView({ block: "center" });
			return true;
		})()`)
		time.Sleep(400 * time.Millisecond)
		if rawShot, shotErr := cdp.call(ctx, "Page.captureScreenshot", map[string]any{"format": "png"}); shotErr == nil {
			var parsed struct {
				Data []byte `json:"data"`
			}
			if json.Unmarshal(rawShot, &parsed) == nil && len(parsed.Data) > 0 {
				_ = os.MkdirAll(filepath.Dir(opts.ScreenshotPath), 0o755)
				_ = os.WriteFile(opts.ScreenshotPath, parsed.Data, 0o644)
				fmt.Printf("[publish-makerworld] Saved CDP screenshot to %s\n", opts.ScreenshotPath)
			}
		}
	}

	finalURL, _ := cdp.evalString(ctx, `window.location.href`)
	if opts.Publish && (strings.Contains(finalURL, "/drafts/") || strings.HasSuffix(finalURL, "/edit")) {
		return spec, fmt.Errorf("publish did not complete (remained on %s)", finalURL)
	}
	if m := draftIDRegex.FindStringSubmatch(finalURL); len(m) == 2 {
		spec.DraftID = m[1]
	}
	if m := modelURLRegex.FindString(finalURL); m != "" {
		spec.ModelURL = m
	}
	fmt.Printf("[publish-makerworld] Saved cleanly (%s)\n", finalURL)
	return spec, nil
}

// PrintProfileOptions configures uploading a Bambu Studio Print Profile `.3mf` onto a published MakerWorld model.
type PrintProfileOptions struct {
	CDPEndpoint     string
	CaseDir         string
	Profile3MFPath  string
	ProfileTitle    string
	ProfileDescHTML string
	Publish         bool
}

// UploadPrintProfileOverCDP attaches a Bambu Studio `.3mf` Print Profile, sets its title, real print photo,
// and description, checks the guideline box, and saves or publishes it on MakerWorld.
func UploadPrintProfileOverCDP(spec MakerWorldSpec, opts PrintProfileOptions) error {
	m := regexp.MustCompile(`/models/(\d+)`).FindStringSubmatch(spec.ModelURL)
	if len(m) != 2 {
		return fmt.Errorf("upload-profile requires a published modelUrl in makerworld.json (got %q)", spec.ModelURL)
	}
	designID := m[1]
	abs3MF, err := filepath.Abs(opts.Profile3MFPath)
	if err != nil {
		return err
	}
	if st, statErr := os.Stat(abs3MF); statErr != nil || st.Size() == 0 {
		return fmt.Errorf("print profile 3mf missing or empty: %s", abs3MF)
	}

	ctx := context.Background()
	cdp, _, err := connectMakerWorldCDP(ctx, opts.CDPEndpoint)
	if err != nil {
		return err
	}
	defer cdp.close()

	pumpCompositor := func() {
		_, _ = cdp.call(ctx, "Page.captureScreenshot", map[string]any{"format": "jpeg", "quality": 5})
	}

	targetURL := fmt.Sprintf("https://makerworld.com/en/my/profiles/publish?designId=%s", designID)
	if strings.TrimSpace(spec.ModelURL) != "" {
		if _, navErr := cdp.call(ctx, "Page.navigate", map[string]any{"url": spec.ModelURL}); navErr == nil {
			time.Sleep(2200 * time.Millisecond)
			pumpCompositor()
			profID, _ := cdp.evalString(ctx, `(() => {
				try {
					const el = document.getElementById("__NEXT_DATA__");
					const d = JSON.parse(el ? el.textContent || "{}" : "{}");
					const insts = d?.props?.pageProps?.design?.instances || [];
					return insts.length > 0 && insts[0].id ? String(insts[0].id) : "";
				} catch (_) {
					return "";
				}
			})()`)
			if strings.TrimSpace(profID) != "" {
				targetURL = fmt.Sprintf("https://makerworld.com/en/my/profiles/%s/edit", strings.TrimSpace(profID))
			}
		}
	}
	fmt.Printf("[publish-makerworld] Navigating to %s ...\n", targetURL)
	if _, err := cdp.call(ctx, "Page.navigate", map[string]any{"url": targetURL}); err != nil {
		return err
	}
	time.Sleep(2500 * time.Millisecond)
	pumpCompositor()
	time.Sleep(1500 * time.Millisecond)

	// Dismiss any onboarding "Got it" or cookie button.
	_ = cdp.evalBool(ctx, `(() => {
		for (const b of Array.from(document.querySelectorAll('button'))) {
			if (/^(Got it|Reject All|Accept All)$/i.test((b.innerText || '').trim())) b.click();
		}
		return true;
	})()`)

	// 1. Attach the Bambu Studio .3mf file and wait for Print Plates (N >= 1) to parse.
	isProfileEdit := strings.HasSuffix(targetURL, "/edit")
	if err := cdp.setFilesOnJSInput(ctx, `document.querySelector('input[type="file"][accept=".3mf"]')`, []string{abs3MF}); err != nil {
		return fmt.Errorf("attach print profile 3mf: %w", err)
	}
	fmt.Printf("[publish-makerworld] Attached %s; waiting for MakerWorld plate parser...\n", filepath.Base(abs3MF))
	if isProfileEdit {
		time.Sleep(5 * time.Second)
	}

	plateCount := 0
	parseDeadline := time.Now().Add(30 * time.Second)
	for time.Now().Before(parseDeadline) {
		pumpCompositor()
		busy := cdp.evalBool(ctx, `(() => {
			const pb = document.querySelector('[role="progressbar"]');
			if (pb && pb.getBoundingClientRect().width > 0) return true;
			return /\b(Uploading|Parsing)\b/i.test(document.body.innerText);
		})()`)
		if !busy {
			s, _ := cdp.evalString(ctx, `(() => {
				const m = document.body.innerText.match(/Print Plates\s*\(\s*(\d+)\s*\)/i);
				return m ? m[1] : "0";
			})()`)
			_, _ = fmt.Sscanf(strings.TrimSpace(s), "%d", &plateCount)
			if plateCount >= 1 {
				break
			}
		}
		time.Sleep(500 * time.Millisecond)
	}
	if plateCount < 1 {
		return fmt.Errorf("MakerWorld reported Print Plates (0) after uploading %s", abs3MF)
	}
	fmt.Printf("[publish-makerworld] Parsed Print Plates (%d)\n", plateCount)

	// 2. Set Print Profile Name (`input[name="profileTitle"]`).
	if strings.TrimSpace(opts.ProfileTitle) != "" {
		if len([]rune(opts.ProfileTitle)) > 60 {
			return fmt.Errorf("profileTitle exceeds MakerWorld 60-char limit (%d chars): %q", len([]rune(opts.ProfileTitle)), opts.ProfileTitle)
		}
		titleJSON, _ := json.Marshal(opts.ProfileTitle)
		_ = cdp.evalBool(ctx, fmt.Sprintf(`(() => {
			const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
			const inp = document.querySelector('input[name="profileTitle"]');
			if (!inp || !setter) return false;
			inp.scrollIntoView({ block: "center" });
			inp.focus();
			setter.call(inp, %s);
			inp.dispatchEvent(new Event("input", { bubbles: true }));
			inp.dispatchEvent(new Event("change", { bubbles: true }));
			inp.blur();
			return true;
		})()`, string(titleJSON)))
	}

	// 3. Attach at least one real printed photo (`spec.Cover4x3` or `spec.RealLifePhotos[0]`) to Print Profile Pictures if none attached yet.
	if !cdp.evalBool(ctx, `/Print Profile Pictures\s*\(\s*[1-9]\d*\s*\//i.test(document.body.innerText)`) {
		photoRel := spec.Cover4x3
		if len(spec.RealLifePhotos) > 0 {
			photoRel = spec.RealLifePhotos[0]
		}
		photoAbs, err := resolveAbsFiles(opts.CaseDir, []string{photoRel})
		if err != nil {
			return err
		}
		if err := cdp.setFilesOnJSInput(ctx, `(() => {
			const inputs = Array.from(document.querySelectorAll('input[type="file"]')).filter(i => i.accept !== ".3mf" && /image|\.jpg|\.png/i.test(i.accept || ""));
			return inputs.find(i => /Add Photo|Print Profile Pictures/i.test(i.parentElement?.parentElement?.innerText || "")) || inputs[0] || null;
		})()`, photoAbs); err != nil {
			return fmt.Errorf("attach print profile photo: %w", err)
		}
		picWait := time.Now().Add(20 * time.Second)
		for time.Now().Before(picWait) {
			pumpCompositor()
			_ = cdp.evalBool(ctx, `(() => {
				const btn = Array.from(document.querySelectorAll('button')).find(b => /^(Submit|Confirm)$/i.test((b.innerText || '').trim()) && !b.disabled);
				if (btn) { btn.click(); return true; }
				return false;
			})()`)
			if cdp.evalBool(ctx, `/Print Profile Pictures\s*\(\s*[1-9]\d*\s*\//i.test(document.body.innerText)`) {
				break
			}
			time.Sleep(400 * time.Millisecond)
		}
		time.Sleep(600 * time.Millisecond)
	}

	// 4. Set Print Profile Description via CKEditor 5 if present.
	if strings.TrimSpace(opts.ProfileDescHTML) != "" {
		_, _ = cdp.evalValue(ctx, RichHTMLPasteJS(opts.ProfileDescHTML))
		time.Sleep(400 * time.Millisecond)
	}

	// 5. Check the Print Profile Guidelines acknowledgement checkbox.
	_ = cdp.evalBool(ctx, `(() => {
		const cb = document.querySelector('input[type="checkbox"][name="instanceSetting.isPrinterTested"]');
		if (cb && !cb.checked) {
			cb.scrollIntoView({ block: "center" });
			cb.click();
			return true;
		}
		return false;
	})()`)
	time.Sleep(400 * time.Millisecond)

	// 6. Click Save to draft or Publish.
	btnPattern := "Save to draft"
	if opts.Publish {
		btnPattern = "^Publish$"
	}
	clicked := false
	btnWait := time.Now().Add(12 * time.Second)
	for time.Now().Before(btnWait) {
		pumpCompositor()
		if cdp.evalBool(ctx, fmt.Sprintf(`(() => {
			const re = new RegExp(%q, "i");
			const btn = Array.from(document.querySelectorAll("button")).find(b => re.test((b.innerText || b.textContent || "").trim()) && !b.disabled);
			if (!btn) return false;
			btn.scrollIntoView({ block: "center" });
			btn.click();
			return true;
		})()`, btnPattern)) {
			clicked = true
			break
		}
		time.Sleep(400 * time.Millisecond)
	}
	if !clicked {
		return fmt.Errorf("could not find enabled %q button on Print Profile page", btnPattern)
	}

	if opts.Publish {
		pubWait := time.Now().Add(20 * time.Second)
		for time.Now().Before(pubWait) {
			time.Sleep(700 * time.Millisecond)
			pumpCompositor()
			_ = cdp.evalBool(ctx, `(() => {
				const dlg = document.querySelector('[role="dialog"]');
				if (dlg) {
					const ta = dlg.querySelector('textarea');
					if (ta && !ta.value.trim()) {
						const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
						if (setter) {
							ta.focus();
							setter.call(ta, "Updated Bambu Lab X1C 0.4 mm PLA plates with standardized -fpc, -pcb, -ceramic, and -sma names.");
							ta.dispatchEvent(new Event("input", { bubbles: true }));
							ta.dispatchEvent(new Event("change", { bubbles: true }));
						}
					}
					const dlgBtn = Array.from(dlg.querySelectorAll('button')).find(b => /^(Confirm|Continue|Publish Now|OK)$/i.test((b.textContent || '').trim()) && !b.disabled);
					if (dlgBtn) { dlgBtn.click(); return true; }
				}
				const btn = Array.from(document.querySelectorAll('button')).find(b => /^(Confirm|Continue|Publish Now|OK)$/i.test((b.textContent || '').trim()) && !b.disabled);
				if (btn) { btn.click(); return true; }
				return false;
			})()`)
			u, _ := cdp.evalString(ctx, `window.location.href`)
			if !strings.Contains(u, "/profiles/publish") && !strings.HasSuffix(u, "/edit") {
				break
			}
		}
	} else {
		time.Sleep(2500 * time.Millisecond)
	}

	finalURL, _ := cdp.evalString(ctx, `window.location.href`)
	if opts.Publish && (strings.Contains(finalURL, "/profiles/publish") || strings.HasSuffix(finalURL, "/edit")) {
		return fmt.Errorf("print profile publish did not complete (remained on %s)", finalURL)
	}
	fmt.Printf("[publish-makerworld] Print Profile published cleanly (%s)\n", finalURL)
	return nil
}
