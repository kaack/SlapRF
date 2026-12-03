//go:build linux && !android

package network

import (
	"context"
	"log"
	"net"
	"os/exec"
	"strings"
	"time"
)

func isCandidateWiredEthernetName(name string) bool {
	for _, p := range []string{"enx", "eth", "enp", "eno", "ens"} {
		if strings.HasPrefix(name, p) {
			return true
		}
	}
	return false
}

func parseNMCLIDevStatusLine(line string) (dev, devType, state, conn string, ok bool) {
	// `nmcli -t -f DEVICE,TYPE,STATE,CONNECTION dev status` escapes literal `:` inside fields as `\:`.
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
		if ch == ':' && len(fields) < 3 {
			fields = append(fields, cur.String())
			cur.Reset()
			continue
		}
		cur.WriteByte(ch)
	}
	fields = append(fields, cur.String())
	if len(fields) != 4 {
		return "", "", "", "", false
	}
	return strings.TrimSpace(fields[0]), strings.TrimSpace(fields[1]), strings.TrimSpace(fields[2]), strings.TrimSpace(fields[3]), true
}

func ifaceHasIPv4(ifName string) bool {
	ifi, err := net.InterfaceByName(ifName)
	if err != nil {
		return false
	}
	addrs, err := ifi.Addrs()
	if err != nil {
		return false
	}
	for _, a := range addrs {
		var ip net.IP
		switch v := a.(type) {
		case *net.IPNet:
			ip = v.IP
		case *net.IPAddr:
			ip = v.IP
		}
		if ip != nil && ip.To4() != nil && !ip.IsLoopback() && !ip.IsUnspecified() {
			return true
		}
	}
	return false
}

// ensureLinuxEthernetLinkLocalFallback checks whether a plugged-in Linux wired Ethernet adapter
// (`FlagUp | FlagRunning`) has zero IPv4 addresses because NetworkManager defaulted its profile to
// DHCP-only (`ipv4.method=auto`, `ipv4.link-local=0`), and enables `ipv4.link-local=fallback` so
// direct point-to-point PoE Injector links acquire `169.254.x.x/16` automatically like macOS/Windows
// while preserving DHCP on routed LANs.
func ensureLinuxEthernetLinkLocalFallback(ctx context.Context) {
	ifaces, err := net.Interfaces()
	if err != nil {
		return
	}
	var unaddressed []string
	for _, ifi := range ifaces {
		if ifi.Flags&net.FlagLoopback != 0 || ifi.Flags&net.FlagPointToPoint != 0 {
			continue
		}
		if ifi.Flags&net.FlagUp == 0 || ifi.Flags&net.FlagRunning == 0 {
			continue
		}
		if !isCandidateWiredEthernetName(ifi.Name) {
			continue
		}
		if !ifaceHasIPv4(ifi.Name) {
			unaddressed = append(unaddressed, ifi.Name)
		}
	}
	if len(unaddressed) == 0 {
		return
	}

	nmcliBin, err := exec.LookPath("nmcli")
	if err != nil {
		return
	}

	cmdCtx, cancel := context.WithTimeout(ctx, 800*time.Millisecond)
	out, err := exec.CommandContext(cmdCtx, nmcliBin, "-t", "-f", "DEVICE,TYPE,STATE,CONNECTION", "dev", "status").Output()
	cancel()
	if err != nil {
		return
	}

	want := make(map[string]bool, len(unaddressed))
	for _, n := range unaddressed {
		want[n] = true
	}

	for _, line := range strings.Split(string(out), "\n") {
		dev, devType, state, connName, ok := parseNMCLIDevStatusLine(strings.TrimSpace(line))
		if !ok || !want[dev] || devType != "ethernet" || connName == "" || connName == "--" {
			continue
		}
		if !strings.HasPrefix(state, "connecting") {
			continue
		}

		showCtx, showCancel := context.WithTimeout(ctx, 800*time.Millisecond)
		propBytes, sErr := exec.CommandContext(showCtx, nmcliBin, "-g", "ipv4.method,ipv4.link-local", "connection", "show", connName).Output()
		showCancel()
		if sErr != nil {
			continue
		}
		props := strings.Split(strings.TrimSpace(string(propBytes)), "\n")
		if len(props) < 2 {
			continue
		}
		method := strings.TrimSpace(props[0])
		ll := strings.TrimSpace(props[1])
		if method != "auto" || (ll != "0 (default)" && ll != "default" && ll != "0") {
			continue
		}

		log.Printf("[SlapRF:net] Enabling IPv4 Link-Local fallback on Linux Ethernet %s (%s) for direct PoE Bridge discovery", dev, connName)
		modCtx, modCancel := context.WithTimeout(context.Background(), 1500*time.Millisecond)
		mErr := exec.CommandContext(
			modCtx,
			nmcliBin,
			"connection", "modify", connName,
			"ipv4.link-local", "fallback",
			"ipv4.dhcp-timeout", "2",
			"ipv4.may-fail", "yes",
			"ipv6.method", "link-local",
		).Run()
		modCancel()
		if mErr != nil {
			continue
		}

		upCtx, upCancel := context.WithTimeout(context.Background(), 4500*time.Millisecond)
		_ = exec.CommandContext(upCtx, nmcliBin, "connection", "up", connName).Run()
		upCancel()

		waitDeadline := time.Now().Add(1500 * time.Millisecond)
		for time.Now().Before(waitDeadline) {
			if ifaceHasIPv4(dev) {
				break
			}
			time.Sleep(100 * time.Millisecond)
		}
	}
}
