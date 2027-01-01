package portable

import (
	"bytes"
	"context"
	"encoding/binary"
	"log"
	"net"
	"testing"
	"time"
)

func buildTestMDNSQuery(id uint16, name string, qType, qClass uint16) []byte {
	qName := encodeDNSName(name)
	pkt := make([]byte, 12+len(qName)+4)
	binary.BigEndian.PutUint16(pkt[0:2], id)
	binary.BigEndian.PutUint16(pkt[2:4], 0x0000) // Standard query
	binary.BigEndian.PutUint16(pkt[4:6], 1)      // QDCOUNT = 1
	copy(pkt[12:], qName)
	off := 12 + len(qName)
	binary.BigEndian.PutUint16(pkt[off:off+2], qType)
	binary.BigEndian.PutUint16(pkt[off+2:off+4], qClass)
	return pkt
}

func TestMatchMDNSQuery(t *testing.T) {
	// 1. Service PTR query (multicast)
	q := buildTestMDNSQuery(0, "_slaprf._tcp.local", dnsTypePTR, dnsClassIN)
	m := matchMDNSQuery(q)
	if !m.matched || m.metaOnly || m.unicast {
		t.Fatalf("expected service match (multicast), got %+v", m)
	}

	// 2. Service PTR query with QU bit set + non-zero ID
	qQU := buildTestMDNSQuery(0x1234, "_SLAPRF._TCP.local.", dnsTypePTR, dnsClassIN|0x8000)
	m = matchMDNSQuery(qQU)
	if !m.matched || m.metaOnly || !m.unicast || m.id != 0x1234 {
		t.Fatalf("expected service match (unicast, id=0x1234), got %+v", m)
	}

	// 3. Instance SRV query
	qSRV := buildTestMDNSQuery(0, "SlapRF._slaprf._tcp.local", dnsTypeSRV, dnsClassIN)
	m = matchMDNSQuery(qSRV)
	if !m.matched || m.metaOnly {
		t.Fatalf("expected SRV match, got %+v", m)
	}

	// 4. Host A query
	qA := buildTestMDNSQuery(0, "slaprf.local", dnsTypeA, dnsClassIN)
	m = matchMDNSQuery(qA)
	if !m.matched || m.metaOnly {
		t.Fatalf("expected A match, got %+v", m)
	}

	// 5. DNS-SD meta query
	qMeta := buildTestMDNSQuery(0, "_services._dns-sd._udp.local", dnsTypePTR, dnsClassIN)
	m = matchMDNSQuery(qMeta)
	if !m.matched || !m.metaOnly {
		t.Fatalf("expected meta-only match, got %+v", m)
	}

	// 6. Unrelated query ignored
	qOther := buildTestMDNSQuery(0, "_http._tcp.local", dnsTypePTR, dnsClassIN)
	if matchMDNSQuery(qOther).matched {
		t.Fatalf("expected unrelated query to be ignored")
	}

	// 7. Response packets must be ignored (no loop!)
	resp := buildMDNSResponse(0, 8090, []net.IP{net.IPv4(192, 168, 10, 5)}, false)
	if matchMDNSQuery(resp).matched {
		t.Fatalf("expected mDNS response packet to be ignored by query matcher")
	}
}

func TestBuildMDNSResponse(t *testing.T) {
	ip := net.IPv4(192, 168, 10, 5)
	pkt := buildMDNSResponse(0, 8090, []net.IP{ip}, false)
	if len(pkt) < 12 {
		t.Fatalf("response too short: %d", len(pkt))
	}
	flags := binary.BigEndian.Uint16(pkt[2:4])
	if flags != 0x8400 {
		t.Fatalf("expected flags 0x8400, got 0x%04x", flags)
	}
	anCount := binary.BigEndian.Uint16(pkt[6:8])
	if anCount != 4 {
		t.Fatalf("expected 4 answer records (PTR, SRV, TXT, A), got %d", anCount)
	}

	// Walk all 4 answer records and verify types, port, and IPv4 address.
	off := 12
	var seenPTR, seenSRV, seenTXT, seenA bool
	for i := 0; i < int(anCount); i++ {
		name, nextOff, ok := decodeDNSName(pkt, off)
		if !ok || nextOff+10 > len(pkt) {
			t.Fatalf("failed to decode RR %d at offset %d", i, off)
		}
		rrType := binary.BigEndian.Uint16(pkt[nextOff : nextOff+2])
		rdLen := int(binary.BigEndian.Uint16(pkt[nextOff+8 : nextOff+10]))
		rdata := pkt[nextOff+10 : nextOff+10+rdLen]
		off = nextOff + 10 + rdLen

		switch rrType {
		case dnsTypePTR:
			if name != mdnsServiceType {
				t.Fatalf("unexpected PTR name %q", name)
			}
			ptrTarget, _, ok := decodeDNSName(rdata, 0)
			if !ok || ptrTarget != mdnsInstanceName {
				t.Fatalf("unexpected PTR target %q", ptrTarget)
			}
			seenPTR = true
		case dnsTypeSRV:
			if name != mdnsInstanceName {
				t.Fatalf("unexpected SRV name %q", name)
			}
			srvPort := binary.BigEndian.Uint16(rdata[4:6])
			if srvPort != 8090 {
				t.Fatalf("expected SRV port 8090, got %d", srvPort)
			}
			srvTarget, _, ok := decodeDNSName(rdata, 6)
			if !ok || srvTarget != mdnsHostName {
				t.Fatalf("unexpected SRV target %q", srvTarget)
			}
			seenSRV = true
		case dnsTypeTXT:
			if name != mdnsInstanceName {
				t.Fatalf("unexpected TXT name %q", name)
			}
			seenTXT = true
		case dnsTypeA:
			if name != mdnsHostName {
				t.Fatalf("unexpected A name %q", name)
			}
			if !bytes.Equal(rdata, ip.To4()) {
				t.Fatalf("expected A IP %v, got %v", ip.To4(), rdata)
			}
			seenA = true
		}
	}
	if !seenPTR || !seenSRV || !seenTXT || !seenA {
		t.Fatalf("missing expected RR types: PTR=%v SRV=%v TXT=%v A=%v", seenPTR, seenSRV, seenTXT, seenA)
	}
}

func TestPureGoMDNSResponderLive(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	var logBuf bytes.Buffer
	logger := log.New(&logBuf, "", 0)
	stop := startPureGoMDNSResponder(ctx, 8090, func() bool { return true }, logger, func(string, time.Duration, string, ...any) {})
	if stop == nil {
		t.Skip("multicast UDP 224.0.0.251:5353 unavailable in this test environment")
	}
	defer stop()

	// Send a real unicast-requested PTR query to 224.0.0.251:5353 from an ephemeral port.
	conn, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4zero, Port: 0})
	if err != nil {
		t.Fatalf("ListenUDP failed: %v", err)
	}
	defer conn.Close()

	query := buildTestMDNSQuery(0x4242, "_slaprf._tcp.local", dnsTypePTR, dnsClassIN|0x8000)
	mcast := &net.UDPAddr{IP: net.ParseIP(mdnsMulticastIP), Port: mdnsMulticastPort}
	if _, err := conn.WriteToUDP(query, mcast); err != nil {
		t.Skipf("multicast send blocked in test environment: %v", err)
	}

	_ = conn.SetReadDeadline(time.Now().Add(1500 * time.Millisecond))
	buf := make([]byte, 1500)
	n, _, err := conn.ReadFromUDP(buf)
	if err != nil {
		t.Fatalf("expected unicast mDNS response, got err: %v (logs: %s)", err, logBuf.String())
	}
	if n < 12 || binary.BigEndian.Uint16(buf[0:2]) != 0x4242 {
		t.Fatalf("expected response with query ID 0x4242, got len=%d id=0x%04x", n, binary.BigEndian.Uint16(buf[0:2]))
	}
	if binary.BigEndian.Uint16(buf[2:4]) != 0x8400 {
		t.Fatalf("expected mDNS response flags 0x8400, got 0x%04x", binary.BigEndian.Uint16(buf[2:4]))
	}
}

func TestListLANBroadcastAddrs(t *testing.T) {
	bcasts := listLANBroadcastAddrs(DefaultRadioDiscoveryUDPPort)
	for _, addr := range bcasts {
		if addr.Port != DefaultRadioDiscoveryUDPPort {
			t.Fatalf("expected port %d, got %d", DefaultRadioDiscoveryUDPPort, addr.Port)
		}
		if addr.IP == nil || addr.IP.To4() == nil || addr.IP.IsLoopback() {
			t.Fatalf("expected non-loopback IPv4 broadcast address, got %v", addr.IP)
		}
	}
}

