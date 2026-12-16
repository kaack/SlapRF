package portable

import (
	"context"
	"encoding/json"
	"net/http"
	"os/exec"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"time"
)

// WiFiNetworkEntry describes a nearby 2.4 GHz Wi-Fi network discovered on the host OS
// for the Flasher's "Join Wi-Fi Network" combobox dropdown.
type WiFiNetworkEntry struct {
	SSID     string `json:"ssid"`
	Signal   int    `json:"signal"`
	Security string `json:"security,omitempty"`
	InUse    bool   `json:"inUse,omitempty"`
	Band     string `json:"band,omitempty"`
}

type wifiNetworksResponse struct {
	Supported bool               `json:"supported"`
	Networks  []WiFiNetworkEntry `json:"networks"`
}

// handleWiFiNetworks serves `GET /v1/wifi/networks` (optional `?rescan=1`), returning nearby
// 2.4 GHz Wi-Fi SSIDs sorted by currently-connected first, then signal strength descending.
func (s *Server) handleWiFiNetworks(w http.ResponseWriter, r *http.Request) {
	if !s.isAllowedOrigin(r) {
		http.Error(w, "forbidden origin", http.StatusForbidden)
		return
	}
	rescan := r.URL.Query().Get("rescan") == "1" || strings.EqualFold(r.URL.Query().Get("rescan"), "true")
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()

	supported, list := scanHost24GHzWiFiNetworks(ctx, rescan)
	if list == nil {
		list = []WiFiNetworkEntry{}
	}
	writeJSONNoStore(w, http.StatusOK, wifiNetworksResponse{
		Supported: supported,
		Networks:  list,
	})
}

func scanHost24GHzWiFiNetworks(ctx context.Context, rescan bool) (bool, []WiFiNetworkEntry) {
	switch runtime.GOOS {
	case "linux":
		return scanLinuxNmcli24GHz(ctx, rescan)
	case "windows":
		return scanWindowsNetsh24GHz(ctx)
	case "darwin":
		return scanMacOSAirport24GHz(ctx)
	default:
		return false, nil
	}
}

func splitNmcliFields(line string) []string {
	var fields []string
	var cur strings.Builder
	escaped := false
	for i := 0; i < len(line); i++ {
		ch := line[i]
		if escaped {
			cur.WriteByte(ch)
			escaped = false
			continue
		}
		if ch == '\\' {
			escaped = true
			continue
		}
		if ch == ':' {
			fields = append(fields, cur.String())
			cur.Reset()
			continue
		}
		cur.WriteByte(ch)
	}
	fields = append(fields, cur.String())
	return fields
}

func parseFreqMHz(raw string) int {
	raw = strings.TrimSpace(raw)
	if idx := strings.IndexByte(raw, ' '); idx > 0 {
		raw = raw[:idx]
	}
	n, _ := strconv.Atoi(raw)
	return n
}

func dedupeAndSortWiFiNetworks(entries []WiFiNetworkEntry) []WiFiNetworkEntry {
	bySSID := make(map[string]WiFiNetworkEntry, len(entries))
	for _, e := range entries {
		e.SSID = strings.TrimSpace(e.SSID)
		if e.SSID == "" || len(e.SSID) > 32 {
			continue
		}
		if prev, ok := bySSID[e.SSID]; ok {
			if e.InUse {
				prev.InUse = true
			}
			if e.Signal > prev.Signal {
				prev.Signal = e.Signal
				if e.Security != "" {
					prev.Security = e.Security
				}
			}
			bySSID[e.SSID] = prev
			continue
		}
		bySSID[e.SSID] = e
	}
	out := make([]WiFiNetworkEntry, 0, len(bySSID))
	for _, e := range bySSID {
		out = append(out, e)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].InUse != out[j].InUse {
			return out[i].InUse
		}
		if out[i].Signal != out[j].Signal {
			return out[i].Signal > out[j].Signal
		}
		return strings.ToLower(out[i].SSID) < strings.ToLower(out[j].SSID)
	})
	return out
}

func scanLinuxNmcli24GHz(ctx context.Context, rescan bool) (bool, []WiFiNetworkEntry) {
	nmcliBin, err := exec.LookPath("nmcli")
	if err != nil {
		return false, nil
	}
	rescanVal := "no"
	if rescan {
		rescanVal = "yes"
	}
	out, err := exec.CommandContext(
		ctx,
		nmcliBin,
		"-t",
		"-f", "IN-USE,SSID,FREQ,SIGNAL,SECURITY",
		"dev", "wifi", "list",
		"--rescan", rescanVal,
	).Output()
	if err != nil {
		// Retry once without --rescan if NetworkManager rejected rescan rate-limit.
		if rescan {
			out, err = exec.CommandContext(
				ctx,
				nmcliBin,
				"-t",
				"-f", "IN-USE,SSID,FREQ,SIGNAL,SECURITY",
				"dev", "wifi", "list",
				"--rescan", "no",
			).Output()
		}
		if err != nil {
			return true, nil
		}
	}
	return true, parseNmcliWiFiOutput(string(out))
}

func parseNmcliWiFiOutput(raw string) []WiFiNetworkEntry {
	var entries []WiFiNetworkEntry
	for _, line := range strings.Split(raw, "\n") {
		line = strings.TrimRight(line, "\r")
		if strings.TrimSpace(line) == "" {
			continue
		}
		parts := splitNmcliFields(line)
		if len(parts) < 5 {
			continue
		}
		inUse := strings.TrimSpace(parts[0]) == "*"
		ssid := strings.TrimSpace(parts[1])
		freq := parseFreqMHz(parts[2])
		sig, _ := strconv.Atoi(strings.TrimSpace(parts[3]))
		sec := strings.TrimSpace(parts[4])
		if ssid == "" || (freq > 0 && (freq < 2400 || freq >= 2500)) {
			continue
		}
		entries = append(entries, WiFiNetworkEntry{
			SSID:     ssid,
			Signal:   sig,
			Security: sec,
			InUse:    inUse,
			Band:     "2.4 GHz",
		})
	}
	return dedupeAndSortWiFiNetworks(entries)
}

func scanWindowsNetsh24GHz(ctx context.Context) (bool, []WiFiNetworkEntry) {
	netshBin, err := exec.LookPath("netsh")
	if err != nil {
		return false, nil
	}
	out, err := exec.CommandContext(ctx, netshBin, "wlan", "show", "networks", "mode=bssid").Output()
	if err != nil {
		return false, nil
	}
	var entries []WiFiNetworkEntry
	var curSSID, curAuth string
	curSig := 0
	curCh := 0
	flush := func() {
		if curSSID != "" && (curCh == 0 || (curCh >= 1 && curCh <= 14)) {
			entries = append(entries, WiFiNetworkEntry{
				SSID:     curSSID,
				Signal:   curSig,
				Security: curAuth,
				Band:     "2.4 GHz",
			})
		}
		curSig = 0
		curCh = 0
	}
	for _, rawLine := range strings.Split(string(out), "\n") {
		line := strings.TrimSpace(rawLine)
		if strings.HasPrefix(line, "SSID ") && strings.Contains(line, ":") {
			flush()
			curSSID = strings.TrimSpace(line[strings.IndexByte(line, ':')+1:])
			curAuth = ""
		} else if strings.HasPrefix(line, "Authentication") && strings.Contains(line, ":") {
			auth := strings.TrimSpace(line[strings.IndexByte(line, ':')+1:])
			if !strings.EqualFold(auth, "Open") {
				curAuth = auth
			}
		} else if strings.HasPrefix(line, "BSSID ") && strings.Contains(line, ":") {
			if curSig > 0 || curCh > 0 {
				flush()
			}
		} else if strings.HasPrefix(line, "Signal") && strings.Contains(line, ":") {
			val := strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(line[strings.IndexByte(line, ':')+1:]), "%"))
			curSig, _ = strconv.Atoi(val)
		} else if strings.HasPrefix(line, "Channel") && strings.Contains(line, ":") {
			val := strings.TrimSpace(line[strings.IndexByte(line, ':')+1:])
			curCh, _ = strconv.Atoi(val)
		}
	}
	flush()
	return true, dedupeAndSortWiFiNetworks(entries)
}

func scanMacOSAirport24GHz(ctx context.Context) (bool, []WiFiNetworkEntry) {
	spBin, err := exec.LookPath("system_profiler")
	if err != nil {
		return false, nil
	}
	out, err := exec.CommandContext(ctx, spBin, "SPAirPortDataType", "-json").Output()
	if err != nil {
		return false, nil
	}
	var doc struct {
		AirPort []struct {
			Interfaces []struct {
				Current *struct {
					Name    string `json:"_name"`
					Channel string `json:"spairport_network_channel"`
					Sec     string `json:"spairport_security_mode"`
				} `json:"spairport_current_network_information"`
				Other []struct {
					Name    string `json:"_name"`
					Channel string `json:"spairport_network_channel"`
					Sec     string `json:"spairport_security_mode"`
				} `json:"spairport_airport_other_local_wireless_networks"`
			} `json:"spairport_airport_interfaces"`
		} `json:"SPAirPortDataType"`
	}
	if err := json.Unmarshal(out, &doc); err != nil {
		return false, nil
	}
	is24GHz := func(ch string) bool {
		if strings.Contains(ch, "2GHz") || strings.Contains(ch, "2.4") {
			return true
		}
		if strings.Contains(ch, "5GHz") || strings.Contains(ch, "6GHz") {
			return false
		}
		f := strings.Fields(ch)
		if len(f) > 0 {
			n, err := strconv.Atoi(f[0])
			if err == nil {
				return n >= 1 && n <= 14
			}
		}
		return true
	}
	var entries []WiFiNetworkEntry
	for _, ap := range doc.AirPort {
		for _, iface := range ap.Interfaces {
			if iface.Current != nil && iface.Current.Name != "" && is24GHz(iface.Current.Channel) {
				entries = append(entries, WiFiNetworkEntry{
					SSID:     iface.Current.Name,
					Signal:   100,
					Security: iface.Current.Sec,
					InUse:    true,
					Band:     "2.4 GHz",
				})
			}
			for _, netItem := range iface.Other {
				if netItem.Name != "" && is24GHz(netItem.Channel) {
					entries = append(entries, WiFiNetworkEntry{
						SSID:     netItem.Name,
						Signal:   50,
						Security: netItem.Sec,
						Band:     "2.4 GHz",
					})
				}
			}
		}
	}
	return true, dedupeAndSortWiFiNetworks(entries)
}
