package network

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"slaprf/internal/firmware"
	"slaprf/internal/slaprf"
)

const (
	// DefaultPort is the raw TCP serial stream and out-of-band UDP discovery/control port on the PoE Bridge.
	DefaultPort = 5480

	discoverProbePayload      = "DISCOVER?\n"
	defaultTCPSilenceTimeout  = 4500 * time.Millisecond
	defaultTCPProbeInterval   = 1500 * time.Millisecond
	defaultCoprocSyncTimeout  = 20 * time.Second
)

// DiscoveredDevice describes a SlapRF Wi-Fi Hub or PoE Ethernet Bridge responding to UDP discovery.
type DiscoveredDevice struct {
	Host          string `json:"host"`
	Port          int    `json:"port"`
	Endpoint      string `json:"endpoint"`
	Transport     string `json:"transport,omitempty"` // "wifi" (ESP32-C5 Wi-Fi AP Hub) or "eth" (ESP32-P4 PoE Bridge)
	SSID          string `json:"ssid,omitempty"`
	Channel       int    `json:"channel,omitempty"`
	Stations      int    `json:"stations,omitempty"`
	Subs          int    `json:"subs,omitempty"`
	Board         string `json:"board,omitempty"`
	FP            string `json:"fp,omitempty"`
	Label         string `json:"label,omitempty"`
	FW            string `json:"fw,omitempty"`
	BridgeFW      string `json:"bridgeFw,omitempty"`
	UpMs          uint64 `json:"upMs,omitempty"`
	USBConnected  bool   `json:"usbConnected"`
	USBVID        string `json:"usbVid,omitempty"`
	USBPID        string `json:"usbPid,omitempty"`
	Baud          int    `json:"baud,omitempty"`
	DTR           bool   `json:"dtr"`
	RTS           bool   `json:"rts"`
	IP            string `json:"ip,omitempty"`
	Netmask       string `json:"netmask,omitempty"`
	Gateway       string `json:"gateway,omitempty"`
	StaticIP      string `json:"staticIp,omitempty"`
	StaticNetmask string `json:"staticNetmask,omitempty"`
	StaticGateway string `json:"staticGateway,omitempty"`
	MAC           string `json:"mac,omitempty"`
	LinkUp        bool   `json:"linkUp"`
	LinkSpeedMbps int    `json:"linkSpeedMbps,omitempty"`
	FullDuplex    bool   `json:"fullDuplex,omitempty"`
	DHCP          bool   `json:"dhcp"`
	TCPConnected  bool   `json:"tcpConnected"`
	TCPClients    int    `json:"tcpClients"`
	MaxClients    int    `json:"maxClients"`
	TCPPeer       string `json:"tcpPeer,omitempty"`
	RXBytes       uint64 `json:"rxBytes"`
	TXBytes       uint64 `json:"txBytes"`
	C5            string `json:"c5,omitempty"`
	C5FW          string `json:"c5Fw,omitempty"`
	C5Mode        string `json:"c5Mode,omitempty"`
	USBConsole    bool   `json:"usbConsole,omitempty"`
	Connected     bool   `json:"connected"`
	Verified      bool   `json:"verified"`
}

// BridgeStatus describes the full out-of-band status snapshot reported by a PoE Bridge over UDP `:5480`.
type BridgeStatus struct {
	Host          string `json:"host"`
	Port          int    `json:"port"`
	Endpoint      string `json:"endpoint"`
	Board         string `json:"board"`
	BridgeFW      string `json:"bridgeFw"`
	UpMs          uint64 `json:"upMs"`
	USBConnected  bool   `json:"usbConnected"`
	USBVID        string `json:"usbVid"`
	USBPID        string `json:"usbPid"`
	Baud          int    `json:"baud"`
	DTR           bool   `json:"dtr"`
	RTS           bool   `json:"rts"`
	IP            string `json:"ip"`
	Netmask       string `json:"netmask"`
	Gateway       string `json:"gateway"`
	StaticIP      string `json:"staticIp,omitempty"`
	StaticNetmask string `json:"staticNetmask,omitempty"`
	StaticGateway string `json:"staticGateway,omitempty"`
	MAC           string `json:"mac"`
	LinkUp        bool   `json:"linkUp"`
	LinkSpeedMbps int    `json:"linkSpeedMbps"`
	FullDuplex    bool   `json:"fullDuplex"`
	DHCP          bool   `json:"dhcp"`
	TCPConnected  bool   `json:"tcpConnected"`
	TCPClients    int    `json:"tcpClients"`
	MaxClients    int    `json:"maxClients"`
	TCPPeer       string `json:"tcpPeer,omitempty"`
	RXBytes       uint64 `json:"rxBytes"`
	TXBytes       uint64 `json:"txBytes"`
	C5            string `json:"c5,omitempty"`
	C5FW          string `json:"c5Fw,omitempty"`
	C5Mode        string `json:"c5Mode,omitempty"`
	USBConsole    bool   `json:"usbConsole,omitempty"`
}

// BridgeActionRequest specifies an out-of-band management action sent to a PoE Bridge over UDP `:5480`.
type BridgeActionRequest struct {
	Target  string `json:"target,omitempty"`
	Action  string `json:"action"`
	Baud    int    `json:"baud,omitempty"`
	DHCP    *bool  `json:"dhcp,omitempty"`
	IP      string `json:"ip,omitempty"`
	Netmask string `json:"netmask,omitempty"`
	Gateway string `json:"gateway,omitempty"`
	DTR     *bool  `json:"dtr,omitempty"`
	RTS     *bool  `json:"rts,omitempty"`
}

// BridgeActionResult reports the outcome of a PoE Bridge management action.
type BridgeActionResult struct {
	OK      bool          `json:"ok"`
	Action  string        `json:"action"`
	Target  string        `json:"target"`
	Message string        `json:"message,omitempty"`
	Bridge  *BridgeStatus `json:"bridge,omitempty"`
}

// Config configures the physical SlapRF LAN / PoE Ethernet transport.
type Config struct {
	DiscoveryPort          int
	DiscoveryWindow        time.Duration
	DialTimeout            time.Duration
	TCPSilenceTimeout      time.Duration
	TCPProbeInterval       time.Duration
	CoprocessorSyncTimeout time.Duration
	ProbeTargets           []string // Optional explicit UDP probe endpoints ("host:port") for deterministic tests
}

// Transport implements `slaprf.Transport` over UDP `:5480` (SlapRF Wi-Fi AP Hub) and TCP/UDP `:5480` (PoE Ethernet Bridge).
type Transport struct {
	discPort          int
	discWindow        time.Duration
	dialTimeout       time.Duration
	tcpSilenceTimeout time.Duration
	tcpProbeInterval  time.Duration
	coprocSyncTimeout time.Duration
	probeTargets      []string

	ifaceMu   sync.RWMutex
	hostIface map[string]int
	epProto   map[string]string
	epDevice  map[string]DiscoveredDevice
}

// NewTransport constructs a SlapRF Wi-Fi Hub / PoE Ethernet network transport.
func NewTransport(cfg Config) *Transport {
	port := cfg.DiscoveryPort
	if port <= 0 || port > 65535 {
		port = DefaultPort
	}
	win := cfg.DiscoveryWindow
	if win <= 0 {
		win = 350 * time.Millisecond
	}
	dialTmo := cfg.DialTimeout
	if dialTmo <= 0 {
		dialTmo = 2500 * time.Millisecond
	}
	silenceTmo := cfg.TCPSilenceTimeout
	if silenceTmo <= 0 {
		silenceTmo = defaultTCPSilenceTimeout
	}
	probeInt := cfg.TCPProbeInterval
	if probeInt <= 0 {
		probeInt = defaultTCPProbeInterval
	}
	if probeInt >= silenceTmo {
		probeInt = silenceTmo / 2
	}
	coprocTmo := cfg.CoprocessorSyncTimeout
	if coprocTmo <= 0 {
		coprocTmo = defaultCoprocSyncTimeout
	}
	return &Transport{
		discPort:          port,
		discWindow:        win,
		dialTimeout:       dialTmo,
		tcpSilenceTimeout: silenceTmo,
		tcpProbeInterval:  probeInt,
		coprocSyncTimeout: coprocTmo,
		probeTargets:      append([]string(nil), cfg.ProbeTargets...),
		hostIface:         make(map[string]int),
		epProto:           make(map[string]string),
		epDevice:          make(map[string]DiscoveredDevice),
	}
}

func (t *Transport) rememberEndpointDevice(dev DiscoveredDevice) {
	if dev.Endpoint == "" {
		return
	}
	t.ifaceMu.Lock()
	t.epDevice[dev.Endpoint] = dev
	if dev.Host != "" {
		t.epDevice[dev.Host] = dev
	}
	t.ifaceMu.Unlock()
}

func (t *Transport) lookupEndpointDevice(endpointOrHost string) (DiscoveredDevice, bool) {
	if endpointOrHost == "" {
		return DiscoveredDevice{}, false
	}
	t.ifaceMu.RLock()
	dev, ok := t.epDevice[endpointOrHost]
	if !ok {
		if h, _, err := net.SplitHostPort(endpointOrHost); err == nil && h != "" {
			dev, ok = t.epDevice[h]
		}
	}
	t.ifaceMu.RUnlock()
	return dev, ok
}

func (t *Transport) rememberEndpointProto(endpoint, proto string) {
	if endpoint == "" || proto == "" {
		return
	}
	t.ifaceMu.Lock()
	t.epProto[endpoint] = proto
	t.ifaceMu.Unlock()
}

func (t *Transport) lookupEndpointProto(endpoint string) string {
	if endpoint == "" {
		return ""
	}
	t.ifaceMu.RLock()
	p := t.epProto[endpoint]
	t.ifaceMu.RUnlock()
	return p
}

func (t *Transport) rememberHostInterface(host string, ifIndex int) {
	if host == "" || ifIndex <= 0 {
		return
	}
	t.ifaceMu.Lock()
	t.hostIface[host] = ifIndex
	t.ifaceMu.Unlock()
}

func (t *Transport) lookupHostInterface(host string) int {
	if host == "" {
		return 0
	}
	t.ifaceMu.RLock()
	idx := t.hostIface[host]
	t.ifaceMu.RUnlock()
	return idx
}

func (t *Transport) Name() string { return "net" }

func (t *Transport) Traits() slaprf.Traits {
	return slaprf.Traits{
		PersistTargetsKey:          "hw.net_targets",
		DisplayName:                "SlapRF Network Hub",
		InitialConnectStatus:       "Connecting to SlapRF Network Hub…",
		ProbeStatus:                "Reading timer status over network…",
		DisconnectedError:          "Network connection lost",
		LostAfterRetriesError:      "Lost network Hub connection after 5 reconnect attempts.",
		ProbeTimeout:               1800 * time.Millisecond,
		ProbeReplyTimeout:          650 * time.Millisecond,
		SupportsROMBootloaderReset: true,
		DefaultSweepHz:             100,
		DefaultSweepUs:             6100,
		DefaultSweepUsMax:          6650,
		DefaultSweepBudgetUs:       7000,
		SynthesizedStatusExtras: func(prev map[string]any) map[string]any {
			if prev != nil {
				if tr, _ := prev["transport"].(string); tr == "wifi" {
					out := map[string]any{"transport": "wifi"}
					if wf, ok := prev["wifi"].(map[string]any); ok && wf != nil {
						cp := make(map[string]any, len(wf))
						for k, v := range wf {
							cp[k] = v
						}
						out["wifi"] = cp
					}
					return out
				}
			}
			out := map[string]any{"transport": "eth"}
			if prev != nil {
				if eth, ok := prev["eth"]; ok {
					out["eth"] = eth
				}
			}
			return out
		},
	}
}

// ValidateTarget normalizes `"192.168.1.110"`, `"192.168.1.110:5480"`, or `"slaprf-h1.local"` into `"host:port"`.
func (t *Transport) ValidateTarget(raw string) (string, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "", errors.New("missing PoE Hub IP address or hostname")
	}
	lower := strings.ToLower(s)
	if strings.HasPrefix(lower, "ble:") {
		return "", errors.New("Bluetooth devices must use /v1/slaprf/bluetooth/connections")
	}
	if strings.HasPrefix(s, "/dev/") || (len(lower) >= 4 && strings.HasPrefix(lower, "com") && lower[3] >= '0' && lower[3] <= '9') {
		return "", errors.New("USB serial ports must use /v1/slaprf/usb/connections")
	}
	for _, prefix := range []string{"udp://", "tcp://", "http://", "ws://"} {
		if strings.HasPrefix(lower, prefix) {
			s = strings.TrimSpace(s[len(prefix):])
			break
		}
	}
	if slash := strings.IndexByte(s, '/'); slash >= 0 {
		s = strings.TrimSpace(s[:slash])
	}
	if s == "" {
		return "", errors.New("missing PoE Hub IP address or hostname")
	}

	host, portStr, splitErr := net.SplitHostPort(s)
	if splitErr != nil {
		if strings.Contains(s, ":") && !strings.HasPrefix(s, "[") {
			// Bare IPv6 literal without port
			if ip := net.ParseIP(s); ip != nil {
				return net.JoinHostPort(ip.String(), strconv.Itoa(DefaultPort)), nil
			}
			return "", fmt.Errorf("invalid PoE Hub endpoint %q", raw)
		}
		host = strings.Trim(s, "[]")
		if host == "" || strings.ContainsAny(host, " \t\r\n") {
			return "", fmt.Errorf("invalid PoE Hub host %q", raw)
		}
		return net.JoinHostPort(host, strconv.Itoa(DefaultPort)), nil
	}

	host = strings.TrimSpace(host)
	if host == "" || strings.ContainsAny(host, " \t\r\n") {
		return "", fmt.Errorf("invalid PoE Hub host %q", raw)
	}
	port, err := strconv.Atoi(strings.TrimSpace(portStr))
	if err != nil || port < 1 || port > 65535 {
		return "", fmt.Errorf("invalid PoE Hub TCP port %q", portStr)
	}
	return net.JoinHostPort(host, strconv.Itoa(port)), nil
}

func (t *Transport) TargetFingerprint(string) (string, bool) { return "", false }

func (t *Transport) CanonicalTarget(string) string { return "" }

// Discover implements `slaprf.Transport.Discover` by probing UDP `:5480` on the local network.
func (t *Transport) Discover(ctx context.Context, _ bool) ([]slaprf.PortInfo, error) {
	devs, _, err := t.DiscoverDevices(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]slaprf.PortInfo, 0, len(devs))
	for _, d := range devs {
		if d.Transport == "wifi" {
			prod := "Wi-Fi Hub"
			if d.Label != "" {
				prod = fmt.Sprintf("Wi-Fi Hub · %s", d.Label)
			}
			if d.SSID != "" {
				prod = fmt.Sprintf("%s (%s)", prod, d.SSID)
			}
			out = append(out, slaprf.PortInfo{
				Name:         d.Endpoint,
				IsUSB:        false,
				VID:          "303A",
				PID:          "1001",
				IsEspressif:  true,
				SerialNumber: d.FP,
				Product:      prod,
				Transport:    "wifi",
			})
			continue
		}
		prod := "PoE USB-Serial Bridge"
		if d.Board == "waveshare_p4_nano_wifi6_db" {
			switch {
			case strings.EqualFold(d.C5Mode, "ble"):
				prod = "ESP32-P4-NANO (Flashed as Bluetooth)"
			case !d.USBConnected && strings.EqualFold(d.C5, "updating"):
				prod = "ESP32-P4-NANO (Updating C5 coprocessor…)"
			case !d.USBConnected:
				prod = "ESP32-P4-NANO (Booting C5 coprocessor…)"
			case d.Label != "":
				prod = fmt.Sprintf("ESP32-P4-NANO PoE Hub · %s", d.Label)
			default:
				prod = "ESP32-P4-NANO PoE Hub"
			}
		} else {
			if d.USBVID == "303A" {
				prod = "PoE Bridge · ESP32-C5 USB"
			} else if d.Label != "" {
				prod = fmt.Sprintf("PoE Bridge · %s", d.Label)
			}
			if !d.USBConnected {
				prod = "PoE Bridge (No USB device attached)"
			}
		}
		out = append(out, slaprf.PortInfo{
			Name:         d.Endpoint,
			IsUSB:        false,
			VID:          d.USBVID,
			PID:          d.USBPID,
			IsEspressif:  true,
			SerialNumber: d.FP,
			Product:      prod,
			Transport:    "eth",
		})
	}
	return out, nil
}

type udpDiscoveryReply struct {
	Proto         string `json:"proto"`
	Ver           int    `json:"ver"`
	Transport     string `json:"transport"`
	SSID          string `json:"ssid"`
	Channel       int    `json:"channel"`
	Stations      int    `json:"stations"`
	Subs          int    `json:"subs"`
	Board         string `json:"board"`
	FP            string `json:"fp"`
	Label         string `json:"label"`
	FW            string `json:"fw"`
	BridgeFW      string `json:"bridgeFw"`
	UpMs          uint64 `json:"upMs"`
	USBConnected  bool   `json:"usbConnected"`
	USBVID        string `json:"usbVid"`
	USBPID        string `json:"usbPid"`
	Baud          int    `json:"baud"`
	DTR           *bool  `json:"dtr"`
	RTS           *bool  `json:"rts"`
	Port          int    `json:"port"`
	IP            string `json:"ip"`
	Netmask       string `json:"netmask"`
	Gateway       string `json:"gateway"`
	StaticIP      string `json:"staticIp"`
	StaticNetmask string `json:"staticNetmask"`
	StaticGateway string `json:"staticGateway"`
	MAC           string `json:"mac"`
	LinkUp        *bool  `json:"linkUp"`
	LinkSpeedMbps int    `json:"linkSpeedMbps"`
	FullDuplex    bool   `json:"fullDuplex"`
	DHCP          *bool  `json:"dhcp"`
	TCPConnected  bool   `json:"tcpConnected"`
	TCPClients    int    `json:"tcpClients"`
	MaxClients    int    `json:"maxClients"`
	TCPPeer       string `json:"tcpPeer"`
	RXBytes       uint64 `json:"rxBytes"`
	TXBytes       uint64 `json:"txBytes"`
	C5            string `json:"c5"`
	C5FW          string `json:"c5Fw"`
	C5Mode        string `json:"c5Mode"`
	USBConsole    bool   `json:"usbConsole"`
}

type ifaceDiscoverySocket struct {
	conn    net.PacketConn
	ifIndex int
	targets []string
}

type rawDiscoveryPacket struct {
	data    []byte
	srcAddr net.Addr
	ifIndex int
}

// DiscoverDevices broadcasts `DISCOVER?` over UDP `:5480` across active IPv4 LAN and Link-Local AutoIP
// interfaces in a fast broadcast wave (~220 ms), falling back to a non-blocking /24 unicast sweep only
// when broadcast packets are filtered by the local Wi-Fi AP or switch.
func (t *Transport) DiscoverDevices(ctx context.Context) ([]DiscoveredDevice, string, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	ensureLinuxEthernetLinkLocalFallback(ctx)
	conn, err := net.ListenPacket("udp4", ":0")
	if err != nil {
		return nil, "", err
	}
	defer conn.Close()

	fastTargets, sweepTargets, ifaceSpecs, subnetLabel := t.collectDiscoveryTargets()
	payload := []byte(discoverProbePayload)

	var ifaceSocks []ifaceDiscoverySocket
	for _, sp := range ifaceSpecs {
		lc := net.ListenConfig{Control: bindInterfaceControl(sp.ifIndex, true)}
		pc, lErr := lc.ListenPacket(ctx, "udp4", net.JoinHostPort(sp.localIP, "0"))
		if lErr != nil {
			continue
		}
		ifaceSocks = append(ifaceSocks, ifaceDiscoverySocket{
			conn:    pc,
			ifIndex: sp.ifIndex,
			targets: sp.bcastTargets,
		})
	}
	defer func() {
		for _, s := range ifaceSocks {
			_ = s.conn.Close()
		}
	}()

	sendOnConn := func(pc net.PacketConn, targets []string) {
		for _, dstStr := range targets {
			if ctx.Err() != nil {
				return
			}
			udpAddr, rErr := net.ResolveUDPAddr("udp4", dstStr)
			if rErr != nil {
				continue
			}
			_, _ = pc.WriteTo(payload, udpAddr)
		}
	}

	sendFastWave := func() {
		sendOnConn(conn, fastTargets)
		for _, s := range ifaceSocks {
			sendOnConn(s.conn, s.targets)
		}
	}

	pktCh := make(chan rawDiscoveryPacket, 64)
	startReader := func(pc net.PacketConn, ifIndex int) {
		go func() {
			buf := make([]byte, 2048)
			for {
				n, srcAddr, rErr := pc.ReadFrom(buf)
				if rErr != nil {
					return
				}
				cp := make([]byte, n)
				copy(cp, buf[:n])
				select {
				case pktCh <- rawDiscoveryPacket{data: cp, srcAddr: srcAddr, ifIndex: ifIndex}:
				default:
				}
			}
		}()
	}
	startReader(conn, 0)
	for _, s := range ifaceSocks {
		startReader(s.conn, s.ifIndex)
	}

	byEndpoint := make(map[string]DiscoveredDevice)

	ingestPacket := func(pkt rawDiscoveryPacket) {
		raw := strings.TrimSpace(string(pkt.data))
		raw = strings.TrimPrefix(raw, "@")
		var rep udpDiscoveryReply
		if err := json.Unmarshal([]byte(raw), &rep); err != nil {
			return
		}
		isWiFiHub := rep.Proto == "slaprf_wifi_udp"
		if !isWiFiHub && rep.Proto != "usb-serial-eth" && rep.Proto != "slaprf-eth" {
			return
		}
		host := strings.TrimSpace(rep.IP)
		if udpSrc, ok := pkt.srcAddr.(*net.UDPAddr); ok && udpSrc.IP != nil {
			host = udpSrc.IP.String()
		}
		if host == "" {
			return
		}
		if pkt.ifIndex > 0 {
			t.rememberHostInterface(host, pkt.ifIndex)
		}
		port := rep.Port
		if port <= 0 || port > 65535 {
			port = t.discPort
		}
		ep := net.JoinHostPort(host, strconv.Itoa(port))
		t.rememberEndpointProto(ep, rep.Proto)
		label := strings.TrimSpace(rep.Label)
		dtr := true
		if rep.DTR != nil {
			dtr = *rep.DTR
		}
		rts := false
		if rep.RTS != nil {
			rts = *rep.RTS
		}
		linkUp := true
		if rep.LinkUp != nil {
			linkUp = *rep.LinkUp
		}
		dhcp := true
		if rep.DHCP != nil {
			dhcp = *rep.DHCP
		}
		board := strings.TrimSpace(rep.Board)
		if isWiFiHub {
			if board == "" || board == "xiao_c5" {
				board = "XIAO-ESP32-C5"
			}
		} else if board == "" || board == "ESP32-P4-POE-ETH" {
			board = "ESP32-P4-WIFI6-POE-ETH"
		}
		tcpClients := rep.TCPClients
		if isWiFiHub && tcpClients == 0 && rep.Subs > 0 {
			tcpClients = rep.Subs
		} else if tcpClients == 0 && rep.TCPConnected {
			tcpClients = 1
		}
		maxClients := rep.MaxClients
		if maxClients <= 0 {
			maxClients = 1
		}
		usbConnected := rep.USBConnected
		transportKind := "eth"
		if isWiFiHub {
			usbConnected = true
			transportKind = "wifi"
		}
		dev := DiscoveredDevice{
			Host:          host,
			Port:          port,
			Endpoint:      ep,
			Transport:     transportKind,
			SSID:          strings.TrimSpace(rep.SSID),
			Channel:       rep.Channel,
			Stations:      rep.Stations,
			Subs:          rep.Subs,
			Board:         board,
			FP:            strings.ToUpper(strings.TrimSpace(rep.FP)),
			Label:         label,
			FW:            strings.TrimSpace(rep.FW),
			BridgeFW:      strings.TrimSpace(rep.BridgeFW),
			UpMs:          rep.UpMs,
			USBConnected:  usbConnected,
			USBVID:        strings.ToUpper(strings.TrimSpace(rep.USBVID)),
			USBPID:        strings.ToUpper(strings.TrimSpace(rep.USBPID)),
			Baud:          rep.Baud,
			DTR:           dtr,
			RTS:           rts,
			IP:            strings.TrimSpace(rep.IP),
			Netmask:       strings.TrimSpace(rep.Netmask),
			Gateway:       strings.TrimSpace(rep.Gateway),
			StaticIP:      strings.TrimSpace(rep.StaticIP),
			StaticNetmask: strings.TrimSpace(rep.StaticNetmask),
			StaticGateway: strings.TrimSpace(rep.StaticGateway),
			MAC:           strings.ToUpper(strings.TrimSpace(rep.MAC)),
			LinkUp:        linkUp,
			LinkSpeedMbps: rep.LinkSpeedMbps,
			FullDuplex:    rep.FullDuplex,
			DHCP:          dhcp,
			TCPConnected:  rep.TCPConnected || tcpClients > 0,
			TCPClients:    tcpClients,
			MaxClients:    maxClients,
			TCPPeer:       strings.TrimSpace(rep.TCPPeer),
			RXBytes:       rep.RXBytes,
			TXBytes:       rep.TXBytes,
			C5:            strings.TrimSpace(rep.C5),
			C5FW:          strings.TrimSpace(rep.C5FW),
			C5Mode:        strings.TrimSpace(rep.C5Mode),
			USBConsole:    rep.USBConsole,
			Verified:      true,
		}
		t.rememberEndpointDevice(dev)
		byEndpoint[ep] = dev
	}

	readUntil := func(deadline time.Time) {
		if d, ok := ctx.Deadline(); ok && d.Before(deadline) {
			deadline = d
		}
		wait := time.Until(deadline)
		if wait <= 0 {
			for {
				select {
				case pkt := <-pktCh:
					ingestPacket(pkt)
				default:
					return
				}
			}
		}
		timer := time.NewTimer(wait)
		defer timer.Stop()
		for {
			select {
			case pkt := <-pktCh:
				ingestPacket(pkt)
			case <-ctx.Done():
				return
			case <-timer.C:
				return
			}
		}
	}

	// Wave 1: fast broadcast probe (2 bursts 45 ms apart for Wi-Fi DTIM reliability, ~220 ms total).
	fastWin := t.discWindow
	if len(sweepTargets) > 0 && fastWin > 220*time.Millisecond {
		fastWin = 220 * time.Millisecond
	}
	sendFastWave()
	if fastWin > 90*time.Millisecond {
		readUntil(time.Now().Add(45 * time.Millisecond))
		if len(byEndpoint) == 0 {
			sendFastWave()
		}
		readUntil(time.Now().Add(fastWin - 45*time.Millisecond))
	} else {
		readUntil(time.Now().Add(fastWin))
	}

	// If an Ethernet board just booted on an interface that only has a routed/DHCP subnet (such as
	// NetworkManager `ipv4.method=shared` `10.42.0.1/24` with no `169.254.0.0/16` address), lwIP
	// AutoIP (`169.254.x.x`) can answer UDP broadcast ~0.5–1.5 s before DHCP finishes leasing a
	// routable `10.42.0.x` address. Re-probe briefly so discovery returns the routable DHCP IP.
	linkLocalIfaces := make(map[int]bool)
	routedIfaces := make(map[int]bool)
	for _, sp := range ifaceSpecs {
		if sp.isLinkLocal {
			linkLocalIfaces[sp.ifIndex] = true
		} else {
			routedIfaces[sp.ifIndex] = true
		}
	}
	hasUnroutableAutoIP := func() bool {
		routableByMAC := make(map[string]bool)
		for _, d := range byEndpoint {
			if d.MAC != "" && !isIPv4LinkLocalHost(d.Host) {
				routableByMAC[d.MAC] = true
			}
		}
		for _, d := range byEndpoint {
			if d.Transport != "eth" || !isIPv4LinkLocalHost(d.Host) {
				continue
			}
			if d.MAC != "" && routableByMAC[d.MAC] {
				continue
			}
			ifIdx := t.lookupHostInterface(d.Host)
			if ifIdx > 0 && routedIfaces[ifIdx] && !linkLocalIfaces[ifIdx] {
				return true
			}
		}
		return false
	}
	for retry := 0; retry < 4 && ctx.Err() == nil && hasUnroutableAutoIP(); retry++ {
		sendFastWave()
		readUntil(time.Now().Add(320 * time.Millisecond))
	}

	// Wave 2: only if broadcast returned 0 devices (for example on iOS where UDP broadcast is blocked
	// without the multicast entitlement, or on Wi-Fi APs with client-broadcast filtering), sweep the
	// local /24 subnet with 3 staggered unicast passes (0 ms, +220 ms, +440 ms). Pass 1 warms the OS
	// ARP cache for active hosts; passes 2 and 3 land after ARP resolves and across different phases
	// of a Wi-Fi Hub's 20 ms 5.8 GHz sweep superframe.
	if len(byEndpoint) == 0 && len(sweepTargets) > 0 && ctx.Err() == nil {
		go func() {
			sendOnConn(conn, sweepTargets)
			for pass := 1; pass < 3; pass++ {
				select {
				case <-ctx.Done():
					return
				case <-time.After(220 * time.Millisecond):
				}
				sendOnConn(conn, sweepTargets)
			}
		}()
		sweepWin := t.discWindow
		if sweepWin < 900*time.Millisecond {
			sweepWin = 900 * time.Millisecond
		}
		readUntil(time.Now().Add(sweepWin))
	}

	// Deduplicate any board that answered on both its transient `169.254.x.x` AutoIP and its newly
	// leased DHCP IP during the same discovery window (preferring the non-link-local IP).
	routableMAC := make(map[string]bool)
	for _, d := range byEndpoint {
		if d.MAC != "" && !isIPv4LinkLocalHost(d.Host) {
			routableMAC[d.MAC] = true
		}
	}
	out := make([]DiscoveredDevice, 0, len(byEndpoint))
	for _, d := range byEndpoint {
		if d.MAC != "" && isIPv4LinkLocalHost(d.Host) && routableMAC[d.MAC] {
			continue
		}
		out = append(out, d)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].USBConnected != out[j].USBConnected {
			return out[i].USBConnected
		}
		return out[i].Endpoint < out[j].Endpoint
	})
	return out, subnetLabel, nil
}

func isIPv4LinkLocalHost(host string) bool {
	ip := net.ParseIP(strings.TrimSpace(host))
	if ip == nil {
		return false
	}
	ip4 := ip.To4()
	return ip4 != nil && ip4.IsLinkLocalUnicast()
}

type ifaceProbeSpec struct {
	ifIndex      int
	ifName       string
	localIP      string
	isLinkLocal  bool
	bcastTargets []string
}

func (t *Transport) collectDiscoveryTargets() (fast []string, sweep []string, ifaceSpecs []ifaceProbeSpec, primarySubnet string) {
	seenFast := make(map[string]bool)
	seenSweep := make(map[string]bool)
	addFast := func(host string, port int) {
		ep := net.JoinHostPort(host, strconv.Itoa(port))
		if !seenFast[ep] {
			seenFast[ep] = true
			fast = append(fast, ep)
		}
	}
	addSweep := func(host string, port int) {
		ep := net.JoinHostPort(host, strconv.Itoa(port))
		if !seenFast[ep] && !seenSweep[ep] {
			seenSweep[ep] = true
			sweep = append(sweep, ep)
		}
	}

	for _, explicit := range t.probeTargets {
		if norm, err := t.ValidateTarget(explicit); err == nil {
			if !seenFast[norm] {
				seenFast[norm] = true
				fast = append(fast, norm)
			}
		}
	}
	if len(t.probeTargets) > 0 {
		return fast, nil, nil, "127.0.0.1/32"
	}

	addFast("255.255.255.255", t.discPort)
	addFast("192.168.4.1", t.discPort)

	// Fast-probe previously discovered/connected endpoints (for example a Station-mode Wi-Fi Hub at
	// 10.0.0.x:5480) directly in Wave 1 so reconnects on iOS never trigger a 762-packet /24 sweep
	// flood that can trip router UDP rate-limiting.
	t.ifaceMu.RLock()
	for ep := range t.epProto {
		if ep != "" && !seenFast[ep] {
			seenFast[ep] = true
			fast = append(fast, ep)
		}
	}
	t.ifaceMu.RUnlock()

	ifaces, err := net.Interfaces()
	if err != nil {
		return fast, nil, nil, ""
	}
	arpNeighbors := readARPNeighborsByInterface()
	unicastSubnets := 0
	for _, iface := range ifaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, aErr := iface.Addrs()
		if aErr != nil {
			continue
		}
		for _, a := range addrs {
			ipNet, ok := a.(*net.IPNet)
			if !ok || ipNet.IP == nil {
				continue
			}
			ip4 := ipNet.IP.To4()
			if ip4 == nil || ip4.IsLoopback() {
				continue
			}
			mask := ipNet.Mask
			if len(mask) == net.IPv6len {
				mask = mask[12:]
			}
			if len(mask) != net.IPv4len {
				continue
			}
			ones, _ := net.IPMask(mask).Size()
			ipNum := binary.BigEndian.Uint32(ip4)
			maskNum := binary.BigEndian.Uint32(mask)
			netNum := ipNum & maskNum
			bcastNum := netNum | ^maskNum

			var bcastIP [4]byte
			binary.BigEndian.PutUint32(bcastIP[:], bcastNum)
			bcastStr := net.IP(bcastIP[:]).String()
			addFast(bcastStr, t.discPort)

			ifaceTargets := []string{
				net.JoinHostPort("255.255.255.255", strconv.Itoa(t.discPort)),
			}
			if bcastStr != "255.255.255.255" {
				ifaceTargets = append(ifaceTargets, net.JoinHostPort(bcastStr, strconv.Itoa(t.discPort)))
			}
			// Always probe the `.1` SoftAP Hub address directly on private /24 subnets (e.g. 192.168.4.1,
			// 192.168.5.1, 192.168.6.1) so discovery succeeds in < 20 ms even when broadcast is filtered.
			if ones >= 24 && ip4.IsPrivate() {
				var gwIP [4]byte
				binary.BigEndian.PutUint32(gwIP[:], (ipNum&0xFFFFFF00)|1)
				gwStr := net.IP(gwIP[:]).String()
				if gwStr != ip4.String() {
					addFast(gwStr, t.discPort)
					ifaceTargets = append(ifaceTargets, net.JoinHostPort(gwStr, strconv.Itoa(t.discPort)))
				}
			}
			for _, neighIP := range arpNeighbors[iface.Name] {
				if neighIP != ip4.String() {
					ifaceTargets = append(ifaceTargets, net.JoinHostPort(neighIP, strconv.Itoa(t.discPort)))
				}
			}
			ifaceSpecs = append(ifaceSpecs, ifaceProbeSpec{
				ifIndex:      iface.Index,
				ifName:       iface.Name,
				localIP:      ip4.String(),
				isLinkLocal:  ip4.IsLinkLocalUnicast(),
				bcastTargets: ifaceTargets,
			})

			var netIP [4]byte
			binary.BigEndian.PutUint32(netIP[:], netNum)
			subnetStr := fmt.Sprintf("%s/%d", net.IP(netIP[:]).String(), ones)
			if primarySubnet == "" {
				primarySubnet = subnetStr
			}

			if ones >= 24 && ip4.IsPrivate() && unicastSubnets < 2 {
				unicastSubnets++
				base24 := ipNum & 0xFFFFFF00
				for hostByte := uint32(1); hostByte <= 254; hostByte++ {
					cand := base24 | hostByte
					if cand == ipNum {
						continue
					}
					var dst [4]byte
					binary.BigEndian.PutUint32(dst[:], cand)
					addSweep(net.IP(dst[:]).String(), t.discPort)
				}
			}
		}
	}
	return fast, sweep, ifaceSpecs, primarySubnet
}

func (t *Transport) candidateInterfacesForHost(host string) []int {
	var out []int
	seen := make(map[int]bool)
	add := func(idx int) {
		if idx > 0 && !seen[idx] {
			seen[idx] = true
			out = append(out, idx)
		}
	}
	add(t.lookupHostInterface(host))

	ip := net.ParseIP(host)
	ip4 := ip.To4()
	if ip4 != nil {
		if ifaces, err := net.Interfaces(); err == nil {
			for _, iface := range ifaces {
				if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
					continue
				}
				addrs, aErr := iface.Addrs()
				if aErr != nil {
					continue
				}
				for _, a := range addrs {
					if ipNet, ok := a.(*net.IPNet); ok && ipNet.IP != nil && ipNet.IP.To4() != nil && ipNet.Contains(ip4) {
						add(iface.Index)
					}
				}
			}
		}
	}
	if ip4 != nil && ip4.IsLinkLocalUnicast() {
		_, _, specs, _ := t.collectDiscoveryTargets()
		isWiredUSBOrEth := func(name string) bool {
			return strings.HasPrefix(name, "enx") || strings.HasPrefix(name, "usb") ||
				strings.HasPrefix(name, "eth") || (strings.HasPrefix(name, "en") && name != "en0")
		}
		// Prefer secondary/USB Ethernet adapters (`enx*`, `eth*`, `en1`..`en99`) before primary Wi-Fi/LAN on multi-NIC hosts.
		for _, sp := range specs {
			if sp.isLinkLocal && isWiredUSBOrEth(sp.ifName) {
				add(sp.ifIndex)
			}
		}
		for _, sp := range specs {
			if sp.isLinkLocal {
				add(sp.ifIndex)
			}
		}
		for _, sp := range specs {
			if isWiredUSBOrEth(sp.ifName) {
				add(sp.ifIndex)
			}
		}
	}
	return out
}

func (t *Transport) probeWiFiHubEndpoint(ctx context.Context, normEndpoint string, candIfaces []int) bool {
	if p := t.lookupEndpointProto(normEndpoint); p != "" {
		return p == "slaprf_wifi_udp"
	}
	raw, err := t.udpRoundTrip(ctx, normEndpoint, "DISCOVER?", 140*time.Millisecond)
	if err != nil || len(raw) == 0 {
		return false
	}
	var rep udpDiscoveryReply
	if err := json.Unmarshal(raw, &rep); err != nil || rep.Proto == "" {
		return false
	}
	t.rememberEndpointProto(normEndpoint, rep.Proto)
	return rep.Proto == "slaprf_wifi_udp"
}

func (t *Transport) dialTCPTarget(ctx context.Context, norm, host string, candIfaces []int) (net.Conn, int, error) {
	isLinkLocal := isIPv4LinkLocalHost(host)
	var lastErr error

	for _, ifIdx := range candIfaces {
		perAttemptTmo := t.dialTimeout
		if isLinkLocal && perAttemptTmo > 1200*time.Millisecond {
			perAttemptTmo = 1200 * time.Millisecond
		}
		if len(candIfaces) > 1 && perAttemptTmo > 900*time.Millisecond {
			perAttemptTmo = 900 * time.Millisecond
		}
		d := net.Dialer{
			Timeout:   perAttemptTmo,
			KeepAlive: 2 * time.Second,
			Control:   bindInterfaceControl(ifIdx, false),
		}
		c, dErr := d.DialContext(ctx, "tcp", norm)
		if dErr == nil {
			t.rememberHostInterface(host, ifIdx)
			return c, ifIdx, nil
		}
		lastErr = dErr
		if ctx.Err() != nil {
			return nil, 0, slaprf.ErrConnectCancelled
		}
	}

	// Never send an IPv4 link-local (`169.254.x.x`) TCP SYN out the host's default WAN gateway when
	// interface-scoped dials have already been tried — it can never route through a gateway and only
	// stalls for an extra dialTimeout.
	if isLinkLocal && len(candIfaces) > 0 && lastErr != nil {
		return nil, 0, lastErr
	}

	unscopedTmo := t.dialTimeout
	if isLinkLocal && unscopedTmo > 1200*time.Millisecond {
		unscopedTmo = 1200 * time.Millisecond
	}
	dialer := net.Dialer{
		Timeout:   unscopedTmo,
		KeepAlive: 2 * time.Second,
	}
	conn, err := dialer.DialContext(ctx, "tcp", norm)
	if err != nil {
		if ctx.Err() != nil {
			return nil, 0, slaprf.ErrConnectCancelled
		}
		if lastErr != nil {
			return nil, 0, lastErr
		}
		return nil, 0, err
	}
	return conn, 0, nil
}

func (t *Transport) findReplacementEthernetEndpoint(ctx context.Context, oldNorm string, prevDev DiscoveredDevice, hasPrev bool, wasLinkLocal bool) (DiscoveredDevice, bool) {
	for attempt := 0; attempt < 3; attempt++ {
		if ctx.Err() != nil {
			return DiscoveredDevice{}, false
		}
		devs, _, err := t.DiscoverDevices(ctx)
		if err == nil {
			var soleRoutable []DiscoveredDevice
			for _, d := range devs {
				if d.Transport == "wifi" || strings.EqualFold(d.Endpoint, oldNorm) {
					continue
				}
				if hasPrev && prevDev.MAC != "" && strings.EqualFold(d.MAC, prevDev.MAC) {
					return d, true
				}
				if hasPrev && prevDev.FP != "" && strings.EqualFold(d.FP, prevDev.FP) {
					return d, true
				}
				if !d.TCPConnected && !isIPv4LinkLocalHost(d.Host) {
					soleRoutable = append(soleRoutable, d)
				}
			}
			if wasLinkLocal && (!hasPrev || (prevDev.MAC == "" && prevDev.FP == "")) && len(soleRoutable) == 1 {
				return soleRoutable[0], true
			}
		}
		if attempt < 2 {
			select {
			case <-ctx.Done():
				return DiscoveredDevice{}, false
			case <-time.After(350 * time.Millisecond):
			}
		}
	}
	return DiscoveredDevice{}, false
}

func (t *Transport) waitCoprocessorReady(ctx context.Context, norm string, onProgress func(string)) error {
	raw, err := t.udpRoundTrip(ctx, norm, "DISCOVER?", 160*time.Millisecond)
	if err != nil || len(raw) == 0 {
		return nil
	}
	var rep udpDiscoveryReply
	if err := json.Unmarshal(raw, &rep); err != nil {
		return nil
	}
	if strings.TrimSpace(rep.Board) != "waveshare_p4_nano_wifi6_db" {
		return nil
	}
	checkMode := func(r udpDiscoveryReply) error {
		if strings.EqualFold(strings.TrimSpace(r.C5Mode), "ble") {
			return errors.New("ESP32-P4-NANO is flashed for Bluetooth mode. Reflash with Hub Connection set to Ethernet to connect over Ethernet.")
		}
		return nil
	}
	if err := checkMode(rep); err != nil {
		return err
	}
	c5State := strings.ToLower(strings.TrimSpace(rep.C5))
	if rep.USBConnected || c5State == "online" || c5State == "absent" {
		return nil
	}

	deadline := time.Now().Add(t.coprocSyncTimeout)
	for time.Now().Before(deadline) {
		if ctx.Err() != nil {
			return slaprf.ErrConnectCancelled
		}
		if onProgress != nil {
			if c5State == "updating" {
				onProgress("Updating onboard ESP32-C5 coprocessor…")
			} else {
				onProgress("Waiting for onboard ESP32-C5 coprocessor…")
			}
		}
		select {
		case <-ctx.Done():
			return slaprf.ErrConnectCancelled
		case <-time.After(350 * time.Millisecond):
		}
		probeRaw, pErr := t.udpRoundTrip(ctx, norm, "DISCOVER?", 250*time.Millisecond)
		if pErr != nil || len(probeRaw) == 0 {
			continue
		}
		if json.Unmarshal(probeRaw, &rep) != nil {
			continue
		}
		if err := checkMode(rep); err != nil {
			return err
		}
		c5State = strings.ToLower(strings.TrimSpace(rep.C5))
		if rep.USBConnected || c5State == "online" || c5State == "absent" {
			return nil
		}
	}
	return nil
}

func (t *Transport) Open(ctx context.Context, target string, onProgress func(string)) (firmware.SerialPort, error) {
	forceUDP := strings.HasPrefix(strings.ToLower(strings.TrimSpace(target)), "udp://")
	norm, err := t.ValidateTarget(target)
	if err != nil {
		return nil, err
	}
	if onProgress != nil {
		onProgress(fmt.Sprintf("Connecting to %s…", norm))
	}
	host, _, _ := net.SplitHostPort(norm)
	candIfaces := t.candidateInterfacesForHost(host)

	if forceUDP || t.probeWiFiHubEndpoint(ctx, norm, candIfaces) {
		if onProgress != nil {
			onProgress(fmt.Sprintf("Subscribing to Wi-Fi Hub at %s…", norm))
		}
		udpPort, usedIf, uErr := openUDPSerialPort(ctx, norm, candIfaces)
		if uErr != nil {
			if ctx.Err() != nil {
				return nil, slaprf.ErrConnectCancelled
			}
			return nil, uErr
		}
		if usedIf > 0 {
			t.rememberHostInterface(host, usedIf)
		}
		t.rememberEndpointProto(norm, "slaprf_wifi_udp")
		return udpPort, nil
	}

	conn, usedIfIndex, dialErr := t.dialTCPTarget(ctx, norm, host, candIfaces)
	if dialErr != nil {
		if ctx.Err() != nil || errors.Is(dialErr, slaprf.ErrConnectCancelled) {
			return nil, slaprf.ErrConnectCancelled
		}
		prevDev, hasPrev := t.lookupEndpointDevice(norm)
		wasLinkLocal := isIPv4LinkLocalHost(host)
		if wasLinkLocal || (hasPrev && (prevDev.MAC != "" || prevDev.FP != "")) {
			if onProgress != nil {
				onProgress("Refreshing Ethernet Hub IP address…")
			}
			if repl, ok := t.findReplacementEthernetEndpoint(ctx, norm, prevDev, hasPrev, wasLinkLocal); ok {
				norm = repl.Endpoint
				host = repl.Host
				candIfaces = t.candidateInterfacesForHost(host)
				if onProgress != nil {
					onProgress(fmt.Sprintf("Connecting to %s…", norm))
				}
				conn, usedIfIndex, dialErr = t.dialTCPTarget(ctx, norm, host, candIfaces)
			}
		}
		if dialErr != nil {
			if ctx.Err() != nil || errors.Is(dialErr, slaprf.ErrConnectCancelled) {
				return nil, slaprf.ErrConnectCancelled
			}
			return nil, dialErr
		}
	}

	if tcpConn, ok := conn.(*net.TCPConn); ok {
		_ = tcpConn.SetNoDelay(true)
		_ = tcpConn.SetKeepAlive(true)
		_ = tcpConn.SetKeepAlivePeriod(2 * time.Second)
		configureTCPDeadPeerDetection(tcpConn)
	}
	if cErr := t.waitCoprocessorReady(ctx, norm, onProgress); cErr != nil {
		_ = conn.Close()
		return nil, cErr
	}
	return newTCPSerialPort(conn, norm, usedIfIndex, t.tcpSilenceTimeout, t.tcpProbeInterval), nil
}

// OpenTCPSerialPort opens a raw TCP serial stream (`host:port` or `tcp://host:port`) with `TCP_NODELAY`
// and out-of-band UDP DTR/RTS control, usable by any serial consumer (`slaprf`, `laprf/usb`, `rotorhazard/usb`).
func OpenTCPSerialPort(ctx context.Context, rawTarget string, baud int) (firmware.SerialPort, error) {
	tr := NewTransport(Config{})
	norm, err := tr.ValidateTarget(rawTarget)
	if err != nil {
		return nil, err
	}
	p, err := tr.Open(ctx, norm, nil)
	if err != nil {
		return nil, err
	}
	if tcpPort, ok := p.(*tcpSerialPort); ok && baud > 0 {
		tcpPort.sendCtrlPacket(fmt.Sprintf("CTRL baud=%d dtr=1 rts=0\n", baud))
	}
	return p, nil
}

type tcpSerialPort struct {
	conn           net.Conn
	ctrlAddr       string
	ifIndex        int
	silenceTimeout time.Duration
	probeInterval  time.Duration
	lastRxNano     atomic.Int64
	lastProbeNano  atomic.Int64
	sawData        atomic.Bool
	mu             sync.Mutex
	readTimeout    time.Duration
	dtr            bool
	rts            bool
}

func newTCPSerialPort(conn net.Conn, ctrlAddr string, ifIndex int, silenceTimeout, probeInterval time.Duration) *tcpSerialPort {
	p := &tcpSerialPort{
		conn:           conn,
		ctrlAddr:       ctrlAddr,
		ifIndex:        ifIndex,
		silenceTimeout: silenceTimeout,
		probeInterval:  probeInterval,
		readTimeout:    120 * time.Millisecond,
		dtr:            true,
		rts:            false,
	}
	p.lastRxNano.Store(time.Now().UnixNano())
	return p
}

func (p *tcpSerialPort) ResolvedTarget() string {
	return p.ctrlAddr
}

func (p *tcpSerialPort) sendCtrlPacket(msg string) {
	if p.ctrlAddr == "" {
		return
	}
	d := net.Dialer{
		Timeout: 120 * time.Millisecond,
		Control: bindInterfaceControl(p.ifIndex, false),
	}
	c, err := d.Dial("udp4", p.ctrlAddr)
	if err != nil {
		return
	}
	defer c.Close()
	_ = c.SetWriteDeadline(time.Now().Add(80 * time.Millisecond))
	_, _ = c.Write([]byte(msg))
}

func (p *tcpSerialPort) SetDTR(v bool) error {
	p.mu.Lock()
	p.dtr = v
	d, r := boolBit(p.dtr), boolBit(p.rts)
	p.mu.Unlock()
	p.sendCtrlPacket(fmt.Sprintf("CTRL dtr=%d rts=%d\n", d, r))
	return nil
}

func (p *tcpSerialPort) SetRTS(v bool) error {
	p.mu.Lock()
	p.rts = v
	d, r := boolBit(p.dtr), boolBit(p.rts)
	p.mu.Unlock()
	p.sendCtrlPacket(fmt.Sprintf("CTRL dtr=%d rts=%d\n", d, r))
	return nil
}

func (p *tcpSerialPort) SetDTRRTS(dtr, rts bool) error {
	p.mu.Lock()
	p.dtr = dtr
	p.rts = rts
	p.mu.Unlock()
	p.sendCtrlPacket(fmt.Sprintf("CTRL dtr=%d rts=%d\n", boolBit(dtr), boolBit(rts)))
	return nil
}

// RebootIntoApp executes the PoE Bridge's atomic `RESET_USB` command over UDP `:5480` so an
// attached ESP32-C5 stuck in silent ROM download mode boots cleanly into SPI flash app mode.
func (p *tcpSerialPort) RebootIntoApp() bool {
	if p.ctrlAddr == "" {
		return false
	}
	d := net.Dialer{
		Timeout: 250 * time.Millisecond,
		Control: bindInterfaceControl(p.ifIndex, false),
	}
	c, err := d.Dial("udp4", p.ctrlAddr)
	if err != nil {
		return false
	}
	defer c.Close()
	_ = c.SetDeadline(time.Now().Add(1200 * time.Millisecond))
	if _, err := c.Write([]byte("RESET_USB\n")); err != nil {
		return false
	}
	var ack [128]byte
	if n, rErr := c.Read(ack[:]); rErr == nil && n > 0 && strings.Contains(string(ack[:n]), `"ok":true`) {
		p.lastRxNano.Store(time.Now().UnixNano())
		p.mu.Lock()
		p.dtr = true
		p.rts = false
		p.mu.Unlock()
		return true
	}
	return false
}

func (p *tcpSerialPort) isIdleBridgeAlive() bool {
	if p.ctrlAddr == "" {
		return false
	}
	d := net.Dialer{
		Timeout: 200 * time.Millisecond,
		Control: bindInterfaceControl(p.ifIndex, false),
	}
	c, err := d.Dial("udp4", p.ctrlAddr)
	if err != nil {
		return false
	}
	defer c.Close()
	_ = c.SetDeadline(time.Now().Add(220 * time.Millisecond))
	if _, err := c.Write([]byte(discoverProbePayload)); err != nil {
		return false
	}
	var buf [1024]byte
	n, err := c.Read(buf[:])
	if err != nil || n <= 0 {
		return false
	}
	raw := strings.TrimSpace(string(buf[:n]))
	raw = strings.TrimPrefix(raw, "@")
	var rep udpDiscoveryReply
	if err := json.Unmarshal([]byte(raw), &rep); err != nil {
		return false
	}
	return !rep.USBConnected && strings.TrimSpace(rep.Board) != "waveshare_p4_nano_wifi6_db"
}

func boolBit(v bool) int {
	if v {
		return 1
	}
	return 0
}

func (p *tcpSerialPort) Read(b []byte) (int, error) {
	p.mu.Lock()
	tmo := p.readTimeout
	p.mu.Unlock()
	if tmo > 0 {
		_ = p.conn.SetReadDeadline(time.Now().Add(tmo))
	} else {
		_ = p.conn.SetReadDeadline(time.Time{})
	}
	n, err := p.conn.Read(b)
	if n > 0 {
		if bytesHasBusyError(b[:n]) {
			peer := extractBusyPeer(b[:n])
			_ = p.conn.Close()
			if peer != "" {
				return 0, fmt.Errorf("PoE Bridge %s is already in use by %s", p.ctrlAddr, peer)
			}
			return 0, fmt.Errorf("PoE Bridge %s is already in use by another client", p.ctrlAddr)
		}
		p.lastRxNano.Store(time.Now().UnixNano())
		p.sawData.Store(true)
	}
	if err != nil {
		if errors.Is(err, os.ErrDeadlineExceeded) {
			if n > 0 {
				return n, nil
			}
			nowNano := time.Now().UnixNano()
			silent := time.Duration(nowNano - p.lastRxNano.Load())
			if p.silenceTimeout > 0 && silent >= p.silenceTimeout {
				if !p.sawData.Load() && p.isIdleBridgeAlive() {
					p.lastRxNano.Store(time.Now().UnixNano())
					return 0, nil
				}
				_ = p.conn.Close()
				return 0, io.EOF
			}
			if p.probeInterval > 0 && silent >= p.probeInterval {
				prev := p.lastProbeNano.Load()
				if time.Duration(nowNano-prev) >= p.probeInterval && p.lastProbeNano.CompareAndSwap(prev, nowNano) {
					_ = p.conn.SetWriteDeadline(time.Now().Add(400 * time.Millisecond))
					if _, wErr := p.conn.Write([]byte("\nSTATUS?\n")); wErr != nil {
						_ = p.conn.Close()
						return 0, io.EOF
					}
				}
			}
			return 0, nil
		}
		if n > 0 {
			return n, err
		}
		_ = p.conn.Close()
		return 0, io.EOF
	}
	return n, nil
}

func bytesHasBusyError(b []byte) bool {
	s := string(b)
	return strings.Contains(s, `"code":"BUSY"`) && strings.Contains(s, `"t":"err"`)
}

func extractBusyPeer(b []byte) string {
	raw := strings.TrimSpace(string(b))
	raw = strings.TrimPrefix(raw, "@")
	if nl := strings.IndexByte(raw, '\n'); nl >= 0 {
		raw = strings.TrimSpace(raw[:nl])
	}
	var msg struct {
		Peer string `json:"peer"`
	}
	if err := json.Unmarshal([]byte(raw), &msg); err == nil {
		return strings.TrimSpace(msg.Peer)
	}
	return ""
}

func (p *tcpSerialPort) Write(b []byte) (int, error) {
	_ = p.conn.SetWriteDeadline(time.Now().Add(3 * time.Second))
	return p.conn.Write(b)
}

func (p *tcpSerialPort) SetReadTimeout(d time.Duration) error {
	p.mu.Lock()
	p.readTimeout = d
	p.mu.Unlock()
	return nil
}

func (p *tcpSerialPort) ResetInputBuffer() error { return nil }

func (p *tcpSerialPort) Close() error { return p.conn.Close() }

func (t *Transport) udpRoundTrip(ctx context.Context, normEndpoint string, cmd string, timeout time.Duration) ([]byte, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if timeout <= 0 {
		timeout = 700 * time.Millisecond
	}
	if !strings.HasSuffix(cmd, "\n") {
		cmd += "\n"
	}

	host, _, _ := net.SplitHostPort(normEndpoint)
	candIfaces := append(t.candidateInterfacesForHost(host), 0)

	var lastErr error
	for _, ifIdx := range candIfaces {
		attemptTmo := timeout
		if len(candIfaces) > 1 && ifIdx > 0 && attemptTmo > 350*time.Millisecond {
			attemptTmo = 350 * time.Millisecond
		}
		d := net.Dialer{
			Timeout: attemptTmo,
			Control: bindInterfaceControl(ifIdx, false),
		}
		conn, err := d.DialContext(ctx, "udp4", normEndpoint)
		if err != nil {
			lastErr = err
			continue
		}
		deadline := time.Now().Add(attemptTmo)
		if cd, ok := ctx.Deadline(); ok && cd.Before(deadline) {
			deadline = cd
		}
		_ = conn.SetDeadline(deadline)
		if _, err := conn.Write([]byte(cmd)); err != nil {
			_ = conn.Close()
			lastErr = err
			continue
		}
		buf := make([]byte, 2048)
		n, err := conn.Read(buf)
		_ = conn.Close()
		if err != nil {
			lastErr = err
			continue
		}
		if ifIdx > 0 {
			t.rememberHostInterface(host, ifIdx)
		}
		raw := strings.TrimSpace(string(buf[:n]))
		raw = strings.TrimPrefix(raw, "@")
		return []byte(raw), nil
	}
	return nil, lastErr
}

// QueryBridgeStatus queries a specific PoE Bridge (`host:port`) over UDP `:5480` using `STATUS?`.
func (t *Transport) QueryBridgeStatus(ctx context.Context, rawTarget string) (*BridgeStatus, error) {
	norm, err := t.ValidateTarget(rawTarget)
	if err != nil {
		return nil, err
	}
	host, portStr, _ := net.SplitHostPort(norm)
	port, _ := strconv.Atoi(portStr)
	if port <= 0 {
		port = t.discPort
	}

	// Send `DISCOVER?` because both v0.1.0 and v0.2.0+ firmware answer `DISCOVER?` with `format_bridge_json`.
	raw, err := t.udpRoundTrip(ctx, norm, "DISCOVER?", 750*time.Millisecond)
	if err != nil {
		return nil, fmt.Errorf("PoE Bridge at %s did not respond: %w", norm, err)
	}
	var rep udpDiscoveryReply
	if err := json.Unmarshal(raw, &rep); err != nil {
		return nil, fmt.Errorf("invalid PoE Bridge status payload from %s: %w", norm, err)
	}
	board := strings.TrimSpace(rep.Board)
	if board == "" || board == "ESP32-P4-POE-ETH" {
		board = "ESP32-P4-WIFI6-POE-ETH"
	}
	dtr := true
	if rep.DTR != nil {
		dtr = *rep.DTR
	}
	rts := false
	if rep.RTS != nil {
		rts = *rep.RTS
	}
	linkUp := true
	if rep.LinkUp != nil {
		linkUp = *rep.LinkUp
	}
	dhcp := true
	if rep.DHCP != nil {
		dhcp = *rep.DHCP
	}
	ip := strings.TrimSpace(rep.IP)
	if ip == "" {
		ip = host
	}
	baud := rep.Baud
	if baud <= 0 {
		baud = 115200
	}
	tcpClients := rep.TCPClients
	if tcpClients == 0 && rep.TCPConnected {
		tcpClients = 1
	}
	maxClients := rep.MaxClients
	if maxClients <= 0 {
		maxClients = 1
	}
	return &BridgeStatus{
		Host:          host,
		Port:          port,
		Endpoint:      norm,
		Board:         board,
		BridgeFW:      strings.TrimSpace(rep.BridgeFW),
		UpMs:          rep.UpMs,
		USBConnected:  rep.USBConnected,
		USBVID:        strings.ToUpper(strings.TrimSpace(rep.USBVID)),
		USBPID:        strings.ToUpper(strings.TrimSpace(rep.USBPID)),
		Baud:          baud,
		DTR:           dtr,
		RTS:           rts,
		IP:            ip,
		Netmask:       strings.TrimSpace(rep.Netmask),
		Gateway:       strings.TrimSpace(rep.Gateway),
		StaticIP:      strings.TrimSpace(rep.StaticIP),
		StaticNetmask: strings.TrimSpace(rep.StaticNetmask),
		StaticGateway: strings.TrimSpace(rep.StaticGateway),
		MAC:           strings.ToUpper(strings.TrimSpace(rep.MAC)),
		LinkUp:        linkUp,
		LinkSpeedMbps: rep.LinkSpeedMbps,
		FullDuplex:    rep.FullDuplex,
		DHCP:          dhcp,
		TCPConnected:  rep.TCPConnected || tcpClients > 0,
		TCPClients:    tcpClients,
		MaxClients:    maxClients,
		TCPPeer:       strings.TrimSpace(rep.TCPPeer),
		RXBytes:       rep.RXBytes,
		TXBytes:       rep.TXBytes,
		C5:            strings.TrimSpace(rep.C5),
		C5FW:          strings.TrimSpace(rep.C5FW),
		C5Mode:        strings.TrimSpace(rep.C5Mode),
		USBConsole:    rep.USBConsole,
	}, nil
}

// SendBridgeAction executes an out-of-band management command against a PoE Bridge over UDP `:5480`.
func (t *Transport) SendBridgeAction(ctx context.Context, rawTarget string, req BridgeActionRequest) (*BridgeActionResult, error) {
	norm, err := t.ValidateTarget(rawTarget)
	if err != nil {
		return nil, err
	}
	action := strings.ToLower(strings.TrimSpace(req.Action))
	switch action {
	case "baud":
		if req.Baud < 1200 || req.Baud > 4000000 {
			return nil, errors.New("baud rate must be between 1200 and 4000000")
		}
		// `CTRL baud=<n>` works on both v0.1.0 and v0.2.0+ firmware!
		if _, err := t.udpRoundTrip(ctx, norm, fmt.Sprintf("CTRL baud=%d", req.Baud), 800*time.Millisecond); err != nil {
			return nil, fmt.Errorf("failed to update PoE Bridge baud rate: %w", err)
		}
		st, _ := t.QueryBridgeStatus(ctx, norm)
		return &BridgeActionResult{
			OK:      true,
			Action:  action,
			Target:  norm,
			Message: fmt.Sprintf("USB-A baud rate set to %d.", req.Baud),
			Bridge:  st,
		}, nil

	case "lines":
		var parts []string
		if req.DTR != nil {
			parts = append(parts, fmt.Sprintf("dtr=%d", boolBit(*req.DTR)))
		}
		if req.RTS != nil {
			parts = append(parts, fmt.Sprintf("rts=%d", boolBit(*req.RTS)))
		}
		if len(parts) == 0 {
			return nil, errors.New("specify dtr or rts")
		}
		if _, err := t.udpRoundTrip(ctx, norm, "CTRL "+strings.Join(parts, " "), 800*time.Millisecond); err != nil {
			return nil, fmt.Errorf("failed to update USB-A control lines: %w", err)
		}
		st, _ := t.QueryBridgeStatus(ctx, norm)
		return &BridgeActionResult{
			OK:      true,
			Action:  action,
			Target:  norm,
			Message: "USB-A serial control lines updated.",
			Bridge:  st,
		}, nil

	case "reset-usb":
		// Prefer firmware v0.2.3+ atomic `RESET_USB` command; fall back to the exact 5-step
		// USB-Serial-JTAG SPI-flash boot sequence `(0,0)->(1,1)->(0,1)->(0,0)->(1,0)` (never `(1,0)->(0,1)`
		// directly, which latches ESP32-C5 into ROM download mode!).
		if rawAck, err := t.udpRoundTrip(ctx, norm, "RESET_USB", 1500*time.Millisecond); err == nil && len(rawAck) > 0 {
			time.Sleep(650 * time.Millisecond)
			st, _ := t.QueryBridgeStatus(ctx, norm)
			return &BridgeActionResult{
				OK:      true,
				Action:  action,
				Target:  norm,
				Message: "USB-A device restarted.",
				Bridge:  st,
			}, nil
		}
		steps := []struct {
			cmd  string
			wait time.Duration
		}{
			{"CTRL dtr=0 rts=0", 55 * time.Millisecond},
			{"CTRL dtr=1 rts=1", 65 * time.Millisecond},
			{"CTRL dtr=0 rts=1", 120 * time.Millisecond},
			{"CTRL dtr=0 rts=0", 150 * time.Millisecond},
			{"CTRL dtr=1 rts=0", 650 * time.Millisecond},
		}
		for _, s := range steps {
			if _, err := t.udpRoundTrip(ctx, norm, s.cmd, 600*time.Millisecond); err != nil {
				return nil, fmt.Errorf("failed to restart USB-A device: %w", err)
			}
			time.Sleep(s.wait)
		}
		st, _ := t.QueryBridgeStatus(ctx, norm)
		return &BridgeActionResult{
			OK:      true,
			Action:  action,
			Target:  norm,
			Message: "USB-A device restarted.",
			Bridge:  st,
		}, nil

	case "reset-counters":
		rawAck, err := t.udpRoundTrip(ctx, norm, "RESET_COUNTERS", 800*time.Millisecond)
		if err != nil {
			return nil, fmt.Errorf("failed to reset traffic counters (ensure PoE Bridge firmware is v0.2.0+): %w", err)
		}
		var ack struct {
			OK bool `json:"ok"`
		}
		_ = json.Unmarshal(rawAck, &ack)
		st, _ := t.QueryBridgeStatus(ctx, norm)
		return &BridgeActionResult{
			OK:      ack.OK,
			Action:  action,
			Target:  norm,
			Message: "USB-A serial traffic counters cleared.",
			Bridge:  st,
		}, nil

	case "netcfg":
		useDHCP := true
		if req.DHCP != nil {
			useDHCP = *req.DHCP
		}
		if useDHCP {
			rawAck, err := t.udpRoundTrip(ctx, norm, "NETCFG DHCP", 900*time.Millisecond)
			if err != nil {
				return nil, fmt.Errorf("failed to enable DHCP on PoE Bridge (ensure firmware is v0.2.0+): %w", err)
			}
			var ack struct {
				OK bool `json:"ok"`
			}
			if err := json.Unmarshal(rawAck, &ack); err == nil && !ack.OK {
				return nil, errors.New("PoE Bridge rejected DHCP configuration")
			}
			time.Sleep(250 * time.Millisecond)
			st, _ := t.QueryBridgeStatus(ctx, norm)
			return &BridgeActionResult{
				OK:      true,
				Action:  action,
				Target:  norm,
				Message: "Network mode set to automatic DHCP + Link-Local.",
				Bridge:  st,
			}, nil
		}

		ip := strings.TrimSpace(req.IP)
		mask := strings.TrimSpace(req.Netmask)
		gw := strings.TrimSpace(req.Gateway)
		if mask == "" {
			mask = "255.255.255.0"
		}
		if gw == "" {
			gw = "0.0.0.0"
		}
		if net.ParseIP(ip) == nil || net.ParseIP(ip).To4() == nil {
			return nil, errors.New("enter a valid IPv4 address (for example 192.168.1.110)")
		}
		if net.ParseIP(mask) == nil || net.ParseIP(mask).To4() == nil {
			return nil, errors.New("enter a valid IPv4 subnet mask (for example 255.255.255.0)")
		}
		if net.ParseIP(gw) == nil || net.ParseIP(gw).To4() == nil {
			return nil, errors.New("enter a valid IPv4 gateway (or 0.0.0.0)")
		}

		cmd := fmt.Sprintf("NETCFG STATIC %s %s %s", ip, mask, gw)
		rawAck, err := t.udpRoundTrip(ctx, norm, cmd, 900*time.Millisecond)
		if err != nil {
			return nil, fmt.Errorf("failed to apply static IP on PoE Bridge (ensure firmware is v0.2.0+): %w", err)
		}
		var ack struct {
			OK bool `json:"ok"`
		}
		if err := json.Unmarshal(rawAck, &ack); err == nil && !ack.OK {
			return nil, errors.New("PoE Bridge rejected static IPv4 settings")
		}
		_, portStr, _ := net.SplitHostPort(norm)
		nextTarget := net.JoinHostPort(ip, portStr)
		time.Sleep(220 * time.Millisecond)
		st, _ := t.QueryBridgeStatus(ctx, nextTarget)
		return &BridgeActionResult{
			OK:      true,
			Action:  action,
			Target:  nextTarget,
			Message: fmt.Sprintf("Static IPv4 %s (%s) saved and applied.", ip, mask),
			Bridge:  st,
		}, nil

	case "reboot":
		_, err := t.udpRoundTrip(ctx, norm, "REBOOT", 800*time.Millisecond)
		if err != nil {
			return nil, fmt.Errorf("failed to send reboot command (ensure PoE Bridge firmware is v0.2.0+): %w", err)
		}
		return &BridgeActionResult{
			OK:      true,
			Action:  action,
			Target:  norm,
			Message: "Rebooting PoE Bridge… Ethernet link will return in ~3 seconds.",
		}, nil

	default:
		return nil, fmt.Errorf("unsupported PoE Bridge action %q", req.Action)
	}
}
