package network_test

import (
	"bufio"
	"context"
	"encoding/binary"
	"fmt"
	"net"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"slaprf/internal/domain"
	"slaprf/internal/ingest"
	"slaprf/internal/slaprf"
	slaprfnet "slaprf/internal/slaprf/network"
	"slaprf/internal/tracker"
)

func wrapRecord0x1E(frame []byte) []byte {
	out := make([]byte, 2+len(frame))
	out[0] = 0x1E
	out[1] = byte(len(frame))
	copy(out[2:], frame)
	return out
}

func buildHelloFrame(tdmaSlot uint8, role uint8, fp uint32, label string) []byte {
	pkt := make([]byte, 36)
	pkt[0] = 0xC5
	pkt[1] = 0x5A
	pkt[2] = tdmaSlot
	pkt[3] = role
	binary.LittleEndian.PutUint32(pkt[4:8], fp)
	pkt[9] = 100
	copy(pkt[10:34], label)
	var crc byte
	for i := 0; i < 35; i++ {
		crc ^= pkt[i]
	}
	pkt[35] = crc
	return pkt
}

func buildWindowFrame(tdmaSlot uint8, seq uint8, rssiDbm float32) []byte {
	// 7 header + 9*1 sample + 1 crc = 17 bytes
	pkt := make([]byte, 17)
	pkt[0] = 0xC5
	pkt[1] = ingest.FrameMagicWindow
	pkt[2] = tdmaSlot
	pkt[3] = 1 // sample_count = 1
	binary.LittleEndian.PutUint16(pkt[4:6], 5020)
	floor := int8(-91)
	pkt[6] = byte(floor)
	pkt[7] = seq
	code := byte(int((rssiDbm+128.0)*2.0 + 0.5))
	for ch := 0; ch < 8; ch++ {
		pkt[8+ch] = code
	}
	var crc byte
	for i := 0; i < 16; i++ {
		crc ^= pkt[i]
	}
	pkt[16] = crc
	return pkt
}

func TestPoENetworkDiscoveryConnectAnd100HzTelemetry(t *testing.T) {
	// 1. Start mock ESP32-P4 PoE Bridge UDP discovery + TCP stream listeners on 127.0.0.1
	udpConn, err := net.ListenPacket("udp4", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("ListenPacket: %v", err)
	}
	defer udpConn.Close()
	udpPort := udpConn.LocalAddr().(*net.UDPAddr).Port

	tcpLn, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("Listen tcp4: %v", err)
	}
	defer tcpLn.Close()
	tcpPort := tcpLn.Addr().(*net.TCPAddr).Port

	go func() {
		buf := make([]byte, 256)
		for {
			n, addr, rErr := udpConn.ReadFrom(buf)
			if rErr != nil {
				return
			}
			txt := string(buf[:n])
			if strings.HasPrefix(txt, "DISCOVER?") || strings.HasPrefix(txt, "SLAPRF_DISCOVER?") {
				reply := fmt.Sprintf(
					`{"t":"bridge","proto":"usb-serial-eth","ver":1,"bridgeFw":"0.1.0","usbConnected":true,"usbVid":"303A","usbPid":"1001","baud":115200,"port":%d,"ip":"127.0.0.1","mac":"AA:BB:CC:11:22:33","linkSpeedMbps":100,"fullDuplex":true}`,
					tcpPort,
				)
				_, _ = udpConn.WriteTo([]byte(reply), addr)
			}
		}
	}()

	go func() {
		conn, aErr := tcpLn.Accept()
		if aErr != nil {
			return
		}
		defer conn.Close()

		// Pure transparent USB-Serial <-> TCP stream: only raw XIAO ESP32-C5 bytes travel on TCP!
		statusLine := "@{\"t\":\"status\",\"fw\":\"0.4.0\",\"role\":1,\"fp\":\"A1B2C3D4\",\"label\":\"H1\",\"sweepHz\":100,\"slot\":1,\"rf\":{\"ok\":true,\"enabled\":true,\"floorDb\":-91},\"spokes\":[{\"slot\":2,\"fp\":\"B2C3D4E5\",\"label\":\"T1\",\"fw\":\"0.4.0\",\"online\":true,\"msAgo\":10,\"frames\":5}]}\n"

		_, _ = conn.Write(wrapRecord0x1E(buildHelloFrame(1, 1, 0xA1B2C3D4, "H1")))
		_, _ = conn.Write(wrapRecord0x1E(buildHelloFrame(2, 2, 0xB2C3D4E5, "T1")))
		for seq := uint8(1); seq <= 8; seq++ {
			_, _ = conn.Write(wrapRecord0x1E(buildWindowFrame(1, seq, -54.0)))
			_, _ = conn.Write(wrapRecord0x1E(buildWindowFrame(2, seq, -61.0)))
		}

		sc := bufio.NewScanner(conn)
		for sc.Scan() {
			line := strings.TrimSpace(sc.Text())
			if strings.EqualFold(line, "STATUS?") {
				_, _ = conn.Write([]byte(statusLine))
			}
		}
	}()

	tr := slaprfnet.NewTransport(slaprfnet.Config{
		DiscoveryPort:   udpPort,
		DiscoveryWindow: 120 * time.Millisecond,
		ProbeTargets:    []string{fmt.Sprintf("127.0.0.1:%d", udpPort)},
	})

	// 2. Verify ValidateTarget normalizes bare hosts and explicit ports while rejecting serial/BLE handles
	if got, vErr := tr.ValidateTarget("192.168.1.110"); vErr != nil || got != "192.168.1.110:5480" {
		t.Fatalf("ValidateTarget bare IP = %q, %v", got, vErr)
	}
	if _, vErr := tr.ValidateTarget("ble:A1B2C3D4"); vErr == nil {
		t.Fatalf("expected ble: target rejection")
	}
	if _, vErr := tr.ValidateTarget("/dev/ttyACM0"); vErr == nil {
		t.Fatalf("expected /dev/ttyACM0 serial rejection")
	}

	// 3. Verify UDP discovery parses PoE Bridge metadata and endpoint
	devs, _, err := tr.DiscoverDevices(context.Background())
	if err != nil {
		t.Fatalf("DiscoverDevices: %v", err)
	}
	if len(devs) != 1 || devs[0].USBVID != "303A" || devs[0].USBPID != "1001" || devs[0].Port != tcpPort || !devs[0].USBConnected || devs[0].LinkSpeedMbps != 100 {
		t.Fatalf("unexpected discovered devices: %+v", devs)
	}

	// 4. Connect through slaprf.Manager + HubFrameDecoder + RealEngine in HardwareModeSlapRFNet
	eng := tracker.NewRealEngine()
	eng.SetTimingHardwareMode(domain.HardwareModeSlapRFNet, false)
	hubRx := ingest.NewHubFrameDecoder(eng)
	mgr := slaprf.NewManager(slaprf.Config{
		Transport: tr,
		Timers:    slaprf.NewKnownTimerRegistry(nil),
		Engine:    eng,
		HubRx:     hubRx,
	})
	defer mgr.Close()

	snap, err := mgr.Connect(0, devs[0].Endpoint)
	if err != nil {
		t.Fatalf("mgr.Connect(%s): %v", devs[0].Endpoint, err)
	}
	if !snap.Connected || snap.LastStatus == nil {
		t.Fatalf("expected connected slot with status, got %+v", snap)
	}
	if snap.LastStatus["transport"] != "eth" {
		t.Fatalf("expected status.transport == 'eth', got %+v", snap.LastStatus["transport"])
	}

	// Wait briefly for Hub + Spoke binary telemetry frames to register in the timing engine
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		timers := eng.DetectedTimersSnapshot()
		if len(timers) >= 2 && timers[0].FramesRxCount > 0 && timers[1].FramesRxCount > 0 {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}

	timers := eng.DetectedTimersSnapshot()
	if len(timers) != 2 {
		t.Fatalf("expected Hub H1 + Spoke T1 registered in engine, got %+v", timers)
	}
	_, gates, _, _, _ := eng.StateSnapshot()
	if len(gates) == 0 || gates[0].AssignedTimerID != 1 || gates[0].Role != domain.GateRoleStartFinish {
		t.Fatalf("expected PoE Hub H1 auto-assigned to Start/Finish Gate 1 in slaprf_net mode, got %+v", gates)
	}
}

func TestPoEBridgeSilentROMDownloadAutoRecoveryOnConnect(t *testing.T) {
	tcpLn, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("net.Listen tcp: %v", err)
	}
	defer tcpLn.Close()
	port := tcpLn.Addr().(*net.TCPAddr).Port

	udpConn, err := net.ListenPacket("udp4", fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil {
		t.Skipf("UDP port %d busy, skipping matched TCP/UDP bridge test: %v", port, err)
	}
	defer udpConn.Close()

	var resetCalled chan struct{} = make(chan struct{})
	booted := false
	go func() {
		buf := make([]byte, 256)
		for {
			n, addr, rErr := udpConn.ReadFrom(buf)
			if rErr != nil {
				return
			}
			cmd := strings.TrimSpace(string(buf[:n]))
			if strings.EqualFold(cmd, "RESET_USB") {
				if !booted {
					booted = true
					close(resetCalled)
				}
				_, _ = udpConn.WriteTo([]byte(`{"ok":true,"cmd":"RESET_USB"}`), addr)
			}
		}
	}()

	go func() {
		for {
			conn, aErr := tcpLn.Accept()
			if aErr != nil {
				return
			}
			go func(c net.Conn) {
				defer c.Close()
				sc := bufio.NewScanner(c)
				for sc.Scan() {
					select {
					case <-resetCalled:
						if strings.EqualFold(strings.TrimSpace(sc.Text()), "STATUS?") {
							_, _ = c.Write([]byte("@{\"t\":\"status\",\"fw\":\"v0.1.8\",\"role\":1,\"fp\":\"19BB60FF\",\"label\":\"H1\",\"sweepHz\":100,\"slot\":1,\"board\":\"waveshare_c5_pico\",\"rf\":{\"ok\":true,\"enabled\":true,\"floorDb\":-88.3}}\n"))
							_, _ = c.Write(wrapRecord0x1E(buildHelloFrame(1, 1, 0x19BB60FF, "H1")))
							_, _ = c.Write(wrapRecord0x1E(buildWindowFrame(1, 1, -55.0)))
						}
					default:
						// Silent ROM download state: ignore STATUS? / SLAPRF? without emitting "waiting for download".
					}
				}
			}(conn)
		}
	}()

	tr := slaprfnet.NewTransport(slaprfnet.Config{DiscoveryPort: port})
	eng := tracker.NewRealEngine()
	eng.SetTimingHardwareMode(domain.HardwareModeSlapRFNet, false)
	hubRx := ingest.NewHubFrameDecoder(eng)
	mgr := slaprf.NewManager(slaprf.Config{
		Transport: tr,
		Timers:    slaprf.NewKnownTimerRegistry(nil),
		Engine:    eng,
		HubRx:     hubRx,
	})
	defer mgr.Close()

	snap, err := mgr.Connect(0, fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil {
		t.Fatalf("mgr.Connect: %v", err)
	}
	select {
	case <-resetCalled:
	default:
		t.Fatalf("expected silent PoE Bridge board to trigger UDP RESET_USB recovery")
	}
	if !snap.Connected || snap.LastStatus == nil || snap.LastStatus["fp"] != "19BB60FF" {
		t.Fatalf("expected recovered Waveshare C5-Pico status after RESET_USB, got %+v", snap)
	}
}

func buildSRW1Packet(dgramSeq uint32, hubUs uint32, sfSeq uint16, replay uint8, records ...[]byte) []byte {
	total := 16
	for _, r := range records {
		total += len(r)
	}
	pkt := make([]byte, 16, total)
	copy(pkt[0:4], "SRW1")
	binary.LittleEndian.PutUint32(pkt[4:8], dgramSeq)
	binary.LittleEndian.PutUint32(pkt[8:12], hubUs)
	binary.LittleEndian.PutUint16(pkt[12:14], sfSeq)
	pkt[14] = 0
	pkt[15] = replay
	for _, r := range records {
		pkt = append(pkt, r...)
	}
	return pkt
}

func buildSRWCPacket(cmdSeq uint32, fragIdx uint16, fragCnt uint16, hubUs uint32, payload []byte) []byte {
	pkt := make([]byte, 16+len(payload))
	copy(pkt[0:4], "SRWC")
	binary.LittleEndian.PutUint32(pkt[4:8], cmdSeq)
	binary.LittleEndian.PutUint16(pkt[8:10], fragIdx)
	binary.LittleEndian.PutUint16(pkt[10:12], fragCnt)
	binary.LittleEndian.PutUint32(pkt[12:16], hubUs)
	copy(pkt[16:], payload)
	return pkt
}

func buildMultiWindowFrame(tdmaSlot uint8, firstSeq uint8, count int, rssiDbm float32) []byte {
	pkt := make([]byte, 7+count*9+1)
	pkt[0] = 0xC5
	pkt[1] = ingest.FrameMagicWindow
	pkt[2] = tdmaSlot
	pkt[3] = uint8(count)
	binary.LittleEndian.PutUint16(pkt[4:6], 5010)
	floor := int8(-90)
	pkt[6] = byte(floor)
	code := byte(int((rssiDbm+128.0)*2.0 + 0.5))
	for s := 0; s < count; s++ {
		off := 7 + s*9
		pkt[off] = firstSeq + uint8(s)
		for ch := 0; ch < 8; ch++ {
			pkt[off+1+ch] = code
		}
	}
	var crc byte
	for i := 0; i < len(pkt)-1; i++ {
		crc ^= pkt[i]
	}
	pkt[len(pkt)-1] = crc
	return pkt
}

func TestWiFiHubUDPDiscoveryBurstyLossAndFragmentedCommands(t *testing.T) {
	udpConn, err := net.ListenPacket("udp4", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("ListenPacket: %v", err)
	}
	defer udpConn.Close()
	udpPort := udpConn.LocalAddr().(*net.UDPAddr).Port

	var cmdMu sync.Mutex
	cmdExecCount := make(map[uint32]int)
	dropFirstCmdReply := true

	go func() {
		buf := make([]byte, 1024)
		var lastSeq uint32
		var cachedFrags [][]byte
		for {
			n, addr, rErr := udpConn.ReadFrom(buf)
			if rErr != nil {
				return
			}
			txt := string(buf[:n])
			switch {
			case strings.HasPrefix(txt, "DISCOVER?"):
				reply := fmt.Sprintf(
					`{"proto":"slaprf_wifi_udp","ver":1,"transport":"wifi","board":"xiao_c5","fp":"B0153F45","label":"H1","fw":"v0.4.0","ip":"127.0.0.1","port":%d,"ssid":"SlapRF-H1-3F45","channel":1,"stations":1,"subs":0}`,
					udpPort,
				)
				_, _ = udpConn.WriteTo([]byte(reply), addr)

			case strings.HasPrefix(txt, "SUB"):
				_, _ = udpConn.WriteTo([]byte("@{\"t\":\"sub\",\"ok\":true}\n"), addr)
				// Stream 8 superframes (16 samples at 2 new samples/superframe, 6-sample window + 3-superframe replay)
				// while dropping 3 consecutive UDP datagrams (sf 3, 4, 5) to prove 0 sample loss!
				hello := wrapRecord0x1E(buildHelloFrame(1, 1, 0xB0153F45, "H1"))
				sfRecs := make([][]byte, 9)
				for sf := 1; sf <= 8; sf++ {
					endSample := sf * 2
					cnt := 6
					if endSample < cnt {
						cnt = endSample
					}
					firstSeq := uint8(endSample - cnt + 1)
					sfRecs[sf] = wrapRecord0x1E(buildMultiWindowFrame(1, firstSeq, cnt, -52.5))
				}
				for sf := 1; sf <= 8; sf++ {
					if sf >= 3 && sf <= 5 {
						continue // 3 consecutive lost UDP datagrams (60 ms Wi-Fi interference burst)
					}
					var recs [][]byte
					replay := uint8(0)
					for age := 2; age >= 0; age-- {
						idx := sf - age
						if idx >= 1 {
							recs = append(recs, sfRecs[idx])
							replay++
						}
					}
					if sf == 1 {
						recs = append(recs, hello)
					}
					pkt := buildSRW1Packet(uint32(sf), uint32(100_000+sf*20_000), uint16(sf), replay, recs...)
					_, _ = udpConn.WriteTo(pkt, addr)
					if sf == 6 {
						// Split a >1.1 KB unsolicited 1 Hz async STATUS? (cmdSeq == 0) across superframes 6 and 7
						// so sf == 7's SRW1 binary 0x1E datagram interleaves right between the two halves!
						asyncStatus := `@{"t":"status","fw":"v0.1.8","role":1,"fp":"B0153F45","label":"H1","uptimeMs":77777,"sweepHz":100,"slot":1,"pad":"` + strings.Repeat("x", 1200) + `"}` + "\n"
						_, _ = udpConn.WriteTo(buildSRWCPacket(0, 0, 1, 220_000, []byte(asyncStatus[:1000])), addr)
						sf7Tail := []byte(asyncStatus[1000:])
						sf8Pkt := buildSRW1Packet(9, 280_000, 9, 1, sfRecs[8])
						_, _ = udpConn.WriteTo(sf8Pkt, addr)
						_, _ = udpConn.WriteTo(buildSRWCPacket(0, 0, 1, 240_000, sf7Tail), addr)
					}
				}

			case strings.HasPrefix(txt, "CMD "):
				nl := strings.IndexByte(txt, '\n')
				if nl < 0 {
					continue
				}
				var seq uint32
				_, _ = fmt.Sscanf(txt[4:nl], "%d", &seq)
				body := txt[nl+1:]
				if seq != lastSeq {
					cmdMu.Lock()
					cmdExecCount[seq]++
					cmdMu.Unlock()
					lastSeq = seq
					cachedFrags = nil
					switch {
					case strings.Contains(body, "BOOTLOG?"):
						bootJson := `@{"t":"bootlog","which":"current","text":"` + strings.Repeat("boot-line-", 180) + `"}` + "\n"
						mid := len(bootJson) / 2
						// Send fragments out of order (1 then 0) to exercise SRWC reassembly
						cachedFrags = [][]byte{
							buildSRWCPacket(seq, 1, 2, 300_000, []byte(bootJson[mid:])),
							buildSRWCPacket(seq, 0, 2, 300_000, []byte(bootJson[:mid])),
						}
					case strings.Contains(body, "STATUS?"):
						st := "@{\"t\":\"status\",\"fw\":\"v0.4.0\",\"role\":1,\"fp\":\"B0153F45\",\"label\":\"H1\",\"sweepHz\":100,\"slot\":1,\"transport\":\"wifi\",\"wifi\":{\"ssid\":\"SlapRF-H1-3F45\",\"ip\":\"192.168.4.1\",\"ch\":1,\"staRssi\":-41},\"rf\":{\"ok\":true,\"enabled\":true,\"floorDb\":-90.5}}\n"
						cachedFrags = [][]byte{buildSRWCPacket(seq, 0, 1, 260_000, []byte(st))}
					default:
						ok := "@{\"t\":\"ok\",\"cmd\":\"netchannels\"}\n"
						cachedFrags = [][]byte{buildSRWCPacket(seq, 0, 1, 280_000, []byte(ok))}
					}
				}
				if dropFirstCmdReply {
					dropFirstCmdReply = false
					continue // Drop first reply packet to exercise CMD retry + exact-once cache
				}
				for _, f := range cachedFrags {
					_, _ = udpConn.WriteTo(f, addr)
				}
			}
		}
	}()

	tr := slaprfnet.NewTransport(slaprfnet.Config{
		DiscoveryPort:   udpPort,
		DiscoveryWindow: 120 * time.Millisecond,
		ProbeTargets:    []string{fmt.Sprintf("127.0.0.1:%d", udpPort)},
	})

	devs, _, err := tr.DiscoverDevices(context.Background())
	if err != nil {
		t.Fatalf("DiscoverDevices: %v", err)
	}
	if len(devs) != 1 || devs[0].Transport != "wifi" || devs[0].SSID != "SlapRF-H1-3F45" || devs[0].FP != "B0153F45" {
		t.Fatalf("unexpected Wi-Fi Hub discovery result: %+v", devs)
	}

	eng := tracker.NewRealEngine()
	eng.SetTimingHardwareMode(domain.HardwareModeSlapRFWiFi, false)
	hubRx := ingest.NewHubFrameDecoder(eng)
	mgr := slaprf.NewManager(slaprf.Config{
		Transport: tr,
		Timers:    slaprf.NewKnownTimerRegistry(nil),
		Engine:    eng,
		HubRx:     hubRx,
	})
	defer mgr.Close()

	snap, err := mgr.Connect(0, devs[0].Endpoint)
	if err != nil {
		t.Fatalf("mgr.Connect(%s): %v", devs[0].Endpoint, err)
	}
	if !snap.Connected || snap.LastStatus == nil || snap.LastStatus["transport"] != "wifi" {
		t.Fatalf("expected Wi-Fi Hub transport == 'wifi', got %+v", snap)
	}

	// Verify multi-fragment BOOTLOG? reassembly
	res, err := mgr.RequestReply(0, "BOOTLOG?", "bootlog", 1200*time.Millisecond)
	if err != nil {
		t.Fatalf("RequestReply BOOTLOG?: %v", err)
	}
	bootMap, _ := res.(map[string]any)
	if txt, _ := bootMap["text"].(string); len(txt) < 1500 {
		t.Fatalf("expected reassembled BOOTLOG? text, got len=%d", len(txt))
	}

	// Verify exact-once command execution despite dropped reply + retry
	cmdMu.Lock()
	for seq, cnt := range cmdExecCount {
		if cnt != 1 {
			cmdMu.Unlock()
			t.Fatalf("expected CMD seq %d to execute exactly once, ran %d times", seq, cnt)
		}
	}
	cmdMu.Unlock()

	// Verify all 16 RSSI samples arrived with ZERO sample loss despite 3 consecutive dropped datagrams!
	deadline := time.Now().Add(1500 * time.Millisecond)
	for time.Now().Before(deadline) {
		timers := eng.DetectedTimersSnapshot()
		if len(timers) == 1 && timers[0].FramesRxCount >= 16 {
			break
		}
		time.Sleep(15 * time.Millisecond)
	}
	timers := eng.DetectedTimersSnapshot()
	if len(timers) != 1 || timers[0].FramesRxCount != 16 {
		t.Fatalf("expected 16 gapless samples after 3-datagram burst loss, got %+v", timers)
	}

	// Verify link loss stats attached to status.wifi
	stRes, err := mgr.RequestReply(0, "STATUS?", "status", 800*time.Millisecond)
	if err != nil {
		t.Fatalf("STATUS?: %v", err)
	}
	stMap := stRes.(map[string]any)
	wifiMap, _ := stMap["wifi"].(map[string]any)
	if wifiMap == nil || wifiMap["maxBurst"] != uint32(3) {
		t.Fatalf("expected status.wifi.maxBurst == 3, got %+v", wifiMap)
	}
}

func TestEthernetUnpowerSilenceWatchdogMarksTimersOffline(t *testing.T) {
	tcpLn, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("Listen tcp4: %v", err)
	}
	defer tcpLn.Close()
	tcpPort := tcpLn.Addr().(*net.TCPAddr).Port

	var unpowered atomic.Bool
	var heldConnsMu sync.Mutex
	var heldConns []net.Conn
	defer func() {
		heldConnsMu.Lock()
		for _, c := range heldConns {
			_ = c.Close()
		}
		heldConnsMu.Unlock()
	}()

	go func() {
		conn, aErr := tcpLn.Accept()
		if aErr != nil {
			return
		}
		// Hold the socket open without closing it when `unpowered` becomes true, reproducing
		// pulling the Ethernet / PoE cable (zero TCP FIN or RST reaches the host).
		heldConnsMu.Lock()
		heldConns = append(heldConns, conn)
		heldConnsMu.Unlock()

		statusLine := "@{\"t\":\"status\",\"fw\":\"v0.1.8\",\"role\":1,\"fp\":\"BB253BAF\",\"label\":\"H1\",\"sweepHz\":100,\"slot\":1,\"rf\":{\"ok\":true,\"enabled\":false,\"floorDb\":-90}}\n"
		_, _ = conn.Write(wrapRecord0x1E(buildHelloFrame(1, 1, 0xBB253BAF, "H1")))
		_, _ = conn.Write(wrapRecord0x1E(buildWindowFrame(1, 1, -56.0)))

		sc := bufio.NewScanner(conn)
		for sc.Scan() {
			if unpowered.Load() {
				continue
			}
			if strings.EqualFold(strings.TrimSpace(sc.Text()), "STATUS?") {
				_, _ = conn.Write([]byte(statusLine))
			}
		}
	}()

	tr := slaprfnet.NewTransport(slaprfnet.Config{
		TCPSilenceTimeout: 360 * time.Millisecond,
		TCPProbeInterval:  120 * time.Millisecond,
		DialTimeout:       200 * time.Millisecond,
	})
	eng := tracker.NewRealEngine()
	eng.SetTimingHardwareMode(domain.HardwareModeSlapRFNet, false)
	hubRx := ingest.NewHubFrameDecoder(eng)
	mgr := slaprf.NewManager(slaprf.Config{
		Transport: tr,
		Timers:    slaprf.NewKnownTimerRegistry(nil),
		Engine:    eng,
		HubRx:     hubRx,
	})
	defer mgr.Close()

	ep := fmt.Sprintf("127.0.0.1:%d", tcpPort)
	snap, err := mgr.Connect(0, ep)
	if err != nil || !snap.Connected {
		t.Fatalf("mgr.Connect(%s): snap=%+v err=%v", ep, snap, err)
	}

	// 1. Even with 0x1E RF frames paused (`RF 0`), answering the 120 ms `STATUS?` probe keeps the
	// Ethernet Hub connected well past the 360 ms silence timeout.
	time.Sleep(520 * time.Millisecond)
	if !mgr.Snapshot().Slots[0].Connected {
		t.Fatalf("expected idle RF=0 Ethernet Hub answering STATUS? probes to remain connected")
	}

	// 2. Simulate unpowering the Ethernet timer (no FIN/RST, zero bytes sent). Close tcpLn so
	// subsequent auto-reconnect attempts also fail like an unplugged board.
	unpowered.Store(true)
	_ = tcpLn.Close()

	deadline := time.Now().Add(1500 * time.Millisecond)
	disconnected := false
	for time.Now().Before(deadline) {
		st := mgr.Snapshot().Slots[0]
		timers := eng.DetectedTimersSnapshot()
		if !st.Connected && len(timers) > 0 && !timers[0].Online {
			disconnected = true
			break
		}
		time.Sleep(25 * time.Millisecond)
	}
	if !disconnected {
		t.Fatalf("expected unpowered Ethernet Hub to disconnect and mark timers offline, got slot=%+v timers=%+v",
			mgr.Snapshot().Slots[0], eng.DetectedTimersSnapshot())
	}
}

func TestEthernetAutoIPToDHCPMigrationAndCoprocessorSyncWait(t *testing.T) {
	tcpLn, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("Listen tcp4: %v", err)
	}
	defer tcpLn.Close()
	port := tcpLn.Addr().(*net.TCPAddr).Port

	udpConn, err := net.ListenPacket("udp4", fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil {
		t.Skipf("UDP port %d busy, skipping matched TCP/UDP P4-NANO test: %v", port, err)
	}
	defer udpConn.Close()

	// Closed local TCP port simulating a stale/unroutable initial endpoint before DHCP completes.
	deadLn, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("Listen deadLn: %v", err)
	}
	deadPort := deadLn.Addr().(*net.TCPAddr).Port
	_ = deadLn.Close()

	var phase atomic.Int32 // 0 = initial AutoIP advertisement, 1 = DHCP IP with C5 updating, 2+ = C5 online
	var udpDiscoverCount atomic.Int32

	go func() {
		buf := make([]byte, 256)
		for {
			n, addr, rErr := udpConn.ReadFrom(buf)
			if rErr != nil {
				return
			}
			if !strings.HasPrefix(strings.TrimSpace(string(buf[:n])), "DISCOVER?") {
				continue
			}
			curPhase := phase.Load()
			if curPhase == 0 {
				// Wave 0: advertise the unreachable old port (simulating transient AutoIP before DHCP).
				reply := fmt.Sprintf(
					`{"t":"bridge","proto":"usb-serial-eth","ver":1,"board":"waveshare_p4_nano_wifi6_db","bridgeFw":"0.3.0","usbConnected":false,"port":%d,"ip":"127.0.0.1","mac":"DC:06:75:AA:BB:CC","c5":"updating","c5Fw":"","c5Mode":"wired"}`,
					deadPort,
				)
				_, _ = udpConn.WriteTo([]byte(reply), addr)
				continue
			}
			cnt := udpDiscoverCount.Add(1)
			c5State := "updating"
			usbConn := "false"
			if cnt >= 3 {
				c5State = "online"
				usbConn = "true"
				phase.Store(2)
			}
			reply := fmt.Sprintf(
				`{"t":"bridge","proto":"usb-serial-eth","ver":1,"board":"waveshare_p4_nano_wifi6_db","bridgeFw":"0.3.0","usbConnected":%s,"usbVid":"303A","usbPid":"1001","port":%d,"ip":"127.0.0.1","mac":"DC:06:75:AA:BB:CC","c5":"%s","c5Fw":"v0.1.8","c5Mode":"wired"}`,
				usbConn, port, c5State,
			)
			_, _ = udpConn.WriteTo([]byte(reply), addr)
		}
	}()

	go func() {
		conn, aErr := tcpLn.Accept()
		if aErr != nil {
			return
		}
		defer conn.Close()
		sc := bufio.NewScanner(conn)
		for sc.Scan() {
			if phase.Load() < 2 {
				continue // C5 still updating — ignores STATUS? until c5 == "online"
			}
			if strings.EqualFold(strings.TrimSpace(sc.Text()), "STATUS?") {
				_, _ = conn.Write([]byte("@{\"t\":\"status\",\"fw\":\"v0.1.8\",\"role\":1,\"fp\":\"BB253BAF\",\"label\":\"H1\",\"sweepHz\":100,\"slot\":1,\"board\":\"waveshare_p4_nano_wifi6_db\",\"rf\":{\"ok\":true,\"enabled\":true,\"floorDb\":-89.5}}\n"))
				_, _ = conn.Write(wrapRecord0x1E(buildHelloFrame(1, 1, 0xBB253BAF, "H1")))
			}
		}
	}()

	tr := slaprfnet.NewTransport(slaprfnet.Config{
		DiscoveryPort:          port,
		DiscoveryWindow:        80 * time.Millisecond,
		DialTimeout:            200 * time.Millisecond,
		CoprocessorSyncTimeout: 3 * time.Second,
		ProbeTargets:           []string{fmt.Sprintf("127.0.0.1:%d", port)},
	})

	// Initial discovery caches MAC DC:06:75:AA:BB:CC at `127.0.0.1:<deadPort>`.
	devs, _, err := tr.DiscoverDevices(context.Background())
	if err != nil || len(devs) != 1 || devs[0].Port != deadPort || devs[0].C5 != "updating" {
		t.Fatalf("unexpected initial discovery: devs=%+v err=%v", devs, err)
	}

	// Board now finishes DHCP lease onto `127.0.0.1:<port>` while C5 is still `"updating"`.
	phase.Store(1)

	eng := tracker.NewRealEngine()
	eng.SetTimingHardwareMode(domain.HardwareModeSlapRFNet, false)
	mgr := slaprf.NewManager(slaprf.Config{
		Transport: tr,
		Timers:    slaprf.NewKnownTimerRegistry(nil),
		Engine:    eng,
		HubRx:     ingest.NewHubFrameDecoder(eng),
	})
	defer mgr.Close()

	// Connect using the stale pre-DHCP endpoint — must auto-resolve by MAC to `127.0.0.1:<port>`,
	// wait for `c5: "updating" -> "online"`, and succeed on the very first Connect call!
	staleEndpoint := fmt.Sprintf("127.0.0.1:%d", deadPort)
	liveEndpoint := fmt.Sprintf("127.0.0.1:%d", port)
	snap, err := mgr.Connect(0, staleEndpoint)
	if err != nil {
		t.Fatalf("expected first-click Connect(%s) to follow DHCP migration + C5 sync, got err: %v", staleEndpoint, err)
	}
	if !snap.Connected || snap.PortName != liveEndpoint || snap.LastStatus == nil || snap.LastStatus["fp"] != "BB253BAF" {
		t.Fatalf("expected connected slot resolved to %s with fp BB253BAF, got %+v", liveEndpoint, snap)
	}
}

func TestEthernetP4NanoBluetoothModeReturnsActionableError(t *testing.T) {
	tcpLn, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("Listen tcp4: %v", err)
	}
	defer tcpLn.Close()
	port := tcpLn.Addr().(*net.TCPAddr).Port

	udpConn, err := net.ListenPacket("udp4", fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil {
		t.Skipf("UDP port %d busy, skipping matched TCP/UDP BLE-mode test: %v", port, err)
	}
	defer udpConn.Close()

	go func() {
		buf := make([]byte, 256)
		for {
			n, addr, rErr := udpConn.ReadFrom(buf)
			if rErr != nil {
				return
			}
			if strings.HasPrefix(strings.TrimSpace(string(buf[:n])), "DISCOVER?") {
				reply := fmt.Sprintf(
					`{"t":"bridge","proto":"usb-serial-eth","ver":1,"board":"waveshare_p4_nano_wifi6_db","bridgeFw":"0.3.0","usbConnected":false,"port":%d,"ip":"127.0.0.1","mac":"DC:06:75:AA:BB:DD","c5":"online","c5Fw":"v0.1.8","c5Mode":"ble"}`,
					port,
				)
				_, _ = udpConn.WriteTo([]byte(reply), addr)
			}
		}
	}()
	go func() {
		conn, aErr := tcpLn.Accept()
		if aErr == nil {
			defer conn.Close()
			time.Sleep(500 * time.Millisecond)
		}
	}()

	tr := slaprfnet.NewTransport(slaprfnet.Config{
		DiscoveryPort: port,
		DialTimeout:   200 * time.Millisecond,
	})
	_, err = tr.Open(context.Background(), fmt.Sprintf("127.0.0.1:%d", port), nil)
	if err == nil || !strings.Contains(err.Error(), "Bluetooth mode") {
		t.Fatalf("expected actionable Bluetooth-mode reflash error, got %v", err)
	}
}
