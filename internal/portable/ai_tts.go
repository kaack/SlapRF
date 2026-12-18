package portable

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const defaultConversationalVoice = "Harper"

type aiTTSCacheEntry struct {
	key   string
	audio []byte
}

var (
	aiTTSCacheMu   sync.Mutex
	aiTTSCacheRing []aiTTSCacheEntry

	// SynthesizeConversationalTTSFunc synthesizes optional local server-side conversational speech
	// (when the local Phonon `ptts` CLI is installed) and is overridable in hermetic Go unit tests.
	// Note: SlapRF's browser & mobile WebView clients run Phonon (`gradium/phonon-31m-en`) directly
	// on-device via WebGPU / WebAssembly SIMD without calling any cloud TTS service.
	SynthesizeConversationalTTSFunc = synthesizeLocalPhononTTS
)

func lookupAITTSCache(key string) []byte {
	aiTTSCacheMu.Lock()
	defer aiTTSCacheMu.Unlock()
	for _, item := range aiTTSCacheRing {
		if item.key == key {
			cp := make([]byte, len(item.audio))
			copy(cp, item.audio)
			return cp
		}
	}
	return nil
}

func storeAITTSCache(key string, audio []byte) {
	if len(audio) == 0 || len(audio) > 2<<20 {
		return
	}
	cp := make([]byte, len(audio))
	copy(cp, audio)
	aiTTSCacheMu.Lock()
	defer aiTTSCacheMu.Unlock()
	if len(aiTTSCacheRing) >= 24 {
		aiTTSCacheRing = aiTTSCacheRing[1:]
	}
	aiTTSCacheRing = append(aiTTSCacheRing, aiTTSCacheEntry{key: key, audio: cp})
}

func synthesizeLocalPhononCLIWAV(ctx context.Context, text, voice string) ([]byte, error) {
	binPath, err := exec.LookPath("ptts")
	if err != nil {
		if home, hErr := os.UserHomeDir(); hErr == nil {
			for _, rel := range []string{
				filepath.Join(".cargo", "bin", "ptts"),
				filepath.Join(".local", "bin", "ptts"),
			} {
				cand := filepath.Join(home, rel)
				if st, sErr := os.Stat(cand); sErr == nil && !st.IsDir() {
					binPath = cand
					break
				}
			}
		}
	}
	if binPath == "" {
		return nil, errors.New("local ptts binary not installed (browser client runs Phonon TTS on-device)")
	}

	tmpDir, err := os.MkdirTemp("", "slaprf-phonon-*")
	if err != nil {
		return nil, err
	}
	defer func() { _ = os.RemoveAll(tmpDir) }()

	outWAV := filepath.Join(tmpDir, "reply.wav")
	args := []string{"generate", "--lang", "en", "-o", outWAV}
	if v := strings.TrimSpace(voice); v != "" && !strings.HasPrefix(v, "en-") {
		args = append(args, "--voice", v)
	}
	args = append(args, text)

	cCtx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	cmd := exec.CommandContext(cCtx, binPath, args...)
	if out, cErr := cmd.CombinedOutput(); cErr != nil {
		return nil, fmt.Errorf("ptts: %w (%s)", cErr, strings.TrimSpace(string(out)))
	}
	data, err := os.ReadFile(outWAV)
	if err != nil || len(data) < 44 {
		return nil, errors.New("empty ptts WAV output")
	}
	return data, nil
}

func synthesizeLocalPhononTTS(ctx context.Context, text, voice string) ([]byte, error) {
	if strings.TrimSpace(voice) == "" {
		voice = defaultConversationalVoice
	}
	key := voice + "|" + text
	if cached := lookupAITTSCache(key); len(cached) > 0 {
		return cached, nil
	}
	wav, err := synthesizeLocalPhononCLIWAV(ctx, text, voice)
	if err != nil {
		return nil, err
	}
	storeAITTSCache(key, wav)
	return wav, nil
}

func detectTTSAudioContentType(audio []byte) string {
	if len(audio) >= 12 && bytes.Equal(audio[:4], []byte("RIFF")) && bytes.Equal(audio[8:12], []byte("WAVE")) {
		return "audio/wav"
	}
	return "audio/mpeg"
}

func (s *Server) handleAITTS(w http.ResponseWriter, r *http.Request) {
	if !s.isAllowedOrigin(r) {
		http.Error(w, "forbidden origin", http.StatusForbidden)
		return
	}
	var req struct {
		Text  string `json:"text"`
		Voice string `json:"voice,omitempty"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10)).Decode(&req); err != nil {
		writeJSONNoStore(w, http.StatusBadRequest, map[string]any{"error": "invalid JSON body"})
		return
	}
	clean := strings.TrimSpace(req.Text)
	if clean == "" {
		writeJSONNoStore(w, http.StatusBadRequest, map[string]any{"error": "text is required"})
		return
	}
	if len(clean) > 600 {
		clean = clean[:600]
	}

	audio, err := SynthesizeConversationalTTSFunc(r.Context(), clean, strings.TrimSpace(req.Voice))
	if err != nil {
		if s.appLog != nil {
			s.appLog.Debugf("[AI][TTS] Local server-side Phonon CLI unavailable (len=%d): %v", len(clean), err)
		}
		writeJSONNoStore(w, http.StatusServiceUnavailable, map[string]any{
			"error": fmt.Sprintf("local server-side Phonon TTS unavailable: %v", err),
		})
		return
	}

	w.Header().Set("Content-Type", detectTTSAudioContentType(audio))
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(audio)
}

func (s *Server) handleAITTSPrewarm(w http.ResponseWriter, r *http.Request) {
	if !s.isAllowedOrigin(r) {
		http.Error(w, "forbidden origin", http.StatusForbidden)
		return
	}
	writeJSONNoStore(w, http.StatusOK, map[string]any{"ok": true, "engine": "phonon-on-device"})
}
