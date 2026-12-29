package portable

import (
	"context"
	"fmt"
	"log"
	"net"
	"os/exec"
	"runtime"
	"strconv"
	"strings"
)

// DefaultRadioDiscoveryUDPPort is the LAN UDP broadcast discovery port probed by SlapRF Radio Link
// Backpacks (`"SLAPRF?"` -> `"SLAPRF <httpPort>\n"`) alongside `_slaprf._tcp.local` mDNS.
const DefaultRadioDiscoveryUDPPort = 5489

// StartLANDiscoveryBeacon advertises a LAN-bound SlapRF HTTP server via `_slaprf._tcp.local` mDNS
// (using native OS service responders when present) and answers UDP broadcast `"SLAPRF?"` probes on
// port 5489 so arriving EdgeTX radios discover the server automatically on any Wi-Fi router or hotspot.
func StartLANDiscoveryBeacon(ctx context.Context, boundAddr string, logger *log.Logger, shouldRespond ...func() bool) func() {
	allowProbe := func() bool { return true }
	if len(shouldRespond) > 0 && shouldRespond[0] != nil {
		allowProbe = shouldRespond[0]
	}
	host, portStr, err := net.SplitHostPort(strings.TrimSpace(boundAddr))
	if err != nil {
		return func() {}
	}
	port, err := strconv.Atoi(portStr)
	if err != nil || port <= 0 || port > 65535 {
		return func() {}
	}
	isWildcard := host == "" || host == "0.0.0.0" || host == "::"
	if !isWildcard {
		ip := net.ParseIP(host)
		if ip == nil || ip.IsLoopback() {
			return func() {}
		}
	}

	beaconCtx, cancel := context.WithCancel(ctx)
	var cleanups []func()

	// 1. Lightweight UDP broadcast responder on 0.0.0.0:5489 ("SLAPRF?" -> "SLAPRF <port>\n")
	if udpConn, udpErr := net.ListenPacket("udp4", fmt.Sprintf("0.0.0.0:%d", DefaultRadioDiscoveryUDPPort)); udpErr == nil {
		cleanups = append(cleanups, func() { _ = udpConn.Close() })
		reply := []byte(fmt.Sprintf("SLAPRF %d\n", port))
		go func() {
			buf := make([]byte, 128)
			for {
				n, peer, rErr := udpConn.ReadFrom(buf)
				if rErr != nil {
					return
				}
				if !allowProbe() {
					continue
				}
				msg := strings.TrimSpace(string(buf[:n]))
				if strings.HasPrefix(msg, "SLAPRF?") {
					_, _ = udpConn.WriteTo(reply, peer)
				}
			}
		}()
	} else if logger != nil {
		logger.Printf("[discovery] UDP :%d responder unavailable: %v", DefaultRadioDiscoveryUDPPort, udpErr)
	}

	// 2. Native OS mDNS service registration (`_slaprf._tcp.local.`)
	var mdnsCmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		if bin, lookErr := exec.LookPath("dns-sd"); lookErr == nil {
			mdnsCmd = exec.CommandContext(beaconCtx, bin, "-R", "SlapRF", "_slaprf._tcp", "local", strconv.Itoa(port))
		}
	case "linux":
		if bin, lookErr := exec.LookPath("avahi-publish-service"); lookErr == nil {
			mdnsCmd = exec.CommandContext(beaconCtx, bin, "SlapRF", "_slaprf._tcp", strconv.Itoa(port))
		}
	}
	if mdnsCmd != nil {
		if startErr := mdnsCmd.Start(); startErr == nil {
			cleanups = append(cleanups, func() {
				if mdnsCmd.Process != nil {
					_ = mdnsCmd.Process.Kill()
				}
				_ = mdnsCmd.Wait()
			})
		}
	}

	return func() {
		cancel()
		for _, fn := range cleanups {
			fn()
		}
	}
}
