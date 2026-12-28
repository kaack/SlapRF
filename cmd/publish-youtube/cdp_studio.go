package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"

	"slaprf/internal/tutorialspec"
)

// LaunchVisibleChromeWithCDP spawns a regular (non-headless, non-automated) desktop Chrome window
// with remote debugging enabled on `port` and a persistent profile directory so Google Sign-In works
// cleanly without "--enable-automation" flags and preserves login across future sessions.
func LaunchVisibleChromeWithCDP(port int, profileDir, startURL string) error {
	if strings.TrimSpace(profileDir) == "" {
		profileDir = filepath.Join(defaultConfigDir(), "chrome-youtube-profile")
	}
	if err := os.MkdirAll(profileDir, 0o700); err != nil {
		return err
	}
	chromeBin := findDesktopChromeBinary()
	if chromeBin == "" {
		return fmt.Errorf("could not locate google-chrome or chromium binary on PATH")
	}
	if strings.TrimSpace(startURL) == "" {
		startURL = "https://studio.youtube.com"
	}

	checkURL := fmt.Sprintf("http://127.0.0.1:%d/json/version", port)
	if resp, err := http.Get(checkURL); err == nil {
		resp.Body.Close()
		if resp.StatusCode == http.StatusOK {
			fmt.Printf("[publish-youtube] Chrome CDP already active at http://127.0.0.1:%d\n", port)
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
	cmd.Stdout = discardWriter{}
	cmd.Stderr = discardWriter{}
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("start %s: %w", chromeBin, err)
	}

	deadline := time.Now().Add(12 * time.Second)
	for time.Now().Before(deadline) {
		if resp, err := http.Get(checkURL); err == nil {
			resp.Body.Close()
			if resp.StatusCode == http.StatusOK {
				fmt.Printf("[publish-youtube] Launched visible Chrome (PID %d) with CDP at http://127.0.0.1:%d\n", cmd.Process.Pid, port)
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

// ---------------------------------------------------------------------------
// Direct Page-Target CDP Client (`github.com/coder/websocket`)
// Connects straight to the `studio.youtube.com` page target without touching
// Chrome's omnibox/extension targets, so it connects in ~2ms with zero hangs.
// ---------------------------------------------------------------------------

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

func connectStudioCDPPage(ctx context.Context, cdpEndpoint string) (*cdpPageClient, cdpTargetInfo, error) {
	base := strings.TrimRight(strings.TrimSpace(cdpEndpoint), "/")
	if !strings.HasPrefix(base, "http://") && !strings.HasPrefix(base, "https://") {
		base = "http://" + base
	}
	var ver struct {
		WebSocketDebuggerURL string `json:"webSocketDebuggerUrl"`
	}
	vResp, err := http.Get(base + "/json/version")
	if err != nil {
		return nil, cdpTargetInfo{}, fmt.Errorf("fetch %s/json/version: %w", base, err)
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
		if targets[i].Type == "page" && strings.Contains(targets[i].URL, "studio.youtube.com") {
			chosen = &targets[i]
			break
		}
	}
	if chosen == nil {
		for i := range targets {
			if targets[i].Type == "page" && !strings.HasPrefix(targets[i].URL, "chrome://") {
				chosen = &targets[i]
				break
			}
		}
	}
	if chosen == nil {
		return nil, cdpTargetInfo{}, fmt.Errorf("no open page tab found on %s (open https://studio.youtube.com in that Chrome window)", base)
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

	if _, err := c.call(ctx, "Page.enable", nil); err != nil {
		ws.CloseNow()
		return nil, *chosen, err
	}
	if _, err := c.call(ctx, "DOM.enable", nil); err != nil {
		ws.CloseNow()
		return nil, *chosen, err
	}
	if _, err := c.call(ctx, "Runtime.enable", nil); err != nil {
		ws.CloseNow()
		return nil, *chosen, err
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
		if env.Method == "Page.javascriptDialogOpening" && sessionID != "" {
			ackID := c.nextID.Add(1)
			ackBytes, _ := json.Marshal(map[string]any{
				"id":        ackID,
				"sessionId": sessionID,
				"method":    "Page.handleJavaScriptDialog",
				"params":    map[string]any{"accept": true},
			})
			_ = c.conn.Write(callCtx, websocket.MessageText, ackBytes)
			continue
		}
		if env.ID != id {
			continue // asynchronous CDP event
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
	})
	if err != nil {
		return nil, err
	}
	var parsed struct {
		Result struct {
			Type  string `json:"type"`
			Value any    `json:"value"`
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

func (c *cdpPageClient) setFileInputBySelector(ctx context.Context, selector, absPath string) error {
	selJSON, _ := json.Marshal(selector)
	res, err := c.call(ctx, "Runtime.evaluate", map[string]any{
		"expression":    fmt.Sprintf(`document.querySelector(%s)`, string(selJSON)),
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
		return fmt.Errorf("file input %s not found in DOM", selector)
	}
	_, err = c.call(ctx, "DOM.setFileInputFiles", map[string]any{
		"files":    []string{absPath},
		"objectId": parsed.Result.ObjectID,
	})
	return err
}

func (c *cdpPageClient) fillContentEditable(ctx context.Context, selector, text string) error {
	selJSON, _ := json.Marshal(selector)
	txtJSON, _ := json.Marshal(text)
	deadline := time.Now().Add(20 * time.Second)
	for time.Now().Before(deadline) {
		ok := c.evalBool(ctx, fmt.Sprintf(`(() => {
			const el = document.querySelector(%s);
			if (!el || el.offsetParent === null) return false;
			el.textContent = %s;
			el.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText' }));
			el.dispatchEvent(new Event('change', { bubbles: true }));
			return true;
		})()`, string(selJSON), string(txtJSON)))
		if ok {
			time.Sleep(200 * time.Millisecond)
			return nil
		}
		time.Sleep(350 * time.Millisecond)
	}
	return fmt.Errorf("timed out waiting for visible textbox %s", selector)
}

// ExecutePublishOverCDP connects directly to the `studio.youtube.com` tab over CDP WebSocket
// and publishes all target tutorials (or replaces an existing tutorial with `-replace`).
func ExecutePublishOverCDP(
	cdpEndpoint, tutorialsDir, mediaDir, webOut, docsOut, onlyID, replaceID, privacy, expectHandle string,
) error {
	suite, err := tutorialspec.LoadSuite(tutorialsDir)
	if err != nil {
		return err
	}
	privacyUpper := strings.ToUpper(strings.TrimSpace(privacy))
	if privacyUpper != "PUBLIC" && privacyUpper != "UNLISTED" && privacyUpper != "PRIVATE" {
		return fmt.Errorf("invalid -privacy %q (expected public, unlisted, or private)", privacy)
	}

	isReplace := strings.TrimSpace(replaceID) != ""
	targetID := strings.TrimSpace(replaceID)
	if !isReplace {
		targetID = strings.TrimSpace(onlyID)
	}
	if targetID != "" {
		found := false
		for _, v := range suite.Videos {
			if v.ID == targetID {
				found = true
				break
			}
		}
		if !found {
			return fmt.Errorf("unknown tutorial id %q in %s/catalog.json", targetID, tutorialsDir)
		}
	}

	ctx := context.Background()
	cdp, targetInfo, err := connectStudioCDPPage(ctx, cdpEndpoint)
	if err != nil {
		return err
	}
	defer cdp.close()

	if !strings.Contains(targetInfo.URL, "studio.youtube.com") {
		_, _ = cdp.call(ctx, "Page.navigate", map[string]any{"url": "https://studio.youtube.com"})
		time.Sleep(3500 * time.Millisecond)
	}
	curURL, _ := cdp.evalString(ctx, `location.href`)
	if strings.Contains(curURL, "accounts.google.com") {
		return errors.New("Chrome tab is on Google Sign-In — please finish signing in to @SlapRF in that Chrome window and re-run")
	}

	if want := strings.TrimPrefix(strings.ToLower(strings.TrimSpace(expectHandle)), "@"); want != "" {
		bodyLower, _ := cdp.evalString(ctx, `(document.body ? document.body.innerText : '').toLowerCase()`)
		if !strings.Contains(bodyLower, want) && !strings.Contains(curURL, "UCjarMkKGSPgd39sAWKGQvLw") {
			return fmt.Errorf("active YouTube Studio tab (%s) does not appear to be channel %s — switch to %s in Chrome and re-run", curURL, expectHandle, expectHandle)
		}
	}

	for idx, v := range suite.Videos {
		if targetID != "" && v.ID != targetID {
			continue
		}
		oldVideoID := strings.TrimSpace(v.YouTubeVideoID)
		if !isReplace && oldVideoID != "" {
			fmt.Printf("[publish-youtube/cdp] [%d/%d] %s already published (%s) — skipping\n", idx+1, len(suite.Videos), v.ID, oldVideoID)
			continue
		}

		absMP4, err := filepath.Abs(filepath.Join(mediaDir, v.OutputFile))
		if err != nil {
			return err
		}
		if _, err := os.Stat(absMP4); err != nil {
			return fmt.Errorf("missing MP4 for %s at %s: %w", v.ID, absMP4, err)
		}
		var absThumb string
		if strings.TrimSpace(v.ThumbnailFile) != "" {
			if p, err := filepath.Abs(filepath.Join(mediaDir, v.ThumbnailFile)); err == nil {
				if _, sErr := os.Stat(p); sErr == nil {
					absThumb = p
				}
			}
		}

		title := BuildYouTubeTitle(v)
		desc := BuildYouTubeDescription(v)
		fmt.Printf("[publish-youtube/cdp] [%d/%d] Uploading %s (%s, privacy=%s)...\n", idx+1, len(suite.Videos), v.ID, filepath.Base(absMP4), privacyUpper)

		plTitle := defaultPlaylistTitle
		if privacyUpper != "PUBLIC" {
			plTitle = ""
		}
		newVideoID, thumbOK, err := uploadSingleVideoDirectCDP(ctx, cdp, absMP4, absThumb, title, desc, plTitle, privacyUpper)
		if err != nil {
			return fmt.Errorf("upload %s: %w", v.ID, err)
		}
		fmt.Printf("[publish-youtube/cdp] [%d/%d] Published %s -> https://youtu.be/%s (thumbnail=%v)\n",
			idx+1, len(suite.Videos), v.ID, newVideoID, thumbOK)

		if isReplace && oldVideoID != "" && oldVideoID != newVideoID {
			if uErr := markVideoUnlistedDirectCDP(ctx, cdp, oldVideoID); uErr != nil {
				fmt.Printf("[publish-youtube/cdp] Warning: could not mark superseded video %s Unlisted automatically: %v\n", oldVideoID, uErr)
			} else {
				fmt.Printf("[publish-youtube/cdp] Marked superseded video https://youtu.be/%s as Unlisted\n", oldVideoID)
			}
		}

		v.YouTubeVideoID = newVideoID
		if err := tutorialspec.SaveVideo(tutorialsDir, v); err != nil {
			return fmt.Errorf("save %s/video.json: %w", v.ID, err)
		}
		if err := tutorialspec.SyncPublicCatalogs(tutorialsDir, webOut, docsOut); err != nil {
			return fmt.Errorf("sync public catalogs: %w", err)
		}
	}

	return tutorialspec.SyncPublicCatalogs(tutorialsDir, webOut, docsOut)
}

func dismissOpenStudioDialogs(ctx context.Context, cdp *cdpPageClient) {
	_, _ = cdp.evalValue(ctx, `(() => {
		const sels = [
			'ytcp-video-share-dialog #close-button',
			'ytcp-uploads-still-processing-dialog #close-button',
			'ytcp-feature-eligibility-verification-dialog #close-button',
			'ytcp-uploads-dialog #close-button'
		];
		for (const s of sels) {
			const el = document.querySelector(s);
			if (el && el.offsetParent !== null) el.click();
		}
	})()`)
	time.Sleep(450 * time.Millisecond)
}

func uploadSingleVideoDirectCDP(
	ctx context.Context,
	cdp *cdpPageClient,
	absMP4, absThumb, title, description, playlistTitle, privacyUpper string,
) (string, bool, error) {
	dismissOpenStudioDialogs(ctx, cdp)

	// 1. Open Upload videos dialog (using `?d=ud` direct upload URL + Create -> Upload videos fallback).
	fileSel := `ytcp-uploads-file-picker input[type="file"], input[name="Filedata"]`
	var setErr error
	for openTry := 0; openTry < 3; openTry++ {
		hasFileInput := cdp.evalBool(ctx, `Boolean(document.querySelector("ytcp-uploads-file-picker input[type='file'], input[name='Filedata']"))`)
		if !hasFileInput {
			curURL, _ := cdp.evalString(ctx, `location.href`)
			chMatch := ""
			if idx := strings.Index(curURL, "/channel/"); idx >= 0 {
				rest := curURL[idx+len("/channel/"):]
				if slash := strings.IndexByte(rest, '/'); slash >= 0 {
					chMatch = rest[:slash]
				} else if q := strings.IndexByte(rest, '?'); q >= 0 {
					chMatch = rest[:q]
				} else {
					chMatch = rest
				}
			}
			if chMatch == "" {
				chMatch = "UCjarMkKGSPgd39sAWKGQvLw"
			}
			uploadNavURL := fmt.Sprintf("https://studio.youtube.com/channel/%s/videos/upload?d=ud", chMatch)
			_, _ = cdp.call(ctx, "Page.navigate", map[string]any{"url": uploadNavURL})
			time.Sleep(3200 * time.Millisecond)

			if !cdp.evalBool(ctx, `Boolean(document.querySelector("ytcp-uploads-file-picker input[type='file'], input[name='Filedata']"))`) {
				_ = cdp.evalBool(ctx, `(() => {
					const direct = document.querySelector("button[aria-label='Upload videos'], ytcp-button#upload-icon button, ytcp-button#upload-icon, ytcp-button#upload-button button, ytcp-button#upload-button");
					if (direct && direct.offsetParent !== null) { direct.click(); return true; }
					const create = document.querySelector("button[aria-label='Create'], ytcp-button#create-icon button, #create-icon");
					if (create) { create.click(); return true; }
					return false;
				})()`)
				time.Sleep(700 * time.Millisecond)
				_, _ = cdp.evalValue(ctx, `(() => {
					const items = Array.from(document.querySelectorAll("tp-yt-paper-item, ytcp-text-menu-item, [role='menuitem'], #text-item-0"));
					const up = items.find(el => el.offsetParent !== null && /upload video/i.test(el.innerText || ''));
					if (up) up.click();
				})()`)
			}
		}
		for attempt := 0; attempt < 15; attempt++ {
			if err := cdp.setFileInputBySelector(ctx, fileSel, absMP4); err == nil {
				setErr = nil
				break
			} else {
				setErr = err
			}
			time.Sleep(400 * time.Millisecond)
		}
		if setErr == nil {
			break
		}
	}
	if setErr != nil {
		return "", false, fmt.Errorf("set upload file input (%s): %w", filepath.Base(absMP4), setErr)
	}

	// 2. Wait up to 45s for the upload metadata form (`#title-textarea #textbox`) to appear.
	titleSel := `ytcp-uploads-dialog #title-textarea #textbox, ytcp-video-title #textbox`
	formReady := false
	for i := 0; i < 90; i++ {
		if cdp.evalBool(ctx, fmt.Sprintf(`(() => { const el = document.querySelector(%q); return Boolean(el && el.offsetParent !== null); })()`, titleSel)) {
			formReady = true
			break
		}
		time.Sleep(500 * time.Millisecond)
	}
	if !formReady {
		diag, _ := cdp.evalString(ctx, `(document.querySelector('ytcp-uploads-dialog') || document.body).innerText.slice(0, 300)`)
		return "", false, fmt.Errorf("upload metadata form did not open (page message: %s)", truncateOneLine(diag, 220))
	}
	time.Sleep(800 * time.Millisecond)

	// Extract 11-char YouTube video ID from the upload dialog.
	videoID := waitExtractVideoIDDirectCDP(ctx, cdp, 25*time.Second)

	// 3. Fill Title (textbox[0]) and Description (textbox[1]) directly via textContent + InputEvent.
	tJSON, _ := json.Marshal(title)
	dJSON, _ := json.Marshal(description)
	filledBoth := cdp.evalBool(ctx, fmt.Sprintf(`(() => {
		const boxes = document.querySelectorAll('ytcp-uploads-dialog #textbox');
		if (boxes.length < 2) return false;
		boxes[0].textContent = %s;
		boxes[0].dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText' }));
		boxes[0].dispatchEvent(new Event('change', { bubbles: true }));
		boxes[1].textContent = %s;
		boxes[1].dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText' }));
		boxes[1].dispatchEvent(new Event('change', { bubbles: true }));
		return true;
	})()`, string(tJSON), string(dJSON)))
	if !filledBoth {
		return "", false, errors.New("could not locate title and description #textbox elements in upload dialog")
	}
	time.Sleep(350 * time.Millisecond)

	// 4. Upload Custom Thumbnail (`ytcp-thumbnail-uploader input#file-loader`) and wait for upload to finish.
	thumbOK := false
	if absThumb != "" {
		thumbSel := `ytcp-uploads-dialog ytcp-thumbnail-uploader input#file-loader, ytcp-uploads-dialog input#file-loader[accept*="image"], ytcp-uploads-dialog ytcp-thumbnails-compact-editor-uploader input[type="file"], ytcp-uploads-dialog input#file-loader`
		if err := cdp.setFileInputBySelector(ctx, thumbSel, absThumb); err == nil {
			for w := 0; w < 30; w++ {
				time.Sleep(500 * time.Millisecond)
				state := cdp.evalBool(ctx, `(() => {
					const d = document.querySelector('ytcp-feature-eligibility-verification-dialog');
					if (d && d.offsetParent !== null) {
						const cb = d.querySelector('#close-button button, #close-button, button[aria-label="Close"]');
						if (cb) cb.click();
						return false;
					}
					const ed = document.querySelector('ytcp-uploads-dialog ytcp-video-thumbnail-editor');
					const txt = ed ? (ed.innerText || '') : '';
					return Boolean(ed && !txt.includes('Uploading') && !txt.includes('Upload file'));
				})()`)
				if state {
					thumbOK = true
					break
				}
			}
		}
	}

	// 5. Select `SlapRF Tutorials` playlist.
	if playlistTitle != "" {
		openedPL := cdp.evalBool(ctx, `(() => {
			const trig = document.querySelector('ytcp-uploads-dialog ytcp-video-metadata-playlists ytcp-text-dropdown-trigger');
			if (!trig) return false;
			trig.scrollIntoView({ block: 'center' });
			trig.click();
			return true;
		})()`)
		if openedPL {
			time.Sleep(850 * time.Millisecond)
			plJSON, _ := json.Marshal(playlistTitle)
			_, _ = cdp.evalValue(ctx, fmt.Sprintf(`(() => {
				const want = (%s).toLowerCase();
				const dlg = document.querySelector('ytcp-playlist-dialog') || document;
				const boxes = Array.from(dlg.querySelectorAll('tp-yt-paper-checkbox, ytcp-checkbox-lit, label'));
				for (const b of boxes) {
					if ((b.innerText || '').trim().toLowerCase() === want) {
						const checked = b.getAttribute('aria-checked') === 'true' || b.checked === true;
						if (!checked) b.click();
						break;
					}
				}
			})()`, string(plJSON)))
			time.Sleep(450 * time.Millisecond)
			_, _ = cdp.evalValue(ctx, `(() => {
				const done = document.querySelector('ytcp-playlist-dialog .done-button, ytcp-playlist-dialog #done-button');
				if (done) done.click();
			})()`)
			time.Sleep(500 * time.Millisecond)
		}
	}

	// 6. Select "No, it's not made for kids".
	clickedNotKids := cdp.evalBool(ctx, `(() => {
		const r = document.querySelector("ytcp-uploads-dialog tp-yt-paper-radio-button[name='VIDEO_MADE_FOR_KIDS_NOT_MFK']");
		if (!r) return false;
		r.scrollIntoView({ block: 'center' });
		r.click();
		return true;
	})()`)
	if !clickedNotKids {
		return "", thumbOK, errors.New("could not click VIDEO_MADE_FOR_KIDS_NOT_MFK radio button")
	}
	time.Sleep(400 * time.Millisecond)

	// 7. Click Next until Visibility radio (`PUBLIC` / `UNLISTED` / `PRIVATE`) is visible, then select it
	// and verify `aria-checked === "true"` (ensuring YouTube Studio never saves as a Private Draft).
	privJSON, _ := json.Marshal(privacyUpper)
	for step := 0; step < 5; step++ {
		visNow := cdp.evalBool(ctx, fmt.Sprintf(`(() => {
			const r = document.querySelector('ytcp-uploads-dialog tp-yt-paper-radio-button[name=' + %s + ']');
			return Boolean(r && r.offsetParent !== null);
		})()`, string(privJSON)))
		if visNow {
			break
		}
		_, _ = cdp.evalValue(ctx, `(() => {
			const n = document.querySelector('ytcp-uploads-dialog #next-button button, ytcp-uploads-dialog #next-button');
			if (n) n.click();
		})()`)
		time.Sleep(750 * time.Millisecond)
	}

	selectedVis := false
	for attempt := 0; attempt < 5; attempt++ {
		_ = clickRadioBulletViaTrustedMouse(ctx, cdp, `document.querySelector("ytcp-uploads-dialog tp-yt-paper-radio-button[name='SAVE_OR_PUBLISH']")`)
		time.Sleep(220 * time.Millisecond)
		_ = clickRadioBulletViaTrustedMouse(ctx, cdp, fmt.Sprintf(`document.querySelector('ytcp-uploads-dialog tp-yt-paper-radio-button[name=' + %s + ']')`, string(privJSON)))
		time.Sleep(300 * time.Millisecond)
		selectedVis = cdp.evalBool(ctx, fmt.Sprintf(`(() => {
			const r = document.querySelector('ytcp-uploads-dialog tp-yt-paper-radio-button[name=' + %s + ']');
			return Boolean(r && (r.getAttribute('aria-checked') === 'true' || r.checked === true));
		})()`, string(privJSON)))
		if selectedVis {
			break
		}
	}
	if !selectedVis {
		return "", thumbOK, fmt.Errorf("visibility radio %s did not become checked in upload dialog", privacyUpper)
	}
	time.Sleep(600 * time.Millisecond)

	if videoID == "" {
		videoID = waitExtractVideoIDDirectCDP(ctx, cdp, 10*time.Second)
	}
	if videoID == "" {
		return "", thumbOK, errors.New("could not extract 11-char YouTube videoId from upload dialog")
	}

	// 8. Wait until file transfer finishes and `#done-button` (Publish / Save) is enabled, then click it!
	waitDeadline := time.Now().Add(10 * time.Minute)
	for time.Now().Before(waitDeadline) {
		ready := cdp.evalBool(ctx, `(() => {
			const btn = document.querySelector('ytcp-uploads-dialog #done-button');
			if (!btn || btn.hasAttribute('disabled') || btn.getAttribute('aria-disabled') === 'true') return false;
			const prog = document.querySelector('ytcp-uploads-dialog ytcp-video-upload-progress');
			const txt = prog ? (prog.innerText || '').toLowerCase() : '';
			return !txt.includes('uploading ');
		})()`)
		if ready {
			break
		}
		time.Sleep(1000 * time.Millisecond)
	}

	doneRectRaw, _ := cdp.evalString(ctx, `JSON.stringify((() => {
		const btn = document.querySelector('ytcp-uploads-dialog #done-button button') || document.querySelector('ytcp-uploads-dialog #done-button');
		if (!btn) return {ok: false};
		const r = btn.getBoundingClientRect();
		return {ok: r.width > 0, x: r.left + r.width / 2, y: r.top + r.height / 2};
	})())`)
	var doneRect struct {
		OK bool    `json:"ok"`
		X  float64 `json:"x"`
		Y  float64 `json:"y"`
	}
	_ = json.Unmarshal([]byte(doneRectRaw), &doneRect)
	if !doneRect.OK {
		return "", thumbOK, errors.New("could not click Publish (#done-button)")
	}
	_, _ = cdp.call(ctx, "Input.dispatchMouseEvent", map[string]any{"type": "mouseMoved", "x": doneRect.X, "y": doneRect.Y})
	time.Sleep(40 * time.Millisecond)
	_, _ = cdp.call(ctx, "Input.dispatchMouseEvent", map[string]any{"type": "mousePressed", "x": doneRect.X, "y": doneRect.Y, "button": "left", "clickCount": 1})
	time.Sleep(60 * time.Millisecond)
	_, _ = cdp.call(ctx, "Input.dispatchMouseEvent", map[string]any{"type": "mouseReleased", "x": doneRect.X, "y": doneRect.Y, "button": "left", "clickCount": 1})

	// Wait for "Video published" (`ytcp-video-share-dialog`) or "Video processing" confirmation dialog,
	// plus public oEmbed 200 verification when publishing as PUBLIC so Studio's XHR finishes before exit.
	postDeadline := time.Now().Add(60 * time.Second)
	for time.Now().Before(postDeadline) {
		closedOrDone := cdp.evalBool(ctx, `(() => {
			const warnDlg = document.querySelector('ytcp-prechecks-warning-dialog tp-yt-paper-dialog[opened], ytcp-prechecks-warning-dialog #dialog[opened]');
			if (warnDlg && warnDlg.offsetParent !== null) {
				const pubAnyway = warnDlg.querySelector('#secondary-action-button button, #secondary-action-button');
				if (pubAnyway) pubAnyway.click();
				return false;
			}
			const closeBtn = document.querySelector('ytcp-video-share-dialog #close-button, ytcp-uploads-still-processing-dialog #close-button');
			if (closeBtn && closeBtn.offsetParent !== null) {
				closeBtn.click();
				return true;
			}
			const up = document.querySelector('ytcp-uploads-dialog');
			return !up || up.offsetParent === null;
		})()`)
		if closedOrDone {
			break
		}
		time.Sleep(700 * time.Millisecond)
	}
	if privacyUpper == "PUBLIC" || privacyUpper == "UNLISTED" {
		oembedOK := waitVideoOEmbedOK(videoID, 12*time.Second)
		if !oembedOK {
			fmt.Printf("[publish-youtube/cdp] Video %s still in Draft after dialog close; finalizing %s visibility on /video/%s/edit...\n", videoID, privacyUpper, videoID)
			if err := setVideoVisibilityDirectCDP(ctx, cdp, videoID, privacyUpper); err != nil {
				return videoID, thumbOK, fmt.Errorf("finalize %s visibility for %s: %w", privacyUpper, videoID, err)
			}
		}
	}
	time.Sleep(1000 * time.Millisecond)
	dismissOpenStudioDialogs(ctx, cdp)
	return videoID, thumbOK, nil
}

func waitVideoOEmbedOK(videoID string, timeout time.Duration) bool {
	oembedURL := "https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=" + videoID + "&format=json"
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if resp, err := http.Get(oembedURL); err == nil {
			resp.Body.Close()
			if resp.StatusCode == http.StatusOK {
				return true
			}
		}
		time.Sleep(900 * time.Millisecond)
	}
	return false
}

func waitExtractVideoIDDirectCDP(ctx context.Context, cdp *cdpPageClient, timeout time.Duration) string {
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		id, err := cdp.evalString(ctx, `(() => {
			const root = document.querySelector('ytcp-uploads-dialog') || document;
			const anchors = Array.from(root.querySelectorAll('a[href]'));
			for (const a of anchors) {
				const h = a.getAttribute('href') || a.href || '';
				const m = h.match(/(?:youtu\.be\/|watch\?v=|\/video\/)([A-Za-z0-9_-]{11})/);
				if (m) return m[1];
			}
			const txt = root.innerText || '';
			const tm = txt.match(/youtu\.be\/([A-Za-z0-9_-]{11})/);
			return tm ? tm[1] : '';
		})()`)
		if err == nil && len(strings.TrimSpace(id)) == 11 {
			return strings.TrimSpace(id)
		}
		time.Sleep(400 * time.Millisecond)
	}
	return ""
}

func markVideoUnlistedDirectCDP(ctx context.Context, cdp *cdpPageClient, oldVideoID string) error {
	return setVideoVisibilityDirectCDP(ctx, cdp, oldVideoID, "UNLISTED")
}

// ExecuteSetVideoPrivacyOverCDP updates visibility (PUBLIC, UNLISTED, PRIVATE) or finalizes a Studio Draft
// on an existing YouTube video over CDP and verifies oEmbed HTTP 200 for PUBLIC/UNLISTED.
func ExecuteSetVideoPrivacyOverCDP(cdpEndpoint, videoID, privacy, expectHandle string) error {
	privacyUpper := strings.ToUpper(strings.TrimSpace(privacy))
	if privacyUpper != "PUBLIC" && privacyUpper != "UNLISTED" && privacyUpper != "PRIVATE" {
		return fmt.Errorf("invalid -privacy %q (expected public, unlisted, or private)", privacy)
	}
	ctx := context.Background()
	cdp, _, err := connectStudioCDPPage(ctx, strings.TrimSpace(cdpEndpoint))
	if err != nil {
		return err
	}
	defer cdp.close()
	if err := setVideoVisibilityDirectCDP(ctx, cdp, strings.TrimSpace(videoID), privacyUpper); err != nil {
		return err
	}
	fmt.Printf("[publish-youtube/cdp] Set https://youtu.be/%s visibility -> %s\n", strings.TrimSpace(videoID), privacyUpper)
	return nil
}

func clickSelectorViaTrustedMouse(ctx context.Context, cdp *cdpPageClient, selectorJS string) bool {
	raw, err := cdp.evalString(ctx, fmt.Sprintf(`JSON.stringify((() => {
		const el = (%s);
		if (!el) return {ok: false};
		el.scrollIntoView({ block: 'center' });
		const r = el.getBoundingClientRect();
		return {ok: r.width > 0 && r.height > 0, x: r.left + r.width / 2, y: r.top + r.height / 2};
	})())`, selectorJS))
	if err != nil {
		return false
	}
	var pt struct {
		OK bool    `json:"ok"`
		X  float64 `json:"x"`
		Y  float64 `json:"y"`
	}
	_ = json.Unmarshal([]byte(raw), &pt)
	if !pt.OK {
		return false
	}
	_, _ = cdp.call(ctx, "Input.dispatchMouseEvent", map[string]any{"type": "mouseMoved", "x": pt.X, "y": pt.Y})
	time.Sleep(40 * time.Millisecond)
	_, _ = cdp.call(ctx, "Input.dispatchMouseEvent", map[string]any{"type": "mousePressed", "x": pt.X, "y": pt.Y, "button": "left", "clickCount": 1})
	time.Sleep(60 * time.Millisecond)
	_, _ = cdp.call(ctx, "Input.dispatchMouseEvent", map[string]any{"type": "mouseReleased", "x": pt.X, "y": pt.Y, "button": "left", "clickCount": 1})
	return true
}

func clickRadioBulletViaTrustedMouse(ctx context.Context, cdp *cdpPageClient, selectorJS string) bool {
	raw, err := cdp.evalString(ctx, fmt.Sprintf(`JSON.stringify((() => {
		const el = (%s);
		if (!el || el.offsetParent === null) return {ok: false};
		el.scrollIntoView({ block: 'center' });
		const r = el.getBoundingClientRect();
		return {ok: r.width > 0 && r.height > 0, x: r.left + 16, y: r.top + r.height / 2};
	})())`, selectorJS))
	if err != nil {
		return false
	}
	var pt struct {
		OK bool    `json:"ok"`
		X  float64 `json:"x"`
		Y  float64 `json:"y"`
	}
	_ = json.Unmarshal([]byte(raw), &pt)
	if !pt.OK {
		return false
	}
	_, _ = cdp.call(ctx, "Input.dispatchMouseEvent", map[string]any{"type": "mouseMoved", "x": pt.X, "y": pt.Y})
	time.Sleep(40 * time.Millisecond)
	_, _ = cdp.call(ctx, "Input.dispatchMouseEvent", map[string]any{"type": "mousePressed", "x": pt.X, "y": pt.Y, "button": "left", "clickCount": 1})
	time.Sleep(60 * time.Millisecond)
	_, _ = cdp.call(ctx, "Input.dispatchMouseEvent", map[string]any{"type": "mouseReleased", "x": pt.X, "y": pt.Y, "button": "left", "clickCount": 1})
	return true
}

func setVideoVisibilityDirectCDP(ctx context.Context, cdp *cdpPageClient, videoID, privacyUpper string) error {
	editURL := fmt.Sprintf("https://studio.youtube.com/video/%s/edit", strings.TrimSpace(videoID))
	if _, err := cdp.call(ctx, "Page.navigate", map[string]any{"url": editURL}); err != nil {
		return err
	}
	for i := 0; i < 45; i++ {
		if cdp.evalBool(ctx, `Boolean(
			document.querySelector('ytcp-video-metadata-visibility') ||
			document.querySelector('ytcp-uploads-dialog') ||
			Array.from(document.querySelectorAll('ytcp-button#action-1 button, button')).some(el => el.offsetParent !== null && /edit draft/i.test((el.innerText || '').trim()))
		)`) {
			break
		}
		time.Sleep(500 * time.Millisecond)
	}
	time.Sleep(900 * time.Millisecond)

	// Case A: video is a Draft on /video/<id>/edit -> click "Edit draft" to open ytcp-uploads-dialog!
	clickedEditDraft := clickSelectorViaTrustedMouse(ctx, cdp, `Array.from(document.querySelectorAll('ytcp-button#action-1 button, button')).find(el => el.offsetParent !== null && /edit draft/i.test((el.innerText || '').trim()))`)
	if clickedEditDraft {
		time.Sleep(2000 * time.Millisecond)
	} else {
		// Case B: already published/unlisted/private video -> open visibility dropdown trigger.
		_ = clickSelectorViaTrustedMouse(ctx, cdp, `document.querySelector('ytcp-video-metadata-visibility #select-button, ytcp-video-metadata-visibility ytcp-text-dropdown-trigger, ytcp-video-metadata-visibility #container')`)
		time.Sleep(900 * time.Millisecond)
	}

	privJSON, _ := json.Marshal(privacyUpper)
	if cdp.evalBool(ctx, `Boolean(document.querySelector('ytcp-uploads-dialog') && document.querySelector('ytcp-uploads-dialog').offsetParent !== null)`) {
		for step := 0; step < 5; step++ {
			if cdp.evalBool(ctx, fmt.Sprintf(`(() => {
				const r = document.querySelector('ytcp-uploads-dialog tp-yt-paper-radio-button[name=' + %s + ']');
				return Boolean(r && r.offsetParent !== null);
			})()`, string(privJSON))) {
				break
			}
			_ = clickSelectorViaTrustedMouse(ctx, cdp, `document.querySelector('ytcp-uploads-dialog #next-button button, ytcp-uploads-dialog #next-button')`)
			time.Sleep(700 * time.Millisecond)
		}
	}

	checked := false
	for attempt := 0; attempt < 5; attempt++ {
		_ = clickRadioBulletViaTrustedMouse(ctx, cdp, `document.querySelector("tp-yt-paper-radio-button[name='SAVE_OR_PUBLISH']")`)
		time.Sleep(250 * time.Millisecond)
		_ = clickRadioBulletViaTrustedMouse(ctx, cdp, fmt.Sprintf(`document.querySelector('tp-yt-paper-radio-button[name=' + %s + ']')`, string(privJSON)))
		time.Sleep(350 * time.Millisecond)
		checked = cdp.evalBool(ctx, fmt.Sprintf(`(() => {
			const r = document.querySelector('tp-yt-paper-radio-button[name=' + %s + ']');
			return Boolean(r && (r.getAttribute('aria-checked') === 'true' || r.checked === true));
		})()`, string(privJSON)))
		if checked {
			break
		}
	}
	if !checked {
		return fmt.Errorf("visibility radio %s did not become checked on %s", privacyUpper, videoID)
	}
	time.Sleep(450 * time.Millisecond)

	if cdp.evalBool(ctx, `Boolean(document.querySelector('ytcp-uploads-dialog #done-button') && document.querySelector('ytcp-uploads-dialog #done-button').offsetParent !== null)`) {
		_ = clickSelectorViaTrustedMouse(ctx, cdp, `document.querySelector('ytcp-uploads-dialog #done-button button') || document.querySelector('ytcp-uploads-dialog #done-button')`)
	} else {
		_ = clickSelectorViaTrustedMouse(ctx, cdp, `(() => {
			const btns = Array.from(document.querySelectorAll('ytcp-video-visibility-select ytcp-button, tp-yt-paper-dialog ytcp-button, ytcp-dialog ytcp-button, ytcp-button#save-button, ytcp-button#done-button')).filter(b => b.offsetParent !== null);
			const d = btns.find(b => /^(done|confirm)$/i.test((b.innerText || '').trim()));
			return d ? (d.querySelector('button') || d) : null;
		})()`)
		time.Sleep(800 * time.Millisecond)
		if cdp.evalBool(ctx, `(() => { const s = document.querySelector('ytcp-button#save'); return Boolean(s && s.getAttribute('aria-disabled') !== 'true' && !s.hasAttribute('disabled')); })()`) {
			_ = clickSelectorViaTrustedMouse(ctx, cdp, `document.querySelector('ytcp-button#save button') || document.querySelector('ytcp-button#save')`)
			for sWait := 0; sWait < 30; sWait++ {
				time.Sleep(400 * time.Millisecond)
				if cdp.evalBool(ctx, `(() => {
					const s = document.querySelector('ytcp-button#save');
					return Boolean(s && (s.hasAttribute('disabled') || s.getAttribute('aria-disabled') === 'true'));
				})()`) {
					break
				}
			}
			time.Sleep(3000 * time.Millisecond)
		}
	}

	if privacyUpper == "PUBLIC" || privacyUpper == "UNLISTED" {
		ok200 := false
		for w := 0; w < 25; w++ {
			time.Sleep(800 * time.Millisecond)
			_ = clickSelectorViaTrustedMouse(ctx, cdp, `(() => {
				const warnDlg = document.querySelector('ytcp-prechecks-warning-dialog tp-yt-paper-dialog[opened], ytcp-prechecks-warning-dialog #dialog[opened]');
				if (warnDlg && warnDlg.offsetParent !== null) {
					return warnDlg.querySelector('#secondary-action-button button, #secondary-action-button');
				}
				return null;
			})()`)
			if waitVideoOEmbedOK(videoID, 900*time.Millisecond) {
				ok200 = true
				break
			}
		}
		if !ok200 {
			return fmt.Errorf("oEmbed still did not return HTTP 200 for %s after setting %s", videoID, privacyUpper)
		}
	}
	dismissOpenStudioDialogs(ctx, cdp)
	return nil
}

func truncateOneLine(s string, maxLen int) string {
	clean := strings.Join(strings.Fields(s), " ")
	if len(clean) <= maxLen {
		return clean
	}
	return clean[:maxLen] + "..."
}

func sanitizeYouTubeMetadataText(s string) string {
	s = strings.ReplaceAll(s, "\u2014", "-")
	s = strings.ReplaceAll(s, "<", "")
	s = strings.ReplaceAll(s, ">", "")
	return strings.TrimSpace(s)
}

func executeStandaloneVideo(
	cdpEndpoint, videoFile, videoTitle, descFile, thumbFile, playlistName, privacy, expectHandle string, dryRun bool,
) error {
	absVideo, err := filepath.Abs(strings.TrimSpace(videoFile))
	if err != nil {
		return err
	}
	fi, err := os.Stat(absVideo)
	if err != nil {
		return fmt.Errorf("missing -video file %s: %w", absVideo, err)
	}
	title := sanitizeYouTubeMetadataText(videoTitle)
	if title == "" {
		return errors.New("-video requires a non-empty -title")
	}
	if len(title) > 100 {
		return fmt.Errorf("-title length %d exceeds YouTube's 100-character limit", len(title))
	}
	var desc string
	if strings.TrimSpace(descFile) != "" {
		b, err := os.ReadFile(strings.TrimSpace(descFile))
		if err != nil {
			return fmt.Errorf("read -description-file %s: %w", descFile, err)
		}
		desc = sanitizeYouTubeMetadataText(string(b))
	}
	if len(desc) > 4950 {
		return fmt.Errorf("description length %d exceeds YouTube's 5000-character limit", len(desc))
	}
	var absThumb string
	if strings.TrimSpace(thumbFile) != "" {
		absThumb, err = filepath.Abs(strings.TrimSpace(thumbFile))
		if err != nil {
			return err
		}
		tfi, err := os.Stat(absThumb)
		if err != nil {
			return fmt.Errorf("missing -thumbnail file %s: %w", absThumb, err)
		}
		if tfi.Size() >= 2*1024*1024 {
			return fmt.Errorf("-thumbnail %s is %d bytes (>= YouTube's 2 MB custom thumbnail limit)", absThumb, tfi.Size())
		}
	}
	privacyUpper := strings.ToUpper(strings.TrimSpace(privacy))
	if privacyUpper != "PUBLIC" && privacyUpper != "UNLISTED" && privacyUpper != "PRIVATE" {
		return fmt.Errorf("invalid -privacy %q (expected public, unlisted, or private)", privacy)
	}

	if dryRun {
		fmt.Printf("=== STANDALONE UPLOAD DRY RUN (privacy=%s) ===\nVideo: %s (%.1f MB)\nThumbnail: %s\nPlaylist: %q\nTitle (%d chars): %s\n\n%s\n",
			privacyUpper, absVideo, float64(fi.Size())/(1024*1024), absThumb, strings.TrimSpace(playlistName), len(title), title, desc)
		return nil
	}

	if strings.TrimSpace(cdpEndpoint) == "" {
		return errors.New("standalone -video upload requires -cdp (e.g. -cdp http://127.0.0.1:9223)")
	}

	ctx := context.Background()
	cdp, targetInfo, err := connectStudioCDPPage(ctx, strings.TrimSpace(cdpEndpoint))
	if err != nil {
		return err
	}
	defer cdp.close()

	if !strings.Contains(targetInfo.URL, "studio.youtube.com") {
		_, _ = cdp.call(ctx, "Page.navigate", map[string]any{"url": "https://studio.youtube.com"})
		time.Sleep(3500 * time.Millisecond)
	}
	curURL, _ := cdp.evalString(ctx, `location.href`)
	if strings.Contains(curURL, "accounts.google.com") {
		return errors.New("Chrome tab is on Google Sign-In — finish signing in to @SlapRF in that Chrome window and re-run")
	}
	if want := strings.TrimPrefix(strings.ToLower(strings.TrimSpace(expectHandle)), "@"); want != "" {
		bodyLower, _ := cdp.evalString(ctx, `(document.body ? document.body.innerText : '').toLowerCase()`)
		if !strings.Contains(bodyLower, want) && !strings.Contains(curURL, "UCjarMkKGSPgd39sAWKGQvLw") {
			return fmt.Errorf("active YouTube Studio tab (%s) does not appear to be channel %s — switch to %s in Chrome and re-run", curURL, expectHandle, expectHandle)
		}
	}

	fmt.Printf("[publish-youtube/cdp] Uploading standalone video %s (%.1f MB) as %s...\n",
		filepath.Base(absVideo), float64(fi.Size())/(1024*1024), privacyUpper)
	videoID, thumbOK, err := uploadSingleVideoDirectCDP(ctx, cdp, absVideo, absThumb, title, desc, strings.TrimSpace(playlistName), privacyUpper)
	if err != nil {
		return fmt.Errorf("upload %s: %w", filepath.Base(absVideo), err)
	}
	fmt.Printf("[publish-youtube/cdp] Published standalone video -> https://youtu.be/%s (watch: https://www.youtube.com/watch?v=%s, thumbnail=%v)\n",
		videoID, videoID, thumbOK)
	return nil
}

// ExecuteUpdateThumbnailOverCDP replaces the custom thumbnail on an existing YouTube video via YouTube Studio CDP.
func ExecuteUpdateThumbnailOverCDP(cdpEndpoint, videoID, thumbFile, expectHandle string) error {
	absThumb, err := filepath.Abs(strings.TrimSpace(thumbFile))
	if err != nil {
		return err
	}
	tfi, err := os.Stat(absThumb)
	if err != nil {
		return fmt.Errorf("missing -thumbnail %s: %w", absThumb, err)
	}
	if tfi.Size() >= 2*1024*1024 {
		return fmt.Errorf("-thumbnail %s is %d bytes (>= YouTube's 2 MB limit)", absThumb, tfi.Size())
	}

	ctx := context.Background()
	cdp, _, err := connectStudioCDPPage(ctx, strings.TrimSpace(cdpEndpoint))
	if err != nil {
		return err
	}
	defer cdp.close()

	editURL := fmt.Sprintf("https://studio.youtube.com/video/%s/edit", strings.TrimSpace(videoID))
	if _, err := cdp.call(ctx, "Page.navigate", map[string]any{"url": editURL}); err != nil {
		return err
	}
	for i := 0; i < 40; i++ {
		if cdp.evalBool(ctx, `Boolean(document.querySelector('ytcp-video-thumbnail-editor'))`) {
			break
		}
		time.Sleep(500 * time.Millisecond)
	}
	if want := strings.TrimPrefix(strings.ToLower(strings.TrimSpace(expectHandle)), "@"); want != "" {
		curURL, _ := cdp.evalString(ctx, `location.href`)
		bodyLower, _ := cdp.evalString(ctx, `(document.body ? document.body.innerText : '').toLowerCase()`)
		if !strings.Contains(bodyLower, want) && !strings.Contains(curURL, "UCjarMkKGSPgd39sAWKGQvLw") {
			return fmt.Errorf("active YouTube Studio tab (%s) does not appear to be channel %s", curURL, expectHandle)
		}
	}

	// When an existing custom thumbnail is already set, click Options -> Change (intercepting OS file dialog)
	// and dispatch a composed 'change' event on input#file-loader so Polymer's shadow-DOM listener updates the draft.
	_, _ = cdp.call(ctx, "Page.setInterceptFileChooserDialog", map[string]any{"enabled": true})
	_, _ = cdp.evalValue(ctx, `(() => {
		const host = document.querySelector('ytcp-video-custom-still-editor') || document.querySelector('ytcp-video-thumbnail-editor');
		if (!host) return;
		const optBtn = host.querySelector('#options-button button, #options-button, button[aria-label*="Options"]');
		if (optBtn) { optBtn.scrollIntoView({ block: 'center' }); optBtn.click(); }
	})()`)
	time.Sleep(600 * time.Millisecond)
	_, _ = cdp.evalValue(ctx, `(() => {
		const items = Array.from(document.querySelectorAll('tp-yt-paper-item, ytcp-text-menu-item, [role="menuitem"]')).filter(el => el.offsetParent !== null);
		const chg = items.find(el => /^change$/i.test((el.innerText || '').trim()) || /change/i.test(el.innerText || ''));
		if (chg) chg.click();
	})()`)
	time.Sleep(500 * time.Millisecond)

	thumbSel := `ytcp-video-custom-still-editor input#file-loader, ytcp-video-thumbnail-editor input#file-loader, ytcp-thumbnail-uploader input#file-loader, input#file-loader`
	if err := cdp.setFileInputBySelector(ctx, thumbSel, absThumb); err != nil {
		_, _ = cdp.call(ctx, "Page.setInterceptFileChooserDialog", map[string]any{"enabled": false})
		return fmt.Errorf("set thumbnail file input on %s: %w", videoID, err)
	}
	_, _ = cdp.evalValue(ctx, `(() => {
		const inp = document.querySelector('ytcp-video-custom-still-editor input#file-loader, ytcp-video-thumbnail-editor input#file-loader, ytcp-thumbnail-uploader input#file-loader, input#file-loader');
		if (inp) inp.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
	})()`)
	_, _ = cdp.call(ctx, "Page.setInterceptFileChooserDialog", map[string]any{"enabled": false})

	clickedSave := false
	for i := 0; i < 20; i++ {
		time.Sleep(500 * time.Millisecond)
		clickedSave = cdp.evalBool(ctx, `(() => {
			const ytcpSave = document.querySelector('ytcp-button#save');
			if (!ytcpSave || ytcpSave.hasAttribute('disabled') || ytcpSave.getAttribute('aria-disabled') === 'true') return false;
			const btn = ytcpSave.querySelector('button') || ytcpSave;
			btn.click();
			return true;
		})()`)
		if clickedSave {
			break
		}
	}
	if !clickedSave {
		return errors.New("thumbnail selected, ytcp-button#save did not become enabled")
	}
	for i := 0; i < 30; i++ {
		time.Sleep(500 * time.Millisecond)
		saved := cdp.evalBool(ctx, `(() => {
			const ytcpSave = document.querySelector('ytcp-button#save');
			return Boolean(ytcpSave && (ytcpSave.hasAttribute('disabled') || ytcpSave.getAttribute('aria-disabled') === 'true'));
		})()`)
		if saved {
			break
		}
	}
	fmt.Printf("[publish-youtube/cdp] Updated custom thumbnail for https://youtu.be/%s (%s)\n", videoID, filepath.Base(absThumb))
	return nil
}

// ExecuteUpdateDescriptionOverCDP updates the description on an existing YouTube video via YouTube Studio CDP
// without altering its visibility (Unlisted stays Unlisted, Public stays Public).
func ExecuteUpdateDescriptionOverCDP(cdpEndpoint, videoID, description, expectHandle string) error {
	cleanDesc := sanitizeYouTubeMetadataText(description)
	if len(cleanDesc) > 4950 {
		return fmt.Errorf("description length %d exceeds YouTube's 5000-character limit", len(cleanDesc))
	}
	ctx := context.Background()
	cdp, _, err := connectStudioCDPPage(ctx, strings.TrimSpace(cdpEndpoint))
	if err != nil {
		return err
	}
	defer cdp.close()

	return updateSingleVideoDescriptionDirectCDP(ctx, cdp, strings.TrimSpace(videoID), cleanDesc, expectHandle)
}

// ExecuteSyncCatalogDescriptionsOverCDP updates the YouTube descriptions for published catalog tutorials over CDP.
func ExecuteSyncCatalogDescriptionsOverCDP(cdpEndpoint string, suite *tutorialspec.Suite, onlyID, expectHandle string) error {
	ctx := context.Background()
	cdp, _, err := connectStudioCDPPage(ctx, strings.TrimSpace(cdpEndpoint))
	if err != nil {
		return err
	}
	defer cdp.close()

	updated := 0
	for idx, v := range suite.Videos {
		if onlyID != "" && v.ID != onlyID {
			continue
		}
		ytID := strings.TrimSpace(v.YouTubeVideoID)
		if ytID == "" {
			continue
		}
		desc := BuildYouTubeDescription(v)
		fmt.Printf("[publish-youtube/cdp] [%d/%d] Syncing description for %s (https://youtu.be/%s)...\n",
			idx+1, len(suite.Videos), v.ID, ytID)
		if err := updateSingleVideoDescriptionDirectCDP(ctx, cdp, ytID, desc, expectHandle); err != nil {
			return fmt.Errorf("sync description for %s (%s): %w", v.ID, ytID, err)
		}
		updated++
	}
	fmt.Printf("[publish-youtube/cdp] Synced descriptions on %d video(s)\n", updated)
	return nil
}

func updateSingleVideoDescriptionDirectCDP(ctx context.Context, cdp *cdpPageClient, videoID, cleanDesc, expectHandle string) error {
	editURL := fmt.Sprintf("https://studio.youtube.com/video/%s/edit", strings.TrimSpace(videoID))
	if _, err := cdp.call(ctx, "Page.navigate", map[string]any{"url": editURL}); err != nil {
		return err
	}
	descSel := `#description-textarea #textbox, ytcp-video-description #textbox`
	ready := false
	for i := 0; i < 45; i++ {
		if cdp.evalBool(ctx, fmt.Sprintf(`(() => {
			const el = document.querySelector(%q);
			return Boolean(el && el.offsetParent !== null);
		})()`, descSel)) {
			ready = true
			break
		}
		time.Sleep(500 * time.Millisecond)
	}
	if !ready {
		return fmt.Errorf("description editor did not load at %s", editURL)
	}
	time.Sleep(600 * time.Millisecond)

	if want := strings.TrimPrefix(strings.ToLower(strings.TrimSpace(expectHandle)), "@"); want != "" {
		curURL, _ := cdp.evalString(ctx, `location.href`)
		bodyLower, _ := cdp.evalString(ctx, `(document.body ? document.body.innerText : '').toLowerCase()`)
		if !strings.Contains(bodyLower, want) && !strings.Contains(curURL, "UCjarMkKGSPgd39sAWKGQvLw") {
			return fmt.Errorf("active YouTube Studio tab (%s) does not appear to be channel %s", curURL, expectHandle)
		}
	}

	dJSON, _ := json.Marshal(cleanDesc)
	status, err := cdp.evalString(ctx, fmt.Sprintf(`(() => {
		const box = document.querySelector('#description-textarea #textbox') || document.querySelector('ytcp-video-description #textbox');
		if (!box) return 'missing';
		const norm = s => (s || '').replace(/\r\n/g, '\n').trim();
		const target = %s;
		if (norm(box.innerText || box.textContent) === norm(target)) {
			return 'unchanged';
		}
		box.focus();
		box.textContent = target;
		box.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText' }));
		box.dispatchEvent(new Event('change', { bubbles: true }));
		return 'dirty';
	})()`, string(dJSON)))
	if err != nil {
		return err
	}
	if status == "missing" {
		return fmt.Errorf("missing #description-textarea #textbox on %s", videoID)
	}
	if status == "unchanged" {
		fmt.Printf("[publish-youtube/cdp] Description already up to date for https://youtu.be/%s\n", videoID)
		return nil
	}

	var saveRect struct {
		OK bool    `json:"ok"`
		X  float64 `json:"x"`
		Y  float64 `json:"y"`
	}
	for i := 0; i < 20; i++ {
		time.Sleep(350 * time.Millisecond)
		raw, _ := cdp.evalString(ctx, `JSON.stringify((() => {
			const s = document.querySelector('ytcp-button#save');
			if (!s || s.hasAttribute('disabled') || s.getAttribute('aria-disabled') === 'true') return {ok: false};
			const btn = s.querySelector('button') || s;
			const r = btn.getBoundingClientRect();
			return {ok: r.width > 0, x: r.left + r.width / 2, y: r.top + r.height / 2};
		})())`)
		_ = json.Unmarshal([]byte(raw), &saveRect)
		if saveRect.OK {
			break
		}
	}
	if !saveRect.OK {
		return fmt.Errorf("ytcp-button#save did not become enabled on %s", videoID)
	}

	_, _ = cdp.call(ctx, "Input.dispatchMouseEvent", map[string]any{"type": "mouseMoved", "x": saveRect.X, "y": saveRect.Y})
	time.Sleep(40 * time.Millisecond)
	_, _ = cdp.call(ctx, "Input.dispatchMouseEvent", map[string]any{"type": "mousePressed", "x": saveRect.X, "y": saveRect.Y, "button": "left", "clickCount": 1})
	time.Sleep(60 * time.Millisecond)
	_, _ = cdp.call(ctx, "Input.dispatchMouseEvent", map[string]any{"type": "mouseReleased", "x": saveRect.X, "y": saveRect.Y, "button": "left", "clickCount": 1})

	savedOK := false
	for i := 0; i < 30; i++ {
		time.Sleep(400 * time.Millisecond)
		if cdp.evalBool(ctx, `(() => {
			const s = document.querySelector('ytcp-button#save');
			return Boolean(s && (s.hasAttribute('disabled') || s.getAttribute('aria-disabled') === 'true'));
		})()`) {
			savedOK = true
			break
		}
	}
	if !savedOK {
		return fmt.Errorf("timed out waiting for ytcp-button#save completion on %s", videoID)
	}
	time.Sleep(400 * time.Millisecond)
	return nil
}
