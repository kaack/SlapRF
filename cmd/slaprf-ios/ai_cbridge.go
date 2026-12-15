//go:build ios

package main

/*
#include "cbridge.h"
#include <stdlib.h>
*/
import "C"

import (
	"context"
	"encoding/json"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unsafe"

	"slaprf/internal/portable"
)

type iosAIStreamEvent struct {
	Type           string `json:"type"`
	ConversationID string `json:"conversationId,omitempty"`
	Tool           string `json:"tool,omitempty"`
	Args           any    `json:"args,omitempty"`
	Text           string `json:"text,omitempty"`
	Error          string `json:"error,omitempty"`
	DurationMs     int64  `json:"durationMs,omitempty"`
}

var (
	iosAINextReqID atomic.Int64
	iosAIStreamsMu sync.Mutex
	iosAIStreams   = make(map[int64]chan iosAIStreamEvent)
)

type iosNativeAIProvider struct{}

func newIOSNativeAIProvider() portable.NativeAIProvider {
	return &iosNativeAIProvider{}
}

func (p *iosNativeAIProvider) Status() portable.NativeAIStatus {
	cjson := C.slaprf_ios_ai_status_json()
	if cjson == nil {
		return portable.NativeAIStatus{
			Installed: false,
			Available: false,
			Detail:    "Apple Intelligence (FoundationModels) is not available on this device.",
		}
	}
	defer C.free(unsafe.Pointer(cjson))
	raw := strings.TrimSpace(C.GoString(cjson))
	if raw == "" {
		return portable.NativeAIStatus{}
	}
	var st portable.NativeAIStatus
	if err := json.Unmarshal([]byte(raw), &st); err != nil {
		return portable.NativeAIStatus{
			Installed: false,
			Available: false,
			Detail:    "Failed to parse FoundationModels status.",
		}
	}
	return st
}

func (p *iosNativeAIProvider) Prewarm() {
	C.slaprf_ios_ai_prewarm()
}

func (p *iosNativeAIProvider) ResetConversation() {
	C.slaprf_ios_ai_reset()
}

func (p *iosNativeAIProvider) StreamChat(
	ctx context.Context,
	req portable.NativeAIChatRequest,
	emit func(evType, convID, tool string, args any, text, errMsg string, durMs int64),
) {
	reqBytes, err := json.Marshal(req)
	if err != nil {
		emit("error", "", "", nil, "", err.Error(), 0)
		return
	}

	reqID := iosAINextReqID.Add(1)
	ch := make(chan iosAIStreamEvent, 128)
	iosAIStreamsMu.Lock()
	iosAIStreams[reqID] = ch
	iosAIStreamsMu.Unlock()

	defer func() {
		iosAIStreamsMu.Lock()
		delete(iosAIStreams, reqID)
		iosAIStreamsMu.Unlock()
	}()

	creq := C.CString(string(reqBytes))
	rc := int(C.slaprf_ios_ai_start_chat(C.int64_t(reqID), creq))
	C.free(unsafe.Pointer(creq))
	if rc != 0 {
		emit("error", "", "", nil, "", "Apple FoundationModels bridge is not initialized.", 0)
		return
	}

	for {
		select {
		case <-ctx.Done():
			C.slaprf_ios_ai_cancel(C.int64_t(reqID))
			emit("error", "", "", nil, "", "Cancelled.", 0)
			return
		case ev, ok := <-ch:
			if !ok {
				return
			}
			emit(ev.Type, ev.ConversationID, ev.Tool, ev.Args, ev.Text, ev.Error, ev.DurationMs)
			if ev.Type == "done" || ev.Type == "error" {
				return
			}
		}
	}
}

// SlapRFAIEmitStreamEvent is invoked asynchronously from Swift (`SlapRFFoundationModelsShim`)
// to push `start`, `tool_start`, `tool_done`, `delta`, `done`, and `error` events into Go's SSE stream.
//
//export SlapRFAIEmitStreamEvent
func SlapRFAIEmitStreamEvent(reqID C.int64_t, cEventJson *C.char) {
	if cEventJson == nil {
		return
	}
	raw := strings.TrimSpace(C.GoString(cEventJson))
	if raw == "" {
		return
	}
	var ev iosAIStreamEvent
	if err := json.Unmarshal([]byte(raw), &ev); err != nil {
		return
	}
	id := int64(reqID)
	iosAIStreamsMu.Lock()
	ch, ok := iosAIStreams[id]
	iosAIStreamsMu.Unlock()
	if !ok {
		return
	}
	select {
	case ch <- ev:
	default:
		// Ensure terminal events (`done` / `error`) are never dropped even under heavy delta bursts.
		if ev.Type == "done" || ev.Type == "error" {
			go func() {
				select {
				case ch <- ev:
				case <-time.After(2 * time.Second):
				}
			}()
		}
	}
}

// SlapRFAIListMCPToolsJson returns the JSON array of registered SlapRF MCP tools (`[{name, description, inputSchema}, ...]`).
// Caller in Swift must free the returned string via `SlapRFFreeString`.
//
//export SlapRFAIListMCPToolsJson
func SlapRFAIListMCPToolsJson() *C.char {
	srvMu.Lock()
	srv := activeSrv
	srvMu.Unlock()
	if srv == nil || srv.MCPServer() == nil {
		return C.CString("[]")
	}
	tools := srv.MCPServer().Tools()
	b, err := json.Marshal(tools)
	if err != nil {
		return C.CString("[]")
	}
	return C.CString(string(b))
}

// SlapRFAICallMCPToolJson executes an MCP tool directly in-memory against the active Go server.
// Caller in Swift must free the returned string via `SlapRFFreeString`.
//
//export SlapRFAICallMCPToolJson
func SlapRFAICallMCPToolJson(cToolName *C.char, cArgsJson *C.char) *C.char {
	srvMu.Lock()
	srv := activeSrv
	srvMu.Unlock()
	if srv == nil || srv.MCPServer() == nil {
		return C.CString(`{"error":"SlapRF server is not running"}`)
	}
	toolName := ""
	if cToolName != nil {
		toolName = strings.TrimSpace(C.GoString(cToolName))
	}
	var args map[string]any
	if cArgsJson != nil {
		rawArgs := strings.TrimSpace(C.GoString(cArgsJson))
		if rawArgs != "" && rawArgs != "null" {
			_ = json.Unmarshal([]byte(rawArgs), &args)
		}
	}
	if args == nil {
		args = map[string]any{}
	}
	// If FoundationModels encoded a nested JSON object parameter (like `body` in `slaprf_api_call`) as a JSON string, decode it transparently.
	for k, v := range args {
		if strVal, ok := v.(string); ok {
			trimmed := strings.TrimSpace(strVal)
			if (strings.HasPrefix(trimmed, "{") && strings.HasSuffix(trimmed, "}")) ||
				(strings.HasPrefix(trimmed, "[") && strings.HasSuffix(trimmed, "]")) {
				if k == "body" || k == "patch" || k == "config" || k == "rules" || k == "pilot" || k == "pilots" || k == "stages" {
					var decoded any
					if json.Unmarshal([]byte(trimmed), &decoded) == nil {
						args[k] = decoded
					}
				}
			}
		}
	}

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	out, _, err := srv.MCPServer().ExecuteTool(ctx, toolName, args)
	if err != nil {
		b, _ := json.Marshal(map[string]any{"error": err.Error()})
		return C.CString(string(b))
	}
	return C.CString(out)
}
