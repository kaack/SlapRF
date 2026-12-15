package portable

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"testing/fstest"
)

func TestMobileBYOK_AllThreeRemoteProvidersExecuteInProcessMCPTools(t *testing.T) {
	// 1. Mock Google Gemini API (`GET /v1beta/models` + `POST /v1beta/models/{m}:streamGenerateContent?alt=sse`)
	var geminiTurnCalls atomic.Int32
	geminiSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("x-goog-api-key") != "AIzaSyTestKey1234567890ABCD" {
			http.Error(w, `{"error":{"message":"invalid gemini key"}}`, http.StatusUnauthorized)
			return
		}
		if r.Method == http.MethodGet && strings.HasPrefix(r.URL.Path, "/v1beta/models") {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"models":[{"name":"models/gemini-2.5-flash","displayName":"Gemini 2.5 Flash","supportedGenerationMethods":["generateContent"]}]}`))
			return
		}
		var payload map[string]any
		if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		// Ensure sanitized tool schemas contain zero `additionalProperties` keys (which Gemini Protobuf rejects).
		rawBody, _ := json.Marshal(payload["tools"])
		if bytes.Contains(rawBody, []byte(`"additionalProperties"`)) {
			http.Error(w, `{"error":{"message":"Unknown name additionalProperties"}}`, http.StatusBadRequest)
			return
		}

		callNum := geminiTurnCalls.Add(1)
		w.Header().Set("Content-Type", "text/event-stream")
		if callNum == 1 {
			// Round 1: emit a functionCall with a Gemini 2.5/3 `thoughtSignature` PLUS a trailing empty `{"text":""}` finish chunk
			// (which must be filtered out so Round 2 does not send `{}` violating Gemini Protobuf `oneof data`).
			_, _ = fmt.Fprint(w, "data: {\"candidates\":[{\"content\":{\"parts\":[{\"thoughtSignature\":\"sig-gem-1\",\"functionCall\":{\"id\":\"fc_1\",\"name\":\"pilots_upsert\",\"args\":{\"slotIndex\":1,\"callsign\":\"GemPilot\",\"channelCode\":\"R1\",\"enabled\":true}}}]}}]}\n\n")
			_, _ = fmt.Fprint(w, "data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"\"}]},\"finishReason\":\"STOP\"}]}\n\n")
			return
		}
		// Round 2: verify `thoughtSignature` and `functionResponse` object were echoed back in `contents` AND no empty `{}` part exists
		contentsRaw, _ := json.Marshal(payload["contents"])
		if !bytes.Contains(contentsRaw, []byte(`"sig-gem-1"`)) || !bytes.Contains(contentsRaw, []byte(`"functionResponse"`)) {
			http.Error(w, `{"error":{"message":"missing thoughtSignature or functionResponse"}}`, http.StatusBadRequest)
			return
		}
		if bytes.Contains(contentsRaw, []byte(`{}`)) {
			http.Error(w, `{"error":{"message":"empty part {} violates Gemini oneof data"}}`, http.StatusBadRequest)
			return
		}
		_, _ = fmt.Fprint(w, "data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"Added GemPilot \"}]}}]}\n\n")
		_, _ = fmt.Fprint(w, "data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"on R1.\"}]}}]}\n\n")
	}))
	defer geminiSrv.Close()

	// 2. Mock Anthropic Claude API (`GET /v1/models` + `POST /v1/messages`)
	var claudeTurnCalls atomic.Int32
	claudeSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("x-api-key") != "sk-ant-api03-testkey123456WXYZ" || r.Header.Get("anthropic-version") != "2023-06-01" {
			http.Error(w, `{"error":{"message":"invalid anthropic key"}}`, http.StatusUnauthorized)
			return
		}
		if r.Method == http.MethodGet && strings.HasPrefix(r.URL.Path, "/v1/models") {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"data":[{"id":"claude-sonnet-4-6","display_name":"Claude Sonnet 4.6"}]}`))
			return
		}
		var payload map[string]any
		_ = json.NewDecoder(r.Body).Decode(&payload)
		callNum := claudeTurnCalls.Add(1)
		w.Header().Set("Content-Type", "text/event-stream")
		if callNum == 1 {
			_, _ = fmt.Fprint(w, "data: {\"type\":\"content_block_start\",\"index\":0,\"content_block\":{\"type\":\"tool_use\",\"id\":\"toolu_01\",\"name\":\"pilots_upsert\"}}\n\n")
			_, _ = fmt.Fprint(w, "data: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"input_json_delta\",\"partial_json\":\"{\\\"slotIndex\\\":2,\\\"callsign\\\":\\\"ClaudePilot\\\",\"}}\n\n")
			_, _ = fmt.Fprint(w, "data: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"input_json_delta\",\"partial_json\":\"\\\"channelCode\\\":\\\"R3\\\",\\\"enabled\\\":true}\"}}\n\n")
			_, _ = fmt.Fprint(w, "data: {\"type\":\"content_block_stop\",\"index\":0}\n\n")
			return
		}
		msgsRaw, _ := json.Marshal(payload["messages"])
		if !bytes.Contains(msgsRaw, []byte(`"tool_result"`)) || !bytes.Contains(msgsRaw, []byte(`"toolu_01"`)) {
			http.Error(w, `{"error":{"message":"missing tool_result"}}`, http.StatusBadRequest)
			return
		}
		_, _ = fmt.Fprint(w, "data: {\"type\":\"content_block_start\",\"index\":0,\"content_block\":{\"type\":\"text\",\"text\":\"\"}}\n\n")
		_, _ = fmt.Fprint(w, "data: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"text_delta\",\"text\":\"Added ClaudePilot on R3.\"}}\n\n")
		_, _ = fmt.Fprint(w, "data: {\"type\":\"content_block_stop\",\"index\":0}\n\n")
	}))
	defer claudeSrv.Close()

	// 3. Mock OpenAI API (`GET /v1/models` + `POST /v1/chat/completions`)
	var openAITurnCalls atomic.Int32
	openAISrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer sk-proj-testkey1234569876QWER" {
			http.Error(w, `{"error":{"message":"invalid openai key"}}`, http.StatusUnauthorized)
			return
		}
		if r.Method == http.MethodGet && strings.HasPrefix(r.URL.Path, "/v1/models") {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"data":[{"id":"gpt-5-mini"},{"id":"gpt-4.1-mini"}]}`))
			return
		}
		var payload map[string]any
		_ = json.NewDecoder(r.Body).Decode(&payload)
		callNum := openAITurnCalls.Add(1)
		w.Header().Set("Content-Type", "text/event-stream")
		if callNum == 1 {
			_, _ = fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"tool_calls\":[{\"index\":0,\"id\":\"call_oai_1\",\"function\":{\"name\":\"pilots_upsert\",\"arguments\":\"{\\\"slotIndex\\\":3,\"}}]}}]}\n\n")
			_, _ = fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"tool_calls\":[{\"index\":0,\"function\":{\"arguments\":\"\\\"callsign\\\":\\\"CodexPilot\\\",\\\"channelCode\\\":\\\"R6\\\",\\\"enabled\\\":true}\"}}]}}]}\n\n")
			_, _ = fmt.Fprint(w, "data: [DONE]\n\n")
			return
		}
		msgsRaw, _ := json.Marshal(payload["messages"])
		if !bytes.Contains(msgsRaw, []byte(`"call_oai_1"`)) {
			http.Error(w, `{"error":{"message":"missing tool call response"}}`, http.StatusBadRequest)
			return
		}
		_, _ = fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"content\":\"Added CodexPilot on R6.\"}}]}\n\n")
		_, _ = fmt.Fprint(w, "data: [DONE]\n\n")
	}))
	defer openAISrv.Close()

	srv := NewServer(Config{
		Version:             "test-byok",
		StaticFS:            fstest.MapFS{"index.html": &fstest.MapFile{Data: []byte("ok")}},
		DisableTeacher:      true,
		DisableHostAIProbes: true,
		EnableMobileBYOK:    true,
		RemoteAIEndpoints: RemoteAIEndpoints{
			GeminiBaseURL:    geminiSrv.URL,
			AnthropicBaseURL: claudeSrv.URL,
			OpenAIBaseURL:    openAISrv.URL,
		},
	})
	defer srv.Close()
	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	// Step A: Initial GET /v1/ai/status shows 3 BYOK api_key providers with available=false
	resp, err := http.Get(ts.URL + "/v1/ai/status")
	if err != nil {
		t.Fatalf("GET /v1/ai/status: %v", err)
	}
	var st AIAssistantStatus
	_ = json.NewDecoder(resp.Body).Decode(&st)
	resp.Body.Close()
	if !st.Supported || st.Available || len(st.Providers) != 3 {
		t.Fatalf("unexpected initial BYOK status: supported=%v available=%v providers=%d", st.Supported, st.Available, len(st.Providers))
	}
	for _, p := range st.Providers {
		if p.AuthMode != "api_key" || !p.Installed || p.LoggedIn {
			t.Fatalf("unexpected initial provider %+v", p)
		}
	}

	// Step B: Save API keys for all 3 providers via PUT /v1/ai/config; verify masked accounts & zero raw key leakage
	cfgBody := `{
		"apiKeys": {
			"antigravity": "AIzaSyTestKey1234567890ABCD",
			"claude": "sk-ant-api03-testkey123456WXYZ",
			"codex": "sk-proj-testkey1234569876QWER"
		}
	}`
	putReq, _ := http.NewRequest(http.MethodPut, ts.URL+"/v1/ai/config", strings.NewReader(cfgBody))
	putReq.Header.Set("Content-Type", "application/json")
	putResp, err := http.DefaultClient.Do(putReq)
	if err != nil {
		t.Fatalf("PUT /v1/ai/config: %v", err)
	}
	rawStatusBytes := new(bytes.Buffer)
	_, _ = rawStatusBytes.ReadFrom(putResp.Body)
	putResp.Body.Close()
	if strings.Contains(rawStatusBytes.String(), "AIzaSyTestKey") ||
		strings.Contains(rawStatusBytes.String(), "testkey123456") {
		t.Fatalf("raw API key leaked in status payload: %s", rawStatusBytes.String())
	}
	_ = json.Unmarshal(rawStatusBytes.Bytes(), &st)
	if !st.Available || !st.Config.Enabled {
		t.Fatalf("expected BYOK assistant auto-enabled and available after saving first key, got %+v", st)
	}

	runChatAndCheck := func(provider string, prompt string, wantReply string) {
		t.Helper()
		chatBody, _ := json.Marshal(map[string]any{
			"provider": provider,
			"prompt":   prompt,
		})
		cResp, cErr := http.Post(ts.URL+"/v1/ai/chat", "application/json", bytes.NewReader(chatBody))
		if cErr != nil {
			t.Fatalf("POST /v1/ai/chat (%s): %v", provider, cErr)
		}
		defer cResp.Body.Close()
		if cResp.StatusCode != http.StatusOK {
			b := new(bytes.Buffer)
			_, _ = b.ReadFrom(cResp.Body)
			t.Fatalf("POST /v1/ai/chat (%s) status=%d: %s", provider, cResp.StatusCode, b.String())
		}
		sseRaw := new(bytes.Buffer)
		_, _ = sseRaw.ReadFrom(cResp.Body)
		var sawToolStart, sawToolDone bool
		var doneText string
		for _, line := range strings.Split(sseRaw.String(), "\n") {
			line = strings.TrimSpace(line)
			if !strings.HasPrefix(line, "data:") {
				continue
			}
			var ev aiChatSSEEvent
			if json.Unmarshal([]byte(strings.TrimSpace(strings.TrimPrefix(line, "data:"))), &ev) != nil {
				continue
			}
			switch ev.Type {
			case "tool_start":
				if ev.Tool == "pilots_upsert" {
					sawToolStart = true
				}
			case "tool_done":
				if ev.Tool == "pilots_upsert" {
					sawToolDone = true
				}
			case "done":
				doneText = ev.Text
			case "error":
				t.Fatalf("unexpected SSE error for %s: %s", provider, ev.Error)
			}
		}
		if !sawToolStart || !sawToolDone || doneText != wantReply {
			t.Fatalf("provider %s: sawToolStart=%v sawToolDone=%v doneText=%q (want %q)\nSSE:\n%s",
				provider, sawToolStart, sawToolDone, doneText, wantReply, sseRaw.String())
		}
	}

	// Step C: Execute tool-calling prompts across Gemini, Claude, and OpenAI
	runChatAndCheck("antigravity", "Add GemPilot on R1", "Added GemPilot on R1.")
	runChatAndCheck("claude", "Add ClaudePilot on R3", "Added ClaudePilot on R3.")
	runChatAndCheck("codex", "Add CodexPilot on R6", "Added CodexPilot on R6.")

	// Verify all 3 pilots were genuinely mutated in SlapRF's timing engine via in-process MCP!
	pilotsResp, err := http.Get(ts.URL + "/v1/pilots")
	if err != nil {
		t.Fatalf("GET /v1/pilots: %v", err)
	}
	pilotsJSON := new(bytes.Buffer)
	_, _ = pilotsJSON.ReadFrom(pilotsResp.Body)
	pilotsResp.Body.Close()
	for _, wantCallsign := range []string{"GemPilot", "ClaudePilot", "CodexPilot"} {
		if !strings.Contains(pilotsJSON.String(), wantCallsign) {
			t.Fatalf("expected %s in /v1/pilots after MCP tool execution, got %s", wantCallsign, pilotsJSON.String())
		}
	}

	// Step D: Clear key via POST /v1/ai/providers/codex:logout
	logoutReq, _ := http.NewRequest(http.MethodPost, ts.URL+"/v1/ai/providers/codex:logout", nil)
	logoutResp, err := http.DefaultClient.Do(logoutReq)
	if err != nil {
		t.Fatalf("POST /v1/ai/providers/codex:logout: %v", err)
	}
	var stLogout AIAssistantStatus
	_ = json.NewDecoder(logoutResp.Body).Decode(&stLogout)
	logoutResp.Body.Close()
	for _, p := range stLogout.Providers {
		if p.ID == AIProviderCodex && (p.LoggedIn || p.HasAPIKey || p.Account != "") {
			t.Fatalf("expected codex key cleared after logout, got %+v", p)
		}
	}
}
