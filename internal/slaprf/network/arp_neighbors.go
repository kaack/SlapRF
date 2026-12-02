//go:build !ios && !android && !js

package network

import (
	"context"
	"net"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"time"
)

// readARPNeighborsByInterface returns known IPv4 unicast ARP neighbors grouped by interface name
// (for example `"en9" -> ["169.254.137.195"]`) so Link-Local AutoIP (`169.254.x.x`) and broadcast-filtered
// switches still receive direct unicast UDP `:5480` discovery probes.
func readARPNeighborsByInterface() map[string][]string {
	out := make(map[string][]string)
	if runtime.GOOS == "linux" {
		if data, err := os.ReadFile("/proc/net/arp"); err == nil {
			parseLinuxProcARP(string(data), out)
			return out
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Millisecond)
	defer cancel()
	raw, err := exec.CommandContext(ctx, "arp", "-an").Output()
	if err != nil {
		return out
	}
	parseARPTableOutput(string(raw), out)
	return out
}

func addUniqueNeighbor(dst map[string][]string, ifName, ipStr string) {
	ip := net.ParseIP(strings.TrimSpace(ipStr))
	if ip == nil {
		return
	}
	ip4 := ip.To4()
	if ip4 == nil || ip4.IsLoopback() || ip4.IsMulticast() || ip4.IsUnspecified() {
		return
	}
	if ip4[3] == 255 || (ip4.IsLinkLocalUnicast() && ip4[2] == 255 && ip4[3] == 255) {
		return
	}
	s := ip4.String()
	for _, existing := range dst[ifName] {
		if existing == s {
			return
		}
	}
	dst[ifName] = append(dst[ifName], s)
}

func parseLinuxProcARP(text string, out map[string][]string) {
	lines := strings.Split(text, "\n")
	for idx, line := range lines {
		if idx == 0 {
			continue
		}
		fields := strings.Fields(line)
		// IP address | HW type | Flags | HW address | Mask | Device
		if len(fields) < 6 {
			continue
		}
		if fields[2] == "0x0" || fields[3] == "00:00:00:00:00:00" || strings.EqualFold(fields[3], "ff:ff:ff:ff:ff:ff") {
			continue
		}
		addUniqueNeighbor(out, fields[5], fields[0])
	}
}

func parseARPTableOutput(text string, out map[string][]string) {
	for _, line := range strings.Split(text, "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.Contains(line, "(incomplete)") {
			continue
		}
		// BSD/macOS format: `? (169.254.137.195) at 80:f1:b2:d5:c3:88 on en9 [ethernet]`
		lp := strings.IndexByte(line, '(')
		rp := strings.IndexByte(line, ')')
		if lp >= 0 && rp > lp+1 {
			ipStr := line[lp+1 : rp]
			rest := fieldsAfterOn(line[rp+1:])
			if rest != "" && !strings.Contains(strings.ToLower(line), "ff:ff:ff:ff:ff:ff") {
				addUniqueNeighbor(out, rest, ipStr)
			}
		}
	}
}

func fieldsAfterOn(s string) string {
	fields := strings.Fields(s)
	for i := 0; i+1 < len(fields); i++ {
		if fields[i] == "on" {
			return fields[i+1]
		}
	}
	return ""
}
