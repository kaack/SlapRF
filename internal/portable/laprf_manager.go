package portable

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"slaprf/internal/domain"
	"slaprf/internal/firmware"
	"slaprf/internal/laprf"
	laprfusb "slaprf/internal/laprf/usb"
	"slaprf/internal/storage"
	"slaprf/internal/tracker"
)

const (
	kvLapRFTargetsKey    = "hw.laprf_targets"
	kvLapRFUSBTargetsKey = "hw.laprf_usb_targets"
)

// SavedLapRFTarget persists a configured physical LapRF 8-Way link in `BoltStore`.
type SavedLapRFTarget struct {
	TimerID   uint8  `json:"timerId"`
	Label     string `json:"label"`
	Transport string `json:"transport"` // "ethernet" | "usb"
	Host      string `json:"host,omitempty"`
	Port      int    `json:"port,omitempty"`
	PortName  string `json:"portName,omitempty"`
}

// LapRFDiagSnapshot matches `LapRFClientDiagSnapshot` in `web/src/services/laprf_hardware_link.ts`.
type LapRFDiagSnapshot struct {
	TimerID              uint8                         `json:"timerId"`
	Label                string                        `json:"label"`
	Transport            string                        `json:"transport"` // "ethernet" | "usb"
	Endpoint             string                        `json:"endpoint"`
	Connected            bool                          `json:"connected"`
	VoltageMv            uint16                        `json:"voltageMv"`
	GateArmed            bool                          `json:"gateArmed"`
	GateState            uint8                         `json:"gateState"`
	RTCSynced            bool                          `json:"rtcSynced"`
	RTCOffsetMs          float64                       `json:"rtcOffsetMs"`
	FramesRx             uint64                        `json:"framesRx"`
	PassingsRx           uint64                        `json:"passingsRx"`
	DetectionCount       uint32                        `json:"detectionCount"`
	DecodeErrors         uint64                        `json:"decodeErrors,omitempty"`
	SlotRSSI             [domain.MaxPilotSlots]float32 `json:"slotRssi"`
	SlotBaseFloors       [domain.MaxPilotSlots]float32 `json:"slotBaseFloors,omitempty"`
	SlotFreqsMHz         [domain.MaxPilotSlots]uint16  `json:"slotFreqsMhz,omitempty"`
	SlotThresholds       [domain.MaxPilotSlots]float32 `json:"slotThresholds,omitempty"`
	DeviceSlotFreqsMHz   [domain.MaxPilotSlots]uint16  `json:"deviceSlotFreqsMhz,omitempty"`
	DeviceSlotThresholds [domain.MaxPilotSlots]float32 `json:"deviceSlotThresholds,omitempty"`
	LastError            string                        `json:"lastError,omitempty"`
	ScanLive             bool                          `json:"scanLive,omitempty"`
	LastScan             *domain.RHScanPass            `json:"lastScan,omitempty"`
}

type laprfManagedSession struct {
	target              SavedLapRFTarget
	endpoint            string
	client              *laprf.Client
	cancel              context.CancelFunc
	mu                  sync.Mutex
	syncMu              sync.Mutex
	scanRunMu           sync.Mutex
	connected           bool
	lastErr             string
	scanActive          bool
	scanLive            bool
	scanCancel          context.CancelFunc
	scanSeq             uint64
	lastScan            *domain.RHScanPass
	slotFloorBias       [domain.MaxPilotSlots]float32
	hasFloorBias        bool
	appliedScanBins     [domain.MaxPilotSlots]uint16
	hasAppliedBins      bool
	slotBaseFloor       [domain.MaxPilotSlots]float32
	hasSlotFloor        [domain.MaxPilotSlots]bool
	recentMaxRSSI       [domain.MaxPilotSlots]float32
	floorCalibratedSync bool
	syncPending         bool
	hasSyncedHW         bool
	lastChartSpecs      [domain.MaxPilotSlots]tracker.LapRFSlotHardwareSpec
	lastSyncedSlots     [domain.MaxPilotSlots]laprf.SlotRFConfig
	lastSyncedMinLapMs  uint32
	lastSyncedPeriodMs  uint16
	statusCh            chan [domain.MaxPilotSlots]float32
}

func defaultLapRFLabel(label string, timerID uint8) string {
	unitNum := int(timerID) - 1
	if unitNum < 1 {
		unitNum = 1
	}
	clean := strings.TrimSpace(label)
	lower := strings.ToLower(clean)
	if clean == "" || strings.HasPrefix(lower, "laprf #") || strings.HasPrefix(lower, "laprf (") {
		return fmt.Sprintf("L%d", unitNum)
	}
	return clean
}

func (s *laprfManagedSession) isUSB() bool {
	return strings.EqualFold(strings.TrimSpace(s.target.Transport), "usb")
}

type laprfEngineSub struct {
	onSync func()
}

func (s *laprfEngineSub) OnTelemetryFrame(domain.TimerTelemetryFrame)                     {}
func (s *laprfEngineSub) OnGateCrossing(domain.GateCrossingEvent)                         {}
func (s *laprfEngineSub) OnDetectionFiltered(domain.FilteredDetection)                    {}
func (s *laprfEngineSub) OnLapCompleted(domain.LapRecord, []domain.PilotTrackSummary)     {}
func (s *laprfEngineSub) OnPracticeUpdated(domain.PracticeManagerState) { s.trigger() }
func (s *laprfEngineSub) OnRaceUpdated(domain.RaceTournamentState, domain.EventManagerState, *domain.RaceAnnouncement) {
	s.trigger()
}
func (s *laprfEngineSub) OnConfigUpdated([]domain.PilotSlot, []domain.TrackGate) { s.trigger() }
func (s *laprfEngineSub) OnArmChanged(bool)                                      { s.trigger() }
func (s *laprfEngineSub) trigger() {
	if s.onSync != nil {
		s.onSync()
	}
}

type laprfManager struct {
	engine    *tracker.Engine
	targetEng atomic.Pointer[tracker.Engine]
	store     *storage.BoltStore
	openPort firmware.SerialOpener
	logf     func(string, ...any)
	onDirty  func()

	mu         sync.RWMutex
	sessions   map[uint8]*laprfManagedSession
	simMode    bool
	activeMode domain.TimingHardwareMode
	stopCh     chan struct{}
	stopOnce   sync.Once
}

func newLapRFManager(engine *tracker.Engine, store *storage.BoltStore, openPort firmware.SerialOpener, logf func(string, ...any), onDirty func()) *laprfManager {
	if openPort == nil {
		openPort = laprfusb.DefaultOpener()
	}
	m := &laprfManager{
		engine:   engine,
		store:    store,
		openPort: openPort,
		logf:     logf,
		onDirty:  onDirty,
		sessions: make(map[uint8]*laprfManagedSession),
		stopCh:   make(chan struct{}),
	}
	engine.Subscribe(&laprfEngineSub{onSync: m.SyncAll})

	go func() {
		ticker := time.NewTicker(2 * time.Second)
		defer ticker.Stop()
		ticks := 0
		for {
			select {
			case <-m.stopCh:
				return
			case <-ticker.C:
				ticks++
				m.mu.RLock()
				if m.simMode {
					m.mu.RUnlock()
					continue
				}
				list := make([]*laprfManagedSession, 0, len(m.sessions))
				for _, sess := range m.sessions {
					list = append(list, sess)
				}
				m.mu.RUnlock()

				for _, sess := range list {
					sess.mu.Lock()
					conn := sess.connected
					sess.mu.Unlock()
					if !conn {
						continue
					}
					st, _, _ := sess.client.Snapshot()
					if !st.RTCSynced || ticks%5 == 0 {
						sess.client.RequestTimeSync()
					}
				}
			}
		}
	}()

	return m
}

func (m *laprfManager) SetTargetEngine(eng *tracker.Engine) {
	if eng != nil {
		m.targetEng.Store(eng)
	} else {
		m.targetEng.Store(m.engine)
	}
}

func (m *laprfManager) eng() *tracker.Engine {
	if p := m.targetEng.Load(); p != nil {
		return p
	}
	return m.engine
}

func (m *laprfManager) close() {
	m.stopOnce.Do(func() {
		close(m.stopCh)
	})
	m.mu.Lock()
	list := make([]*laprfManagedSession, 0, len(m.sessions))
	for _, s := range m.sessions {
		list = append(list, s)
	}
	m.sessions = make(map[uint8]*laprfManagedSession)
	m.mu.Unlock()
	for _, s := range list {
		s.cancel()
	}
}

func (m *laprfManager) RestorePersistedTargets(simMode bool) {
	m.reconcile(simMode, true)
}

func (m *laprfManager) SetSimMode(simRunning bool) {
	m.reconcile(simRunning, true)
}

// Reconcile suspends inactive LapRF Network (`hw.laprf_targets`) or LapRF USB
// (`hw.laprf_usb_targets`) sessions whenever `simRunning` or `engine.TimingHardwareMode()` changes.
func (m *laprfManager) Reconcile(simRunning bool) {
	m.reconcile(simRunning, false)
}

func (m *laprfManager) reconcile(simRunning bool, restoreSaved bool) {
	hwMode := domain.NormalizeTimingHardwareMode(m.eng().TimingHardwareMode())
	wantActive := !simRunning && domain.IsLapRFMode(hwMode)

	m.mu.Lock()
	prevSim := m.simMode
	prevMode := m.activeMode
	m.simMode = simRunning
	if !wantActive {
		m.activeMode = ""
		m.mu.Unlock()
		if prevMode != "" || (!prevSim && simRunning) {
			m.stopActiveSessionsWithoutForgetting()
		}
		return
	}
	if prevMode == hwMode && !prevSim {
		m.mu.Unlock()
		return
	}
	m.activeMode = hwMode
	m.mu.Unlock()

	m.stopActiveSessionsWithoutForgetting()
	if !restoreSaved || m.store == nil {
		return
	}
	kvKey := kvLapRFTargetsKey
	if hwMode == domain.HardwareModeLapRFUSB {
		kvKey = kvLapRFUSBTargetsKey
	}
	var saved []SavedLapRFTarget
	if ok, err := m.store.GetJSON(kvKey, &saved); err == nil && ok {
		for _, tgt := range saved {
			t := tgt
			if hwMode == domain.HardwareModeLapRFUSB {
				t.Transport = "usb"
			} else {
				t.Transport = "ethernet"
			}
			go func() {
				_, _ = m.Connect(t)
			}()
		}
	}
}

func (m *laprfManager) stopActiveSessionsWithoutForgetting() {
	m.mu.Lock()
	list := make([]*laprfManagedSession, 0, len(m.sessions))
	for _, s := range m.sessions {
		list = append(list, s)
	}
	m.sessions = make(map[uint8]*laprfManagedSession)
	m.mu.Unlock()
	for _, s := range list {
		s.mu.Lock()
		if s.scanCancel != nil {
			s.scanCancel()
			s.scanCancel = nil
		}
		s.mu.Unlock()
		s.cancel()
		m.eng().SetDetectedTimerOnline(s.target.TimerID, false)
	}
}

func (m *laprfManager) persistTargetsForMode(isUSB bool) {
	if m.store == nil {
		return
	}
	m.mu.RLock()
	out := make([]SavedLapRFTarget, 0, len(m.sessions))
	for _, s := range m.sessions {
		if s.isUSB() == isUSB {
			out = append(out, s.target)
		}
	}
	m.mu.RUnlock()
	sort.Slice(out, func(i, j int) bool { return out[i].TimerID < out[j].TimerID })
	if isUSB {
		_ = m.store.PutJSON(kvLapRFUSBTargetsKey, out)
	} else {
		_ = m.store.PutJSON(kvLapRFTargetsKey, out)
	}
}

func translateLapRFChartThresholdToHardware(chartThr float32, slotFloor float32, hasFloor bool) float32 {
	if chartThr <= 0 {
		chartThr = domain.DefaultLapRFThreshold
	}
	// Physical LapRF 8-Way STATUS_RSSI (0x22 in 0xDA0A) includes each RX5808/RTC6715 module's DC
	// base level (~740..980 ADC counts), whereas RF_THRESHOLD (0x23 in 0xDA02) is evaluated by the
	// STM32 detector as peak height ABOVE that receiver's base level. When the user positions the
	// threshold line on the raw STATUS_RSSI chart above the tracked receiver baseline, subtract the
	// slot's quiet baseline so hardware 0xDA09 triggers at the exact green line drawn on the chart.
	if hasFloor && slotFloor > 450 && chartThr > slotFloor+120 {
		delta := float32(math.Round(float64(chartThr - slotFloor)))
		if delta < 150 {
			delta = 150
		} else if delta > 3000 {
			delta = 3000
		}
		return delta
	}
	return chartThr
}

func (m *laprfManager) scheduleSync(sess *laprfManagedSession) {
	sess.mu.Lock()
	if sess.syncPending {
		sess.mu.Unlock()
		return
	}
	sess.syncPending = true
	sess.mu.Unlock()

	go func() {
		time.Sleep(50 * time.Millisecond)
		sess.mu.Lock()
		sess.syncPending = false
		sess.mu.Unlock()
		m.syncOne(sess)
	}()
}

func (m *laprfManager) syncOne(sess *laprfManagedSession) {
	sess.syncMu.Lock()
	defer sess.syncMu.Unlock()

	sess.mu.Lock()
	isConn := sess.connected
	scanning := sess.scanActive
	if !scanning {
		sess.hasAppliedBins = false
	}
	floors := sess.slotBaseFloor
	hasFloors := sess.hasSlotFloor
	hasSynced := sess.hasSyncedHW
	lastChart := sess.lastChartSpecs
	lastSlots := sess.lastSyncedSlots
	lastMinLap := sess.lastSyncedMinLapMs
	lastPeriod := sess.lastSyncedPeriodMs
	sess.mu.Unlock()
	if !isConn || scanning {
		return
	}

	specs := m.eng().ActiveLapRFSlotSpecs(sess.target.TimerID)
	var slots [domain.MaxPilotSlots]laprf.SlotRFConfig
	for i := 0; i < domain.MaxPilotSlots; i++ {
		hwThr := translateLapRFChartThresholdToHardware(specs[i].Threshold, floors[i], hasFloors[i])
		slots[i] = laprf.SlotRFConfig{
			Enabled:      specs[i].Enabled,
			Band:         specs[i].Band,
			Channel:      specs[i].Channel,
			FrequencyMHz: specs[i].FrequencyMHz,
			Threshold:    hwThr,
			Gain:         specs[i].Gain,
		}
	}
	rules := m.eng().Rules()
	minLapMs := uint32(math.Round(rules.MinLapSec * 1000.0))
	if minLapMs < 1000 {
		minLapMs = 1000
	}
	statusPeriodMs := uint16(20) // 50 Hz live RSSI over Ethernet
	if sess.isUSB() {
		statusPeriodMs = 50 // 20 Hz over 115200-baud USB serial
	}

	chartChanged := specs != lastChart
	slotsChanged := !hasSynced || chartChanged
	if !slotsChanged {
		for i := 0; i < domain.MaxPilotSlots; i++ {
			if slots[i].Enabled != lastSlots[i].Enabled ||
				slots[i].FrequencyMHz != lastSlots[i].FrequencyMHz ||
				slots[i].Gain != lastSlots[i].Gain ||
				math.Abs(float64(slots[i].Threshold-lastSlots[i].Threshold)) >= 20 {
				slotsChanged = true
				break
			}
		}
	}
	settingsChanged := !hasSynced || minLapMs != lastMinLap || statusPeriodMs != lastPeriod
	if !slotsChanged && !settingsChanged {
		return
	}

	if slotsChanged {
		sess.client.SyncRFSetup(slots)
		time.Sleep(25 * time.Millisecond)
	}
	if settingsChanged {
		sess.client.SyncSettings(minLapMs, statusPeriodMs)
		time.Sleep(25 * time.Millisecond)
	}
	// Allow the 8 RTC6715 PLLs & analog RSSI filters to settle before arming STATE_CTRL (0xDA04),
	// matching FPVTrackside's 200 ms settle delay in StartDetection.
	time.Sleep(180 * time.Millisecond)
	sess.client.SetArmed(true)
	time.Sleep(25 * time.Millisecond)
	sess.client.RequestRFSetup()

	sess.mu.Lock()
	sess.hasSyncedHW = true
	sess.lastChartSpecs = specs
	sess.lastSyncedSlots = slots
	sess.lastSyncedMinLapMs = minLapMs
	sess.lastSyncedPeriodMs = statusPeriodMs
	sess.mu.Unlock()
}

func (m *laprfManager) SyncAll() {
	m.mu.RLock()
	list := make([]*laprfManagedSession, 0, len(m.sessions))
	for _, s := range m.sessions {
		list = append(list, s)
	}
	m.mu.RUnlock()
	for _, s := range list {
		m.scheduleSync(s)
	}
}

func (m *laprfManager) Connect(req SavedLapRFTarget) (LapRFDiagSnapshot, error) {
	hwMode := domain.NormalizeTimingHardwareMode(m.eng().TimingHardwareMode())
	transport := strings.ToLower(strings.TrimSpace(req.Transport))
	if transport == "" {
		if req.PortName != "" || hwMode == domain.HardwareModeLapRFUSB {
			transport = "usb"
		} else {
			transport = "ethernet"
		}
	}
	req.Transport = transport

	var endpoint string
	if transport == "usb" {
		req.PortName = strings.TrimSpace(req.PortName)
		if req.PortName == "" {
			return LapRFDiagSnapshot{}, errors.New("missing USB portName for LapRF 8-Way")
		}
		endpoint = req.PortName
	} else {
		req.Host = strings.TrimSpace(req.Host)
		if req.Port <= 0 {
			req.Port = DefaultLapRFPort
		}
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		addr, err := resolveAllowedLapRFAddr(ctx, req.Host, req.Port, true)
		cancel()
		if err != nil {
			return LapRFDiagSnapshot{}, err
		}
		endpoint = addr
	}

	// Deduplicate by transport + endpoint so clicking Connect twice on the same LapRF IP:port
	// (or USB port) reuses the existing timerId/session instead of spawning duplicate cards & sockets.
	m.mu.RLock()
	var existing *laprfManagedSession
	for _, s := range m.sessions {
		if s.target.Transport == transport && strings.EqualFold(s.endpoint, endpoint) {
			existing = s
			break
		}
	}
	m.mu.RUnlock()
	if existing != nil {
		existing.mu.Lock()
		alreadyConnected := existing.connected
		existing.mu.Unlock()
		if alreadyConnected {
			return m.snapshotOne(existing), nil
		}
		req.TimerID = existing.target.TimerID
	}

	targetMode := domain.HardwareModeLapRF
	if transport == "usb" {
		targetMode = domain.HardwareModeLapRFUSB
	}
	if !m.simMode && m.eng().TimingHardwareMode() != targetMode {
		m.eng().SetTimingHardwareMode(targetMode, false)
	}

	rawLabel := strings.TrimSpace(req.Label)
	assignedID := m.eng().EnsureLapRFTimerRegistered(req.TimerID, rawLabel, 0, true)
	label := defaultLapRFLabel(rawLabel, assignedID)
	req.TimerID = assignedID
	req.Label = label

	// Replace any existing session on this timerId
	m.mu.Lock()
	if prev := m.sessions[assignedID]; prev != nil {
		prev.mu.Lock()
		if prev.scanCancel != nil {
			prev.scanCancel()
		}
		prev.mu.Unlock()
		prev.cancel()
	}
	ctx, cancel := context.WithCancel(context.Background())
	sess := &laprfManagedSession{
		target:   req,
		endpoint: endpoint,
		cancel:   cancel,
		statusCh: make(chan [domain.MaxPilotSlots]float32, 4),
	}
	sess.client = laprf.NewClient(laprf.ClientHooks{
		NowUs: m.eng().NowUs,
		Logf:  m.logf,
		OnStatus: func(ev laprf.ClientStatusEvent) {
			needFloorResync := false
			sess.mu.Lock()
			scanning := sess.scanActive
			if !scanning {
				anyPhysicalFloor := false
				for i := 0; i < domain.MaxPilotSlots; i++ {
					val := ev.SlotRSSI[i]
					if val < 150 {
						continue
					}
					floor := sess.slotBaseFloor[i]
					if !sess.hasSlotFloor[i] {
						initFloor := val
						if initFloor > 1100 {
							initFloor = 920
						}
						sess.slotBaseFloor[i] = initFloor
						sess.hasSlotFloor[i] = true
						sess.recentMaxRSSI[i] = val
						floor = initFloor
					} else {
						if val < floor {
							floor += 0.25 * (val - floor)
						} else if val < floor+60 && floor < 1080 {
							floor += 0.005 * (val - floor)
						}
						sess.slotBaseFloor[i] = floor
						if val >= sess.recentMaxRSSI[i] {
							sess.recentMaxRSSI[i] = val
						} else {
							sess.recentMaxRSSI[i] = floor + (sess.recentMaxRSSI[i]-floor)*0.96
						}
					}
					if floor > 450 {
						anyPhysicalFloor = true
					}
				}
				if anyPhysicalFloor && !sess.floorCalibratedSync {
					sess.floorCalibratedSync = true
					needFloorResync = true
				}
			}
			sess.mu.Unlock()
			if scanning {
				select {
				case sess.statusCh <- ev.SlotRSSI:
				default:
					select {
					case <-sess.statusCh:
					default:
					}
					select {
					case sess.statusCh <- ev.SlotRSSI:
					default:
					}
				}
				return
			}
			if needFloorResync {
				m.scheduleSync(sess)
			}
			m.eng().IngestExternalLapRFStatus(assignedID, label, ev.VoltageMv, ev.SlotRSSI)
		},
		OnPassing: func(ev laprf.ClientPassingEvent) {
			sess.mu.Lock()
			scanning := sess.scanActive
			var slotFloor float32
			var hasFloor bool
			var recentMax float32
			if ev.SlotIndex >= 1 && ev.SlotIndex <= domain.MaxPilotSlots {
				slotFloor = sess.slotBaseFloor[ev.SlotIndex-1]
				hasFloor = sess.hasSlotFloor[ev.SlotIndex-1]
				recentMax = sess.recentMaxRSSI[ev.SlotIndex-1]
			}
			sess.mu.Unlock()
			if scanning {
				return
			}
			chartPeak := ev.PeakHeight
			if hasFloor && slotFloor > 450 && ev.PeakHeight > 0 {
				withFloor := ev.PeakHeight + slotFloor
				if recentMax > slotFloor+100 {
					if math.Abs(float64(withFloor-recentMax)) < math.Abs(float64(ev.PeakHeight-recentMax)) {
						chartPeak = withFloor
					}
				} else if ev.PeakHeight < slotFloor+200 {
					chartPeak = withFloor
				}
			}
			m.eng().InjectExternalLapRFCrossing(
				assignedID,
				ev.SlotIndex,
				ev.HostTimeUs,
				chartPeak,
				ev.PassingNumber,
			)
		},
	})
	m.sessions[assignedID] = sess
	if !m.simMode {
		if transport == "usb" {
			m.activeMode = domain.HardwareModeLapRFUSB
		} else {
			m.activeMode = domain.HardwareModeLapRF
		}
	}
	m.mu.Unlock()

	m.persistTargetsForMode(transport == "usb")
	if m.onDirty != nil {
		m.onDirty()
	}

	firstAttemptDone := make(chan error, 1)
	go m.runSessionLoop(ctx, sess, firstAttemptDone)

	select {
	case err := <-firstAttemptDone:
		if err != nil {
			return m.snapshotOne(sess), err
		}
	case <-time.After(3500 * time.Millisecond):
	}
	return m.snapshotOne(sess), nil
}

func (m *laprfManager) runSessionLoop(ctx context.Context, sess *laprfManagedSession, firstDone chan<- error) {
	first := true
	reportFirst := func(err error) {
		if first {
			first = false
			select {
			case firstDone <- err:
			default:
			}
		}
	}

	backoff := 1500 * time.Millisecond
	for {
		if ctx.Err() != nil {
			reportFirst(ctx.Err())
			return
		}
		var runErr error
		if sess.target.Transport == "usb" {
			runErr = m.runUSBConnOnce(ctx, sess, reportFirst)
		} else {
			runErr = m.runTCPConnOnce(ctx, sess, reportFirst)
		}
		m.eng().SetDetectedTimerOnline(sess.target.TimerID, false)
		sess.mu.Lock()
		sess.connected = false
		if runErr != nil && ctx.Err() == nil {
			sess.lastErr = runErr.Error()
		}
		sess.mu.Unlock()
		reportFirst(runErr)

		select {
		case <-ctx.Done():
			return
		case <-time.After(backoff):
			if backoff < 5*time.Second {
				backoff += 1 * time.Second
			}
		}
	}
}

func (m *laprfManager) runTCPConnOnce(ctx context.Context, sess *laprfManagedSession, reportFirst func(error)) error {
	dialCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	var d net.Dialer
	conn, err := d.DialContext(dialCtx, "tcp", sess.endpoint)
	cancel()
	if err != nil {
		return err
	}
	defer conn.Close()
	if tc, ok := conn.(*net.TCPConn); ok {
		_ = tc.SetNoDelay(true)
		_ = tc.SetKeepAlive(true)
		_ = tc.SetKeepAlivePeriod(15 * time.Second)
	}

	go func() {
		<-ctx.Done()
		_ = conn.Close()
	}()

	var writeMu sync.Mutex
	sess.client.SetSend(func(wire []byte) {
		writeMu.Lock()
		defer writeMu.Unlock()
		_ = conn.SetWriteDeadline(time.Now().Add(tcpWriteTimeout))
		_, _ = conn.Write(wire)
	})

	sess.mu.Lock()
	sess.connected = true
	sess.lastErr = ""
	sess.hasSyncedHW = false
	sess.floorCalibratedSync = false
	sess.mu.Unlock()
	m.eng().SetDetectedTimerOnline(sess.target.TimerID, true)
	m.logf("[LapRF 8-Way] Connected to %s (%s)", sess.endpoint, sess.target.Label)
	reportFirst(nil)

	sess.client.RequestTimeSync()
	go m.syncOne(sess)

	connCtx, cancelConn := context.WithCancel(ctx)
	defer cancelConn()
	go func() {
		// Fast retry if the initial 0xDA0C was dropped during the initial RF-setup burst.
		select {
		case <-connCtx.Done():
			return
		case <-time.After(1200 * time.Millisecond):
			if st, _, _ := sess.client.Snapshot(); !st.RTCSynced {
				sess.client.RequestTimeSync()
			}
		}
		ticker := time.NewTicker(30 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-connCtx.Done():
				return
			case <-ticker.C:
				sess.client.RequestTimeSync()
			}
		}
	}()

	buf := make([]byte, 4096)
	for {
		_ = conn.SetReadDeadline(time.Now().Add(6 * time.Second))
		n, rErr := conn.Read(buf)
		if n > 0 {
			sess.client.Feed(buf[:n])
		}
		if rErr != nil {
			return rErr
		}
	}
}

func (m *laprfManager) runUSBConnOnce(ctx context.Context, sess *laprfManagedSession, reportFirst func(error)) error {
	port, err := m.openPort(sess.target.PortName, 115200)
	if err != nil {
		return err
	}
	defer port.Close()
	_ = port.SetDTR(true)
	_ = port.SetRTS(true)
	_ = port.SetReadTimeout(200 * time.Millisecond)

	var writeMu sync.Mutex
	sess.client.SetSend(func(wire []byte) {
		writeMu.Lock()
		defer writeMu.Unlock()
		_, _ = port.Write(wire)
	})

	sess.mu.Lock()
	sess.connected = true
	sess.lastErr = ""
	sess.hasSyncedHW = false
	sess.floorCalibratedSync = false
	sess.mu.Unlock()
	m.eng().SetDetectedTimerOnline(sess.target.TimerID, true)
	m.logf("[LapRF 8-Way USB] Connected to %s (%s)", sess.target.PortName, sess.target.Label)
	reportFirst(nil)

	sess.client.RequestTimeSync()
	go m.syncOne(sess)

	connCtx, cancelConn := context.WithCancel(ctx)
	defer cancelConn()
	go func() {
		// Fast retry if the initial 0xDA0C was dropped during the initial RF-setup burst.
		select {
		case <-connCtx.Done():
			return
		case <-time.After(1200 * time.Millisecond):
			if st, _, _ := sess.client.Snapshot(); !st.RTCSynced {
				sess.client.RequestTimeSync()
			}
		}
		ticker := time.NewTicker(30 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-connCtx.Done():
				return
			case <-ticker.C:
				sess.client.RequestTimeSync()
			}
		}
	}()

	buf := make([]byte, 4096)
	for {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		n, rErr := port.Read(buf)
		if n > 0 {
			sess.client.Feed(buf[:n])
		}
		if rErr != nil {
			if strings.Contains(strings.ToLower(rErr.Error()), "timeout") {
				continue
			}
			return rErr
		}
	}
}

func (m *laprfManager) Disconnect(timerID uint8) {
	m.mu.Lock()
	sess := m.sessions[timerID]
	delete(m.sessions, timerID)
	m.mu.Unlock()
	isUSB := m.eng().TimingHardwareMode() == domain.HardwareModeLapRFUSB
	if sess != nil {
		isUSB = sess.isUSB()
		sess.mu.Lock()
		if sess.scanCancel != nil {
			sess.scanCancel()
			sess.scanCancel = nil
		}
		sess.mu.Unlock()
		sess.cancel()
	}
	m.eng().SetDetectedTimerOnline(timerID, false)
	m.persistTargetsForMode(isUSB)
	if m.onDirty != nil {
		m.onDirty()
	}
}

func (m *laprfManager) snapshotOne(sess *laprfManagedSession) LapRFDiagSnapshot {
	st, frx, prx := sess.client.Snapshot()
	devSlots, hasDevSlots, decErrs := sess.client.DeviceSlotsSnapshot()
	specs := m.eng().ActiveLapRFSlotSpecs(sess.target.TimerID)
	var freqs [domain.MaxPilotSlots]uint16
	var thresholds [domain.MaxPilotSlots]float32
	var devFreqs [domain.MaxPilotSlots]uint16
	var devThresholds [domain.MaxPilotSlots]float32
	for i := 0; i < domain.MaxPilotSlots; i++ {
		if specs[i].Enabled {
			freqs[i] = specs[i].FrequencyMHz
			thresholds[i] = specs[i].Threshold
		}
		if hasDevSlots && devSlots[i].Enabled {
			devFreqs[i] = devSlots[i].FrequencyMHz
			devThresholds[i] = devSlots[i].Threshold
		}
	}
	sess.mu.Lock()
	conn := sess.connected
	lastErr := sess.lastErr
	scanLive := sess.scanLive
	baseFloors := sess.slotBaseFloor
	var scanCopy *domain.RHScanPass
	if sess.lastScan != nil {
		vals := make([]float32, len(sess.lastScan.Values))
		copy(vals, sess.lastScan.Values)
		cp := *sess.lastScan
		cp.Values = vals
		scanCopy = &cp
	}
	sess.mu.Unlock()
	return LapRFDiagSnapshot{
		TimerID:              sess.target.TimerID,
		Label:                defaultLapRFLabel(sess.target.Label, sess.target.TimerID),
		Transport:            sess.target.Transport,
		Endpoint:             sess.endpoint,
		Connected:            conn,
		VoltageMv:            st.VoltageMv,
		GateArmed:            st.GateArmed,
		GateState:            st.GateState,
		RTCSynced:            st.RTCSynced,
		RTCOffsetMs:          math.Round(float64(st.RTCOffsetUs)/100.0) / 10.0,
		FramesRx:             frx,
		PassingsRx:           prx,
		DetectionCount:       st.DetectionCount,
		DecodeErrors:         decErrs,
		SlotRSSI:             st.SlotRSSI,
		SlotBaseFloors:       baseFloors,
		SlotFreqsMHz:         freqs,
		SlotThresholds:       thresholds,
		DeviceSlotFreqsMHz:   devFreqs,
		DeviceSlotThresholds: devThresholds,
		LastError:            lastErr,
		ScanLive:             scanLive,
		LastScan:             scanCopy,
	}
}

func normalizeLapRFScanGrid(startMHz, stopMHz, stepMHz int) (int, int, int) {
	if startMHz < 5180 {
		startMHz = 5180
	}
	if startMHz > 5940 {
		startMHz = 5940
	}
	if stopMHz <= startMHz {
		stopMHz = 5945
	}
	if stopMHz > 5945 {
		stopMHz = 5945
	}
	if stepMHz < 1 {
		stepMHz = 5
	}
	if stepMHz > 50 {
		stepMHz = 50
	}
	for (stopMHz-startMHz)/stepMHz+1 > 160 {
		stepMHz++
	}
	return startMHz, stopMHz, stepMHz
}

func (m *laprfManager) findScanSession(timerID uint8) (*laprfManagedSession, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	if timerID > 0 {
		if s := m.sessions[timerID]; s != nil {
			s.mu.Lock()
			conn := s.connected
			s.mu.Unlock()
			if conn {
				return s, nil
			}
			return nil, fmt.Errorf("LapRF 8-Way timer #%d is offline", timerID)
		}
	}
	for _, s := range m.sessions {
		s.mu.Lock()
		conn := s.connected
		s.mu.Unlock()
		if conn {
			return s, nil
		}
	}
	return nil, errors.New("no connected LapRF 8-Way timer available for spectrum scan")
}

func clampLapRFRssi(v float32) float32 {
	if v < 300 {
		return 300
	}
	if v > 3500 {
		return 3500
	}
	return float32(math.Round(float64(v)))
}

func (m *laprfManager) executeSweepPass(ctx context.Context, sess *laprfManagedSession, startMHz, stopMHz, stepMHz int, isLive bool) (domain.RHScanPass, error) {
	return m.executeSweepPassInternal(ctx, sess, startMHz, stopMHz, stepMHz, isLive, true)
}

func (m *laprfManager) executeSweepPassInternal(ctx context.Context, sess *laprfManagedSession, startMHz, stopMHz, stepMHz int, isLive bool, allowCalib bool) (domain.RHScanPass, error) {
	sess.scanRunMu.Lock()
	defer sess.scanRunMu.Unlock()

	startMHz, stopMHz, stepMHz = normalizeLapRFScanGrid(startMHz, stopMHz, stepMHz)
	bins := make([]uint16, 0, (stopMHz-startMHz)/stepMHz+1)
	for f := startMHz; f <= stopMHz; f += stepMHz {
		bins = append(bins, uint16(f))
	}
	if len(bins) == 0 {
		return domain.RHScanPass{}, errors.New("empty frequency scan range")
	}

	// If scanning an 8-channel single-batch preset (e.g. Raceband R1..R8 simultaneously) before
	// per-slot DC baselines have been measured, run a quick one-time 16-bin baseline calibration.
	sess.mu.Lock()
	needBiasCalib := allowCalib && !sess.hasFloorBias && len(bins) < 2*domain.MaxPilotSlots
	sess.mu.Unlock()
	if needBiasCalib {
		sess.scanRunMu.Unlock()
		_, _ = m.executeSweepPassInternal(ctx, sess, 5630, 5780, 10, false, false)
		sess.scanRunMu.Lock()
	}

	actualStop := int(bins[len(bins)-1])
	rawVals := make([]float32, len(bins))
	alignedVals := make([]float32, len(bins))

	spiSettleDelay := 45 * time.Millisecond
	if sess.isUSB() {
		spiSettleDelay = 65 * time.Millisecond
	}
	tStart := time.Now()

	validMask := make([]bool, len(bins))
	for base := 0; base < len(bins); base += domain.MaxPilotSlots {
		if ctx.Err() != nil {
			return domain.RHScanPass{}, ctx.Err()
		}
		var batch [domain.MaxPilotSlots]laprf.SlotRFConfig
		var batchFreqs [domain.MaxPilotSlots]uint16
		batchLen := len(bins) - base
		if batchLen > domain.MaxPilotSlots {
			batchLen = domain.MaxPilotSlots
		}
		for s := 0; s < domain.MaxPilotSlots; s++ {
			freq := bins[len(bins)-1]
			if s < batchLen {
				freq = bins[base+s]
			}
			batchFreqs[s] = freq
			batch[s] = laprf.SlotRFConfig{
				Enabled:      true,
				Band:         0,
				Channel:      0,
				FrequencyMHz: freq,
				Threshold:    domain.MaxLapRFThreshold,
				Gain:         domain.DefaultLapRFGain,
			}
		}

		// When all bins fit on the 8 parallel receivers (e.g. Raceband R1..R8), only tune once and
		// then stream every incoming 20 Hz STATUS frame concurrently without hopping frequencies!
		sess.mu.Lock()
		sameTuned := len(bins) <= domain.MaxPilotSlots && sess.hasAppliedBins && sess.appliedScanBins == batchFreqs
		sess.mu.Unlock()

		if !sameTuned {
			sess.client.SyncRFSetup(batch)
			sess.mu.Lock()
			sess.appliedScanBins = batchFreqs
			sess.hasAppliedBins = true
			sess.mu.Unlock()

			select {
			case <-ctx.Done():
				return domain.RHScanPass{}, ctx.Err()
			case <-time.After(spiSettleDelay):
			}
			// Drain any pre-settle status frames so we only sample post-PLL-lock readings.
		drainLoop:
			for {
				select {
				case <-sess.statusCh:
				default:
					break drainLoop
				}
			}
		}

		// Strict ACK/frame-paced flow control: never queue another 230-byte 0xDA02 packet
		// until the STM32 delivers a fresh 20 Hz 0xDA0A frame for the current batch.
		var rssi [domain.MaxPilotSlots]float32
		select {
		case <-ctx.Done():
			return domain.RHScanPass{}, ctx.Err()
		case rssi = <-sess.statusCh:
		case <-time.After(850 * time.Millisecond):
			return domain.RHScanPass{}, errors.New("LapRF 8-Way status stream stalled during spectrum sweep")
		}

		sess.mu.Lock()
		hasBias := sess.hasFloorBias
		bias := sess.slotFloorBias
		sess.mu.Unlock()

		for s := 0; s < batchLen; s++ {
			v := rssi[s]
			if v >= 150 {
				validMask[base+s] = true
			} else {
				v = 880
			}
			rawVals[base+s] = v
			adj := v
			if hasBias && validMask[base+s] {
				adj = v - bias[s]
			}
			alignedVals[base+s] = clampLapRFRssi(adj)
		}
		// Never emit Partial:true intermediate chunks — only publish complete atomic passes
		// so all channels update concurrently without left-to-right hopping or waterfall strobing.
	}

	// Compute per-receiver DC baseline alignment (25th-percentile floor per slot -> 8-slot median)
	// so individual RTC6715 analog ADC offsets (~765 vs ~975) produce a flat, comb-free spectrum floor.
	if len(bins) >= 2*domain.MaxPilotSlots {
		var slotP25 [domain.MaxPilotSlots]float32
		var hasSlotP25 [domain.MaxPilotSlots]bool
		sortedFloors := make([]float64, 0, domain.MaxPilotSlots)
		for s := 0; s < domain.MaxPilotSlots; s++ {
			col := make([]float64, 0, len(bins)/domain.MaxPilotSlots+1)
			for idx := s; idx < len(bins); idx += domain.MaxPilotSlots {
				if validMask[idx] {
					col = append(col, float64(rawVals[idx]))
				}
			}
			if len(col) >= 2 {
				sort.Float64s(col)
				p25 := float32(col[len(col)/4])
				slotP25[s] = p25
				hasSlotP25[s] = true
				sortedFloors = append(sortedFloors, float64(p25))
			}
		}
		if len(sortedFloors) >= 4 {
			sort.Float64s(sortedFloors)
			mid := len(sortedFloors) / 2
			medFloor := float32(sortedFloors[mid])
			if len(sortedFloors)%2 == 0 {
				medFloor = float32(0.5 * (sortedFloors[mid-1] + sortedFloors[mid]))
			}

			sess.mu.Lock()
			for s := 0; s < domain.MaxPilotSlots; s++ {
				if !hasSlotP25[s] {
					continue
				}
				nextBias := slotP25[s] - medFloor
				if isLive && sess.hasFloorBias {
					sess.slotFloorBias[s] = sess.slotFloorBias[s]*0.6 + nextBias*0.4
				} else {
					sess.slotFloorBias[s] = nextBias
				}
			}
			sess.hasFloorBias = true
			bias := sess.slotFloorBias
			sess.mu.Unlock()

			for i, v := range rawVals {
				if validMask[i] {
					alignedVals[i] = clampLapRFRssi(v - bias[i%domain.MaxPilotSlots])
				}
			}
		}
	}

	if !allowCalib {
		return domain.RHScanPass{}, nil
	}

	passMs := int(time.Since(tStart).Milliseconds())
	if passMs < 1 {
		passMs = 1
	}

	sess.mu.Lock()
	sess.scanSeq++
	pass := domain.RHScanPass{
		Seq:     sess.scanSeq,
		Start:   startMHz,
		Stop:    actualStop,
		Step:    stepMHz,
		PassMs:  passMs,
		Live:    isLive,
		Partial: false,
		Values:  alignedVals,
	}
	sess.lastScan = &pass
	sess.mu.Unlock()
	return pass, nil
}

func (m *laprfManager) RunScanOnce(ctx context.Context, timerID uint8, startMHz, stopMHz, stepMHz int) (domain.RHScanPass, error) {
	sess, err := m.findScanSession(timerID)
	if err != nil {
		return domain.RHScanPass{}, err
	}
	sess.mu.Lock()
	if sess.scanCancel != nil {
		sess.scanCancel()
		sess.scanCancel = nil
	}
	sess.scanLive = false
	sess.scanActive = true
	sess.hasAppliedBins = false
	sess.mu.Unlock()

	var sweepErr error
	defer func() {
		sess.mu.Lock()
		sess.scanActive = false
		sess.hasSyncedHW = false
		sess.mu.Unlock()
		if sweepErr == nil {
			m.syncOne(sess)
		}
	}()

	var pass domain.RHScanPass
	pass, sweepErr = m.executeSweepPass(ctx, sess, startMHz, stopMHz, stepMHz, false)
	return pass, sweepErr
}

func (m *laprfManager) SetScanLive(timerID uint8, active bool, startMHz, stopMHz, stepMHz int) error {
	if !active {
		m.mu.RLock()
		list := make([]*laprfManagedSession, 0, len(m.sessions))
		for _, s := range m.sessions {
			if timerID == 0 || s.target.TimerID == timerID {
				list = append(list, s)
			}
		}
		m.mu.RUnlock()
		for _, s := range list {
			s.mu.Lock()
			wasActive := s.scanActive || s.scanLive
			if s.scanCancel != nil {
				s.scanCancel()
				s.scanCancel = nil
			}
			s.scanLive = false
			s.scanActive = false
			s.hasSyncedHW = false
			s.mu.Unlock()
			if wasActive {
				m.syncOne(s)
			}
		}
		return nil
	}

	sess, err := m.findScanSession(timerID)
	if err != nil {
		return err
	}
	sess.mu.Lock()
	if sess.scanCancel != nil {
		sess.scanCancel()
	}
	scanCtx, scanCancel := context.WithCancel(context.Background())
	sess.scanCancel = scanCancel
	sess.scanActive = true
	sess.scanLive = true
	sess.hasAppliedBins = false
	sess.mu.Unlock()

	go func() {
		stalled := false
		defer func() {
			sess.mu.Lock()
			sess.scanActive = false
			sess.scanLive = false
			sess.hasAppliedBins = false
			sess.hasSyncedHW = false
			sess.mu.Unlock()
			if !stalled {
				m.syncOne(sess)
			}
		}()
		for {
			if scanCtx.Err() != nil {
				return
			}
			sess.mu.Lock()
			conn := sess.connected
			stillLive := sess.scanLive
			sess.mu.Unlock()
			if !conn || !stillLive {
				return
			}
			if _, err := m.executeSweepPass(scanCtx, sess, startMHz, stopMHz, stepMHz, true); err != nil {
				if scanCtx.Err() == nil {
					stalled = true
				}
				return
			}
			select {
			case <-scanCtx.Done():
				return
			case <-time.After(15 * time.Millisecond):
			}
		}
	}()
	return nil
}

func (m *laprfManager) Snapshots() []LapRFDiagSnapshot {
	wantUSB := m.eng().TimingHardwareMode() == domain.HardwareModeLapRFUSB
	m.mu.RLock()
	out := make([]LapRFDiagSnapshot, 0, len(m.sessions))
	for _, s := range m.sessions {
		if domain.IsLapRFMode(m.eng().TimingHardwareMode()) && s.isUSB() != wantUSB {
			continue
		}
		out = append(out, m.snapshotOne(s))
	}
	m.mu.RUnlock()
	sort.Slice(out, func(i, j int) bool { return out[i].TimerID < out[j].TimerID })
	return out
}

// --- HTTP Handlers ---

func (s *Server) laprfMgrFor(r *http.Request) *laprfManager {
	if s.wantRefManager(r) && s.refLaprfMgr != nil {
		return s.refLaprfMgr
	}
	return s.laprfMgr
}

func (s *Server) handleLapRFStatus(w http.ResponseWriter, r *http.Request) {
	if !s.isAllowedOrigin(r) {
		http.Error(w, "forbidden origin", http.StatusForbidden)
		return
	}
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	mgr := s.laprfMgrFor(r)
	kvKey := kvLapRFTargetsKey
	if mgr.eng().TimingHardwareMode() == domain.HardwareModeLapRFUSB {
		kvKey = kvLapRFUSBTargetsKey
	}
	var saved []SavedLapRFTarget
	if s.store != nil {
		_, _ = s.store.GetJSON(kvKey, &saved)
	}
	if saved == nil {
		saved = []SavedLapRFTarget{}
	}
	for i := range saved {
		saved[i].Label = defaultLapRFLabel(saved[i].Label, saved[i].TimerID)
	}
	res := map[string]any{
		"connections":  mgr.Snapshots(),
		"savedTargets": saved,
	}
	if !isRefRole(r) && s.refLaprfMgr != nil {
		res["refConnections"] = s.refLaprfMgr.Snapshots()
	}
	writeJSONNoStore(w, http.StatusOK, res)
}

func (s *Server) handleLapRFSessionAction(w http.ResponseWriter, r *http.Request) {
	if !s.isAllowedOrigin(r) {
		http.Error(w, "forbidden origin", http.StatusForbidden)
		return
	}
	rawVal := strings.TrimSpace(r.PathValue("timerId"))
	idStr, action, hasColon := strings.Cut(rawVal, ":")
	if !hasColon {
		w.Header().Set("Allow", "DELETE")
		writeJSONNoStore(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	tid, err := strconv.Atoi(strings.TrimSpace(idStr))
	if err != nil || tid < 0 || tid > 255 {
		writeJSONNoStore(w, http.StatusBadRequest, map[string]any{"error": "invalid timerId"})
		return
	}
	timerID := uint8(tid)

	switch action {
	case "scan":
		var req struct {
			Mode  string `json:"mode"` // "once" | "live" | "stop"
			Start int    `json:"start"`
			Stop  int    `json:"stop"`
			Step  int    `json:"step"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSONNoStore(w, http.StatusBadRequest, map[string]any{"error": "invalid JSON body"})
			return
		}
		switch strings.ToLower(strings.TrimSpace(req.Mode)) {
		case "once":
			ctx, cancel := context.WithTimeout(r.Context(), 12*time.Second)
			defer cancel()
			pass, err := s.laprfMgr.RunScanOnce(ctx, timerID, req.Start, req.Stop, req.Step)
			if err != nil {
				writeJSONNoStore(w, http.StatusBadGateway, map[string]any{"error": err.Error()})
				return
			}
			s.appLog.Infof("[LapRF] Spectrum scan mode=once on timer=#%d (%d..%d MHz)", timerID, pass.Start, pass.Stop)
			writeJSONNoStore(w, http.StatusOK, map[string]any{"ok": true, "scan": pass})
		case "live":
			if err := s.laprfMgr.SetScanLive(timerID, true, req.Start, req.Stop, req.Step); err != nil {
				writeJSONNoStore(w, http.StatusBadGateway, map[string]any{"error": err.Error()})
				return
			}
			s.appLog.Infof("[LapRF] Spectrum scan mode=live on timer=#%d (%d..%d MHz)", timerID, req.Start, req.Stop)
			writeJSONNoStore(w, http.StatusOK, map[string]any{"ok": true, "scanLive": true})
		case "stop":
			if err := s.laprfMgr.SetScanLive(timerID, false, req.Start, req.Stop, req.Step); err != nil {
				writeJSONNoStore(w, http.StatusBadGateway, map[string]any{"error": err.Error()})
				return
			}
			s.appLog.Infof("[LapRF] Spectrum scan mode=stop on timer=#%d", timerID)
			writeJSONNoStore(w, http.StatusOK, map[string]any{"ok": true, "scanLive": false})
		default:
			writeJSONNoStore(w, http.StatusBadRequest, map[string]any{"error": "invalid scan mode (expected once, live, or stop)"})
		}
	default:
		writeJSONNoStore(w, http.StatusNotFound, map[string]any{"error": "unknown custom action"})
	}
}

func (s *Server) handleLapRFConnect(w http.ResponseWriter, r *http.Request) {
	if !s.isAllowedOrigin(r) {
		http.Error(w, "forbidden origin", http.StatusForbidden)
		return
	}
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	var req SavedLapRFTarget
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSONNoStore(w, http.StatusBadRequest, map[string]any{"error": "invalid JSON body"})
		return
	}
	snap, err := s.laprfMgrFor(r).Connect(req)
	if err != nil {
		s.appLog.Warnf("[LapRF] Connect failed (host=%q, portName=%q): %v", req.Host, req.PortName, err)
		writeJSONNoStore(w, http.StatusBadGateway, map[string]any{
			"error":      err.Error(),
			"connection": snap,
		})
		return
	}
	s.appLog.Infof("[LapRF] Connected timer=#%d (host=%q, portName=%q)", snap.TimerID, req.Host, req.PortName)
	w.Header().Set("Location", fmt.Sprintf("/v1/laprf/connections/%d", snap.TimerID))
	writeJSONNoStore(w, http.StatusCreated, map[string]any{"connection": snap})
}

func (s *Server) handleLapRFDisconnect(w http.ResponseWriter, r *http.Request) {
	if !s.isAllowedOrigin(r) {
		http.Error(w, "forbidden origin", http.StatusForbidden)
		return
	}
	rawID := strings.TrimSpace(r.PathValue("timerId"))
	tid, err := strconv.Atoi(rawID)
	if err != nil || tid <= 0 || tid > 255 {
		writeJSONNoStore(w, http.StatusBadRequest, map[string]any{"error": "invalid timerId"})
		return
	}
	s.laprfMgrFor(r).Disconnect(uint8(tid))
	s.appLog.Infof("[LapRF] Disconnected timer=#%d", tid)
	writeJSONNoStore(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleLapRFSync(w http.ResponseWriter, r *http.Request) {
	if !s.isAllowedOrigin(r) {
		http.Error(w, "forbidden origin", http.StatusForbidden)
		return
	}
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	s.laprfMgrFor(r).SyncAll()
	s.appLog.Infof("[LapRF] Synced active pilot channels and thresholds")
	writeJSONNoStore(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleLapRFUSBPorts(w http.ResponseWriter, r *http.Request) {
	if !s.isAllowedOrigin(r) {
		http.Error(w, "forbidden origin", http.StatusForbidden)
		return
	}
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	showAll := r.URL.Query().Get("all") == "1" || strings.EqualFold(r.URL.Query().Get("all"), "true")
	ports, err := laprfusb.ListPorts(s.cfg.USBListPorts, showAll)
	if err != nil {
		writeJSONNoStore(w, http.StatusOK, map[string]any{"ports": []laprfusb.PortInfo{}, "error": err.Error()})
		return
	}
	if ports == nil {
		ports = []laprfusb.PortInfo{}
	}
	writeJSONNoStore(w, http.StatusOK, map[string]any{"ports": ports})
}
