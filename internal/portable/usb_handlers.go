package portable

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"

	"slaprf/internal/firmware"
	"slaprf/internal/slaprf"
)

func isRefRole(r *http.Request) bool {
	if r == nil || r.URL == nil {
		return false
	}
	return strings.EqualFold(strings.TrimSpace(r.URL.Query().Get("role")), "ref")
}

func (s *Server) wantRefManager(r *http.Request) bool {
	return isRefRole(r) != s.benchmarkSwapped.Load()
}

func (s *Server) usbMgrFor(r *http.Request) *slaprf.Manager {
	if s.wantRefManager(r) && s.refUsbMgr != nil {
		return s.refUsbMgr
	}
	return s.usbMgr
}

func (s *Server) handleUSBPorts(w http.ResponseWriter, r *http.Request) {
	if tr := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("transport"))); tr != "" && tr != "usb" {
		writeJSONNoStore(w, http.StatusBadRequest, map[string]any{
			"error": "Bluetooth discovery uses GET /v1/slaprf/bluetooth/ports",
		})
		return
	}
	showAll := r.URL.Query().Get("all") == "1" || strings.EqualFold(r.URL.Query().Get("all"), "true")
	s.serveSlapRFPorts(w, r, s.usbMgrFor(r), showAll)
}

func (s *Server) handleUSBStatus(w http.ResponseWriter, r *http.Request) {
	s.serveSlapRFStatus(w, r, s.usbMgrFor(r))
}

func (s *Server) handleUSBConnect(w http.ResponseWriter, r *http.Request) {
	s.serveSlapRFConnect(w, r, s.usbMgrFor(r), "/v1/slaprf/usb")
}

func (s *Server) handleUSBDisconnectSlot(w http.ResponseWriter, r *http.Request) {
	s.serveSlapRFDisconnectSlot(w, r, s.usbMgrFor(r))
}

func (s *Server) handleUSBDisconnectAll(w http.ResponseWriter, r *http.Request) {
	s.serveSlapRFDisconnectAll(w, r, s.usbMgrFor(r))
}

func (s *Server) handleUSBDebugSlot(w http.ResponseWriter, r *http.Request) {
	if !s.isAllowedOrigin(r) {
		http.Error(w, "forbidden origin", http.StatusForbidden)
		return
	}
	if r.Method == http.MethodGet {
		snap := s.usbMgr.Snapshot()
		writeJSONNoStore(w, http.StatusOK, map[string]any{
			"slotIndex": snap.DebugSlotIndex,
			"pool":      snap,
		})
		return
	}
	if r.Method != http.MethodPut {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	var req struct {
		SlotIndex int `json:"slotIndex"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSONNoStore(w, http.StatusBadRequest, map[string]any{"error": "invalid JSON body"})
		return
	}
	s.usbMgr.SetDebugSlot(req.SlotIndex)
	s.appLog.Infof("[USB] Selected debug slot=%d", req.SlotIndex)
	writeJSONNoStore(w, http.StatusOK, s.usbMgr.Snapshot())
}

func (s *Server) handleUSBCommand(w http.ResponseWriter, r *http.Request) {
	s.serveSlapRFCommand(w, r, s.usbMgr)
}

func (s *Server) handleSlapRFKnownForget(w http.ResponseWriter, r *http.Request) {
	s.serveSlapRFKnownForget(w, r, s.activeSlapRFManager())
}

// handleSimHubUSB controls whether the Go server's simulated Hub `H1` virtual cable is plugged into `simHubRx`.
func (s *Server) handleSimHubUSB(w http.ResponseWriter, r *http.Request) {
	if !s.isAllowedOrigin(r) {
		http.Error(w, "forbidden origin", http.StatusForbidden)
		return
	}
	if r.Method == http.MethodGet {
		writeJSONNoStore(w, http.StatusOK, map[string]any{
			"connected": s.simHubUSBConnected.Load(),
		})
		return
	}
	if r.Method != http.MethodPut {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	var req struct {
		Connected bool `json:"connected"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSONNoStore(w, http.StatusBadRequest, map[string]any{"error": "invalid JSON body"})
		return
	}
	prevConnected := s.simHubUSBConnected.Load()
	s.setSimHubUSBConnected(req.Connected)
	if prevConnected != req.Connected {
		if req.Connected {
			s.appLog.Infof("[SIM][Network] Connected simulated Hub H1 (mode=%s)", s.simEngine.TimingHardwareMode())
		} else {
			s.appLog.Infof("[SIM][Network] Disconnected simulated Hub H1 (mode=%s)", s.simEngine.TimingHardwareMode())
		}
	}
	writeJSONNoStore(w, http.StatusOK, map[string]any{
		"connected": s.simHubUSBConnected.Load(),
	})
}

func (s *Server) handleUSBWS(w http.ResponseWriter, r *http.Request) {
	s.serveSlapRFWS(w, r, s.usbMgr)
}

// handleUSBRawWS bridges an exclusive physical USB serial port (OS serial or Android USB Host)
// over a raw binary + control WebSocket so esptool-js can read, flash, and erase XIAO ESP32-C5
// timers natively on Android WebView and non-WebSerial browsers.
func (s *Server) handleUSBRawWS(w http.ResponseWriter, r *http.Request) {
	if !s.isAllowedOrigin(r) {
		http.Error(w, "forbidden origin", http.StatusForbidden)
		return
	}
	ws, err := websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true})
	if err != nil {
		return
	}
	ws.SetReadLimit(512 << 10)
	defer func() { _ = ws.CloseNow() }()

	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()

	var wsWriteMu sync.Mutex
	sendText := func(v any) error {
		b, mErr := json.Marshal(v)
		if mErr != nil {
			return mErr
		}
		wsWriteMu.Lock()
		defer wsWriteMu.Unlock()
		wCtx, wCancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer wCancel()
		return ws.Write(wCtx, websocket.MessageText, b)
	}
	sendBin := func(payload []byte) error {
		wsWriteMu.Lock()
		defer wsWriteMu.Unlock()
		wCtx, wCancel := context.WithTimeout(ctx, 10*time.Second)
		defer wCancel()
		return ws.Write(wCtx, websocket.MessageBinary, payload)
	}

	portName := strings.TrimSpace(r.URL.Query().Get("port"))
	baud := 115200
	if bStr := strings.TrimSpace(r.URL.Query().Get("baud")); bStr != "" {
		if bNum, pErr := strconv.Atoi(bStr); pErr == nil && bNum > 0 {
			baud = bNum
		}
	}

	port, info, openErr := s.usbTransport.OpenRawPort(s.usbMgr, portName, baud)
	if openErr != nil {
		s.appLog.Warnf("[Flasher] Failed to open raw USB port=%q (baud=%d): %v", portName, baud, openErr)
		_ = sendText(map[string]any{
			"type":  "open",
			"ok":    false,
			"error": openErr.Error(),
		})
		_ = ws.Close(websocket.StatusNormalClosure, "open failed")
		return
	}
	s.appLog.Infof("[Flasher] Opened raw USB session on port=%q (baud=%d)", info.Name, baud)

	var closePortOnce sync.Once
	closePort := func() {
		closePortOnce.Do(func() {
			_ = port.Close()
			s.appLog.Infof("[Flasher] Closed raw USB session on port=%q", info.Name)
		})
	}
	defer closePort()
	_ = port.SetReadTimeout(40 * time.Millisecond)

	vidNum := 0
	if info.VID != "" {
		if parsed, pErr := strconv.ParseInt(info.VID, 16, 32); pErr == nil {
			vidNum = int(parsed)
		}
	}
	if vidNum == 0 && info.IsEspressif {
		vidNum = 0x303A
	}
	pidNum := 0
	if info.PID != "" {
		if parsed, pErr := strconv.ParseInt(info.PID, 16, 32); pErr == nil {
			pidNum = int(parsed)
		}
	}
	if pidNum == 0 && vidNum == 0x303A {
		pidNum = 0x1001
	}

	_, canSetBaud := port.(firmware.BaudRateSetter)
	if wErr := sendText(map[string]any{
		"type":       "open",
		"ok":         true,
		"portName":   info.Name,
		"vid":        vidNum,
		"pid":        pidNum,
		"canSetBaud": canSetBaud,
	}); wErr != nil {
		return
	}

	var closingCleanly sync.Mutex
	isClosing := false

	go func() {
		defer cancel()
		buf := make([]byte, 8192)
		for {
			if ctx.Err() != nil {
				return
			}
			n, rErr := port.Read(buf)
			if n > 0 {
				if wErr := sendBin(buf[:n]); wErr != nil {
					return
				}
			}
			if rErr != nil {
				closingCleanly.Lock()
				clean := isClosing
				closingCleanly.Unlock()
				if !clean {
					_ = sendText(map[string]any{"type": "closed"})
				}
				return
			}
		}
	}()

	for {
		msgType, msgBytes, rErr := ws.Read(ctx)
		if rErr != nil {
			return
		}
		if msgType == websocket.MessageBinary {
			written := 0
			for written < len(msgBytes) {
				wn, wErr := port.Write(msgBytes[written:])
				if wErr != nil {
					_ = sendText(map[string]any{
						"type":  "error",
						"error": wErr.Error(),
					})
					return
				}
				if wn <= 0 {
					break
				}
				written += wn
			}
			continue
		}

		var ctrl struct {
			Type string `json:"type"`
			ID   int    `json:"id"`
			DTR  bool   `json:"dtr"`
			RTS  bool   `json:"rts"`
			Baud int    `json:"baud"`
			Line string `json:"line"`
		}
		if jErr := json.Unmarshal(msgBytes, &ctrl); jErr != nil {
			continue
		}
		switch ctrl.Type {
		case "log":
			if line := strings.TrimSpace(ctrl.Line); line != "" {
				s.appLog.Debugf("[Flasher][esptool] %s", line)
			}
		case "signals":
			var sigErr error
			if atomicPort, ok := port.(firmware.AtomicDTRRTSSetter); ok {
				sigErr = atomicPort.SetDTRRTS(ctrl.DTR, ctrl.RTS)
			} else {
				_ = port.SetRTS(ctrl.RTS)
				sigErr = port.SetDTR(ctrl.DTR)
			}
			resp := map[string]any{
				"type": "ack",
				"id":   ctrl.ID,
				"ok":   sigErr == nil,
			}
			if sigErr != nil {
				resp["error"] = sigErr.Error()
			}
			_ = sendText(resp)
		case "baud":
			var baudErr error
			if setter, ok := port.(firmware.BaudRateSetter); ok {
				if ctrl.Baud <= 0 {
					baudErr = fmt.Errorf("invalid baud rate %d", ctrl.Baud)
				} else {
					baudErr = setter.SetBaudRate(ctrl.Baud)
					if baudErr == nil {
						s.appLog.Infof("[Flasher] Switched raw USB session on port=%q to baud=%d", info.Name, ctrl.Baud)
					}
				}
			} else {
				baudErr = fmt.Errorf("in-place baud rate change unsupported")
			}
			resp := map[string]any{
				"type": "ack",
				"id":   ctrl.ID,
				"ok":   baudErr == nil,
			}
			if baudErr != nil {
				resp["error"] = baudErr.Error()
			}
			_ = sendText(resp)
		case "close":
			closingCleanly.Lock()
			isClosing = true
			closingCleanly.Unlock()
			closePort()
			_ = sendText(map[string]any{
				"type": "ack",
				"id":   ctrl.ID,
				"ok":   true,
			})
			_ = ws.Close(websocket.StatusNormalClosure, "closed")
			return
		}
	}
}
