package elrsosd

import (
	"encoding/binary"
	"encoding/hex"
	"fmt"
	"math"
	"strings"
	"sync"
	"time"

	"slaprf/internal/domain"
)

// Hub opcodes (must stay byte-for-byte identical to slaprf_elrs_osd.h).
const (
	OpcodeClear       uint8 = 0x01
	OpcodeArmed       uint8 = 0x02
	OpcodeGo          uint8 = 0x03
	OpcodeLastLap     uint8 = 0x04
	OpcodeFinished    uint8 = 0x05
	OpcodeStop        uint8 = 0x06
	OpcodeCross       uint8 = 0x07
	OpcodeCountdown   uint8 = 0x10
	OpcodeRandomStart uint8 = 0x11
	OpcodeHoleshot    uint8 = 0x12
	OpcodeLap         uint8 = 0x20
	OpcodeSector      uint8 = 0x21
	OpcodeResult      uint8 = 0x22
	OpcodeBeep        uint8 = 0x30
	OpcodeSetVTX      uint8 = 0x40
	OpcodeCustom      uint8 = 0xFE

	LapFlagPB    uint8 = 0x01
	LapFlagBest  uint8 = 0x02
	LapFlagFinal uint8 = 0x04

	CustomFlagClear uint8 = 0x01
	CustomFlagDraw  uint8 = 0x02
	CustomFlagHold  uint8 = 0x04

	// HDZeroGlyphDrone is character 0x9C (SYM_FLY_M) in HDZero's BTFL_000.bmp and BTFL_FHD_000.bmp:
	// a 4-prop FPV quadcopter icon. Framed between '[' (0x5B) and ']' (0x5D), GatePassBanner
	// renders visually as a drone flying through the gate posts.
	HDZeroGlyphDrone = "\x9c"
	GatePassBanner   = "[ " + HDZeroGlyphDrone + " ]"
)

// VTXPushTarget describes one pilot's assigned channel for a Race Marshal VTX channel push.
type VTXPushTarget struct {
	PilotSlotIndex int
	Callsign       string
	Band           domain.Band
	Channel        uint8
	GogglesUID     string
	RadioUID       string
}

// VTXPushPilotOutcome summarizes what was pushed (or skipped) for a single pilot.
type VTXPushPilotOutcome struct {
	SlotIndex    int         `json:"slotIndex"`
	Callsign     string      `json:"callsign"`
	Band         domain.Band `json:"band"`
	Channel      uint8       `json:"channel"`
	ChannelLabel string      `json:"channelLabel"`
	ELRSIndex    uint8       `json:"elrsIndex"`
	Pushed       bool        `json:"pushed"`
	Targets      []string    `json:"targets,omitempty"` // ["goggles"] or ["goggles", "radio"]
	SkipReason   string      `json:"skipReason,omitempty"`
}

// VTXPushResult summarizes a batch or single-pilot VTX channel push operation.
type VTXPushResult struct {
	PushedCount  int                   `json:"pushedCount"`
	SkippedCount int                   `json:"skippedCount"`
	HubConnected bool                  `json:"hubConnected"`
	PowerMode    domain.ELRSVTXPowerMode `json:"powerMode"`
	Pilots       []VTXPushPilotOutcome `json:"pilots"`
}

type hubSlotBinding struct {
	pilotSlotIndex int
	vrxUID         string
	txUID          string
	pinned         bool
	lastUsedSeq    uint64
}

type sentSlotState struct {
	synced bool
	vrxUID string
	txUID  string
}

// Dispatcher bridges SlapRF timing events and Race Marshal VTX pushes into compact
// `ELRSUID` / `ELRSOSD` commands transmitted by the connected ESP32-C5 Hub.
type Dispatcher struct {
	mu      sync.Mutex
	cfg     domain.ELRSBackpackConfig
	sendFn  func(cmd string) bool
	pilots  map[int]domain.PilotSlot // global pilot directory by 1-based PilotSlot.SlotIndex
	slots   [8]hubSlotBinding        // 8 active Hub ELRS slots (0..7 => Hub 1..8)
	sent    [8]sentSlotState
	sentRow int // -1 when unsynced
	useSeq  uint64

	// Active race tracking so completed laps in Race Mode fuse LAST flag & yield cleanly to finish results.
	raceActive        bool
	raceHeatID        string
	raceTargetLaps    int
	raceStartMode     domain.StartMode
	raceSeatLaps       map[int]int // pilotSlotIndex -> completed laps before latest crossing
	raceHoleshotShown  map[int]bool
	lastLapSentAt      map[int]time.Time
	lastGatePassSentAt map[int]time.Time
}

// NewDispatcher creates an ExpressLRS Backpack dispatcher with default settings.
func NewDispatcher(sendFn func(cmd string) bool) *Dispatcher {
	return &Dispatcher{
		cfg:                domain.DefaultELRSBackpackConfig(),
		sendFn:             sendFn,
		pilots:             make(map[int]domain.PilotSlot),
		sentRow:            -1,
		raceSeatLaps:       make(map[int]int),
		raceHoleshotShown:  make(map[int]bool),
		lastLapSentAt:      make(map[int]time.Time),
		lastGatePassSentAt: make(map[int]time.Time),
	}
}

// SetSender updates the Hub command sink (`func(cmd string) bool`).
func (d *Dispatcher) SetSender(fn func(cmd string) bool) {
	d.mu.Lock()
	d.sendFn = fn
	d.mu.Unlock()
}

// Config returns the active ELRS Backpack configuration.
func (d *Dispatcher) Config() domain.ELRSBackpackConfig {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.cfg
}

// SetConfig updates the ELRS Backpack configuration and pushes `ELRSOSD ROW` if changed.
// sendCmdLines sends each Hub console command as an individual write so BLE GATT
// (WriteWithoutResponse) and UDP/serial transports never drop or truncate a multi-line burst.
func sendCmdLines(send func(string) bool, cmds []string) bool {
	if send == nil || len(cmds) == 0 {
		return false
	}
	allOk := true
	for _, c := range cmds {
		c = strings.TrimSpace(c)
		if c == "" {
			continue
		}
		if !send(c) {
			allOk = false
		}
	}
	return allOk
}

func (d *Dispatcher) SetConfig(cfg domain.ELRSBackpackConfig) domain.ELRSBackpackConfig {
	norm := cfg.Normalize()
	var cmds []string
	var send func(string) bool

	d.mu.Lock()
	prevEnabled := d.cfg.Enabled
	d.cfg = norm
	send = d.sendFn
	if int(norm.OSDRow) != d.sentRow {
		cmds = append(cmds, fmt.Sprintf("ELRSOSD ROW %d", norm.OSDRow))
	}
	if prevEnabled && !norm.Enabled {
		cmds = append(cmds, fmt.Sprintf("ELRSOSD FF %02X", OpcodeClear))
	}
	d.mu.Unlock()

	if send != nil && len(cmds) > 0 {
		if sendCmdLines(send, cmds) {
			d.mu.Lock()
			if int(d.cfg.OSDRow) == int(norm.OSDRow) {
				d.sentRow = int(norm.OSDRow)
			}
			d.mu.Unlock()
		}
	}
	return norm
}

// ForceResync invalidates cached Hub state and immediately re-pushes `ELRSOSD ROW` and all
// assigned `ELRSUID` slots (call when a Hub connects or reconnects).
func (d *Dispatcher) ForceResync() {
	d.mu.Lock()
	for i := range d.sent {
		d.sent[i] = sentSlotState{}
	}
	d.sentRow = -1
	cmds := d.collectPendingSyncLocked()
	send := d.sendFn
	row := int(d.cfg.OSDRow)
	snap := d.slots
	d.mu.Unlock()

	if send != nil && len(cmds) > 0 {
		if sendCmdLines(send, cmds) {
			d.mu.Lock()
			d.markSyncedLocked(row, snap)
			d.mu.Unlock()
		}
	}
}

// SyncPilots updates the pilot directory snapshot and pins enabled ELRS-configured pilots into
// the Hub's 8 active slots while preserving sticky slots for recently active pilots.
func (d *Dispatcher) SyncPilots(pilots []domain.PilotSlot) {
	d.mu.Lock()
	nextMap := make(map[int]domain.PilotSlot, len(pilots))
	for _, p := range pilots {
		vrx, _ := ParseUIDHex(p.ELRSGogglesUID)
		tx, _ := ParseUIDHex(p.ELRSRadioUID)
		p.ELRSGogglesUID = vrx
		p.ELRSRadioUID = tx
		nextMap[p.SlotIndex] = p
	}
	d.pilots = nextMap

	for i := range d.slots {
		d.slots[i].pinned = false
		if pid := d.slots[i].pilotSlotIndex; pid > 0 {
			if p, ok := nextMap[pid]; ok && (p.ELRSGogglesUID != "" || p.ELRSRadioUID != "") {
				d.slots[i].vrxUID = p.ELRSGogglesUID
				d.slots[i].txUID = p.ELRSRadioUID
			} else {
				// Pilot deleted or had their ELRS UID cleared
				d.slots[i] = hubSlotBinding{}
			}
		}
	}

	for _, p := range pilots {
		if !p.Enabled {
			continue
		}
		vrx := nextMap[p.SlotIndex].ELRSGogglesUID
		tx := nextMap[p.SlotIndex].ELRSRadioUID
		if vrx == "" && tx == "" {
			continue
		}
		idx := d.ensureSlotLocked(p.SlotIndex, vrx, tx, true)
		if idx >= 0 {
			d.slots[idx].pinned = true
		}
	}

	cmds := d.collectPendingSyncLocked()
	send := d.sendFn
	row := int(d.cfg.OSDRow)
	snap := d.slots
	d.mu.Unlock()

	if send != nil && len(cmds) > 0 {
		if sendCmdLines(send, cmds) {
			d.mu.Lock()
			d.markSyncedLocked(row, snap)
			d.mu.Unlock()
		}
	}
}

func (d *Dispatcher) ensureSlotLocked(pilotSlotIndex int, vrxUID string, txUID string, pin bool) int {
	if pilotSlotIndex <= 0 || (vrxUID == "" && txUID == "") {
		return -1
	}
	d.useSeq++
	// 1. Reuse existing slot for this pilot
	for i := range d.slots {
		if d.slots[i].pilotSlotIndex == pilotSlotIndex {
			d.slots[i].vrxUID = vrxUID
			d.slots[i].txUID = txUID
			if pin {
				d.slots[i].pinned = true
			}
			d.slots[i].lastUsedSeq = d.useSeq
			return i
		}
	}
	// 2. Claim an empty slot (prefer matching index 0..7 when pilotSlotIndex is 1..8)
	if pilotSlotIndex >= 1 && pilotSlotIndex <= 8 && d.slots[pilotSlotIndex-1].pilotSlotIndex == 0 {
		i := pilotSlotIndex - 1
		d.slots[i] = hubSlotBinding{
			pilotSlotIndex: pilotSlotIndex,
			vrxUID:         vrxUID,
			txUID:          txUID,
			pinned:         pin,
			lastUsedSeq:    d.useSeq,
		}
		return i
	}
	for i := range d.slots {
		if d.slots[i].pilotSlotIndex == 0 {
			d.slots[i] = hubSlotBinding{
				pilotSlotIndex: pilotSlotIndex,
				vrxUID:         vrxUID,
				txUID:          txUID,
				pinned:         pin,
				lastUsedSeq:    d.useSeq,
			}
			return i
		}
	}
	// 3. Evict least-recently-used unpinned slot
	victim := -1
	var bestSeq uint64 = math.MaxUint64
	for i := range d.slots {
		if !d.slots[i].pinned && d.slots[i].lastUsedSeq < bestSeq {
			bestSeq = d.slots[i].lastUsedSeq
			victim = i
		}
	}
	// 4. Fallback if all 8 slots are pinned (e.g. bench-testing a 9th pilot while 8 are enabled)
	if victim < 0 {
		for i := range d.slots {
			if d.slots[i].lastUsedSeq < bestSeq {
				bestSeq = d.slots[i].lastUsedSeq
				victim = i
			}
		}
	}
	if victim < 0 {
		return -1
	}
	d.slots[victim] = hubSlotBinding{
		pilotSlotIndex: pilotSlotIndex,
		vrxUID:         vrxUID,
		txUID:          txUID,
		pinned:         pin,
		lastUsedSeq:    d.useSeq,
	}
	return victim
}

func formatELRSUIDCommand(hubSlot1Based int, vrxUID string, txUID string) string {
	if vrxUID == "" && txUID == "" {
		return fmt.Sprintf("ELRSUID %d CLEAR", hubSlot1Based)
	}
	vrxTok := vrxUID
	if vrxTok == "" {
		vrxTok = "CLEAR"
	}
	if txUID != "" && txUID != vrxUID {
		return fmt.Sprintf("ELRSUID %d %s %s", hubSlot1Based, vrxTok, txUID)
	}
	return fmt.Sprintf("ELRSUID %d %s", hubSlot1Based, vrxTok)
}

func (d *Dispatcher) collectPendingSyncLocked() []string {
	var cmds []string
	anyConfigured := false
	for i := range d.slots {
		if d.slots[i].vrxUID != "" || d.slots[i].txUID != "" {
			anyConfigured = true
			break
		}
	}
	if anyConfigured && d.sentRow < 0 {
		cmds = append(cmds, fmt.Sprintf("ELRSOSD ROW %d", d.cfg.OSDRow))
	}
	for i := range d.slots {
		wantVrx := d.slots[i].vrxUID
		wantTx := d.slots[i].txUID
		if wantTx == wantVrx {
			wantTx = ""
		}
		if !d.sent[i].synced {
			if wantVrx == "" && wantTx == "" {
				continue
			}
		} else if d.sent[i].vrxUID == wantVrx && d.sent[i].txUID == wantTx {
			continue
		}
		cmds = append(cmds, formatELRSUIDCommand(i+1, wantVrx, wantTx))
	}
	return cmds
}

func (d *Dispatcher) markSyncedLocked(row int, snap [8]hubSlotBinding) {
	d.sentRow = row
	for i := range snap {
		wantVrx := snap[i].vrxUID
		wantTx := snap[i].txUID
		if wantTx == wantVrx {
			wantTx = ""
		}
		if wantVrx != "" || wantTx != "" || d.sent[i].synced {
			if d.slots[i].vrxUID == snap[i].vrxUID && d.slots[i].txUID == snap[i].txUID {
				d.sent[i] = sentSlotState{
					synced: true,
					vrxUID: wantVrx,
					txUID:  wantTx,
				}
			}
		}
	}
}

func formatEventCommand(mask uint8, opcode uint8, payload []byte) string {
	if len(payload) == 0 {
		return fmt.Sprintf("ELRSOSD %02X %02X", mask, opcode)
	}
	return fmt.Sprintf("ELRSOSD %02X %02X %s", mask, opcode, strings.ToUpper(hex.EncodeToString(payload)))
}

func opcodeAllowedForConfig(opcode uint8, cfg domain.ELRSBackpackConfig) bool {
	if !cfg.Enabled {
		return false
	}
	switch opcode {
	case OpcodeArmed, OpcodeRandomStart, OpcodeCountdown, OpcodeGo:
		return cfg.ShowStart
	case OpcodeHoleshot, OpcodeLap:
		return cfg.ShowLaps
	case OpcodeCross, OpcodeSector:
		return cfg.ShowLaps || cfg.ShowSectors
	case OpcodeLastLap:
		return cfg.ShowLastLap && cfg.ShowResults
	case OpcodeResult, OpcodeFinished, OpcodeStop:
		return cfg.ShowResults
	case OpcodeClear, OpcodeBeep, OpcodeCustom:
		return true
	default:
		return true
	}
}

func (d *Dispatcher) dispatchForPilots(pilotSlots []int, opcode uint8, payload []byte, alsoBeepMs uint16) bool {
	d.mu.Lock()
	if d.sendFn == nil {
		d.mu.Unlock()
		return false
	}
	// Group eligible pilots by their effective OSD row so pilots sharing the same row
	// still transmit in a single batched mask command while per-pilot row overrides are honored.
	rowMasks := make(map[uint8]uint8)
	var rowsOrder []uint8
	for _, pid := range pilotSlots {
		p, ok := d.pilots[pid]
		if !ok || p.ELRSGogglesUID == "" {
			continue
		}
		eff := d.cfg.ResolveForPilot(p.ELRSOverrides)
		if !opcodeAllowedForConfig(opcode, eff) {
			continue
		}
		idx := d.ensureSlotLocked(pid, p.ELRSGogglesUID, p.ELRSRadioUID, p.Enabled)
		if idx < 0 {
			continue
		}
		if _, seen := rowMasks[eff.OSDRow]; !seen {
			rowsOrder = append(rowsOrder, eff.OSDRow)
		}
		rowMasks[eff.OSDRow] |= 1 << uint(idx)
	}
	if len(rowsOrder) == 0 {
		d.mu.Unlock()
		return false
	}
	cmds := d.collectPendingSyncLocked()
	curRow := d.sentRow
	if len(cmds) > 0 && d.sentRow < 0 {
		// collectPendingSyncLocked already emitted ELRSOSD ROW for global default
		curRow = int(d.cfg.OSDRow)
	}
	snap := d.slots
	var allMask uint8
	for _, r := range rowsOrder {
		mask := rowMasks[r]
		allMask |= mask
		if int(r) != curRow {
			cmds = append(cmds, fmt.Sprintf("ELRSOSD ROW %d", r))
			curRow = int(r)
		}
		cmds = append(cmds, formatEventCommand(mask, opcode, payload))
	}
	if alsoBeepMs > 0 && allMask != 0 {
		var bp [2]byte
		binary.LittleEndian.PutUint16(bp[:], alsoBeepMs)
		cmds = append(cmds, formatEventCommand(allMask, OpcodeBeep, bp[:]))
	}
	send := d.sendFn
	d.mu.Unlock()

	ok := sendCmdLines(send, cmds)
	if ok {
		d.mu.Lock()
		d.markSyncedLocked(curRow, snap)
		d.mu.Unlock()
	}
	return ok
}

// SendTestOSD sends a live verification banner (`SLAPRF  [prop] 12.34  OK`, or custom text) to a
// pilot's Goggles Backpack UID, even if the pilot is not currently enabled on track.
func (d *Dispatcher) SendTestOSD(pilot domain.PilotSlot, customText string) (bool, error) {
	vrxUID, err := ParseOrDeriveUID(pilot.ELRSGogglesUID)
	if err != nil {
		return false, err
	}
	if vrxUID == "" {
		return false, fmt.Errorf("pilot %q does not have an ELRS Goggles UID configured", pilot.Callsign)
	}
	txUID, _ := ParseOrDeriveUID(pilot.ELRSRadioUID)

	d.mu.Lock()
	send := d.sendFn
	if send == nil {
		d.mu.Unlock()
		return false, nil
	}
	pilot.ELRSGogglesUID = vrxUID
	pilot.ELRSRadioUID = txUID
	if pilot.SlotIndex <= 0 {
		pilot.SlotIndex = 1
	}
	d.pilots[pilot.SlotIndex] = pilot
	idx := d.ensureSlotLocked(pilot.SlotIndex, vrxUID, txUID, pilot.Enabled)
	if idx < 0 {
		d.mu.Unlock()
		return false, fmt.Errorf("no ELRS Hub slot available")
	}
	eff := d.cfg.ResolveForPilot(pilot.ELRSOverrides)
	cmds := d.collectPendingSyncLocked()
	curRow := d.sentRow
	if len(cmds) > 0 && d.sentRow < 0 {
		curRow = int(d.cfg.OSDRow)
	}
	row := eff.OSDRow
	if int(row) != curRow {
		cmds = append(cmds, fmt.Sprintf("ELRSOSD ROW %d", row))
		curRow = int(row)
	}
	snap := d.slots
	mask := uint8(1 << uint(idx))
	if strings.TrimSpace(customText) == "" {
		// Use standard LAP opcode (Lap 1, 12.34s, PB) so the pilot sees the exact in-flight layout + prop icon!
		var pl [7]byte
		pl[0] = 1
		binary.LittleEndian.PutUint32(pl[1:5], 12340)
		pl[5] = 0
		pl[6] = LapFlagPB
		cmds = append(cmds, formatEventCommand(mask, OpcodeLap, pl[:]))
	} else {
		txt := strings.TrimSpace(customText)
		if len(txt) > 40 {
			txt = txt[:40]
		}
		pl := append([]byte{row, 0xFF, CustomFlagClear | CustomFlagDraw}, []byte(txt)...)
		cmds = append(cmds, formatEventCommand(mask, OpcodeCustom, pl))
	}
	if eff.BeepOnCross {
		var bp [2]byte
		binary.LittleEndian.PutUint16(bp[:], 90)
		cmds = append(cmds, formatEventCommand(mask, OpcodeBeep, bp[:]))
	}
	d.mu.Unlock()

	sent := sendCmdLines(send, cmds)
	if sent {
		d.mu.Lock()
		d.markSyncedLocked(curRow, snap)
		d.mu.Unlock()
	}
	return sent, nil
}

// SendTestVTX transmits a single MSP_SET_VTX_CONFIG (0x0059) verification packet exclusively to
// `targetRadioUID` (using the pilot's configured default channel, or R1 if unassigned), restoring
// the Hub slot's saved Goggles/Radio UIDs immediately after enqueueing.
func (d *Dispatcher) SendTestVTX(pilot domain.PilotSlot, targetRadioUID string) (bool, string, error) {
	txUID, err := ParseOrDeriveUID(targetRadioUID)
	if err != nil {
		return false, "", err
	}
	if txUID == "" {
		return false, "", fmt.Errorf("pilot %q does not have an ELRS Radio TX UID configured", pilot.Callsign)
	}

	band := pilot.Band
	ch := pilot.Channel
	elrsIdx, ok := BandChannelToELRSIndex(band, ch)
	if !ok {
		band = domain.BandRaceband
		ch = 1
		elrsIdx, _ = BandChannelToELRSIndex(band, ch)
	}
	if band == 0 {
		band = domain.BandRaceband
	}
	channelCode := fmt.Sprintf("%s%d", domain.BandPrefix(band), ch)

	d.mu.Lock()
	send := d.sendFn
	if send == nil {
		d.mu.Unlock()
		return false, channelCode, nil
	}
	if pilot.SlotIndex <= 0 {
		pilot.SlotIndex = 1
	}
	var savedVrx, savedTx string
	var savedPinned bool
	if existing, has := d.pilots[pilot.SlotIndex]; has {
		savedVrx, _ = ParseUIDHex(existing.ELRSGogglesUID)
		savedTx, _ = ParseUIDHex(existing.ELRSRadioUID)
		savedPinned = existing.Enabled && (savedVrx != "" || savedTx != "")
	}

	idx := d.ensureSlotLocked(pilot.SlotIndex, "", txUID, savedPinned)
	if idx < 0 {
		d.mu.Unlock()
		return false, channelCode, fmt.Errorf("no ELRS Hub slot available")
	}

	eff := d.cfg.ResolveForPilot(pilot.ELRSOverrides)
	var powerByte uint8
	if eff.VTXPowerMode == domain.ELRSVTXPower25mW {
		powerByte = 1
	}

	cmds := d.collectPendingSyncLocked()
	curRow := d.sentRow
	if len(cmds) > 0 && d.sentRow < 0 {
		curRow = int(d.cfg.OSDRow)
	}
	mask := uint8(1 << uint(idx))
	cmds = append(cmds, formatEventCommand(mask, OpcodeSetVTX, []byte{elrsIdx, powerByte, 0}))

	// Restore the Hub slot's saved Goggles/Radio UIDs immediately after the VTX frame is queued.
	if savedVrx == "" && savedTx == "" {
		d.slots[idx] = hubSlotBinding{}
		cmds = append(cmds, formatELRSUIDCommand(idx+1, "", ""))
	} else if savedVrx != "" || savedTx != txUID {
		d.slots[idx].vrxUID = savedVrx
		d.slots[idx].txUID = savedTx
		d.slots[idx].pinned = savedPinned
		cmds = append(cmds, formatELRSUIDCommand(idx+1, savedVrx, savedTx))
	}
	snap := d.slots
	d.mu.Unlock()

	sent := sendCmdLines(send, cmds)
	if sent {
		d.mu.Lock()
		d.markSyncedLocked(curRow, snap)
		d.mu.Unlock()
	}
	return sent, channelCode, nil
}

// PushVTXChannels sends MSP_SET_VTX_CONFIG (0x0059) over ESP-NOW for each target pilot to their
// Goggles VRX Backpack and (if configured separately) their Radio TX Backpack.
func (d *Dispatcher) PushVTXChannels(targets []VTXPushTarget, modeOverride domain.ELRSVTXPowerMode) VTXPushResult {
	d.mu.Lock()
	mode := modeOverride
	if mode == "" {
		mode = d.cfg.VTXPowerMode
	}
	switch mode {
	case domain.ELRSVTXPowerKeep, domain.ELRSVTXPower25mW, domain.ELRSVTXPowerPitmode:
	default:
		mode = domain.ELRSVTXPower25mW
	}

	var powerByte, pitByte uint8
	switch mode {
	case domain.ELRSVTXPower25mW:
		powerByte = 1
	case domain.ELRSVTXPowerPitmode:
		pitByte = 1
	}

	res := VTXPushResult{
		PowerMode: mode,
		Pilots:    make([]VTXPushPilotOutcome, 0, len(targets)),
	}
	var pushCmds []string
	var pendingIndices []int

	for _, t := range targets {
		vrx, _ := ParseUIDHex(t.GogglesUID)
		tx, _ := ParseUIDHex(t.RadioUID)
		if vrx == "" && tx == "" {
			if cached, ok := d.pilots[t.PilotSlotIndex]; ok {
				vrx = cached.ELRSGogglesUID
				tx = cached.ELRSRadioUID
			}
		}
		freq := domain.FrequencyForBandChannel(t.Band, t.Channel)
		chLabel := "Unassigned"
		if t.Channel > 0 {
			chLabel = fmt.Sprintf("%s%d (%d MHz)", domain.BandPrefix(t.Band), t.Channel, freq)
		}
		out := VTXPushPilotOutcome{
			SlotIndex:    t.PilotSlotIndex,
			Callsign:     t.Callsign,
			Band:         t.Band,
			Channel:      t.Channel,
			ChannelLabel: chLabel,
		}
		if vrx == "" && tx == "" {
			out.SkipReason = "No ELRS Backpack UID configured"
			res.SkippedCount++
			res.Pilots = append(res.Pilots, out)
			continue
		}
		elrsIdx, ok := BandChannelToELRSIndex(t.Band, t.Channel)
		if !ok {
			if t.Channel == 0 {
				out.SkipReason = "No VTX channel assigned"
			} else {
				out.SkipReason = fmt.Sprintf("Band %s is outside the 48-channel ELRS VTX table", domain.BandPrefix(t.Band))
			}
			res.SkippedCount++
			res.Pilots = append(res.Pilots, out)
			continue
		}
		hubIdx := d.ensureSlotLocked(t.PilotSlotIndex, vrx, tx, true)
		if hubIdx < 0 {
			out.SkipReason = "No ELRS Hub slot available"
			res.SkippedCount++
			res.Pilots = append(res.Pilots, out)
			continue
		}
		out.ELRSIndex = elrsIdx
		if vrx != "" {
			out.Targets = append(out.Targets, "goggles")
		}
		if tx != "" && tx != vrx {
			out.Targets = append(out.Targets, "radio")
		} else if vrx != "" {
			// Single shared UID reaches both Goggles VRX and Radio TX Backpacks when bound together
			out.Targets = append(out.Targets, "radio_shared")
		}
		mask := uint8(1 << uint(hubIdx))
		pilotPowerByte, pilotPitByte := powerByte, pitByte
		if modeOverride == "" {
			if cached, ok := d.pilots[t.PilotSlotIndex]; ok && cached.ELRSOverrides != nil && cached.ELRSOverrides.VTXPowerMode != nil {
				pilotPowerByte, pilotPitByte = 0, 0
				switch *cached.ELRSOverrides.VTXPowerMode {
				case domain.ELRSVTXPower25mW:
					pilotPowerByte = 1
				case domain.ELRSVTXPowerPitmode:
					pilotPitByte = 1
				}
			}
		}
		pushCmds = append(pushCmds, formatEventCommand(mask, OpcodeSetVTX, []byte{elrsIdx, pilotPowerByte, pilotPitByte}))
		pendingIndices = append(pendingIndices, len(res.Pilots))
		res.Pilots = append(res.Pilots, out)
	}

	syncCmds := d.collectPendingSyncLocked()
	allCmds := append(syncCmds, pushCmds...)
	send := d.sendFn
	row := int(d.cfg.OSDRow)
	snap := d.slots
	d.mu.Unlock()

	if send != nil && len(allCmds) > 0 {
		if send(strings.Join(allCmds, "\n")) {
			res.HubConnected = true
			for _, idx := range pendingIndices {
				res.Pilots[idx].Pushed = true
				res.PushedCount++
			}
			d.mu.Lock()
			d.markSyncedLocked(row, snap)
			d.mu.Unlock()
			return res
		}
	}
	for _, idx := range pendingIndices {
		res.Pilots[idx].SkipReason = "No SlapRF Hub connected"
		res.SkippedCount++
	}
	return res
}

// ---- Structural subscriber hooks for tracker.Engine ----------------------------------------

func (d *Dispatcher) OnTelemetryFrame(_ domain.TimerTelemetryFrame) {}

func (d *Dispatcher) OnDetectionFiltered(f domain.FilteredDetection) {
	if strings.HasPrefix(f.Detail, "Superseded ") {
		return
	}
	if f.Reason != domain.FilterSpike && f.Reason != domain.FilterMinLap && f.Reason != domain.FilterOutOfOrder {
		return
	}
	now := time.Now()
	d.mu.Lock()
	passAt := d.lastGatePassSentAt[f.SlotIndex]
	lapAt := d.lastLapSentAt[f.SlotIndex]
	shouldClear := !passAt.IsZero() && now.Sub(passAt) < 4*time.Second && !lapAt.After(passAt)
	if shouldClear {
		delete(d.lastGatePassSentAt, f.SlotIndex)
	}
	d.mu.Unlock()

	if shouldClear {
		d.dispatchForPilots([]int{f.SlotIndex}, OpcodeClear, nil, 0)
	}
}

// OnGatePassStarted dispatches the compact zero-payload `OpcodeCross` (`0x07` -> `[ <drone> ]` in
// Hub firmware) exclusively on the initial Start/Finish crossing that arms a pilot's lap clock
// (Practice start pass, post-break start pass, or staggered race start). Regular lap completions
// skip `[ <drone> ]` so the OSD paints the finalized lap time directly.
func (d *Dispatcher) OnGatePassStarted(slotIndex int, isStartFinish bool) {
	if !isStartFinish {
		return
	}
	d.mu.Lock()
	cfg := d.cfg
	if p, ok := d.pilots[slotIndex]; ok {
		cfg = cfg.ResolveForPilot(p.ELRSOverrides)
	}
	inRace := d.raceActive
	startMode := d.raceStartMode
	d.mu.Unlock()

	if !cfg.Enabled || !cfg.ShowLaps || (inRace && startMode != domain.StartModeStaggered) {
		return
	}

	var beepMs uint16
	if cfg.BeepOnCross {
		beepMs = 80
	}
	if d.dispatchForPilots([]int{slotIndex}, OpcodeCross, nil, beepMs) {
		d.mu.Lock()
		d.lastGatePassSentAt[slotIndex] = time.Now()
		d.mu.Unlock()
	}
}

func (d *Dispatcher) OnConfigUpdated(pilots []domain.PilotSlot, _ []domain.TrackGate) {
	d.SyncPilots(pilots)
}

func (d *Dispatcher) OnArmChanged(armed bool) {
	d.mu.Lock()
	inRace := d.raceActive
	var enabledPilots []int
	for _, p := range d.pilots {
		if p.Enabled && p.ELRSGogglesUID != "" {
			enabledPilots = append(enabledPilots, p.SlotIndex)
		}
	}
	d.mu.Unlock()

	if inRace || len(enabledPilots) == 0 {
		return
	}
	if armed {
		d.dispatchForPilots(enabledPilots, OpcodeArmed, nil, 0)
	} else {
		d.dispatchForPilots(enabledPilots, OpcodeClear, nil, 0)
	}
}

func (d *Dispatcher) OnGateCrossing(ev domain.GateCrossingEvent) {
	now := time.Now()
	d.mu.Lock()
	cfg := d.cfg
	if p, ok := d.pilots[ev.SlotIndex]; ok {
		cfg = cfg.ResolveForPilot(p.ELRSOverrides)
	}
	inRace := d.raceActive
	startMode := d.raceStartMode
	alreadyFlashed := !d.lastGatePassSentAt[ev.SlotIndex].IsZero() &&
		now.Sub(d.lastGatePassSentAt[ev.SlotIndex]) < 4*time.Second
	d.mu.Unlock()

	if !cfg.Enabled {
		return
	}

	if ev.IsStartFinish && ev.StartedLap && cfg.ShowLaps && (!inRace || startMode == domain.StartModeStaggered) && !alreadyFlashed {
		// Initial Start/Finish crossing that starts a pilot's lap clock (Practice first pass,
		// post-break first pass, or staggered race start) — send zero-payload `OpcodeCross` (`0x07`)
		// if OnGatePassStarted hasn't already flashed `[ <drone> ]` during pass entry/crest.
		var beepMs uint16
		if cfg.BeepOnCross {
			beepMs = 80
		}
		if d.dispatchForPilots([]int{ev.SlotIndex}, OpcodeCross, nil, beepMs) {
			d.mu.Lock()
			d.lastGatePassSentAt[ev.SlotIndex] = time.Now()
			d.mu.Unlock()
		}
	}
}

// roundToCentisecondMs converts `sec` into integer centiseconds (in milliseconds, `cs * 10`) using
// deterministic round-half-down on 0.1 ms ticks (`(round(sec*10000) + 49) / 100`). Exact 3-decimal
// `.XX5` millisecond values (e.g. `6.395s`, `8.995s`, `13.245s`) stay at `.39`, `.99`, `.24` instead
// of rounding up to `.40`, while `.XX6..9` (`14.326s -> 14.33`) round to the nearest centisecond —
// matching `roundToCentiseconds` / `lapCallout` in `web/src/services/announcer.ts` with 100% parity.
func roundToCentisecondMs(sec float64) uint32 {
	if sec <= 0 || math.IsNaN(sec) || math.IsInf(sec, 0) {
		return 0
	}
	tenthsMs := int64(math.Round(sec * 10000.0))
	if tenthsMs <= 0 {
		return 0
	}
	cs := (tenthsMs + 49) / 100
	ms := cs * 10
	if ms >= int64(math.MaxUint32) {
		return math.MaxUint32
	}
	return uint32(ms)
}

func (d *Dispatcher) OnLapCompleted(lap domain.LapRecord, summaries []domain.PilotTrackSummary) {
	if lap.Invalidated || lap.LapNumber <= 0 {
		return
	}
	now := time.Now()
	d.mu.Lock()
	cfg := d.cfg
	if p, ok := d.pilots[lap.SlotIndex]; ok {
		cfg = cfg.ResolveForPilot(p.ELRSOverrides)
	}
	inRace := d.raceActive
	targetLaps := d.raceTargetLaps
	alreadyFlashed := !d.lastGatePassSentAt[lap.SlotIndex].IsZero() &&
		now.Sub(d.lastGatePassSentAt[lap.SlotIndex]) < 4*time.Second
	delete(d.lastGatePassSentAt, lap.SlotIndex)
	d.mu.Unlock()

	if !cfg.Enabled || !cfg.ShowLaps {
		return
	}

	// In a lap-targeted Race Heat, if this lap just completed the pilot's final target lap, skip
	// sending LAP here so OnRaceUpdated("pilot_finished") immediately displays their final rank
	// and total time without double-queuing 6 MSP frames.
	if inRace && targetLaps > 0 && lap.LapNumber >= targetLaps {
		return
	}

	var flags uint8
	var overallBest float64
	var pilotPB float64
	var pilotValidLaps int
	for _, s := range summaries {
		if s.BestLapSec > 0 && (overallBest == 0 || s.BestLapSec < overallBest) {
			overallBest = s.BestLapSec
		}
		if s.SlotIndex == lap.SlotIndex {
			pilotPB = s.BestLapSec
			pilotValidLaps = s.LapsCompleted
		}
	}
	isPB := lap.IsBestLap || (pilotPB > 0 && math.Abs(lap.LapTimeSec-pilotPB) <= 0.005)
	if pilotValidLaps >= 2 && isPB {
		if overallBest > 0 && math.Abs(lap.LapTimeSec-overallBest) <= 0.005 && len(summaries) > 1 {
			flags |= LapFlagBest
		} else {
			flags |= LapFlagPB
		}
	}
	if inRace && cfg.ShowLastLap && targetLaps > 1 && lap.LapNumber == targetLaps-1 {
		flags |= LapFlagFinal
	}

	durMs := roundToCentisecondMs(lap.LapTimeSec)
	var lapNum uint8
	if inRace {
		if lap.LapNumber > 255 {
			lapNum = 255
		} else {
			lapNum = uint8(lap.LapNumber)
		}
	}
	var pl [7]byte
	pl[0] = lapNum
	binary.LittleEndian.PutUint32(pl[1:5], durMs)
	pl[5] = 0
	pl[6] = flags

	var beepMs uint16
	if cfg.BeepOnCross && !alreadyFlashed {
		beepMs = 80
	}
	if d.dispatchForPilots([]int{lap.SlotIndex}, OpcodeLap, pl[:], beepMs) {
		d.mu.Lock()
		d.lastLapSentAt[lap.SlotIndex] = time.Now()
		d.mu.Unlock()
	}
}

func activeHeatFromState(state domain.RaceTournamentState, heatID string) *domain.RaceHeat {
	target := heatID
	if target == "" {
		target = state.ActiveHeatID
	}
	for i := range state.Heats {
		if state.Heats[i].ID == target {
			return &state.Heats[i]
		}
	}
	return nil
}

func heatPilotSlots(h *domain.RaceHeat) []int {
	if h == nil {
		return nil
	}
	out := make([]int, 0, len(h.Seats))
	for _, s := range h.Seats {
		if s.PilotSlotIndex > 0 && s.Status != domain.PilotHeatDNS && s.Status != domain.PilotHeatDQ {
			out = append(out, s.PilotSlotIndex)
		}
	}
	return out
}

func (d *Dispatcher) OnRaceUpdated(state domain.RaceTournamentState, _ domain.EventManagerState, ann *domain.RaceAnnouncement) {
	h := activeHeatFromState(state, func() string {
		if ann != nil && ann.HeatID != "" {
			return ann.HeatID
		}
		return state.ActiveHeatID
	}())

	d.mu.Lock()
	cfg := d.cfg
	if h != nil && (h.State == domain.HeatCountdown || h.State == domain.HeatRunning) {
		if d.raceHeatID != h.ID {
			d.raceHeatID = h.ID
			d.raceSeatLaps = make(map[int]int)
			d.raceHoleshotShown = make(map[int]bool)
		}
		d.raceActive = true
		d.raceTargetLaps = h.TargetLaps
		d.raceStartMode = h.StartMode
	} else {
		d.raceActive = false
	}
	d.mu.Unlock()

	// Check per-pilot holeshot display in heads-up heats (every pilot gets their own holeshot time on first pass!)
	if h != nil && h.State == domain.HeatRunning && h.StartMode != domain.StartModeStaggered {
		for _, seat := range h.Seats {
			if seat.PilotSlotIndex <= 0 || seat.LapsCompleted > 0 || seat.HoleshotSec <= 0 {
				continue
			}
			d.mu.Lock()
			already := d.raceHoleshotShown[seat.PilotSlotIndex]
			alreadyFlashed := false
			if !already {
				d.raceHoleshotShown[seat.PilotSlotIndex] = true
				alreadyFlashed = !d.lastGatePassSentAt[seat.PilotSlotIndex].IsZero() &&
					time.Since(d.lastGatePassSentAt[seat.PilotSlotIndex]) < 4*time.Second
				delete(d.lastGatePassSentAt, seat.PilotSlotIndex)
			}
			d.mu.Unlock()
			if !already {
				hsMs := uint16(math.Min(65530, float64(roundToCentisecondMs(seat.HoleshotSec))))
				var pl [2]byte
				binary.LittleEndian.PutUint16(pl[:], hsMs)
				var beepMs uint16
				if cfg.BeepOnCross && !alreadyFlashed {
					beepMs = 60
				}
				d.dispatchForPilots([]int{seat.PilotSlotIndex}, OpcodeHoleshot, pl[:], beepMs)
			}
		}
	}

	if ann == nil {
		return
	}

	pilots := heatPilotSlots(h)
	switch ann.Kind {
	case "countdown_start":
		if len(pilots) > 0 {
			d.dispatchForPilots(pilots, OpcodeArmed, nil, 0)
		}
	case "countdown_prompt":
		if len(pilots) > 0 {
			sec := ann.CountdownSec
			if sec <= 0 {
				sec = 5
			}
			if sec > 255 {
				sec = 255
			}
			d.dispatchForPilots(pilots, OpcodeRandomStart, []byte{uint8(sec)}, 0)
		}
	case "start_horn":
		if len(pilots) > 0 {
			var beepMs uint16
			if cfg.BeepOnCross {
				beepMs = 180
			}
			d.dispatchForPilots(pilots, OpcodeGo, nil, beepMs)
		}
	case "countdown_cancel":
		if len(pilots) > 0 {
			d.dispatchForPilots(pilots, OpcodeClear, nil, 0)
		}
	case "emergency_stop":
		if len(pilots) > 0 {
			var beepMs uint16
			if cfg.BeepOnCross {
				beepMs = 350
			}
			d.dispatchForPilots(pilots, OpcodeStop, nil, beepMs)
		}
	case "pilot_last_lap":
		// If ShowLaps already fused `LAST` onto the completed lap banner within the last 250 ms,
		// avoid wiping the lap time with a standalone LAST LAP banner.
		if ann.SlotIndex > 0 {
			d.mu.Lock()
			eff := d.cfg
			if p, ok := d.pilots[ann.SlotIndex]; ok {
				eff = eff.ResolveForPilot(p.ELRSOverrides)
			}
			recentLap := eff.ShowLaps && time.Since(d.lastLapSentAt[ann.SlotIndex]) < 250*time.Millisecond
			d.mu.Unlock()
			if eff.ShowLastLap && !recentLap {
				d.dispatchForPilots([]int{ann.SlotIndex}, OpcodeLastLap, nil, 0)
			}
		}
	case "pilot_finished":
		if ann.SlotIndex > 0 {
			d.mu.Lock()
			delete(d.lastGatePassSentAt, ann.SlotIndex)
			d.mu.Unlock()
			var pos uint8
			var laps uint8
			var totalMs uint32
			if h != nil {
				for _, s := range h.Seats {
					if s.PilotSlotIndex == ann.SlotIndex {
						if s.Position > 0 && s.Position <= 255 && isCompetitiveResult(h) {
							pos = uint8(s.Position)
						}
						if s.LapsCompleted > 0 && s.LapsCompleted <= 255 {
							laps = uint8(s.LapsCompleted)
						}
						totalMs = roundToCentisecondMs(s.TotalTimeSec)
						break
					}
				}
			}
			var beepMs uint16
			if cfg.BeepOnCross {
				beepMs = 140
			}
			if laps > 0 && totalMs > 0 {
				var pl [6]byte
				pl[0] = pos
				pl[1] = laps
				binary.LittleEndian.PutUint32(pl[2:6], totalMs)
				d.dispatchForPilots([]int{ann.SlotIndex}, OpcodeResult, pl[:], beepMs)
			} else {
				d.dispatchForPilots([]int{ann.SlotIndex}, OpcodeFinished, nil, beepMs)
			}
		}
	case "heat_finished":
		if ann.TimedOut && h != nil {
			var unfinished []int
			for _, s := range h.Seats {
				if s.PilotSlotIndex > 0 && s.Status != domain.PilotHeatFinished &&
					s.Status != domain.PilotHeatDNS && s.Status != domain.PilotHeatDQ {
					unfinished = append(unfinished, s.PilotSlotIndex)
				}
			}
			if len(unfinished) > 0 {
				d.dispatchForPilots(unfinished, OpcodeFinished, nil, 0)
			}
		}
	}
}

func isCompetitiveResult(h *domain.RaceHeat) bool {
	if h == nil {
		return false
	}
	return h.StageFormat != domain.FormatQualifying && h.StageFormat != domain.FormatOpenQualifier
}
