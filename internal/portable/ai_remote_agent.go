package portable

import (
	"bufio"
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"

	"slaprf/internal/mcp"
)

const (
	storageKeyAIAssistantSecrets = "ai.assistant.secrets.v1"
	maxRemoteAgentToolRounds     = 16
	maxRemoteConversationTurns   = 12
	maxRemoteAPIRetries          = 2
)

var remoteAPIRetryDelays = []time.Duration{
	1000 * time.Millisecond,
	2500 * time.Millisecond,
}

type retryableAPIError struct {
	statusCode int
	message    string
}

func (e *retryableAPIError) Error() string { return e.message }

func isRetryableUpstreamStatus(code int) bool {
	return code == http.StatusServiceUnavailable ||
		code == http.StatusTooManyRequests ||
		code == http.StatusBadGateway ||
		code == http.StatusGatewayTimeout ||
		code == 529
}

func upstreamStatusError(status int, body []byte) error {
	msg := parseUpstreamAPIError(status, body)
	if isRetryableUpstreamStatus(status) {
		return &retryableAPIError{statusCode: status, message: msg}
	}
	return errors.New(msg)
}

func retryRemoteAPICall[T any](
	ctx context.Context,
	pid AIProviderID,
	convID string,
	emit func(aiChatSSEEvent),
	fn func() (T, error),
) (T, error) {
	var zero T
	for attempt := 0; ; attempt++ {
		res, err := fn()
		if err == nil {
			return res, nil
		}
		var retryErr *retryableAPIError
		if !errors.As(err, &retryErr) || attempt >= maxRemoteAPIRetries || ctx.Err() != nil {
			return zero, err
		}
		delay := remoteAPIRetryDelays[len(remoteAPIRetryDelays)-1]
		if attempt < len(remoteAPIRetryDelays) {
			delay = remoteAPIRetryDelays[attempt]
		}
		emit(aiChatSSEEvent{
			Type:           "retry",
			Provider:       string(pid),
			ConversationID: convID,
			Text:           fmt.Sprintf("Model is busy, retrying (%d/%d)…", attempt+1, maxRemoteAPIRetries),
		})
		timer := time.NewTimer(delay)
		select {
		case <-ctx.Done():
			timer.Stop()
			return zero, ctx.Err()
		case <-timer.C:
		}
	}
}

// RemoteAIEndpoints allows overriding upstream LLM API base URLs (for hermetic unit tests).
type RemoteAIEndpoints struct {
	GeminiBaseURL    string
	AnthropicBaseURL string
	OpenAIBaseURL    string
	HTTPClient       *http.Client
}

func (e RemoteAIEndpoints) geminiBase() string {
	if s := strings.TrimRight(strings.TrimSpace(e.GeminiBaseURL), "/"); s != "" {
		return s
	}
	return "https://generativelanguage.googleapis.com"
}

func (e RemoteAIEndpoints) anthropicBase() string {
	if s := strings.TrimRight(strings.TrimSpace(e.AnthropicBaseURL), "/"); s != "" {
		return s
	}
	return "https://api.anthropic.com"
}

func (e RemoteAIEndpoints) openAIBase() string {
	if s := strings.TrimRight(strings.TrimSpace(e.OpenAIBaseURL), "/"); s != "" {
		return s
	}
	return "https://api.openai.com"
}

func (e RemoteAIEndpoints) client(timeout time.Duration) *http.Client {
	if e.HTTPClient != nil {
		return e.HTTPClient
	}
	if timeout > 25*time.Second {
		if base, ok := http.DefaultTransport.(*http.Transport); ok {
			tr := base.Clone()
			tr.ResponseHeaderTimeout = 25 * time.Second
			return &http.Client{Timeout: timeout, Transport: tr}
		}
	}
	return &http.Client{Timeout: timeout}
}

func isMobileBYOKSupported(forceEnable bool) bool {
	if forceEnable {
		return true
	}
	return runtime.GOOS == "ios" || runtime.GOOS == "android"
}

func maskAPIKey(raw string) string {
	k := strings.TrimSpace(raw)
	if k == "" {
		return ""
	}
	if len(k) <= 8 {
		return "••••"
	}
	prefixLen := 4
	if strings.HasPrefix(k, "sk-ant-") {
		prefixLen = 7
	} else if strings.HasPrefix(k, "sk-proj-") {
		prefixLen = 8
	} else if strings.HasPrefix(k, "sk-") {
		prefixLen = 3
	}
	if prefixLen+4 >= len(k) {
		prefixLen = 3
	}
	return k[:prefixLen] + "••••" + k[len(k)-4:]
}

func defaultGeminiAPIModels() []AIModelOption {
	return []AIModelOption{
		{ID: "", Label: "Automatic (Gemini Flash)", Description: "Fast tool calling with large context window (free tier available on Google AI Studio)."},
		{ID: "gemini-flash-latest", Label: "Gemini Flash (Latest)", Description: "Always points to Google's latest recommended Gemini Flash model."},
		{ID: "gemini-flash-lite-latest", Label: "Gemini Flash-Lite (Latest)", Description: "Lowest latency for quick single-step voice commands."},
		{ID: "gemini-pro-latest", Label: "Gemini Pro (Latest)", Description: "Deep multi-step tournament and bracket reasoning."},
		{ID: "gemini-3.5-flash", Label: "Gemini 3.5 Flash", Description: "Balanced speed and reasoning for live voice & race control."},
		{ID: "gemini-3.5-flash-lite", Label: "Gemini 3.5 Flash-Lite", Description: "Fast, lightweight tool calling."},
	}
}

func defaultClaudeAPIModels() []AIModelOption {
	return []AIModelOption{
		{ID: "", Label: "Automatic (Claude Sonnet)", Description: "Responsive everyday voice and race control."},
		{ID: "claude-sonnet-4-6", Label: "Claude Sonnet 4.6", Description: "Fast, reliable tool orchestration for live events."},
		{ID: "claude-opus-4-6", Label: "Claude Opus 4.6", Description: "Deepest reasoning for complex multi-stage brackets."},
		{ID: "claude-haiku-4-5", Label: "Claude Haiku 4.5", Description: "Ultra-fast replies for quick voice commands."},
	}
}

func defaultOpenAIAPIModels() []AIModelOption {
	return []AIModelOption{
		{ID: "", Label: "Automatic (Default)", Description: "Fast OpenAI tool-calling model available on your API key."},
		{ID: "gpt-5-mini", Label: "GPT-5 Mini", Description: "Fast reasoning and tool execution for live voice commands."},
		{ID: "gpt-5", Label: "GPT-5", Description: "Flagship OpenAI model for complex tournament setups."},
		{ID: "gpt-4.1-mini", Label: "GPT-4.1 Mini", Description: "Low-latency, universally available tool-calling model."},
		{ID: "gpt-4.1", Label: "GPT-4.1", Description: "High-precision non-reasoning tool execution."},
		{ID: "o4-mini", Label: "o4-mini", Description: "Compact reasoning model."},
	}
}

func buildMobileBYOKProviderInfo(pid AIProviderID, apiKey string, cachedModels []AIModelOption) AIProviderInfo {
	trimmed := strings.TrimSpace(apiKey)
	hasKey := trimmed != ""
	masked := maskAPIKey(trimmed)

	switch pid {
	case AIProviderClaude:
		models := defaultClaudeAPIModels()
		if len(cachedModels) > 0 {
			models = cachedModels
		}
		detail := "Enter an Anthropic API key (console.anthropic.com) to enable Claude on mobile."
		if hasKey {
			detail = "Connected directly to Anthropic Messages API with in-process SlapRF MCP tools."
		}
		return AIProviderInfo{
			ID:         AIProviderClaude,
			Name:       "Claude",
			BinaryName: "Claude API",
			AuthMode:   "api_key",
			Installed:  true,
			LoggedIn:   hasKey,
			HasAPIKey:  hasKey,
			Account:    masked,
			Detail:     detail,
			Models:     models,
			Efforts:    []string{"low", "medium", "high"},
		}
	case AIProviderCodex:
		models := defaultOpenAIAPIModels()
		if len(cachedModels) > 0 {
			models = cachedModels
		}
		detail := "Enter an OpenAI API key (platform.openai.com) to enable OpenAI / Codex on mobile."
		if hasKey {
			detail = "Connected directly to OpenAI API with in-process SlapRF MCP tools."
		}
		return AIProviderInfo{
			ID:         AIProviderCodex,
			Name:       "OpenAI Codex",
			BinaryName: "OpenAI API",
			AuthMode:   "api_key",
			Installed:  true,
			LoggedIn:   hasKey,
			HasAPIKey:  hasKey,
			Account:    masked,
			Detail:     detail,
			Models:     models,
			Efforts:    []string{"low", "medium", "high"},
		}
	default:
		models := defaultGeminiAPIModels()
		if len(cachedModels) > 0 {
			models = cachedModels
		}
		detail := "Enter a Gemini API key (aistudio.google.com — free tier available) to enable Gemini on mobile."
		if hasKey {
			detail = "Connected directly to Google Gemini API with in-process SlapRF MCP tools."
		}
		return AIProviderInfo{
			ID:         AIProviderAntigravity,
			Name:       "Gemini",
			BinaryName: "Gemini API",
			AuthMode:   "api_key",
			Installed:  true,
			LoggedIn:   hasKey,
			HasAPIKey:  hasKey,
			Account:    masked,
			Detail:     detail,
			Models:     models,
			Efforts:    []string{"low", "medium", "high"},
		}
	}
}

func apiKeyFingerprint(pid AIProviderID, apiKey string) string {
	sum := sha256.Sum256([]byte(string(pid) + ":" + strings.TrimSpace(apiKey)))
	return hex.EncodeToString(sum[:8])
}

// probeRemoteAPIModels queries the upstream `/models` endpoint with a short timeout to discover
// the exact models accessible to the user's API key, falling back cleanly to curated defaults.
func probeRemoteAPIModels(ctx context.Context, pid AIProviderID, apiKey string, endpoints RemoteAIEndpoints) []AIModelOption {
	key := strings.TrimSpace(apiKey)
	if key == "" {
		return nil
	}
	probeCtx, cancel := context.WithTimeout(ctx, 3500*time.Millisecond)
	defer cancel()
	hc := endpoints.client(3500 * time.Millisecond)

	switch pid {
	case AIProviderAntigravity:
		req, err := http.NewRequestWithContext(probeCtx, http.MethodGet, endpoints.geminiBase()+"/v1beta/models?pageSize=100", nil)
		if err != nil {
			return nil
		}
		req.Header.Set("x-goog-api-key", key)
		resp, err := hc.Do(req)
		if err != nil {
			return nil
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			return nil
		}
		var payload struct {
			Models []struct {
				Name                       string   `json:"name"`
				DisplayName                string   `json:"displayName"`
				SupportedGenerationMethods []string `json:"supportedGenerationMethods"`
			} `json:"models"`
		}
		if json.NewDecoder(io.LimitReader(resp.Body, 512<<10)).Decode(&payload) != nil {
			return nil
		}
		discovered := make(map[string]string, len(payload.Models))
		var discoveredOrder []string
		for _, m := range payload.Models {
			id := strings.TrimPrefix(strings.TrimSpace(m.Name), "models/")
			lower := strings.ToLower(id)
			if !strings.HasPrefix(lower, "gemini-") ||
				strings.HasPrefix(lower, "gemini-1.") ||
				strings.HasPrefix(lower, "gemini-2.0") {
				continue
			}
			if strings.Contains(lower, "embedding") || strings.Contains(lower, "imagen") ||
				strings.Contains(lower, "image") || strings.Contains(lower, "nano-banana") ||
				strings.Contains(lower, "transcribe") || strings.Contains(lower, "veo") ||
				strings.Contains(lower, "tts") || strings.Contains(lower, "aqa") ||
				strings.Contains(lower, "audio") || strings.Contains(lower, "live") ||
				strings.Contains(lower, "vision") || strings.Contains(lower, "computer-use") ||
				strings.Contains(lower, "robotics") || strings.Contains(lower, "deep-research") {
				continue
			}
			supportsGen := false
			for _, meth := range m.SupportedGenerationMethods {
				if meth == "generateContent" {
					supportsGen = true
					break
				}
			}
			if !supportsGen {
				continue
			}
			if _, exists := discovered[id]; !exists {
				label := strings.TrimSpace(m.DisplayName)
				if label == "" {
					label = id
				}
				discovered[id] = label
				discoveredOrder = append(discoveredOrder, id)
			}
		}
		if len(discoveredOrder) == 0 {
			return nil
		}
		base := []AIModelOption{
			{ID: "", Label: "Automatic (Gemini Flash)", Description: "Fast tool calling with large context window (free tier available on Google AI Studio)."},
		}
		seen := map[string]bool{"": true}
		for _, pref := range defaultGeminiAPIModels() {
			if pref.ID == "" {
				continue
			}
			if _, ok := discovered[pref.ID]; ok && !seen[pref.ID] {
				seen[pref.ID] = true
				base = append(base, pref)
			}
		}
		for _, id := range discoveredOrder {
			if !seen[id] {
				seen[id] = true
				base = append(base, AIModelOption{ID: id, Label: discovered[id]})
			}
		}
		return base

	case AIProviderClaude:
		req, err := http.NewRequestWithContext(probeCtx, http.MethodGet, endpoints.anthropicBase()+"/v1/models?limit=50", nil)
		if err != nil {
			return nil
		}
		req.Header.Set("x-api-key", key)
		req.Header.Set("anthropic-version", "2023-06-01")
		resp, err := hc.Do(req)
		if err != nil {
			return nil
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			return nil
		}
		var payload struct {
			Data []struct {
				ID          string `json:"id"`
				DisplayName string `json:"display_name"`
			} `json:"data"`
		}
		if json.NewDecoder(io.LimitReader(resp.Body, 256<<10)).Decode(&payload) != nil || len(payload.Data) == 0 {
			return nil
		}
		out := []AIModelOption{
			{ID: "", Label: "Automatic (Claude Sonnet)"},
		}
		seen := map[string]bool{"": true}
		for _, m := range payload.Data {
			id := strings.TrimSpace(m.ID)
			if id == "" || seen[id] || !strings.HasPrefix(strings.ToLower(id), "claude-") {
				continue
			}
			label := strings.TrimSpace(m.DisplayName)
			if label == "" {
				label = id
			}
			seen[id] = true
			out = append(out, AIModelOption{ID: id, Label: label})
		}
		if len(out) <= 1 {
			return nil
		}
		return out

	case AIProviderCodex:
		req, err := http.NewRequestWithContext(probeCtx, http.MethodGet, endpoints.openAIBase()+"/v1/models", nil)
		if err != nil {
			return nil
		}
		req.Header.Set("Authorization", "Bearer "+key)
		resp, err := hc.Do(req)
		if err != nil {
			return nil
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			return nil
		}
		var payload struct {
			Data []struct {
				ID string `json:"id"`
			} `json:"data"`
		}
		if json.NewDecoder(io.LimitReader(resp.Body, 512<<10)).Decode(&payload) != nil || len(payload.Data) == 0 {
			return nil
		}
		var ids []string
		for _, m := range payload.Data {
			id := strings.TrimSpace(m.ID)
			lower := strings.ToLower(id)
			if id == "" {
				continue
			}
			if !(strings.HasPrefix(lower, "gpt-5") || strings.HasPrefix(lower, "gpt-4.1") ||
				strings.HasPrefix(lower, "gpt-4o") || strings.HasPrefix(lower, "o3") ||
				strings.HasPrefix(lower, "o4") || strings.HasPrefix(lower, "codex")) {
				continue
			}
			if strings.Contains(lower, "realtime") || strings.Contains(lower, "audio") ||
				strings.Contains(lower, "transcribe") || strings.Contains(lower, "tts") ||
				strings.Contains(lower, "image") || strings.Contains(lower, "search") ||
				strings.Contains(lower, "instruct") {
				continue
			}
			ids = append(ids, id)
		}
		if len(ids) == 0 {
			return nil
		}
		sort.Strings(ids)
		base := []AIModelOption{{ID: "", Label: "Automatic (Default)"}}
		seen := map[string]bool{"": true}
		// Keep curated top models first when available on this key
		for _, pref := range defaultOpenAIAPIModels() {
			if pref.ID == "" {
				continue
			}
			for _, id := range ids {
				if id == pref.ID && !seen[id] {
					seen[id] = true
					base = append(base, pref)
				}
			}
		}
		for _, id := range ids {
			if !seen[id] {
				seen[id] = true
				base = append(base, AIModelOption{ID: id, Label: id})
			}
		}
		return base
	}
	return nil
}

func resolveEffectiveRemoteModel(pid AIProviderID, configured string, known []AIModelOption) string {
	m := strings.TrimSpace(configured)
	if m != "" {
		return m
	}
	hasKnown := func(target string) bool {
		for _, opt := range known {
			if opt.ID == target {
				return true
			}
		}
		return false
	}
	switch pid {
	case AIProviderClaude:
		for _, opt := range known {
			if strings.Contains(strings.ToLower(opt.ID), "sonnet") {
				return opt.ID
			}
		}
		if len(known) > 1 && known[1].ID != "" {
			return known[1].ID
		}
		return "claude-sonnet-4-6"
	case AIProviderCodex:
		for _, candidate := range []string{"gpt-5-mini", "gpt-4.1-mini", "gpt-4o-mini", "gpt-5", "gpt-4.1", "gpt-4o"} {
			if hasKnown(candidate) {
				return candidate
			}
		}
		if len(known) > 1 && known[1].ID != "" {
			return known[1].ID
		}
		return "gpt-4.1-mini"
	default:
		for _, candidate := range []string{
			"gemini-flash-lite-latest",
			"gemini-3.5-flash-lite",
			"gemini-flash-latest",
			"gemini-3.5-flash",
			"gemini-3-flash-preview",
			"gemini-pro-latest",
			"gemini-2.5-flash",
			"gemini-2.5-pro",
		} {
			if hasKnown(candidate) {
				return candidate
			}
		}
		for _, opt := range known {
			if strings.Contains(strings.ToLower(opt.ID), "flash-lite") {
				return opt.ID
			}
		}
		for _, opt := range known {
			if strings.Contains(strings.ToLower(opt.ID), "flash") {
				return opt.ID
			}
		}
		return "gemini-flash-lite-latest"
	}
}

// --- Multi-Turn Remote Agent Session Store ---

type remoteAgentEngine struct {
	mu            sync.Mutex
	endpoints     RemoteAIEndpoints
	modelsCache   map[string][]AIModelOption
	geminiHist    map[string][]geminiContent
	anthropicHist map[string][]anthropicMessage
	openAIHist    map[string][]openAIMessage
}

func newRemoteAgentEngine(endpoints RemoteAIEndpoints) *remoteAgentEngine {
	return &remoteAgentEngine{
		endpoints:     endpoints,
		modelsCache:   make(map[string][]AIModelOption),
		geminiHist:    make(map[string][]geminiContent),
		anthropicHist: make(map[string][]anthropicMessage),
		openAIHist:    make(map[string][]openAIMessage),
	}
}

func (e *remoteAgentEngine) resetAll() {
	if e == nil {
		return
	}
	e.mu.Lock()
	e.geminiHist = make(map[string][]geminiContent)
	e.anthropicHist = make(map[string][]anthropicMessage)
	e.openAIHist = make(map[string][]openAIMessage)
	e.mu.Unlock()
}

func (e *remoteAgentEngine) resetProvider(convID string) {
	if e == nil || convID == "" {
		return
	}
	e.mu.Lock()
	delete(e.geminiHist, convID)
	delete(e.anthropicHist, convID)
	delete(e.openAIHist, convID)
	e.mu.Unlock()
}

func (e *remoteAgentEngine) cachedModels(pid AIProviderID, apiKey string) []AIModelOption {
	if e == nil || strings.TrimSpace(apiKey) == "" {
		return nil
	}
	fp := apiKeyFingerprint(pid, apiKey)
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.modelsCache[fp]
}

func (e *remoteAgentEngine) refreshModels(ctx context.Context, pid AIProviderID, apiKey string) []AIModelOption {
	if e == nil || strings.TrimSpace(apiKey) == "" {
		return nil
	}
	fp := apiKeyFingerprint(pid, apiKey)
	e.mu.Lock()
	existing := e.modelsCache[fp]
	e.mu.Unlock()
	if len(existing) > 0 {
		return existing
	}
	discovered := probeRemoteAPIModels(ctx, pid, apiKey, e.endpoints)
	if len(discovered) > 0 {
		e.mu.Lock()
		e.modelsCache[fp] = discovered
		e.mu.Unlock()
	}
	return discovered
}

func newRemoteConvID(pid AIProviderID) string {
	var b [6]byte
	_, _ = rand.Read(b[:])
	return fmt.Sprintf("byok-%s-%s", pid, hex.EncodeToString(b[:]))
}

func normalizeToolCallArgs(raw map[string]any) map[string]any {
	if raw == nil {
		return map[string]any{}
	}
	out := make(map[string]any, len(raw))
	for k, v := range raw {
		if strVal, ok := v.(string); ok {
			trimmed := strings.TrimSpace(strVal)
			if (strings.HasPrefix(trimmed, "{") && strings.HasSuffix(trimmed, "}")) ||
				(strings.HasPrefix(trimmed, "[") && strings.HasSuffix(trimmed, "]")) {
				switch k {
				case "body", "patch", "config", "rules", "pilot", "pilots", "stages", "announcer":
					var decoded any
					if json.Unmarshal([]byte(trimmed), &decoded) == nil {
						out[k] = decoded
						continue
					}
				}
			}
		}
		out[k] = v
	}
	return out
}

func executeMCPToolInProcess(ctx context.Context, mcpSrv *mcp.Server, toolName string, rawArgs map[string]any) (string, bool, int64) {
	t0 := time.Now()
	if mcpSrv == nil {
		return `{"error":"MCP server is not initialized"}`, true, 0
	}
	toolCtx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()
	args := normalizeToolCallArgs(rawArgs)
	resText, isErr, err := mcpSrv.ExecuteTool(toolCtx, toolName, args)
	durMs := time.Since(t0).Milliseconds()
	if err != nil {
		b, _ := json.Marshal(map[string]any{"error": err.Error()})
		return string(b), true, durMs
	}
	return resText, isErr, durMs
}

func parseUpstreamAPIError(status int, body []byte) string {
	trimmed := strings.TrimSpace(string(body))
	var parsed struct {
		Error any `json:"error"`
	}
	if json.Unmarshal(body, &parsed) == nil && parsed.Error != nil {
		switch e := parsed.Error.(type) {
		case string:
			if strings.TrimSpace(e) != "" {
				return fmt.Sprintf("API error (%d): %s", status, strings.TrimSpace(e))
			}
		case map[string]any:
			if msg, ok := e["message"].(string); ok && strings.TrimSpace(msg) != "" {
				return fmt.Sprintf("API error (%d): %s", status, strings.TrimSpace(msg))
			}
		}
	}
	if len(trimmed) > 260 {
		trimmed = trimmed[:260] + "..."
	}
	if trimmed == "" {
		return fmt.Sprintf("API request failed with HTTP %d", status)
	}
	return fmt.Sprintf("API error (%d): %s", status, trimmed)
}

// RunTurn executes a multi-step streaming agentic turn against Gemini, Anthropic Claude, or OpenAI,
// calling SlapRF's in-process `mcp.Server` directly whenever the remote model invokes tools.
func (e *remoteAgentEngine) RunTurn(
	ctx context.Context,
	pid AIProviderID,
	apiKey string,
	configuredModel string,
	effort string,
	knownModels []AIModelOption,
	prevConvID string,
	prompt string,
	mcpSrv *mcp.Server,
	t0 time.Time,
	emit func(aiChatSSEEvent),
) {
	convID := strings.TrimSpace(prevConvID)
	if convID == "" || !strings.HasPrefix(convID, "byok-"+string(pid)+"-") {
		convID = newRemoteConvID(pid)
	}
	model := resolveEffectiveRemoteModel(pid, configuredModel, knownModels)
	var tools []mcp.Tool
	if mcpSrv != nil {
		tools = mcpSrv.Tools()
	}

	emit(aiChatSSEEvent{
		Type:           "start",
		Provider:       string(pid),
		ConversationID: convID,
	})

	var finalText string
	var err error
	switch pid {
	case AIProviderClaude:
		finalText, err = e.runAnthropicLoop(ctx, apiKey, model, effort, convID, prompt, tools, mcpSrv, emit)
	case AIProviderCodex:
		finalText, err = e.runOpenAILoop(ctx, apiKey, model, effort, convID, prompt, tools, mcpSrv, emit)
	default:
		finalText, err = e.runGeminiLoop(ctx, apiKey, model, effort, convID, prompt, tools, mcpSrv, emit)
	}

	if err != nil {
		if ctx.Err() != nil {
			emit(aiChatSSEEvent{
				Type:           "error",
				Provider:       string(pid),
				ConversationID: convID,
				Error:          "Cancelled.",
			})
			return
		}
		emit(aiChatSSEEvent{
			Type:           "error",
			Provider:       string(pid),
			ConversationID: convID,
			Error:          err.Error(),
		})
		return
	}

	emit(aiChatSSEEvent{
		Type:           "done",
		Provider:       string(pid),
		ConversationID: convID,
		Text:           strings.TrimSpace(finalText),
		DurationMs:     time.Since(t0).Milliseconds(),
	})
}

// ============================================================================
// 1. Google Gemini (`v1beta/models/{model}:streamGenerateContent?alt=sse`)
// ============================================================================

type geminiContent struct {
	Role  string       `json:"role"`
	Parts []geminiPart `json:"parts"`
}

type geminiPart struct {
	Text             string              `json:"text,omitempty"`
	Thought          bool                `json:"thought,omitempty"`
	ThoughtSignature string              `json:"thoughtSignature,omitempty"`
	FunctionCall     *geminiFunctionCall `json:"functionCall,omitempty"`
	FunctionResponse *geminiFunctionResp `json:"functionResponse,omitempty"`
}

type geminiFunctionCall struct {
	ID   string         `json:"id,omitempty"`
	Name string         `json:"name"`
	Args map[string]any `json:"args,omitempty"`
}

type geminiFunctionResp struct {
	ID       string         `json:"id,omitempty"`
	Name     string         `json:"name"`
	Response map[string]any `json:"response"`
}

func sanitizeSchemaForGemini(raw any) any {
	switch val := raw.(type) {
	case map[string]any:
		out := make(map[string]any, len(val))
		for k, v := range val {
			if k == "additionalProperties" || k == "$schema" {
				continue
			}
			out[k] = sanitizeSchemaForGemini(v)
		}
		if t, _ := out["type"].(string); t == "object" {
			if props, hasProps := out["properties"].(map[string]any); hasProps && len(props) == 0 {
				delete(out, "properties")
				delete(out, "required")
			}
		}
		return out
	case []any:
		out := make([]any, len(val))
		for i, item := range val {
			out[i] = sanitizeSchemaForGemini(item)
		}
		return out
	default:
		return raw
	}
}

func buildGeminiFunctionDeclarations(tools []mcp.Tool) []map[string]any {
	decls := make([]map[string]any, 0, len(tools))
	for _, t := range tools {
		d := map[string]any{
			"name":        t.Name,
			"description": t.Description,
		}
		if len(t.InputSchema) > 0 {
			sanitized, _ := sanitizeSchemaForGemini(t.InputSchema).(map[string]any)
			if len(sanitized) > 0 {
				d["parameters"] = sanitized
			}
		}
		decls = append(decls, d)
	}
	return decls
}

func wrapGeminiToolResponseObject(resText string, isErr bool) map[string]any {
	trimmed := strings.TrimSpace(resText)
	if trimmed == "" {
		return map[string]any{"ok": !isErr}
	}
	var parsed any
	if json.Unmarshal([]byte(trimmed), &parsed) == nil {
		if obj, ok := parsed.(map[string]any); ok {
			if isErr {
				if _, hasErr := obj["error"]; !hasErr {
					obj["isError"] = true
				}
			}
			return obj
		}
		if isErr {
			return map[string]any{"error": parsed}
		}
		return map[string]any{"result": parsed}
	}
	if isErr {
		return map[string]any{"error": trimmed}
	}
	return map[string]any{"result": trimmed}
}

func trimGeminiHistory(hist []geminiContent) []geminiContent {
	maxMsgs := maxRemoteConversationTurns * 4
	if len(hist) <= maxMsgs {
		return hist
	}
	start := len(hist) - maxMsgs
	for start < len(hist) {
		c := hist[start]
		if c.Role == "user" && len(c.Parts) > 0 && c.Parts[0].FunctionResponse == nil {
			break
		}
		start++
	}
	if start >= len(hist) {
		return nil
	}
	return append([]geminiContent(nil), hist[start:]...)
}

func (e *remoteAgentEngine) runGeminiLoop(
	ctx context.Context,
	apiKey, model, effort, convID, prompt string,
	tools []mcp.Tool,
	mcpSrv *mcp.Server,
	emit func(aiChatSSEEvent),
) (string, error) {
	e.mu.Lock()
	history := append([]geminiContent(nil), e.geminiHist[convID]...)
	e.mu.Unlock()

	history = trimGeminiHistory(history)
	history = append(history, geminiContent{
		Role:  "user",
		Parts: []geminiPart{{Text: prompt}},
	})

	funcDecls := buildGeminiFunctionDeclarations(tools)
	hc := e.endpoints.client(150 * time.Second)
	var allReplyText strings.Builder

	for round := 0; round < maxRemoteAgentToolRounds; round++ {
		genCfg := map[string]any{
			"temperature":     0.2,
			"maxOutputTokens": 4096,
		}
		lowerModel := strings.ToLower(model)
		if strings.HasPrefix(lowerModel, "gemini-2.5-flash") {
			switch effort {
			case "low":
				genCfg["thinkingConfig"] = map[string]any{"thinkingBudget": 0}
			case "medium":
				genCfg["thinkingConfig"] = map[string]any{"thinkingBudget": 1024}
			}
		}

		reqPayload := map[string]any{
			"systemInstruction": map[string]any{
				"parts": []map[string]any{{"text": slaprfEmbeddedAgentGuide}},
			},
			"contents":         history,
			"generationConfig": genCfg,
		}
		if len(funcDecls) > 0 {
			reqPayload["tools"] = []map[string]any{
				{"functionDeclarations": funcDecls},
			}
		}

		type geminiRoundRes struct {
			parts []geminiPart
			text  string
		}
		roundRes, err := retryRemoteAPICall(ctx, AIProviderAntigravity, convID, emit, func() (geminiRoundRes, error) {
			p, t, e := e.streamSingleGeminiRequest(ctx, hc, apiKey, model, reqPayload, func(delta string) {
				allReplyText.WriteString(delta)
				emit(aiChatSSEEvent{
					Type:           "delta",
					Provider:       string(AIProviderAntigravity),
					ConversationID: convID,
					Text:           delta,
				})
			})
			return geminiRoundRes{parts: p, text: t}, e
		})
		parts, roundText := roundRes.parts, roundRes.text
		if err != nil {
			return "", err
		}

		if len(parts) == 0 && roundText != "" {
			parts = []geminiPart{{Text: roundText}}
		}
		if len(parts) > 0 {
			history = append(history, geminiContent{
				Role:  "model",
				Parts: parts,
			})
		}

		var fnCalls []geminiFunctionCall
		for _, p := range parts {
			if p.FunctionCall != nil && strings.TrimSpace(p.FunctionCall.Name) != "" {
				fnCalls = append(fnCalls, *p.FunctionCall)
			}
		}
		if len(fnCalls) == 0 {
			e.mu.Lock()
			e.geminiHist[convID] = history
			e.mu.Unlock()
			return allReplyText.String(), nil
		}

		respParts := make([]geminiPart, 0, len(fnCalls))
		for _, fc := range fnCalls {
			emit(aiChatSSEEvent{
				Type:           "tool_start",
				Provider:       string(AIProviderAntigravity),
				ConversationID: convID,
				Tool:           fc.Name,
				Args:           fc.Args,
			})
			resText, isErr, durMs := executeMCPToolInProcess(ctx, mcpSrv, fc.Name, fc.Args)
			emit(aiChatSSEEvent{
				Type:           "tool_done",
				Provider:       string(AIProviderAntigravity),
				ConversationID: convID,
				Tool:           fc.Name,
				DurationMs:     durMs,
			})
			respParts = append(respParts, geminiPart{
				FunctionResponse: &geminiFunctionResp{
					ID:       fc.ID,
					Name:     fc.Name,
					Response: wrapGeminiToolResponseObject(resText, isErr),
				},
			})
		}
		history = append(history, geminiContent{
			Role:  "user",
			Parts: respParts,
		})
	}

	e.mu.Lock()
	e.geminiHist[convID] = history
	e.mu.Unlock()
	return allReplyText.String(), nil
}

func (e *remoteAgentEngine) streamSingleGeminiRequest(
	ctx context.Context,
	hc *http.Client,
	apiKey, model string,
	reqPayload map[string]any,
	onTextDelta func(string),
) ([]geminiPart, string, error) {
	bodyBytes, err := json.Marshal(reqPayload)
	if err != nil {
		return nil, "", err
	}
	endpoint := fmt.Sprintf("%s/v1beta/models/%s:streamGenerateContent?alt=sse", e.endpoints.geminiBase(), url.PathEscape(model))
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(bodyBytes))
	if err != nil {
		return nil, "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-goog-api-key", strings.TrimSpace(apiKey))

	resp, err := hc.Do(req)
	if err != nil {
		return nil, "", err
	}
	defer resp.Body.Close()

	// If thinkingConfig was rejected by a model variant that does not support thinkingBudget, retry once without thinkingConfig.
	if resp.StatusCode == http.StatusBadRequest {
		errBody, _ := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
		if genCfg, ok := reqPayload["generationConfig"].(map[string]any); ok && genCfg["thinkingConfig"] != nil &&
			strings.Contains(strings.ToLower(string(errBody)), "thinking") {
			delete(genCfg, "thinkingConfig")
			return e.streamSingleGeminiRequest(ctx, hc, apiKey, model, reqPayload, onTextDelta)
		}
		return nil, "", fmt.Errorf("%s", parseUpstreamAPIError(resp.StatusCode, errBody))
	}
	if resp.StatusCode != http.StatusOK {
		errBody, _ := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
		return nil, "", upstreamStatusError(resp.StatusCode, errBody)
	}

	var mergedParts []geminiPart
	var textAccum strings.Builder

	scanner := bufio.NewScanner(resp.Body)
	scanner.Buffer(make([]byte, 0, 64<<10), 4<<20)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if data == "" || data == "[DONE]" {
			continue
		}
		var chunk struct {
			Candidates []struct {
				Content struct {
					Parts []geminiPart `json:"parts"`
				} `json:"content"`
			} `json:"candidates"`
		}
		if json.Unmarshal([]byte(data), &chunk) != nil || len(chunk.Candidates) == 0 {
			continue
		}
		for _, p := range chunk.Candidates[0].Content.Parts {
			// Skip empty parts (e.g. finishReason chunks with `{"text":""}` or bare signatures)
			// because `omitempty` serializes them as `{}` which Gemini's Protobuf `oneof data` rejects.
			if p.Text == "" && p.FunctionCall == nil && p.FunctionResponse == nil {
				continue
			}
			if !p.Thought && p.FunctionCall == nil && p.Text != "" {
				textAccum.WriteString(p.Text)
				onTextDelta(p.Text)
				// Coalesce consecutive plain-text parts without thoughtSignature so stored history stays compact.
				if n := len(mergedParts); n > 0 && !mergedParts[n-1].Thought &&
					mergedParts[n-1].FunctionCall == nil && mergedParts[n-1].ThoughtSignature == "" && p.ThoughtSignature == "" {
					mergedParts[n-1].Text += p.Text
					continue
				}
			}
			mergedParts = append(mergedParts, p)
		}
	}
	if sErr := scanner.Err(); sErr != nil && ctx.Err() == nil {
		return mergedParts, textAccum.String(), sErr
	}
	return mergedParts, textAccum.String(), nil
}

// ============================================================================
// 2. Anthropic Claude (`POST /v1/messages`, `anthropic-version: 2023-06-01`)
// ============================================================================

type anthropicMessage struct {
	Role    string                  `json:"role"`
	Content []anthropicContentBlock `json:"content"`
}

type anthropicContentBlock struct {
	Type      string `json:"type"` // "text" | "tool_use" | "tool_result"
	Text      string `json:"text,omitempty"`
	ID        string `json:"id,omitempty"`
	Name      string `json:"name,omitempty"`
	Input     any    `json:"input,omitempty"`
	ToolUseID string `json:"tool_use_id,omitempty"`
	Content   string `json:"content,omitempty"`
	IsError   bool   `json:"is_error,omitempty"`
}

func buildAnthropicTools(tools []mcp.Tool) []map[string]any {
	out := make([]map[string]any, 0, len(tools))
	for _, t := range tools {
		schema := t.InputSchema
		if len(schema) == 0 {
			schema = map[string]any{"type": "object", "properties": map[string]any{}}
		}
		out = append(out, map[string]any{
			"name":         t.Name,
			"description":  t.Description,
			"input_schema": schema,
		})
	}
	return out
}

func trimAnthropicHistory(hist []anthropicMessage) []anthropicMessage {
	maxMsgs := maxRemoteConversationTurns * 4
	if len(hist) <= maxMsgs {
		return hist
	}
	start := len(hist) - maxMsgs
	for start < len(hist) {
		m := hist[start]
		if m.Role == "user" && len(m.Content) > 0 && m.Content[0].Type == "text" {
			break
		}
		start++
	}
	if start >= len(hist) {
		return nil
	}
	return append([]anthropicMessage(nil), hist[start:]...)
}

func (e *remoteAgentEngine) runAnthropicLoop(
	ctx context.Context,
	apiKey, model, _ /* effort */, convID, prompt string,
	tools []mcp.Tool,
	mcpSrv *mcp.Server,
	emit func(aiChatSSEEvent),
) (string, error) {
	e.mu.Lock()
	history := append([]anthropicMessage(nil), e.anthropicHist[convID]...)
	e.mu.Unlock()

	history = trimAnthropicHistory(history)
	history = append(history, anthropicMessage{
		Role:    "user",
		Content: []anthropicContentBlock{{Type: "text", Text: prompt}},
	})

	anthTools := buildAnthropicTools(tools)
	hc := e.endpoints.client(150 * time.Second)
	var allReplyText strings.Builder

	for round := 0; round < maxRemoteAgentToolRounds; round++ {
		reqPayload := map[string]any{
			"model":      model,
			"max_tokens": 4096,
			"system":     slaprfEmbeddedAgentGuide,
			"messages":   history,
			"stream":     true,
		}
		if len(anthTools) > 0 {
			reqPayload["tools"] = anthTools
		}

		blocks, err := retryRemoteAPICall(ctx, AIProviderClaude, convID, emit, func() ([]anthropicContentBlock, error) {
			return e.streamSingleAnthropicRequest(ctx, hc, apiKey, reqPayload, func(delta string) {
				allReplyText.WriteString(delta)
				emit(aiChatSSEEvent{
					Type:           "delta",
					Provider:       string(AIProviderClaude),
					ConversationID: convID,
					Text:           delta,
				})
			})
		})
		if err != nil {
			return "", err
		}
		if len(blocks) > 0 {
			history = append(history, anthropicMessage{
				Role:    "assistant",
				Content: blocks,
			})
		}

		var toolUses []anthropicContentBlock
		for _, b := range blocks {
			if b.Type == "tool_use" && strings.TrimSpace(b.Name) != "" {
				toolUses = append(toolUses, b)
			}
		}
		if len(toolUses) == 0 {
			e.mu.Lock()
			e.anthropicHist[convID] = history
			e.mu.Unlock()
			return allReplyText.String(), nil
		}

		toolResults := make([]anthropicContentBlock, 0, len(toolUses))
		for _, tu := range toolUses {
			argsMap, _ := tu.Input.(map[string]any)
			if argsMap == nil {
				argsMap = map[string]any{}
			}
			emit(aiChatSSEEvent{
				Type:           "tool_start",
				Provider:       string(AIProviderClaude),
				ConversationID: convID,
				Tool:           tu.Name,
				Args:           argsMap,
			})
			resText, isErr, durMs := executeMCPToolInProcess(ctx, mcpSrv, tu.Name, argsMap)
			emit(aiChatSSEEvent{
				Type:           "tool_done",
				Provider:       string(AIProviderClaude),
				ConversationID: convID,
				Tool:           tu.Name,
				DurationMs:     durMs,
			})
			toolResults = append(toolResults, anthropicContentBlock{
				Type:      "tool_result",
				ToolUseID: tu.ID,
				Content:   resText,
				IsError:   isErr,
			})
		}
		history = append(history, anthropicMessage{
			Role:    "user",
			Content: toolResults,
		})
	}

	e.mu.Lock()
	e.anthropicHist[convID] = history
	e.mu.Unlock()
	return allReplyText.String(), nil
}

func (e *remoteAgentEngine) streamSingleAnthropicRequest(
	ctx context.Context,
	hc *http.Client,
	apiKey string,
	reqPayload map[string]any,
	onTextDelta func(string),
) ([]anthropicContentBlock, error) {
	bodyBytes, err := json.Marshal(reqPayload)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, e.endpoints.anthropicBase()+"/v1/messages", bytes.NewReader(bodyBytes))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-api-key", strings.TrimSpace(apiKey))
	req.Header.Set("anthropic-version", "2023-06-01")

	resp, err := hc.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		errBody, _ := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
		return nil, upstreamStatusError(resp.StatusCode, errBody)
	}

	type wipBlock struct {
		block   anthropicContentBlock
		jsonBuf strings.Builder
	}
	var blocks []*wipBlock
	ensureIdx := func(idx int) *wipBlock {
		for len(blocks) <= idx {
			blocks = append(blocks, &wipBlock{})
		}
		return blocks[idx]
	}

	scanner := bufio.NewScanner(resp.Body)
	scanner.Buffer(make([]byte, 0, 64<<10), 4<<20)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if data == "" || data == "[DONE]" {
			continue
		}
		var ev struct {
			Type         string `json:"type"`
			Index        int    `json:"index"`
			ContentBlock struct {
				Type  string         `json:"type"`
				ID    string         `json:"id"`
				Name  string         `json:"name"`
				Text  string         `json:"text"`
				Input map[string]any `json:"input"`
			} `json:"content_block"`
			Delta struct {
				Type        string `json:"type"`
				Text        string `json:"text"`
				PartialJSON string `json:"partial_json"`
			} `json:"delta"`
			Error struct {
				Message string `json:"message"`
			} `json:"error"`
		}
		if json.Unmarshal([]byte(data), &ev) != nil {
			continue
		}
		switch ev.Type {
		case "error":
			if ev.Error.Message != "" {
				return nil, fmt.Errorf("Anthropic stream error: %s", ev.Error.Message)
			}
		case "content_block_start":
			wb := ensureIdx(ev.Index)
			wb.block.Type = ev.ContentBlock.Type
			wb.block.ID = ev.ContentBlock.ID
			wb.block.Name = ev.ContentBlock.Name
			if ev.ContentBlock.Type == "text" && ev.ContentBlock.Text != "" {
				wb.block.Text = ev.ContentBlock.Text
				onTextDelta(ev.ContentBlock.Text)
			}
			if ev.ContentBlock.Type == "tool_use" && len(ev.ContentBlock.Input) > 0 {
				wb.block.Input = ev.ContentBlock.Input
			}
		case "content_block_delta":
			wb := ensureIdx(ev.Index)
			switch ev.Delta.Type {
			case "text_delta":
				if wb.block.Type == "" {
					wb.block.Type = "text"
				}
				if ev.Delta.Text != "" {
					wb.block.Text += ev.Delta.Text
					onTextDelta(ev.Delta.Text)
				}
			case "input_json_delta":
				wb.jsonBuf.WriteString(ev.Delta.PartialJSON)
			}
		case "content_block_stop":
			if ev.Index >= 0 && ev.Index < len(blocks) {
				wb := blocks[ev.Index]
				if wb.block.Type == "tool_use" {
					rawJSON := strings.TrimSpace(wb.jsonBuf.String())
					if rawJSON != "" {
						var parsed map[string]any
						if json.Unmarshal([]byte(rawJSON), &parsed) == nil {
							wb.block.Input = parsed
						}
					}
					if wb.block.Input == nil {
						wb.block.Input = map[string]any{}
					}
				}
			}
		}
	}
	if sErr := scanner.Err(); sErr != nil && ctx.Err() == nil {
		return nil, sErr
	}

	out := make([]anthropicContentBlock, 0, len(blocks))
	for _, wb := range blocks {
		if wb.block.Type == "text" || wb.block.Type == "tool_use" {
			if wb.block.Type == "tool_use" && wb.block.Input == nil {
				rawJSON := strings.TrimSpace(wb.jsonBuf.String())
				var parsed map[string]any
				if rawJSON != "" && json.Unmarshal([]byte(rawJSON), &parsed) == nil {
					wb.block.Input = parsed
				} else {
					wb.block.Input = map[string]any{}
				}
			}
			out = append(out, wb.block)
		}
	}
	return out, nil
}

// ============================================================================
// 3. OpenAI (`POST /v1/chat/completions`)
// ============================================================================

type openAIMessage struct {
	Role       string           `json:"role"`
	Content    any              `json:"content,omitempty"`
	ToolCalls  []openAIToolCall `json:"tool_calls,omitempty"`
	ToolCallID string           `json:"tool_call_id,omitempty"`
}

type openAIToolCall struct {
	ID       string             `json:"id"`
	Type     string             `json:"type"`
	Function openAIFunctionCall `json:"function"`
}

type openAIFunctionCall struct {
	Name      string `json:"name"`
	Arguments string `json:"arguments"`
}

func buildOpenAITools(tools []mcp.Tool) []map[string]any {
	out := make([]map[string]any, 0, len(tools))
	for _, t := range tools {
		schema := t.InputSchema
		if len(schema) == 0 {
			schema = map[string]any{"type": "object", "properties": map[string]any{}}
		}
		out = append(out, map[string]any{
			"type": "function",
			"function": map[string]any{
				"name":        t.Name,
				"description": t.Description,
				"parameters":  schema,
			},
		})
	}
	return out
}

func openAISupportsReasoningEffort(model string) bool {
	m := strings.ToLower(strings.TrimSpace(model))
	return strings.HasPrefix(m, "o1") ||
		strings.HasPrefix(m, "o3") ||
		strings.HasPrefix(m, "o4") ||
		strings.HasPrefix(m, "gpt-5") ||
		strings.HasPrefix(m, "codex")
}

func trimOpenAIHistory(hist []openAIMessage) []openAIMessage {
	maxMsgs := maxRemoteConversationTurns * 4
	if len(hist) <= maxMsgs {
		return hist
	}
	start := len(hist) - maxMsgs
	for start < len(hist) {
		if hist[start].Role == "user" {
			break
		}
		start++
	}
	if start >= len(hist) {
		return nil
	}
	return append([]openAIMessage(nil), hist[start:]...)
}

func (e *remoteAgentEngine) runOpenAILoop(
	ctx context.Context,
	apiKey, model, effort, convID, prompt string,
	tools []mcp.Tool,
	mcpSrv *mcp.Server,
	emit func(aiChatSSEEvent),
) (string, error) {
	e.mu.Lock()
	history := append([]openAIMessage(nil), e.openAIHist[convID]...)
	e.mu.Unlock()

	history = trimOpenAIHistory(history)
	history = append(history, openAIMessage{
		Role:    "user",
		Content: prompt,
	})

	oaiTools := buildOpenAITools(tools)
	hc := e.endpoints.client(150 * time.Second)
	var allReplyText strings.Builder

	for round := 0; round < maxRemoteAgentToolRounds; round++ {
		msgs := make([]openAIMessage, 0, len(history)+1)
		msgs = append(msgs, openAIMessage{
			Role:    "system",
			Content: slaprfEmbeddedAgentGuide,
		})
		msgs = append(msgs, history...)

		reqPayload := map[string]any{
			"model":                 model,
			"messages":              msgs,
			"max_completion_tokens": 4096,
			"stream":                true,
		}
		if len(oaiTools) > 0 {
			reqPayload["tools"] = oaiTools
		}
		if openAISupportsReasoningEffort(model) {
			switch effort {
			case "medium", "high":
				reqPayload["reasoning_effort"] = effort
			default:
				reqPayload["reasoning_effort"] = "low"
			}
		}

		type openAIRoundRes struct {
			text  string
			calls []openAIToolCall
		}
		roundRes, err := retryRemoteAPICall(ctx, AIProviderCodex, convID, emit, func() (openAIRoundRes, error) {
			t, c, e := e.streamSingleOpenAIRequest(ctx, hc, apiKey, reqPayload, func(delta string) {
				allReplyText.WriteString(delta)
				emit(aiChatSSEEvent{
					Type:           "delta",
					Provider:       string(AIProviderCodex),
					ConversationID: convID,
					Text:           delta,
				})
			})
			return openAIRoundRes{text: t, calls: c}, e
		})
		textOut, toolCalls := roundRes.text, roundRes.calls
		if err != nil {
			return "", err
		}

		assistantMsg := openAIMessage{
			Role:      "assistant",
			ToolCalls: toolCalls,
		}
		if textOut != "" || len(toolCalls) == 0 {
			assistantMsg.Content = textOut
		}
		history = append(history, assistantMsg)

		if len(toolCalls) == 0 {
			e.mu.Lock()
			e.openAIHist[convID] = history
			e.mu.Unlock()
			return allReplyText.String(), nil
		}

		for _, tc := range toolCalls {
			var argsMap map[string]any
			if raw := strings.TrimSpace(tc.Function.Arguments); raw != "" {
				_ = json.Unmarshal([]byte(raw), &argsMap)
			}
			if argsMap == nil {
				argsMap = map[string]any{}
			}
			emit(aiChatSSEEvent{
				Type:           "tool_start",
				Provider:       string(AIProviderCodex),
				ConversationID: convID,
				Tool:           tc.Function.Name,
				Args:           argsMap,
			})
			resText, _, durMs := executeMCPToolInProcess(ctx, mcpSrv, tc.Function.Name, argsMap)
			emit(aiChatSSEEvent{
				Type:           "tool_done",
				Provider:       string(AIProviderCodex),
				ConversationID: convID,
				Tool:           tc.Function.Name,
				DurationMs:     durMs,
			})
			history = append(history, openAIMessage{
				Role:       "tool",
				ToolCallID: tc.ID,
				Content:    resText,
			})
		}
	}

	e.mu.Lock()
	e.openAIHist[convID] = history
	e.mu.Unlock()
	return allReplyText.String(), nil
}

func (e *remoteAgentEngine) streamSingleOpenAIRequest(
	ctx context.Context,
	hc *http.Client,
	apiKey string,
	reqPayload map[string]any,
	onTextDelta func(string),
) (string, []openAIToolCall, error) {
	bodyBytes, err := json.Marshal(reqPayload)
	if err != nil {
		return "", nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, e.endpoints.openAIBase()+"/v1/chat/completions", bytes.NewReader(bodyBytes))
	if err != nil {
		return "", nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(apiKey))

	resp, err := hc.Do(req)
	if err != nil {
		return "", nil, err
	}
	defer resp.Body.Close()

	// Fallback retry if a model variant rejects `reasoning_effort`.
	if resp.StatusCode == http.StatusBadRequest && reqPayload["reasoning_effort"] != nil {
		errBody, _ := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
		if strings.Contains(strings.ToLower(string(errBody)), "reasoning_effort") {
			delete(reqPayload, "reasoning_effort")
			return e.streamSingleOpenAIRequest(ctx, hc, apiKey, reqPayload, onTextDelta)
		}
		return "", nil, fmt.Errorf("%s", parseUpstreamAPIError(resp.StatusCode, errBody))
	}
	if resp.StatusCode != http.StatusOK {
		errBody, _ := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
		return "", nil, upstreamStatusError(resp.StatusCode, errBody)
	}

	type wipCall struct {
		id   string
		name string
		args strings.Builder
	}
	var calls []*wipCall
	ensureIdx := func(idx int) *wipCall {
		for len(calls) <= idx {
			calls = append(calls, &wipCall{})
		}
		return calls[idx]
	}

	var textBuf strings.Builder
	scanner := bufio.NewScanner(resp.Body)
	scanner.Buffer(make([]byte, 0, 64<<10), 4<<20)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if data == "" || data == "[DONE]" {
			continue
		}
		var chunk struct {
			Choices []struct {
				Delta struct {
					Content   string `json:"content"`
					ToolCalls []struct {
						Index    int    `json:"index"`
						ID       string `json:"id"`
						Function struct {
							Name      string `json:"name"`
							Arguments string `json:"arguments"`
						} `json:"function"`
					} `json:"tool_calls"`
				} `json:"delta"`
			} `json:"choices"`
		}
		if json.Unmarshal([]byte(data), &chunk) != nil || len(chunk.Choices) == 0 {
			continue
		}
		delta := chunk.Choices[0].Delta
		if delta.Content != "" {
			textBuf.WriteString(delta.Content)
			onTextDelta(delta.Content)
		}
		for _, tc := range delta.ToolCalls {
			wc := ensureIdx(tc.Index)
			if tc.ID != "" {
				wc.id = tc.ID
			}
			if tc.Function.Name != "" {
				wc.name += tc.Function.Name
			}
			if tc.Function.Arguments != "" {
				wc.args.WriteString(tc.Function.Arguments)
			}
		}
	}
	if sErr := scanner.Err(); sErr != nil && ctx.Err() == nil {
		return textBuf.String(), nil, sErr
	}

	var outCalls []openAIToolCall
	for i, wc := range calls {
		if strings.TrimSpace(wc.name) == "" {
			continue
		}
		cid := wc.id
		if cid == "" {
			cid = fmt.Sprintf("call_%d", i+1)
		}
		outCalls = append(outCalls, openAIToolCall{
			ID:   cid,
			Type: "function",
			Function: openAIFunctionCall{
				Name:      wc.name,
				Arguments: wc.args.String(),
			},
		})
	}
	return textBuf.String(), outCalls, nil
}
