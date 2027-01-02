package edgetxsim

import (
	"crypto/md5"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"slaprf/internal/backpackweb"
)

type simSavedWifi struct {
	SSID string `json:"ssid"`
	Pass string `json:"-"`
}

type simScanNet struct {
	SSID    string `json:"ssid"`
	RSSI    int    `json:"rssi"`
	Secured bool   `json:"secured"`
}

type SimBackpack struct {
	mu             sync.Mutex
	apActive       bool
	adminUnlocked  bool
	apSsid         string
	uidHex         string
	uidSynced      bool
	bindSeq        int
	ssid           string
	savedNets      []simSavedWifi
	scanNets       []simScanNet
	configuredHost string
	configuredPort int
	discoveredIP   string
	serverPort     int
	connected      bool
	authB64        string
	mode           string
	traces         []string
}

func defaultSimSavedNets() []simSavedWifi {
	return []simSavedWifi{
		{SSID: "SlapRF-Field", Pass: "slaprf123"},
		{SSID: "WhoopNight-2G", Pass: "whoop123"},
		{SSID: "ClubOpen-2.4G", Pass: ""},
		{SSID: "HomeBench-WiFi", Pass: "ancientchair899"},
	}
}

func newSimBackpack() *SimBackpack {
	return &SimBackpack{
		apActive:       false,
		adminUnlocked:  false,
		apSsid:         "SlapRF Link 9B0D",
		uidHex:         "44F381E29B0D",
		uidSynced:      true,
		ssid:           "SlapRF-Field",
		savedNets:      defaultSimSavedNets(),
		scanNets:       []simScanNet{{SSID: "SlapRF-Field", RSSI: -46, Secured: true}, {SSID: "WhoopNight-2G", RSSI: -54, Secured: true}, {SSID: "ClubOpen-2.4G", RSSI: -63, Secured: false}, {SSID: "HomeBench-WiFi", RSSI: -74, Secured: true}},
		configuredPort: 8090,
		discoveredIP:   "127.0.0.1",
		serverPort:     8090,
		connected:      true,
		mode:           "practice",
		traces:         []string{"#1 @2s SIM_BOOT SlapRF-Link v0.1.1", "#2 @3s WIFI_OK SlapRF-Field"},
	}
}

func (b *SimBackpack) logf(format string, args ...any) {
	line := fmt.Sprintf("#%d @%ds %s", len(b.traces)+1, int(time.Now().Unix()%10000), fmt.Sprintf(format, args...))
	b.traces = append(b.traces, line)
	if len(b.traces) > 16 {
		b.traces = b.traces[len(b.traces)-16:]
	}
}

func (b *SimBackpack) isAuthedLocked(r *http.Request) bool {
	if b.apActive || b.adminUnlocked || !b.uidSynced {
		return true
	}
	key := strings.TrimSpace(r.Header.Get("X-Backpack-Key"))
	return key != "" && strings.EqualFold(key, b.uidHex)
}

func (b *SimBackpack) mdnsHostLocked() string {
	suf := ""
	if len(b.apSsid) >= 4 {
		tail := strings.TrimSpace(b.apSsid[len(b.apSsid)-4:])
		if len(tail) == 4 {
			ok := true
			for i := 0; i < 4; i++ {
				c := tail[i]
				if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')) {
					ok = false
					break
				}
			}
			if ok {
				suf = strings.ToLower(tail)
			}
		}
	}
	if suf == "" && len(b.uidHex) >= 4 {
		suf = strings.ToLower(b.uidHex[len(b.uidHex)-4:])
	}
	if suf == "" {
		suf = "9b0d"
	}
	return "slaprf-link-" + suf + ".local"
}

func (b *SimBackpack) statusMapLocked(authed bool) map[string]any {
	ip := "192.168.1.28"
	rssi := -62
	ssid := b.ssid
	if b.apActive {
		ip = "10.0.0.1"
		rssi = 0
		ssid = ""
	}
	out := map[string]any{
		"version":        "SlapRF-Link v0.1.1 (Sim)",
		"uidSynced":      b.uidSynced,
		"bindSeq":        b.bindSeq,
		"syncPending":    false,
		"adminUnlocked":  authed,
		"apActive":       b.apActive,
		"apSsid":         b.apSsid,
		"mdnsHost":       b.mdnsHostLocked(),
		"hasAuth":        b.authB64 != "",
		"ssid":           ssid,
		"savedCount":     len(b.savedNets),
		"ip":             ip,
		"rssi":           rssi,
		"configuredHost": b.configuredHost,
		"configuredPort": b.configuredPort,
		"discoveredIp":   b.discoveredIP,
		"serverPort":     b.serverPort,
		"connected":      b.connected && !b.apActive,
		"authRequired":   false,
		"mode":           b.mode,
		"label":          "",
		"frameBytes":     54,
		"freeHeap":       41984,
	}
	if authed {
		out["uid"] = b.uidHex
	}
	return out
}

func deriveElrsUIDHex(phrase string) string {
	sum := md5.Sum([]byte(fmt.Sprintf(`-DMY_BINDING_PHRASE="%s"`, phrase)))
	u0 := sum[0] &^ 0x01
	return fmt.Sprintf("%02X%02X%02X%02X%02X%02X", u0, sum[1], sum[2], sum[3], sum[4], sum[5])
}

func RegisterBackpackSimRoutes(mux *http.ServeMux, webDir string) *SimBackpack {
	bp := newSimBackpack()

	var staticHandler http.Handler
	if webDir != "" {
		if info, err := os.Stat(filepath.Join(webDir, "index.html")); err == nil && !info.IsDir() {
			staticHandler = http.StripPrefix("/backpack/", http.FileServer(http.Dir(webDir)))
		}
	}

	mux.HandleFunc("/backpack", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/backpack/", http.StatusFound)
	})

	handleStatusOrSlaprf := func(w http.ResponseWriter, r *http.Request) {
		bp.mu.Lock()
		defer bp.mu.Unlock()
		q := r.URL.Query()
		wantsMutate := q.Has("ssid") || q.Has("pass") || q.Has("host") || q.Has("port") || q.Has("auth")
		authed := bp.isAuthedLocked(r)
		if wantsMutate && !authed {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"status": "error", "msg": "Unauthorized"})
			return
		}
		if q.Has("host") {
			bp.configuredHost = strings.TrimSpace(q.Get("host"))
			bp.logf("SET_HOST %s", bp.configuredHost)
		}
		if q.Has("port") {
			if p, err := strconv.Atoi(q.Get("port")); err == nil && p > 0 && p <= 65535 {
				bp.configuredPort = p
				bp.serverPort = p
			}
		}
		if q.Has("auth") {
			a := q.Get("auth")
			if a == "clear" {
				bp.authB64 = ""
			} else {
				bp.authB64 = a
			}
		}
		writeJSON(w, http.StatusOK, bp.statusMapLocked(authed))
	}

	mux.HandleFunc("/backpack/status", handleStatusOrSlaprf)
	mux.HandleFunc("/backpack/slaprf", handleStatusOrSlaprf)

	mux.HandleFunc("/backpack/wifi/scan", func(w http.ResponseWriter, r *http.Request) {
		bp.mu.Lock()
		defer bp.mu.Unlock()
		if !bp.isAuthedLocked(r) {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"status": "error", "msg": "Unauthorized"})
			return
		}
		nets := make([]map[string]any, 0, len(bp.scanNets))
		for _, n := range bp.scanNets {
			saved := false
			for _, sv := range bp.savedNets {
				if sv.SSID == n.SSID {
					saved = true
					break
				}
			}
			nets = append(nets, map[string]any{
				"ssid": n.SSID, "rssi": n.RSSI, "secured": n.Secured, "saved": saved,
			})
		}
		writeJSON(w, http.StatusOK, map[string]any{"scanning": false, "networks": nets})
	})

	mux.HandleFunc("/backpack/wifi/saved", func(w http.ResponseWriter, r *http.Request) {
		bp.mu.Lock()
		defer bp.mu.Unlock()
		if !bp.isAuthedLocked(r) {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"status": "error", "msg": "Unauthorized"})
			return
		}
		nets := make([]map[string]any, 0, len(bp.savedNets))
		for _, n := range bp.savedNets {
			nets = append(nets, map[string]any{
				"ssid": n.SSID, "pass": n.Pass, "active": !bp.apActive && bp.ssid == n.SSID,
			})
		}
		writeJSON(w, http.StatusOK, map[string]any{"networks": nets})
	})

	mux.HandleFunc("/backpack/wifi/connect", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"status": "error"})
			return
		}
		_ = r.ParseForm()
		bp.mu.Lock()
		defer bp.mu.Unlock()
		if !bp.isAuthedLocked(r) {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"status": "error", "msg": "Unauthorized"})
			return
		}
		ssid := strings.TrimSpace(r.FormValue("ssid"))
		if ssid == "" {
			writeJSON(w, http.StatusBadRequest, map[string]any{"status": "error", "msg": "Missing ssid"})
			return
		}
		pass := r.FormValue("pass")
		found := false
		for i, sv := range bp.savedNets {
			if sv.SSID == ssid {
				if pass != "" {
					bp.savedNets[i].Pass = pass
				}
				found = true
				break
			}
		}
		if !found {
			bp.savedNets = append([]simSavedWifi{{SSID: ssid, Pass: pass}}, bp.savedNets...)
		}
		bp.ssid = ssid
		bp.apActive = false
		bp.connected = true
		bp.logf("WIFI_JOIN %s", ssid)
		writeJSON(w, http.StatusOK, map[string]any{"status": "ok", "ssid": ssid})
	})

	mux.HandleFunc("/backpack/wifi/forget", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"status": "error"})
			return
		}
		_ = r.ParseForm()
		bp.mu.Lock()
		defer bp.mu.Unlock()
		if !bp.isAuthedLocked(r) {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"status": "error", "msg": "Unauthorized"})
			return
		}
		ssid := strings.TrimSpace(r.FormValue("ssid"))
		kept := bp.savedNets[:0]
		for _, sv := range bp.savedNets {
			if sv.SSID != ssid {
				kept = append(kept, sv)
			}
		}
		bp.savedNets = kept
		bp.logf("WIFI_FORGET %s", ssid)
		writeJSON(w, http.StatusOK, map[string]any{"status": "ok"})
	})

	mux.HandleFunc("/backpack/set-phrase", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"status": "error"})
			return
		}
		_ = r.ParseForm()
		bp.mu.Lock()
		defer bp.mu.Unlock()
		if !bp.isAuthedLocked(r) {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"status": "error", "msg": "Unauthorized"})
			return
		}
		phrase := strings.TrimSpace(r.FormValue("phrase"))
		if phrase == "" {
			writeJSON(w, http.StatusBadRequest, map[string]any{"status": "error", "msg": "Missing phrase"})
			return
		}
		bp.uidHex = deriveElrsUIDHex(phrase)
		bp.uidSynced = true
		bp.logf("WEB_PHRASE %s", bp.uidHex)
		writeJSON(w, http.StatusOK, bp.statusMapLocked(true))
	})

	mux.HandleFunc("/backpack/reset-uid", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"status": "error"})
			return
		}
		bp.mu.Lock()
		defer bp.mu.Unlock()
		if !bp.isAuthedLocked(r) {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"status": "error", "msg": "Unauthorized"})
			return
		}
		bp.uidHex = "4CEBD6CBB607"
		bp.uidSynced = false
		bp.logf("RESET_UID %s", bp.uidHex)
		writeJSON(w, http.StatusOK, bp.statusMapLocked(true))
	})

	mux.HandleFunc("/backpack/sync-uid", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"status": "error"})
			return
		}
		bp.mu.Lock()
		defer bp.mu.Unlock()
		if !bp.isAuthedLocked(r) {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"status": "error", "msg": "Unauthorized"})
			return
		}
		bp.uidHex = "44F381E29B0D"
		bp.uidSynced = true
		bp.bindSeq++
		bp.logf("MSP_BIND %s", bp.uidHex)
		st := bp.statusMapLocked(true)
		st["status"] = "ok"
		writeJSON(w, http.StatusOK, st)
	})

	mux.HandleFunc("/backpack/trace", func(w http.ResponseWriter, r *http.Request) {
		bp.mu.Lock()
		defer bp.mu.Unlock()
		if !bp.isAuthedLocked(r) {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"status": "error", "msg": "Unauthorized"})
			return
		}
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		_, _ = w.Write([]byte(strings.Join(bp.traces, "\n") + "\n"))
	})

	mux.HandleFunc("/backpack/update", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"status": "error"})
			return
		}
		bp.mu.Lock()
		defer bp.mu.Unlock()
		if !bp.isAuthedLocked(r) {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"status": "error", "msg": "Unauthorized"})
			return
		}
		bp.logf("SIM_OTA_OK")
		writeJSON(w, http.StatusOK, map[string]any{"status": "ok", "msg": "Flashed! Rebooting..."})
	})

	mux.HandleFunc("/backpack/reboot", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"status": "error"})
			return
		}
		bp.mu.Lock()
		defer bp.mu.Unlock()
		if !bp.isAuthedLocked(r) {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"status": "error", "msg": "Unauthorized"})
			return
		}
		bp.logf("SIM_REBOOT")
		writeJSON(w, http.StatusOK, map[string]any{"status": "ok", "msg": "Rebooting..."})
	})

	mux.HandleFunc("/backpack/factory-reset", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"status": "error"})
			return
		}
		bp.mu.Lock()
		defer bp.mu.Unlock()
		if !bp.isAuthedLocked(r) {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"status": "error", "msg": "Unauthorized"})
			return
		}
		bp.savedNets = defaultSimSavedNets()
		bp.ssid = ""
		bp.connected = false
		bp.configuredHost = ""
		bp.configuredPort = 8090
		bp.authB64 = ""
		bp.uidHex = "4CEBD6CBB607"
		bp.uidSynced = false
		bp.logf("FACTORY_RESET")
		writeJSON(w, http.StatusOK, map[string]any{"status": "ok", "msg": "Factory reset complete. Rebooting..."})
	})

	mux.HandleFunc("/backpack/sim/state", func(w http.ResponseWriter, r *http.Request) {
		bp.mu.Lock()
		defer bp.mu.Unlock()
		if r.Method == http.MethodPost {
			var body struct {
				ApActive *bool   `json:"apActive"`
				ApSsid   *string `json:"apSsid"`
				UidHex   *string `json:"uidHex"`
			}
			if err := json.NewDecoder(r.Body).Decode(&body); err == nil {
				if body.ApActive != nil {
					bp.apActive = *body.ApActive
					bp.adminUnlocked = *body.ApActive
					bp.logf("SIM_AP %v", bp.apActive)
				}
				if body.ApSsid != nil && *body.ApSsid != "" {
					bp.apSsid = *body.ApSsid
				}
				if body.UidHex != nil && len(*body.UidHex) == 12 {
					bp.uidHex = strings.ToUpper(*body.UidHex)
					if body.ApSsid == nil || *body.ApSsid == "" {
						bp.apSsid = "SlapRF Link " + bp.uidHex[8:]
					}
				}
			}
		}
		writeJSON(w, http.StatusOK, bp.statusMapLocked(true))
	})

	mux.HandleFunc("/backpack/app.js", func(w http.ResponseWriter, r *http.Request) {
		js, err := backpackweb.BundleAppJS(webDir, false)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write(js)
	})

	mux.HandleFunc("/backpack/", func(w http.ResponseWriter, r *http.Request) {
		if staticHandler == nil {
			http.Error(w, "backpack web directory not found", http.StatusNotFound)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		staticHandler.ServeHTTP(w, r)
	})

	return bp
}
