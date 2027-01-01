package portable

import (
	"context"
	"encoding/binary"
	"fmt"
	"log"
	"net"
	"os"
	"os/exec"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
)

// DefaultRadioDiscoveryUDPPort is the LAN UDP broadcast discovery port probed by SlapRF Radio Link
// Backpacks (`"SLAPRF?"` -> `"SLAPRF <httpPort>\n"`) alongside `_slaprf._tcp.local` mDNS.
const DefaultRadioDiscoveryUDPPort = 5489

const (
	mdnsMulticastIP   = "224.0.0.251"
	mdnsMulticastPort = 5353
	mdnsServiceType   = "_slaprf._tcp.local"
	mdnsInstanceName  = "SlapRF._slaprf._tcp.local"
	mdnsHostName      = "slaprf.local"
	mdnsMetaQuery     = "_services._dns-sd._udp.local"

	dnsTypeA   = 1
	dnsTypePTR = 12
	dnsTypeTXT = 16
	dnsTypeSRV = 33
	dnsTypeANY = 255

	dnsClassIN         = 0x0001
	dnsClassCacheFlush = 0x8001
)

// StartLANDiscoveryBeacon advertises a LAN-bound SlapRF HTTP server via `_slaprf._tcp.local` mDNS
// (using native OS service responders when present, and a pure-Go mDNS responder on Windows or any
// platform without dns-sd/avahi) and answers UDP broadcast `"SLAPRF?"` probes on port 5489 so
// arriving EdgeTX radios discover the server automatically on any Wi-Fi router or hotspot.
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
	discMode := strings.ToLower(strings.TrimSpace(os.Getenv("SLAPRF_DISCOVERY_MODE")))
	enableUDP := discMode != "go-mdns-only"
	enableUDPInbound := discMode != "push-only" && enableUDP
	enableMDNS := discMode != "push-only"
	forcePureGoMDNS := discMode == "go-mdns-only" || discMode == "force-go-mdns"
	if discMode != "" && logger != nil {
		logger.Printf("[Discovery] Diagnostic override SLAPRF_DISCOVERY_MODE=%q (udp=%v inbound=%v mdns=%v forceGoMDNS=%v)",
			discMode, enableUDP, enableUDPInbound, enableMDNS, forcePureGoMDNS)
	}

	// Throttled logger helper so discovery probes are visible in logs without spamming.
	var logMu sync.Mutex
	lastLogByKey := make(map[string]time.Time)
	logThrottled := func(key string, interval time.Duration, format string, args ...any) {
		if logger == nil {
			return
		}
		now := time.Now()
		logMu.Lock()
		prev := lastLogByKey[key]
		if !prev.IsZero() && now.Sub(prev) < interval {
			logMu.Unlock()
			return
		}
		lastLogByKey[key] = now
		logMu.Unlock()
		logger.Printf(format, args...)
	}

	// 1. Lightweight UDP broadcast responder on 0.0.0.0:5489 ("SLAPRF?" -> "SLAPRF <port>\n")
	if enableUDP {
		if udpConn, udpErr := net.ListenPacket("udp4", fmt.Sprintf("0.0.0.0:%d", DefaultRadioDiscoveryUDPPort)); udpErr == nil {
			cleanups = append(cleanups, func() { _ = udpConn.Close() })
			if logger != nil {
				logger.Printf("[Discovery] UDP :%d responder listening -> port %d (inbound=%v)", DefaultRadioDiscoveryUDPPort, port, enableUDPInbound)
			}
			reply := []byte(fmt.Sprintf("SLAPRF %d\n", port))
			// Outbound subnet-directed UDP beacon ("SLAPRF <port>\n" -> <subnetBcast>:5489 every 2s).
			// Windows Defender Firewall allows outbound UDP by default even on Public networks where
			// inbound broadcast probes ("SLAPRF?") are silently dropped.
			go func() {
				sendBeacon := func() {
					if !allowProbe() {
						return
					}
					for _, bcast := range listLANBroadcastAddrs(DefaultRadioDiscoveryUDPPort) {
						_, _ = udpConn.WriteTo(reply, bcast)
					}
				}
				sendBeacon()
				ticker := time.NewTicker(2 * time.Second)
				defer ticker.Stop()
				for {
					select {
					case <-beaconCtx.Done():
						return
					case <-ticker.C:
						sendBeacon()
					}
				}
			}()
			go func() {
				buf := make([]byte, 128)
				for {
					n, peer, rErr := udpConn.ReadFrom(buf)
					if rErr != nil {
						return
					}
					msg := strings.TrimSpace(string(buf[:n]))
					if !strings.HasPrefix(msg, "SLAPRF?") {
						continue
					}
					if !enableUDPInbound {
						logThrottled("udp-push-only-"+peerKey(peer), 5*time.Second,
							"[Discovery] [push-only] Ignored inbound UDP :%d probe from %s (testing outbound beacon)",
							DefaultRadioDiscoveryUDPPort, peer.String())
						continue
					}
					if !allowProbe() {
						logThrottled("udp-disabled", 30*time.Second,
							"[Discovery] Ignored UDP :%d probe from %s (EdgeTX Radio Link is disabled; enable Radio Link in SlapRF)",
							DefaultRadioDiscoveryUDPPort, peer.String())
						continue
					}
					if _, wErr := udpConn.WriteTo(reply, peer); wErr == nil {
						logThrottled("udp-ok-"+peerKey(peer), 30*time.Second,
							"[Discovery] Answered UDP :%d probe from %s -> SLAPRF %d",
							DefaultRadioDiscoveryUDPPort, peer.String(), port)
					}
				}
			}()
		} else if logger != nil {
			logger.Printf("[Discovery] UDP :%d responder unavailable: %v", DefaultRadioDiscoveryUDPPort, udpErr)
		}
	}

	// 2. Native OS mDNS service registration (`_slaprf._tcp.local.`) on macOS / Linux (Avahi)
	var mdnsCmd *exec.Cmd
	var nativeTool string
	if enableMDNS && !forcePureGoMDNS {
		switch runtime.GOOS {
		case "darwin":
			if bin, lookErr := exec.LookPath("dns-sd"); lookErr == nil {
				mdnsCmd = exec.CommandContext(beaconCtx, bin, "-R", "SlapRF", "_slaprf._tcp", "local", strconv.Itoa(port))
				nativeTool = "dns-sd"
			}
		case "linux":
			if bin, lookErr := exec.LookPath("avahi-publish-service"); lookErr == nil {
				mdnsCmd = exec.CommandContext(beaconCtx, bin, "SlapRF", "_slaprf._tcp", strconv.Itoa(port))
				nativeTool = "avahi-publish-service"
			}
		}
	}
	nativeStarted := false
	if mdnsCmd != nil {
		if startErr := mdnsCmd.Start(); startErr == nil {
			nativeStarted = true
			if logger != nil {
				logger.Printf("[Discovery] mDNS %s registered via %s -> :%d", mdnsServiceType, nativeTool, port)
			}
			cleanups = append(cleanups, func() {
				if mdnsCmd.Process != nil {
					_ = mdnsCmd.Process.Kill()
				}
				_ = mdnsCmd.Wait()
			})
		}
	}

	// 3. Pure-Go mDNS responder fallback (always active on Windows, Android, iOS, and Linux without Avahi)
	if enableMDNS && !nativeStarted {
		if stopGoMDNS := startPureGoMDNSResponder(beaconCtx, port, allowProbe, logger, logThrottled); stopGoMDNS != nil {
			cleanups = append(cleanups, stopGoMDNS)
		}
	}

	return func() {
		cancel()
		for _, fn := range cleanups {
			fn()
		}
	}
}

func peerKey(addr net.Addr) string {
	if addr == nil {
		return ""
	}
	if h, _, err := net.SplitHostPort(addr.String()); err == nil {
		return h
	}
	return addr.String()
}

func listLANBroadcastAddrs(port int) []*net.UDPAddr {
	var out []*net.UDPAddr
	seen := make(map[string]struct{})
	ifaces, err := net.Interfaces()
	if err == nil {
		for i := range ifaces {
			iface := ifaces[i]
			if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 || iface.Flags&net.FlagBroadcast == 0 {
				continue
			}
			if isVirtualBridgeInterface(iface.Name) {
				continue
			}
			addrs, aErr := iface.Addrs()
			if aErr != nil {
				continue
			}
			for _, a := range addrs {
				ipn, ok := a.(*net.IPNet)
				if !ok || ipn.IP == nil || ipn.IP.IsLoopback() || ipn.IP.IsLinkLocalUnicast() {
					continue
				}
				v4 := ipn.IP.To4()
				mask := net.IP(ipn.Mask).To4()
				if v4 == nil || len(mask) != 4 {
					continue
				}
				bcast := net.IPv4(
					v4[0]|^mask[0],
					v4[1]|^mask[1],
					v4[2]|^mask[2],
					v4[3]|^mask[3],
				)
				key := bcast.String()
				if _, dup := seen[key]; dup {
					continue
				}
				seen[key] = struct{}{}
				out = append(out, &net.UDPAddr{IP: bcast, Port: port})
			}
		}
	}
	return out
}

type mdnsIfaceTarget struct {
	iface *net.Interface
	ip    net.IP
}

func listMDNSInterfaces() []mdnsIfaceTarget {
	var out []mdnsIfaceTarget
	ifaces, err := net.Interfaces()
	if err != nil {
		return out
	}
	for i := range ifaces {
		iface := ifaces[i]
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 || iface.Flags&net.FlagMulticast == 0 {
			continue
		}
		if isVirtualBridgeInterface(iface.Name) {
			continue
		}
		addrs, aErr := iface.Addrs()
		if aErr != nil {
			continue
		}
		for _, a := range addrs {
			ipn, ok := a.(*net.IPNet)
			if !ok || ipn.IP == nil || ipn.IP.IsLoopback() || ipn.IP.IsLinkLocalUnicast() {
				continue
			}
			if v4 := ipn.IP.To4(); v4 != nil {
				ifaceCopy := iface
				ipCopy := make(net.IP, 4)
				copy(ipCopy, v4)
				out = append(out, mdnsIfaceTarget{iface: &ifaceCopy, ip: ipCopy})
				break
			}
		}
	}
	return out
}

func startPureGoMDNSResponder(
	ctx context.Context,
	port int,
	allowProbe func() bool,
	logger *log.Logger,
	logThrottled func(key string, interval time.Duration, format string, args ...any),
) func() {
	mcastAddr := &net.UDPAddr{IP: net.ParseIP(mdnsMulticastIP), Port: mdnsMulticastPort}
	targets := listMDNSInterfaces()

	var conns []*net.UDPConn
	var advertised []string

	startListener := func(iface *net.Interface, primaryIP net.IP) bool {
		conn, err := net.ListenMulticastUDP("udp4", iface, mcastAddr)
		if err != nil {
			return false
		}
		conns = append(conns, conn)
		label := "default"
		if iface != nil {
			label = fmt.Sprintf("%s=%s", iface.Name, primaryIP.String())
		} else if primaryIP != nil {
			label = primaryIP.String()
		}
		advertised = append(advertised, label)

		ips := func() []net.IP {
			if primaryIP != nil {
				return []net.IP{primaryIP}
			}
			var res []net.IP
			for _, s := range LanIPs() {
				if v4 := net.ParseIP(s).To4(); v4 != nil {
					res = append(res, v4)
				}
			}
			return res
		}

		// Send two unsolicited startup announcements (t=0, t=1s) per RFC 6762 §8.3.
		go func() {
			for i := 0; i < 2; i++ {
				if i > 0 {
					select {
					case <-ctx.Done():
						return
					case <-time.After(1 * time.Second):
					}
				}
				if !allowProbe() {
					continue
				}
				if pkt := buildMDNSResponse(0, port, ips(), false); len(pkt) > 0 {
					_, _ = conn.WriteToUDP(pkt, mcastAddr)
				}
			}
		}()

		go func() {
			buf := make([]byte, 1500)
			for {
				n, peer, rErr := conn.ReadFromUDP(buf)
				if rErr != nil {
					return
				}
				match := matchMDNSQuery(buf[:n])
				if !match.matched {
					continue
				}
				if !allowProbe() {
					logThrottled("mdns-disabled", 30*time.Second,
						"[Discovery] Ignored mDNS %s query from %s (EdgeTX Radio Link is disabled; enable Radio Link in SlapRF)",
						mdnsServiceType, peer.String())
					continue
				}
				curIPs := ips()
				if len(curIPs) == 0 {
					continue
				}
				// Multicast response (ID=0) per RFC 6762
				if pkt := buildMDNSResponse(0, port, curIPs, match.metaOnly); len(pkt) > 0 {
					_, _ = conn.WriteToUDP(pkt, mcastAddr)
				}
				// Unicast response when QU bit is set or query originated from a non-5353 port
				if peer != nil && (match.unicast || peer.Port != mdnsMulticastPort) {
					respID := uint16(0)
					if peer.Port != mdnsMulticastPort {
						respID = match.id
					}
					if pkt := buildMDNSResponse(respID, port, curIPs, match.metaOnly); len(pkt) > 0 {
						_, _ = conn.WriteToUDP(pkt, peer)
					}
				}
				logThrottled("mdns-ok-"+peerKey(peer), 30*time.Second,
					"[Discovery] Answered mDNS %s query from %s -> %s:%d",
					mdnsServiceType, peer.String(), curIPs[0].String(), port)
			}
		}()
		return true
	}

	for _, t := range targets {
		startListener(t.iface, t.ip)
	}
	if len(conns) == 0 {
		var fallbackIP net.IP
		if ips := LanIPs(); len(ips) > 0 {
			fallbackIP = net.ParseIP(ips[0]).To4()
		}
		startListener(nil, fallbackIP)
	}

	if len(conns) == 0 {
		if logger != nil {
			logger.Printf("[Discovery] Pure-Go mDNS %s unavailable (could not join %s:%d)", mdnsServiceType, mdnsMulticastIP, mdnsMulticastPort)
		}
		return nil
	}
	if logger != nil {
		logger.Printf("[Discovery] Pure-Go mDNS %s active -> :%d (%s)", mdnsServiceType, port, strings.Join(advertised, ", "))
	}

	return func() {
		for _, c := range conns {
			_ = c.Close()
		}
	}
}

type mdnsQueryMatch struct {
	matched  bool
	metaOnly bool
	unicast  bool
	id       uint16
}

func matchMDNSQuery(pkt []byte) mdnsQueryMatch {
	if len(pkt) < 12 {
		return mdnsQueryMatch{}
	}
	id := binary.BigEndian.Uint16(pkt[0:2])
	flags := binary.BigEndian.Uint16(pkt[2:4])
	if flags&0x8000 != 0 {
		// Response packet, ignore.
		return mdnsQueryMatch{}
	}
	qdCount := int(binary.BigEndian.Uint16(pkt[4:6]))
	if qdCount == 0 || qdCount > 32 {
		return mdnsQueryMatch{}
	}

	offset := 12
	var res mdnsQueryMatch
	res.id = id
	matchedService := false
	matchedMeta := false

	for i := 0; i < qdCount; i++ {
		name, nextOff, ok := decodeDNSName(pkt, offset)
		if !ok || nextOff+4 > len(pkt) {
			break
		}
		qType := binary.BigEndian.Uint16(pkt[nextOff : nextOff+2])
		qClass := binary.BigEndian.Uint16(pkt[nextOff+2 : nextOff+4])
		offset = nextOff + 4

		lower := strings.ToLower(strings.TrimSuffix(name, "."))
		qu := (qClass & 0x8000) != 0

		switch lower {
		case mdnsServiceType:
			if qType == dnsTypePTR || qType == dnsTypeANY {
				matchedService = true
				if qu {
					res.unicast = true
				}
			}
		case strings.ToLower(mdnsInstanceName):
			if qType == dnsTypeSRV || qType == dnsTypeTXT || qType == dnsTypeANY {
				matchedService = true
				if qu {
					res.unicast = true
				}
			}
		case mdnsHostName:
			if qType == dnsTypeA || qType == dnsTypeANY {
				matchedService = true
				if qu {
					res.unicast = true
				}
			}
		case mdnsMetaQuery:
			if qType == dnsTypePTR || qType == dnsTypeANY {
				matchedMeta = true
				if qu {
					res.unicast = true
				}
			}
		}
	}

	if matchedService {
		res.matched = true
		res.metaOnly = false
	} else if matchedMeta {
		res.matched = true
		res.metaOnly = true
	}
	return res
}

func decodeDNSName(pkt []byte, offset int) (string, int, bool) {
	if offset < 0 || offset >= len(pkt) {
		return "", 0, false
	}
	var labels []string
	cur := offset
	nextAfter := -1
	jumped := false
	for hops := 0; hops < 32; hops++ {
		if cur >= len(pkt) {
			return "", 0, false
		}
		length := int(pkt[cur])
		if length == 0 {
			if !jumped {
				nextAfter = cur + 1
			}
			return strings.Join(labels, "."), nextAfter, true
		}
		if length&0xC0 == 0xC0 {
			if cur+1 >= len(pkt) {
				return "", 0, false
			}
			ptr := int(binary.BigEndian.Uint16(pkt[cur:cur+2]) & 0x3FFF)
			if ptr >= len(pkt) {
				return "", 0, false
			}
			if !jumped {
				nextAfter = cur + 2
				jumped = true
			}
			cur = ptr
			continue
		}
		if length&0xC0 != 0 || cur+1+length > len(pkt) {
			return "", 0, false
		}
		labels = append(labels, string(pkt[cur+1:cur+1+length]))
		cur += 1 + length
	}
	return "", 0, false
}

func encodeDNSName(name string) []byte {
	name = strings.TrimSuffix(strings.TrimSpace(name), ".")
	if name == "" {
		return []byte{0}
	}
	parts := strings.Split(name, ".")
	out := make([]byte, 0, len(name)+2)
	for _, p := range parts {
		if len(p) == 0 || len(p) > 63 {
			continue
		}
		out = append(out, byte(len(p)))
		out = append(out, []byte(p)...)
	}
	out = append(out, 0)
	return out
}

func appendDNSRecord(dst []byte, name string, rrType, rrClass uint16, ttl uint32, rdata []byte) []byte {
	dst = append(dst, encodeDNSName(name)...)
	var meta [10]byte
	binary.BigEndian.PutUint16(meta[0:2], rrType)
	binary.BigEndian.PutUint16(meta[2:4], rrClass)
	binary.BigEndian.PutUint32(meta[4:8], ttl)
	binary.BigEndian.PutUint16(meta[8:10], uint16(len(rdata)))
	dst = append(dst, meta[:]...)
	dst = append(dst, rdata...)
	return dst
}

// buildMDNSResponse encodes a complete RFC 6762 / RFC 6763 mDNS response for `_slaprf._tcp.local.`
// with PTR, SRV, TXT, and A records packed in the Answer section so ESP8266mDNS/ESPmDNS resolve
// the server IP and port in a single packet.
func buildMDNSResponse(id uint16, port int, ips []net.IP, metaOnly bool) []byte {
	if port <= 0 || port > 65535 {
		return nil
	}
	var validV4 []net.IP
	for _, ip := range ips {
		if v4 := ip.To4(); v4 != nil {
			validV4 = append(validV4, v4)
		}
	}
	if !metaOnly && len(validV4) == 0 {
		return nil
	}

	var answers []byte
	var anCount uint16
	const ttl uint32 = 120

	if metaOnly {
		answers = appendDNSRecord(answers, mdnsMetaQuery, dnsTypePTR, dnsClassIN, ttl, encodeDNSName(mdnsServiceType))
		anCount = 1
	} else {
		// 1. PTR: _slaprf._tcp.local -> SlapRF._slaprf._tcp.local
		answers = appendDNSRecord(answers, mdnsServiceType, dnsTypePTR, dnsClassIN, ttl, encodeDNSName(mdnsInstanceName))
		anCount++

		// 2. SRV: SlapRF._slaprf._tcp.local -> 0 0 <port> slaprf.local
		target := encodeDNSName(mdnsHostName)
		srvRData := make([]byte, 6+len(target))
		binary.BigEndian.PutUint16(srvRData[0:2], 0) // priority
		binary.BigEndian.PutUint16(srvRData[2:4], 0) // weight
		binary.BigEndian.PutUint16(srvRData[4:6], uint16(port))
		copy(srvRData[6:], target)
		answers = appendDNSRecord(answers, mdnsInstanceName, dnsTypeSRV, dnsClassCacheFlush, ttl, srvRData)
		anCount++

		// 3. TXT: SlapRF._slaprf._tcp.local -> "path=/v1/radio/frame"
		txtStr := "path=/v1/radio/frame"
		txtRData := append([]byte{byte(len(txtStr))}, []byte(txtStr)...)
		answers = appendDNSRecord(answers, mdnsInstanceName, dnsTypeTXT, dnsClassCacheFlush, ttl, txtRData)
		anCount++

		// 4. A: slaprf.local -> <IPv4>
		for _, v4 := range validV4 {
			answers = appendDNSRecord(answers, mdnsHostName, dnsTypeA, dnsClassCacheFlush, ttl, v4)
			anCount++
		}
	}

	pkt := make([]byte, 12+len(answers))
	binary.BigEndian.PutUint16(pkt[0:2], id)
	binary.BigEndian.PutUint16(pkt[2:4], 0x8400) // QR=1, AA=1
	binary.BigEndian.PutUint16(pkt[4:6], 0)      // QDCOUNT
	binary.BigEndian.PutUint16(pkt[6:8], anCount)
	binary.BigEndian.PutUint16(pkt[8:10], 0)  // NSCOUNT
	binary.BigEndian.PutUint16(pkt[10:12], 0) // ARCOUNT
	copy(pkt[12:], answers)
	return pkt
}
