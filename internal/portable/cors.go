package portable

import (
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"
)

var defaultTrustedWebOrigins = map[string]bool{
	"https://slaprf.app":      true,
	"https://www.slaprf.app":  true,
	"https://slaprf.fly":      true,
	"https://www.slaprf.fly":  true,
	"https://slaprf.link":     true,
	"https://www.slaprf.link": true,
	"https://kaack.github.io": true,
}

func isRadioLinkPublicCORSPath(p string) bool {
	return p == "/v1/radio/frame" || p == "/v1/radio:frame" || p == "/v1/radio/scripts"
}

func (s *Server) isAllowedOrigin(r *http.Request) bool {
	origin := strings.TrimSpace(r.Header.Get("Origin"))
	if origin == "" {
		return true
	}
	norm := strings.TrimRight(strings.ToLower(origin), "/")
	if defaultTrustedWebOrigins[norm] {
		return true
	}
	for _, extra := range s.cfg.AllowedOrigins {
		clean := strings.TrimRight(strings.ToLower(strings.TrimSpace(extra)), "/")
		if clean == "*" || (clean != "" && clean == norm) {
			return true
		}
	}

	u, err := url.Parse(origin)
	if err != nil {
		return false
	}
	if strings.EqualFold(u.Host, r.Host) {
		return true
	}
	origHost := u.Hostname()
	if isLoopbackHost(origHost) {
		return true
	}
	allowLANForReq := s.cfg.AllowLANOrigins ||
		(s.IsRadioLinkEnabled() &&
			isRadioLinkPublicCORSPath(r.URL.Path) &&
			(r.Method == http.MethodOptions || isRadioLinkPublicAPIRequest(r)))
	if allowLANForReq {
		if ip := net.ParseIP(origHost); ip != nil && (ip.IsPrivate() || ip.IsLinkLocalUnicast()) {
			return true
		}
		if strings.HasSuffix(strings.ToLower(origHost), ".local") {
			return true
		}
	}
	return false
}

func isVersionedAPIPath(p string) bool {
	return p == "/v1" || strings.HasPrefix(p, "/v1/")
}

func isMCPPath(p string) bool {
	return p == "/mcp" || strings.HasPrefix(p, "/mcp/")
}

// isMobileLinkClientRequest reports whether r carries a Mobile Link browser client ID (`fly` / `fly-*`).
func isMobileLinkClientRequest(r *http.Request) bool {
	if r == nil {
		return false
	}
	raw := strings.TrimSpace(r.Header.Get("X-SlapRF-Client"))
	if raw == "" {
		raw = strings.TrimSpace(r.URL.Query().Get("cid"))
	}
	low := strings.ToLower(raw)
	return low == "fly" || strings.HasPrefix(low, "fly-") || strings.HasPrefix(low, "fly_")
}

// isPublicPilotLinkAllowed reports whether the specific Pilot Link surface targeted by r is enabled.
func (s *Server) isPublicPilotLinkAllowed(r *http.Request) bool {
	if !isRadioLinkPublicAPIRequest(r) {
		return false
	}
	if r != nil && r.URL.Path == "/v1/version" {
		return s.IsRadioLinkEnabled()
	}
	if isMobileLinkClientRequest(r) {
		return s.IsMobileLinkEnabled()
	}
	return s.IsHandsetRadioLinkEnabled()
}

// isRadioLinkPublicAPIRequest reports whether r targets the UID/role-gated EdgeTX Radio & Mobile Link
// binary BFF surface (`/v1/radio/frame`, `/v1/radio:frame`, `/v1/radio/scripts`), excluding diagnostic
// `?format=json` and JSON action bodies.
func isRadioLinkPublicAPIRequest(r *http.Request) bool {
	if r == nil {
		return false
	}
	switch r.URL.Path {
	case "/v1/version":
		return r.Method == http.MethodGet || r.Method == http.MethodHead
	case "/v1/radio/scripts":
		return r.Method == http.MethodGet || r.Method == http.MethodHead
	case "/v1/radio/frame":
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			return false
		}
		return !strings.EqualFold(strings.TrimSpace(r.URL.Query().Get("format")), "json")
	case "/v1/radio:frame":
		if r.Method != http.MethodPost {
			return false
		}
		if strings.EqualFold(strings.TrimSpace(r.URL.Query().Get("format")), "json") {
			return false
		}
		ct := strings.ToLower(strings.TrimSpace(r.Header.Get("Content-Type")))
		return !strings.HasPrefix(ct, "application/json")
	default:
		return false
	}
}

type httpStatusRecorder struct {
	http.ResponseWriter
	status int
}

func (r *httpStatusRecorder) WriteHeader(code int) {
	r.status = code
	r.ResponseWriter.WriteHeader(code)
}

func (r *httpStatusRecorder) Flush() {
	if f, ok := r.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

func (s *Server) withCORSAndPNA(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := strings.TrimSpace(r.Header.Get("Origin"))
		if origin != "" {
			if !s.isAllowedOrigin(r) {
				if isVersionedAPIPath(r.URL.Path) || isMCPPath(r.URL.Path) {
					s.appLog.Warnf("[HTTP] %s %s -> 403 forbidden origin (%s)", r.Method, r.URL.Path, origin)
					http.Error(w, "forbidden origin", http.StatusForbidden)
					return
				}
			} else {
				w.Header().Set("Access-Control-Allow-Origin", origin)
				w.Header().Set("Vary", "Origin")
				w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
				w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Accept, Authorization, X-Requested-With, Mcp-Session-Id, Last-Event-ID, X-SlapRF-UID, X-SlapRF-Client, X-SlapRF-Host, X-EdgeTX-Target")
				w.Header().Set("Access-Control-Expose-Headers", "Location, Mcp-Session-Id, X-SlapRF-Page, X-SlapRF-Mode, X-SlapRF-Sim, X-SlapRF-Armed, X-SlapRF-Auth, X-SlapRF-Self-Claim")
				if strings.EqualFold(r.Header.Get("Access-Control-Request-Private-Network"), "true") {
					w.Header().Set("Access-Control-Allow-Private-Network", "true")
				}
			}
		}

		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		if isRadioLinkPublicAPIRequest(r) && isMobileLinkClientRequest(r) && r.URL.Path != "/v1/version" && !s.IsMobileLinkEnabled() {
			writeJSONNoStore(w, http.StatusForbidden, map[string]any{
				"error": "mobile link is disabled",
			})
			return
		}
		if (isVersionedAPIPath(r.URL.Path) || isMCPPath(r.URL.Path)) &&
			r.URL.Path != "/v1/capabilities" &&
			r.URL.Path != "/v1/auth/sessions" &&
			!s.isPublicPilotLinkAllowed(r) {
			if !s.isRequestAuthenticated(r) {
				writeJSONNoStore(w, http.StatusUnauthorized, map[string]any{
					"error": "authentication required",
				})
				return
			}
		}

		isWS := strings.HasPrefix(r.URL.Path, "/v1/ws/") || strings.EqualFold(r.Header.Get("Upgrade"), "websocket")
		if isVersionedAPIPath(r.URL.Path) && !isWS {
			start := time.Now()
			rec := &httpStatusRecorder{ResponseWriter: w, status: http.StatusOK}
			next.ServeHTTP(rec, r)
			dur := time.Since(start).Round(100 * time.Microsecond)
			httpTag := "[HTTP]"
			if s.isSimScopedHTTPPath(r.URL.Path) {
				httpTag = "[SIM][HTTP]"
			}
			switch {
			case rec.status >= 500:
				s.appLog.Errorf("%s %s %s -> %d (%s)", httpTag, r.Method, r.URL.Path, rec.status, dur)
			case rec.status >= 400:
				s.appLog.Warnf("%s %s %s -> %d (%s)", httpTag, r.Method, r.URL.Path, rec.status, dur)
			case r.Method != http.MethodGet && r.Method != http.MethodHead:
				s.appLog.Debugf("%s %s %s -> %d (%s)", httpTag, r.Method, r.URL.Path, rec.status, dur)
				if s.stream != nil {
					s.stream.broadcastStateSync(r.Method, r.URL.Path)
				}
			}
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) isSimScopedHTTPPath(path string) bool {
	if strings.HasPrefix(path, "/v1/sim") || strings.HasPrefix(path, "/v1/storage/sim") {
		return true
	}
	if strings.HasPrefix(path, "/v1/slaprf/") ||
		strings.HasPrefix(path, "/v1/laprf/") ||
		strings.HasPrefix(path, "/v1/rotorhazard/") ||
		strings.HasPrefix(path, "/v1/logs") ||
		strings.HasPrefix(path, "/v1/auth/") ||
		path == "/v1/storage" ||
		path == "/v1/storage/status" ||
		path == "/v1/storage:recordBackup" ||
		path == "/v1/capabilities" ||
		path == "/v1/version" {
		return false
	}
	return s.sim != nil && s.sim.IsRunning()
}
