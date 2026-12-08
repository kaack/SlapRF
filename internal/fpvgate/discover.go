package fpvgate

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"sort"
	"sync"
	"time"
)

// DiscoveredDevice describes a reachable FPVGate S3 timer found on USB-RNDIS, Gate AP, mDNS, or LAN.
type DiscoveredDevice struct {
	Host            string `json:"host"`
	Port            int    `json:"port"`
	FirmwareVersion string `json:"firmwareVersion,omitempty"`
	Board           string `json:"board,omitempty"`
	Radio           int    `json:"radio,omitempty"`
	NodeCount       int    `json:"nodeCount,omitempty"`
	RawMax          int    `json:"rawMax,omitempty"`
}

// ProbeInfo queries `GET http://host:port/api/rh/info` and returns a DiscoveredDevice if it responds as an FPVGate S3.
func ProbeInfo(ctx context.Context, client *http.Client, host string, port int) (DiscoveredDevice, bool) {
	if port <= 0 {
		port = DefaultPort
	}
	baseURL := NormalizeBaseURL(fmt.Sprintf("%s:%d", host, port), port)
	if baseURL == "" {
		return DiscoveredDevice{}, false
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, baseURL+"/api/rh/info", nil)
	if err != nil {
		return DiscoveredDevice{}, false
	}
	resp, err := client.Do(req)
	if err != nil {
		return DiscoveredDevice{}, false
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return DiscoveredDevice{}, false
	}
	var info InfoResponse
	if err := json.NewDecoder(io.LimitReader(resp.Body, 8192)).Decode(&info); err != nil {
		return DiscoveredDevice{}, false
	}
	if info.Version == "" && info.Board == "" && len(info.Nodes) == 0 {
		return DiscoveredDevice{}, false
	}
	nc := len(info.Nodes)
	if nc <= 0 {
		if info.Radio == FPVGateRadioC5 {
			nc = 8
		} else {
			nc = 1
		}
	}
	return DiscoveredDevice{
		Host:            host,
		Port:            port,
		FirmwareVersion: info.Version,
		Board:           info.Board,
		Radio:           info.Radio,
		NodeCount:       nc,
		RawMax:          info.RawMax,
	}, true
}

// DiscoverLAN probes priority FPVGate network addresses (`192.168.4.1` Gate Wi-Fi AP,
// `fpvgate.local` mDNS) alongside active private `/24` LAN interfaces on `port` (default 80),
// skipping the dedicated `192.168.7.0/24` USB-RNDIS interface handled by `fpvgate_usbnet`.
func DiscoverLAN(ctx context.Context, port int) []DiscoveredDevice {
	if port <= 0 {
		port = DefaultPort
	}

	seenCandidate := make(map[string]struct{})
	var candidates []string
	addCandidate := func(h string) {
		if h == "" {
			return
		}
		if _, ok := seenCandidate[h]; ok {
			return
		}
		seenCandidate[h] = struct{}{}
		candidates = append(candidates, h)
	}

	// Priority well-known FPVGate S3 Wi-Fi AP, Ethernet DHCP-fallback, and mDNS endpoints first
	addCandidate(DefaultGateAPAddress)
	addCandidate(DefaultEthFallbackAddress)
	addCandidate(DefaultMDNSHostname)

	type subnetPrefix struct {
		prefix    string
		selfOctet int
	}
	var subnets []subnetPrefix

	ifaces, _ := net.Interfaces()
	for _, iface := range ifaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, _ := iface.Addrs()
		for _, a := range addrs {
			ipNet, ok := a.(*net.IPNet)
			if !ok || ipNet.IP == nil {
				continue
			}
			ip4 := ipNet.IP.To4()
			if ip4 == nil || !ip4.IsPrivate() {
				continue
			}
			// Skip S3 USB-C RNDIS private subnet (`192.168.7.0/24`), which has its own `FPVGate (USB Networking)` mode.
			if ip4[0] == 192 && ip4[1] == 168 && ip4[2] == 7 {
				continue
			}
			ones, bits := ipNet.Mask.Size()
			if bits != 32 || ones < 16 {
				continue
			}
			subnets = append(subnets, subnetPrefix{
				prefix:    fmt.Sprintf("%d.%d.%d.", ip4[0], ip4[1], ip4[2]),
				selfOctet: int(ip4[3]),
			})
		}
	}
	// Interleave host octets round-robin across all active interfaces so a slow Wi-Fi `/24`
	// never starves a secondary wired PoE Ethernet adapter before the discovery deadline expires.
	for hostOctet := 1; hostOctet <= 254; hostOctet++ {
		for _, sn := range subnets {
			if hostOctet == sn.selfOctet {
				continue
			}
			addCandidate(fmt.Sprintf("%s%d", sn.prefix, hostOctet))
		}
	}

	httpClient := &http.Client{
		Timeout: 650 * time.Millisecond,
		Transport: &http.Transport{
			DialContext: (&net.Dialer{
				Timeout: 350 * time.Millisecond,
			}).DialContext,
			DisableKeepAlives: true,
		},
	}

	const workers = 48
	ch := make(chan string, len(candidates))
	for _, c := range candidates {
		ch <- c
	}
	close(ch)

	var mu sync.Mutex
	var found []DiscoveredDevice
	seenIP := make(map[string]struct{})

	var wg sync.WaitGroup
	for w := 0; w < workers; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for host := range ch {
				if ctx.Err() != nil {
					return
				}
				dev, ok := ProbeInfo(ctx, httpClient, host, port)
				if !ok {
					continue
				}
				canonical := dev.Host
				if ips, err := net.LookupIP(dev.Host); err == nil {
					for _, ip := range ips {
						if ip4 := ip.To4(); ip4 != nil {
							canonical = ip4.String()
							break
						}
					}
				}
				mu.Lock()
				if _, dup := seenIP[canonical]; !dup {
					seenIP[canonical] = struct{}{}
					found = append(found, dev)
				}
				mu.Unlock()
			}
		}()
	}
	wg.Wait()

	sort.Slice(found, func(i, j int) bool {
		if found[i].Host != found[j].Host {
			return found[i].Host < found[j].Host
		}
		return found[i].Port < found[j].Port
	})
	return found
}
