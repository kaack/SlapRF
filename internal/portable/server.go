package portable

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"

	"slaprf/internal/api"
	"slaprf/internal/applog"
	"slaprf/internal/domain"
	"slaprf/internal/firmware"
	"slaprf/internal/gatecam"
	"slaprf/internal/ingest"
	"slaprf/internal/laprf"
	"slaprf/internal/mcp"
	"slaprf/internal/ml"
	"slaprf/internal/rotorhazard"
	"slaprf/internal/serialport"
	"slaprf/internal/slaprf"
	slaprfble "slaprf/internal/slaprf/bluetooth"
	slaprfnet "slaprf/internal/slaprf/network"
	slaprfusb "slaprf/internal/slaprf/usb"
	"slaprf/internal/storage"
	"slaprf/internal/tracestore"
	"slaprf/internal/tracker"
)

const (
	DefaultMultiGPBaseURL  = "https://www.multigp.com/mgp/multigpwebservice"
	DefaultLapRFPort       = 5403
	DefaultRotorHazardPort = 5000

	wsWriteTimeout  = 5 * time.Second
	tcpWriteTimeout = 5 * time.Second
	wsPingInterval  = 20 * time.Second
	wsReadLimit     = 1 << 20
)

// CapabilitiesResponse is returned by GET /v1/capabilities on a native SlapRF Go backend.
type CapabilitiesResponse struct {
	Portable            bool     `json:"portable"`
	Version             string   `json:"version"`
	Hostname            string   `json:"hostname"`
	StorageBackend      string   `json:"storageBackend"` // "bbolt"
	NativeEngine        bool     `json:"nativeEngine"`
	NativeUSB           bool     `json:"nativeUsb"`
	GateCamSupported    bool     `json:"gatecamSupported"`
	LanIPs              []string `json:"lanIPs"`
	LanPort             int      `json:"lanPort,omitempty"`
	LanRaceControl      bool     `json:"lanRaceControl,omitempty"`
	LaprfEmulator       bool     `json:"laprfEmulator"`
	LaprfClient         bool     `json:"laprfClient"`
	RotorHazardDiscover bool     `json:"rotorhazardDiscover"`
	FPVGateDiscover     bool     `json:"fpvgateDiscover"`
	MultigpProxy        bool     `json:"multigpProxy"`
	AuthRequired        bool     `json:"authRequired"`
	Authenticated       bool     `json:"authenticated"`
	McpEndpoint         bool     `json:"mcpEndpoint"`
}

// DiscoveredLapRFDevice describes a LAN host listening on the LapRF TCP port.
type DiscoveredLapRFDevice struct {
	Host     string `json:"host"`
	Port     int    `json:"port"`
	Verified bool   `json:"verified"`
}

// DiscoveredRotorHazardDevice describes a LAN host responding with an Engine.IO handshake on the RotorHazard port.
type DiscoveredRotorHazardDevice struct {
	Host     string `json:"host"`
	Port     int    `json:"port"`
	Verified bool   `json:"verified"`
}

// Config configures a native SlapRF Go backend HTTP + WebSocket server instance.
type Config struct {
	Version         string
	StaticFS        fs.FS  // Optional embedded WASM-free SPA filesystem
	DBPath          string // Path to single-file bbolt DB; if empty, an isolated temp DB is used (cleaned on Close)
	TeacherDir      string // Optional directory for on-device `.gguf` teacher models (defaults to `<dir(DBPath)>/teacher_models`)
	DisableTeacher  bool   // When true (e.g. mobile Android host), disables heavy `.gguf` LLM teacher download/auto-labeling
	AllowedOrigins  []string
	AllowLANOrigins bool
	MultiGPBaseURL  string // Defaults to DefaultMultiGPBaseURL
	HTTPClient      *http.Client
	Log             *log.Logger
	AppLog          *applog.Logger
	LogPath         string // Optional rolling log file path; defaults to slaprf.log next to DBPath
	LogLevel        string // Optional initial log level: trace, debug, info, warn, error
	USBOpenPort      firmware.SerialOpener
	USBListPorts     serialport.Lister
	BLEOpenPort      firmware.SerialOpener
	BLEListPorts     serialport.Lister
	GateCamCamera      gatecam.CameraProvider // Optional native Camera2 + OpenCV provider (defaults to SimCameraProvider)
	OnGateCamEnabled   func(enabled bool)     // Optional native hook invoked when GateCam is enabled/disabled
	OnRadioLinkEnabled func(enabled bool)     // Optional native hook invoked when Radio Link is enabled/disabled
	DisableUSB          bool                   // When true (e.g. native iOS/iPadOS host), reports nativeUsb=false and omits direct USB serial links
	DisableAuth         bool                   // When true (-no-auth), clears persisted Basic Auth on startup
	DisableHostAIProbes bool                   // When true (e.g. hermetic E2E tests), skips probing host AI CLIs and user MCP config files
	NativeAIProvider      NativeAIProvider       // Optional in-process on-device AI engine (e.g. parked Apple FoundationModels via SLAPRF_ENABLE_APPLE_FM=1)
	EnableMobileBYOK      bool                   // Forces mobile Bring-Your-Own-API-Key (Gemini / Claude / OpenAI) mode (auto-enabled on GOOS=ios|android)
	RemoteAIEndpoints     RemoteAIEndpoints      // Optional upstream API base URL overrides for hermetic BYOK unit tests
	FirmwareCacheDir      string                 // Optional directory for on-demand cached firmware/*.bin images (defaults to <dir(DBPath)>/firmware)
	FirmwareBaseURLs      []string               // Optional ordered upstream base URLs for hermetic firmware download tests
	DisableRemoteFirmware bool                   // When true, disables on-demand CDN fallback for missing firmware/*.bin files
}

// Server owns the complete native Go timing engines (`realEngine` + `simEngine`), `TrackSimulator`,
// single-file `bbolt` storage (`slaprf.db`), isolated SlapRF USB & Bluetooth managers, native LapRF 8-Way
// & RotorHazard hardware links, LapRF 8-Way :5403 TCP emulator, MultiGP proxy, and WebSocket event stream.
type Server struct {
	cfg           Config
	appLog        *applog.Logger
	ownsAppLog    bool
	httpClient    *http.Client
	hostname      string
	tempDBPath    string
	store          *storage.BoltStore
	realTraceStore tracestore.Store
	simTraceStore  tracestore.Store
	persistWorker  *storage.PersistenceWorker
	fwCache        *firmwareCacheState

	simEngine  *tracker.Engine
	realEngine *tracker.Engine
	sim        *ingest.TrackSimulator
	realHubRx  *ingest.HubFrameDecoder
	refHubRx   *ingest.HubFrameDecoder
	simHubRx   *ingest.HubFrameDecoder
	laprfSrv   *laprf.Server
	apiSrv     *api.Server
	gatecamSrv *gatecam.Server
	stream     *streamHub
	mcpSrv     *mcp.Server
	mcpMgr     *mcpServerManager
	aiMgr      *aiAssistantManager

	usbTransport     *slaprfusb.Transport
	usbMgr           *slaprf.Manager
	refUsbMgr        *slaprf.Manager
	bleTransport     *slaprfble.Transport
	bleMgr           *slaprf.Manager
	refBleMgr        *slaprf.Manager
	netTransport     *slaprfnet.Transport
	netMgr           *slaprf.Manager
	refNetMgr        *slaprf.Manager
	laprfMgr         *laprfManager
	refLaprfMgr      *laprfManager
	rhMgr            *rhManager
	refRhMgr         *rhManager
	fpvgateMgr       *fpvgateManager
	refFpvgateMgr    *fpvgateManager
	laprfEmulatorMgr *laprfEmulatorManager

	simHubUSBConnected atomic.Bool
	benchmarkSwapped   atomic.Bool
	lanPort            atomic.Int32
	simHubSubMu        sync.RWMutex
	simHubSubNextID    int
	simHubSubs         map[int]func([]byte)

	authMu  sync.RWMutex
	authCfg AuthConfig

	stopCh   chan struct{}
	stopOnce sync.Once
}

// NewServer constructs and boots a complete native SlapRF Go backend server.
func NewServer(cfg Config) *Server {
	if cfg.Version == "" {
		cfg.Version = "dev"
	} else {
		api.SetReleaseTag(cfg.Version)
	}
	if cfg.MultiGPBaseURL == "" {
		if envURL := strings.TrimSpace(os.Getenv("SLAPRF_MULTIGP_BASE_URL")); envURL != "" {
			cfg.MultiGPBaseURL = envURL
		} else {
			cfg.MultiGPBaseURL = DefaultMultiGPBaseURL
		}
	}
	cfg.MultiGPBaseURL = strings.TrimRight(cfg.MultiGPBaseURL, "/")
	hc := cfg.HTTPClient
	if hc == nil {
		hc = &http.Client{Timeout: 15 * time.Second}
	}
	hostName, _ := os.Hostname()
	if hostName == "" {
		hostName = "slaprf-server"
	}

	var tempDB string
	dbPath := strings.TrimSpace(cfg.DBPath)
	if dbPath == "" {
		if f, err := os.CreateTemp("", "slaprf-portable-*.db"); err == nil {
			tempDB = f.Name()
			_ = f.Close()
			dbPath = tempDB
		} else {
			dbPath = storage.ResolveDefaultDBPath()
		}
	}

	store, err := storage.OpenBoltStore(dbPath)
	appLogger := cfg.AppLog
	ownsAppLog := false
	initLevel := applog.LevelInfo
	hasExplicitLevel := false
	if parsed, ok := applog.ParseLevel(cfg.LogLevel); ok && strings.TrimSpace(cfg.LogLevel) != "" {
		initLevel = parsed
		hasExplicitLevel = true
	} else if envLvl, ok := applog.EnvLevel(); ok {
		initLevel = envLvl
		hasExplicitLevel = true
	} else if store != nil {
		var savedLvl string
		if ok, gErr := store.GetJSON(storage.KeyLogLevel, &savedLvl); gErr == nil && ok {
			if parsed, pOk := applog.ParseLevel(savedLvl); pOk {
				initLevel = parsed
				hasExplicitLevel = true
			}
		}
	}
	if appLogger == nil {
		ownsAppLog = true
		appLogger = applog.New(applog.Options{
			FilePath: applog.ResolveDefaultLogPath(dbPath, cfg.LogPath),
			Level:    initLevel,
			HasLevel: true,
		})
	} else if hasExplicitLevel {
		appLogger.SetLevel(initLevel)
	}
	if cfg.Log == nil {
		cfg.Log = appLogger.StdLogger()
	}
	if err != nil {
		appLogger.Warnf("[Storage] Failed to open %s: %v", dbPath, err)
	}

	simEngine := tracker.NewEngine()
	realEngine := tracker.NewRealEngine()
	var realTraces tracestore.Store
	var simTraces tracestore.Store
	if tempDB == "" && dbPath != "" {
		if fs, fErr := tracestore.NewFileStore(filepath.Join(filepath.Dir(dbPath), "traces")); fErr == nil {
			realTraces = fs
			realEngine.SetTraceStore(fs)
		} else {
			appLogger.Warnf("[TraceStore] Failed to open traces directory: %v", fErr)
		}
		if simFS, sErr := tracestore.NewFileStore(filepath.Join(filepath.Dir(dbPath), "sim_traces")); sErr == nil {
			simTraces = simFS
			simEngine.SetTraceStore(simFS)
		} else {
			appLogger.Warnf("[TraceStore] Failed to open sim_traces directory: %v", sErr)
		}
	}
	if !cfg.DisableTeacher {
		teacherDir := strings.TrimSpace(cfg.TeacherDir)
		if teacherDir == "" && dbPath != "" {
			teacherDir = filepath.Join(filepath.Dir(dbPath), "teacher_models")
		}
		teacherMgr := ml.NewTeacherManager(teacherDir, hc)
		teacherMgr.SetUpdateHook(func() {
			realEngine.BroadcastMLStatus()
			simEngine.BroadcastMLStatus()
		})
		realEngine.SetTeacherManager(teacherMgr)
		simEngine.SetTeacherManager(teacherMgr)
	}
	sim := ingest.NewTrackSimulator(simEngine)
	realHubRx := ingest.NewHubFrameDecoder(realEngine)
	realHubRx.SetLogger(appLogger)
	simHubRx := ingest.NewHubFrameDecoder(simEngine)
	simHubRx.SetSimContext(true)
	simHubRx.SetLogger(appLogger)

	s := &Server{
		cfg:            cfg,
		appLog:         appLogger,
		ownsAppLog:     ownsAppLog,
		httpClient:     hc,
		hostname:       hostName,
		tempDBPath:     tempDB,
		store:          store,
		realTraceStore: realTraces,
		simTraceStore:  simTraces,
		fwCache:        newFirmwareCacheState(cfg, dbPath, tempDB, hc),
		simEngine:      simEngine,
		realEngine:     realEngine,
		sim:            sim,
		realHubRx:      realHubRx,
		simHubRx:       simHubRx,
		simHubSubs:     make(map[int]func([]byte)),
		stopCh:         make(chan struct{}),
	}
	var initialSimHubUSB bool
	if store != nil {
		_, _ = store.GetJSON("sim.hub_usb_connected", &initialSimHubUSB)
	}
	s.simHubUSBConnected.Store(initialSimHubUSB)
	s.loadPersistedAuthConfig()
	if cfg.DisableAuth {
		s.resetAuthConfig()
	}

	// Wire simulated Hub H1 virtual USB frame sink directly to native Go `simHubRx` (plus any open UI console tabs)
	sim.SetHubFrameSink(func(raw []byte) {
		if len(raw) == 0 {
			return
		}
		if s.simHubUSBConnected.Load() {
			s.ingestRawHubStream(simHubRx, simEngine, raw)
		}
		s.simHubSubMu.RLock()
		subs := make([]func([]byte), 0, len(s.simHubSubs))
		for _, fn := range s.simHubSubs {
			subs = append(subs, fn)
		}
		s.simHubSubMu.RUnlock()
		for _, fn := range subs {
			fn(raw)
		}
	})

	sim.SetSlapRFModeSyncHook(func() {
		s.setSimHubUSBConnected(false)
		simHubRx.Reset()
		simEngine.SetAllTimersOffline()
	})

	var initialSimMode bool
	if store != nil {
		s.persistWorker = storage.NewPersistenceWorker(store, simEngine, realEngine, sim, cfg.Log)
		initialSimMode = s.persistWorker.Hydrate()
		s.persistWorker.Start()
	}
	if cfg.DisableUSB {
		switch domain.NormalizeTimingHardwareMode(realEngine.TimingHardwareMode()) {
		case domain.HardwareModeSlapRF:
			realEngine.SetTimingHardwareMode(domain.HardwareModeSlapRFBLE, false)
		case domain.HardwareModeLapRFUSB:
			realEngine.SetTimingHardwareMode(domain.HardwareModeLapRF, false)
		case domain.HardwareModeRotorHazardUSB:
			realEngine.SetTimingHardwareMode(domain.HardwareModeRotorHazard, false)
		case domain.HardwareModeFPVGateUSB, domain.HardwareModeFPVGateUSBNet:
			realEngine.SetTimingHardwareMode(domain.HardwareModeFPVGate, false)
		}
	}
	if domain.IsSlapRFMode(simEngine.TimingHardwareMode()) {
		simEngine.SetAllTimersOffline()
	} else {
		sim.SyncHardwareMode()
	}
	tracker.SyncBootTimes(simEngine, realEngine)
	sim.SetRunning(initialSimMode)
	sim.Start()
	if initialSimMode && domain.IsSlapRFMode(simEngine.TimingHardwareMode()) && s.simHubUSBConnected.Load() {
		simHubRx.Reset()
		s.ingestRawHubStream(simHubRx, simEngine, sim.BuildHubHelloStream())
	}

	laprfSrv := laprf.NewServer(simEngine)
	apiSrv := api.NewServer(simEngine, sim, laprfSrv, realEngine)
	apiSrv.SetLogger(appLogger)
	s.laprfSrv = laprfSrv
	s.apiSrv = apiSrv

	const kvBenchmarkConfigKey = "hw.timer_benchmark_config"
	if store != nil {
		var savedBench tracker.BenchmarkConfig
		if ok, err := store.GetJSON(kvBenchmarkConfigKey, &savedBench); err == nil && ok {
			en := savedBench.Enabled
			rm := savedBench.ReferenceMode
			apiSrv.RealBenchmark().SetConfig(&en, &rm)
		}
	}
	refEngine := apiSrv.RealBenchmark().RefEngine()
	refHubRx := ingest.NewHubFrameDecoder(refEngine)
	refHubRx.SetLogger(appLogger)
	s.refHubRx = refHubRx

	gatecamDir := ""
	if dbPath != "" && tempDB == "" {
		gatecamDir = filepath.Join(filepath.Dir(dbPath), "gatecam")
	}
	var gcSrv *gatecam.Server
	syncGateCamEngine := func() {
		if gcSrv == nil {
			return
		}
		isSim := sim.IsRunning()
		eng := realEngine
		if isSim {
			eng = simEngine
		}
		pilots, gates, _, _, _ := eng.StateSnapshot()
		gcSrv.SyncEngineDirect(
			eng.NowUs(),
			string(eng.TimingHardwareMode()),
			isSim,
			cfg.Version,
			eng.Rules(),
			pilots,
			gates,
		)
	}
	gcCam := cfg.GateCamCamera
	if gcCam == nil {
		gcCam = gatecam.NewDynamicCameraProvider(sim.IsRunning)
	}
	gcSrv = gatecam.NewServer(gatecam.Config{
		Version:          cfg.Version,
		DataDir:          gatecamDir,
		EmbeddedMode:     true,
		Camera:           gcCam,
		AppLog:           appLogger,
		OnEnabledChanged: cfg.OnGateCamEnabled,
		SyncEngineNow:    syncGateCamEngine,
	})
	syncGateCamEngine()
	s.gatecamSrv = gcSrv

	s.stream = newStreamHub(simEngine, realEngine, sim.IsRunning, appLogger, gcSrv)
	s.stream.onRadioLinkEnabled = cfg.OnRadioLinkEnabled
	s.aiMgr = newAIAssistantManagerWithConfig(aiManagerInitConfig{
		Store:             store,
		AppLog:            appLogger,
		DisableHostProbes: cfg.DisableHostAIProbes,
		NativeProvider:    cfg.NativeAIProvider,
		EnableMobileBYOK:  cfg.EnableMobileBYOK,
		RemoteEndpoints:   cfg.RemoteAIEndpoints,
	})

	sharedTimers := slaprf.NewKnownTimerRegistry(store)
	s.usbTransport = slaprfusb.NewTransport(slaprfusb.Config{
		OpenPort:  cfg.USBOpenPort,
		ListPorts: cfg.USBListPorts,
	})
	s.usbMgr = slaprf.NewManager(slaprf.Config{
		Transport:       s.usbTransport,
		Timers:          sharedTimers,
		Engine:          realEngine,
		HubRx:           realHubRx,
		SkipHubOutbound: true,
		Store:           store,
		AppLog:          appLogger,
		Logf:            s.logf,
	})
	s.bleTransport = slaprfble.NewTransport(slaprfble.Config{
		OpenPort:  cfg.BLEOpenPort,
		ListPorts: cfg.BLEListPorts,
	})
	s.bleMgr = slaprf.NewManager(slaprf.Config{
		Transport:       s.bleTransport,
		Timers:          sharedTimers,
		Engine:          realEngine,
		HubRx:           realHubRx,
		SkipHubOutbound: true,
		Store:           store,
		AppLog:          appLogger,
		Logf:            s.logf,
	})
	s.netTransport = slaprfnet.NewTransport(slaprfnet.Config{})
	s.netMgr = slaprf.NewManager(slaprf.Config{
		Transport:       s.netTransport,
		Timers:          sharedTimers,
		Engine:          realEngine,
		HubRx:           realHubRx,
		SkipHubOutbound: true,
		Store:           store,
		AppLog:          appLogger,
		Logf:            s.logf,
	})
	// Dedicated Reference managers ("Timer B") bound to refEngine/refHubRx so ANY combination
	// of Primary and Reference timing systems works concurrently (including same-system pairs).
	s.refUsbMgr = slaprf.NewManager(slaprf.Config{
		Transport:       s.usbTransport,
		Timers:          sharedTimers,
		Engine:          refEngine,
		HubRx:           refHubRx,
		SkipHubOutbound: true,
		AppLog:          appLogger,
		Logf:            s.logf,
	})
	s.refBleMgr = slaprf.NewManager(slaprf.Config{
		Transport:       s.bleTransport,
		Timers:          sharedTimers,
		Engine:          refEngine,
		HubRx:           refHubRx,
		SkipHubOutbound: true,
		AppLog:          appLogger,
		Logf:            s.logf,
	})
	s.refNetMgr = slaprf.NewManager(slaprf.Config{
		Transport:       s.netTransport,
		Timers:          sharedTimers,
		Engine:          refEngine,
		HubRx:           refHubRx,
		SkipHubOutbound: true,
		AppLog:          appLogger,
		Logf:            s.logf,
	})
	realHubRx.SetOutboundSender(func(pkt []byte) {
		s.activeSlapRFManager().SendNetChannelsFrame(pkt)
	})
	type elrsOutboundJob struct {
		mgr *slaprf.Manager
		cmd string
	}
	elrsOutboundCh := make(chan elrsOutboundJob, 64)
	go func() {
		for job := range elrsOutboundCh {
			if job.mgr == nil {
				continue
			}
			// Never inject an intermediate CLEAR (`01`) after `[ <drone> ]` (`07`): let the Hub
			// keep `[ <drone> ]` visible continuously until a finalized lap time (`20`, 6.5 s native
			// Hub hold) overwrites all 28 centered columns in-place (`WRITE + DRAW`)!
			job.mgr.SendToHub(job.cmd)
		}
	}()
	realEngine.SetELRSHubSender(func(cmd string) bool {
		if sim.IsRunning() || !domain.IsSlapRFMode(realEngine.TimingHardwareMode()) {
			return false
		}
		mgr := s.activeSlapRFManager()
		if mgr == nil {
			return false
		}
		if connected, _, _, _ := mgr.HubELRSStatus(); !connected {
			return false
		}
		select {
		case elrsOutboundCh <- elrsOutboundJob{mgr: mgr, cmd: cmd}:
			return true
		default:
			return mgr.SendToHub(cmd)
		}
	})
	refSlapRFManagerForMode := func(m domain.TimingHardwareMode) *slaprf.Manager {
		switch domain.NormalizeTimingHardwareMode(m) {
		case domain.HardwareModeSlapRFBLE:
			return s.refBleMgr
		case domain.HardwareModeSlapRFNet, domain.HardwareModeSlapRFWiFi:
			return s.refNetMgr
		default:
			return s.refUsbMgr
		}
	}
	refHubRx.SetOutboundSender(func(pkt []byte) {
		bc := apiSrv.RealBenchmark().Config()
		if bc.Enabled && domain.IsSlapRFMode(bc.ReferenceMode) {
			refSlapRFManagerForMode(bc.ReferenceMode).SendNetChannelsFrame(pkt)
		}
	})

	markDirty := func() {
		if s.persistWorker != nil {
			s.persistWorker.MarkDirty()
		}
	}
	s.laprfMgr = newLapRFManager(realEngine, store, cfg.USBOpenPort, s.logf, markDirty)
	s.refLaprfMgr = newLapRFManager(refEngine, nil, cfg.USBOpenPort, s.logf, nil)
	s.rhMgr = newRHManager(realEngine, store, cfg.USBOpenPort, s.logf, markDirty)
	s.refRhMgr = newRHManager(refEngine, nil, cfg.USBOpenPort, s.logf, nil)
	s.fpvgateMgr = newFPVGateManager(realEngine, store, cfg.USBOpenPort, s.logf, markDirty)
	s.refFpvgateMgr = newFPVGateManager(refEngine, nil, cfg.USBOpenPort, s.logf, nil)
	apiSrv.RealBenchmark().SetOnUpdate(func(snap tracker.BenchmarkSnapshot) {
		if !sim.IsRunning() && s.stream != nil {
			s.stream.broadcastEnvelope("benchmark", snap)
		}
	})
	apiSrv.SimBenchmark().SetOnUpdate(func(snap tracker.BenchmarkSnapshot) {
		if sim.IsRunning() && s.stream != nil {
			s.stream.broadcastEnvelope("benchmark", snap)
		}
	})
	s.laprfEmulatorMgr = newLapRFEmulatorManager(cfg.Version, laprfSrv, store, func() bool {
		if sim.IsRunning() {
			return false
		}
		if domain.IsLapRFMode(realEngine.TimingHardwareMode()) {
			return true
		}
		benchCfg := apiSrv.RealBenchmark().Config()
		return benchCfg.Enabled && domain.IsLapRFMode(benchCfg.ReferenceMode)
	}, s.logf)

	var reconcileMu sync.Mutex
	var lastPrimSlapRF domain.TimingHardwareMode
	var lastRefSlapRF domain.TimingHardwareMode
	reconcileSlapRFLinks := func(simRunning bool, primMode domain.TimingHardwareMode, refMode domain.TimingHardwareMode, restoreSaved bool) {
		reconcileMu.Lock()
		wantPrim := domain.TimingHardwareMode("")
		if !simRunning && domain.IsSlapRFMode(primMode) {
			wantPrim = domain.NormalizeTimingHardwareMode(primMode)
		}
		wantRef := domain.TimingHardwareMode("")
		if !simRunning && refMode != "" && domain.IsSlapRFMode(refMode) {
			wantRef = domain.NormalizeTimingHardwareMode(refMode)
		}
		primChanged := wantPrim != lastPrimSlapRF
		refChanged := wantRef != lastRefSlapRF
		lastPrimSlapRF = wantPrim
		lastRefSlapRF = wantRef
		reconcileMu.Unlock()

		// Primary SlapRF managers -> realEngine
		primUSB := !cfg.DisableUSB && wantPrim == domain.HardwareModeSlapRF
		primBLE := wantPrim == domain.HardwareModeSlapRFBLE
		primNet := wantPrim == domain.HardwareModeSlapRFNet || wantPrim == domain.HardwareModeSlapRFWiFi
		if !primUSB || primChanged {
			s.usbMgr.SetActiveWithRestore(false, simRunning, false)
		}
		if !primBLE || primChanged {
			s.bleMgr.SetActiveWithRestore(false, simRunning, false)
		}
		if !primNet || primChanged {
			s.netMgr.SetActiveWithRestore(false, simRunning, false)
		}
		if primChanged && wantPrim != "" {
			realHubRx.Reset()
		}
		if primUSB {
			s.usbMgr.SetActiveWithRestore(true, simRunning, restoreSaved)
		}
		if primBLE {
			s.bleMgr.SetActiveWithRestore(true, simRunning, restoreSaved)
		}
		if primNet {
			s.netMgr.SetActiveWithRestore(true, simRunning, restoreSaved)
		}

		// Reference SlapRF managers -> refEngine (fully independent of Primary)
		refUSB := !cfg.DisableUSB && wantRef == domain.HardwareModeSlapRF
		refBLE := wantRef == domain.HardwareModeSlapRFBLE
		refNet := wantRef == domain.HardwareModeSlapRFNet || wantRef == domain.HardwareModeSlapRFWiFi
		if !refUSB || refChanged {
			s.refUsbMgr.SetActiveWithRestore(false, simRunning, false)
		}
		if !refBLE || refChanged {
			s.refBleMgr.SetActiveWithRestore(false, simRunning, false)
		}
		if !refNet || refChanged {
			s.refNetMgr.SetActiveWithRestore(false, simRunning, false)
		}
		if refChanged && wantRef != "" {
			refHubRx.Reset()
		}
		if refUSB {
			s.refUsbMgr.SetActiveWithRestore(true, simRunning, false)
		}
		if refBLE {
			s.refBleMgr.SetActiveWithRestore(true, simRunning, false)
		}
		if refNet {
			s.refNetMgr.SetActiveWithRestore(true, simRunning, false)
		}
	}

	reconcileRealHardwareLinks := func(simRunning bool, restoreSaved bool) {
		if cfg.DisableUSB && !simRunning {
			switch domain.NormalizeTimingHardwareMode(realEngine.TimingHardwareMode()) {
			case domain.HardwareModeSlapRF:
				realEngine.SetTimingHardwareMode(domain.HardwareModeSlapRFBLE, false)
			case domain.HardwareModeLapRFUSB:
				realEngine.SetTimingHardwareMode(domain.HardwareModeLapRF, false)
			case domain.HardwareModeRotorHazardUSB:
				realEngine.SetTimingHardwareMode(domain.HardwareModeRotorHazard, false)
			case domain.HardwareModeFPVGateUSB, domain.HardwareModeFPVGateUSBNet:
				realEngine.SetTimingHardwareMode(domain.HardwareModeFPVGate, false)
			}
		}
		realMode := domain.NormalizeTimingHardwareMode(realEngine.TimingHardwareMode())
		benchCfg := apiSrv.RealBenchmark().Config()
		if store != nil {
			_ = store.PutJSON(kvBenchmarkConfigKey, benchCfg)
		}
		refMode := domain.TimingHardwareMode("")
		if !simRunning && benchCfg.Enabled && benchCfg.ReferenceMode != "" {
			refMode = domain.NormalizeTimingHardwareMode(benchCfg.ReferenceMode)
			if refEngine.TimingHardwareMode() != refMode {
				refEngine.SetTimingHardwareMode(refMode, false)
			}
		}

		reconcileSlapRFLinks(simRunning, realMode, refMode, restoreSaved)
		if restoreSaved {
			s.laprfMgr.RestorePersistedTargets(simRunning)
			s.rhMgr.RestorePersistedTargets(simRunning)
			s.fpvgateMgr.RestorePersistedTargets(simRunning)
		} else {
			s.laprfMgr.Reconcile(simRunning)
			s.rhMgr.Reconcile(simRunning)
			s.fpvgateMgr.Reconcile(simRunning)
		}
		refInactive := simRunning || !benchCfg.Enabled
		s.refLaprfMgr.Reconcile(refInactive)
		s.refRhMgr.Reconcile(refInactive)
		s.refFpvgateMgr.Reconcile(refInactive)
		s.laprfEmulatorMgr.Reconcile()
	}

	apiSrv.SetHooks(api.ServerHooks{
		IsAuthEnabled: s.isAuthEnabled,
		ELRSHubStatus: func() api.ELRSHubLiveStatus {
			mode := domain.NormalizeTimingHardwareMode(realEngine.TimingHardwareMode())
			if !domain.IsSlapRFMode(mode) {
				return api.ELRSHubLiveStatus{
					Connected:     false,
					ChannelOk:     false,
					BlockedReason: "ExpressLRS Backpack requires a SlapRF ESP32-C5 Hub timer.",
				}
			}
			mgr := s.activeSlapRFManager()
			conn, ch, chOk, reason := mgr.HubELRSStatus()
			return api.ELRSHubLiveStatus{
				Connected:     conn,
				Transport:     mgr.Transport().Name(),
				WifiChannel:   ch,
				ChannelOk:     chOk,
				BlockedReason: reason,
			}
		},
		OnMutation: func() {
			if s.persistWorker != nil {
				s.persistWorker.MarkDirty()
			}
			reconcileRealHardwareLinks(sim.IsRunning(), false)
			if s.stream != nil {
				s.stream.broadcastStateSync("MUTATION", "/v1/state")
			}
		},
		OnBenchmarkConfigChanged: func() {
			reconcileRealHardwareLinks(sim.IsRunning(), true)
			if !sim.IsRunning() && s.stream != nil {
				s.stream.broadcastEnvelope("benchmark", apiSrv.RealBenchmark().Snapshot())
				s.stream.broadcastStateSync("PATCH", "/v1/benchmark/config")
			}
		},
		OnBenchmarkSwap: func() {
			if !sim.IsRunning() {
				swapped := !s.benchmarkSwapped.Load()
				s.benchmarkSwapped.Store(swapped)
				if swapped {
					s.usbMgr.SetTargetEngine(refEngine, refHubRx)
					s.bleMgr.SetTargetEngine(refEngine, refHubRx)
					s.netMgr.SetTargetEngine(refEngine, refHubRx)
					s.laprfMgr.SetTargetEngine(refEngine)
					s.rhMgr.SetTargetEngine(refEngine)
					s.fpvgateMgr.SetTargetEngine(refEngine)

					s.refUsbMgr.SetTargetEngine(realEngine, realHubRx)
					s.refBleMgr.SetTargetEngine(realEngine, realHubRx)
					s.refNetMgr.SetTargetEngine(realEngine, realHubRx)
					s.refLaprfMgr.SetTargetEngine(realEngine)
					s.refRhMgr.SetTargetEngine(realEngine)
					s.refFpvgateMgr.SetTargetEngine(realEngine)
				} else {
					s.usbMgr.SetTargetEngine(realEngine, realHubRx)
					s.bleMgr.SetTargetEngine(realEngine, realHubRx)
					s.netMgr.SetTargetEngine(realEngine, realHubRx)
					s.laprfMgr.SetTargetEngine(realEngine)
					s.rhMgr.SetTargetEngine(realEngine)
					s.fpvgateMgr.SetTargetEngine(realEngine)

					s.refUsbMgr.SetTargetEngine(refEngine, refHubRx)
					s.refBleMgr.SetTargetEngine(refEngine, refHubRx)
					s.refNetMgr.SetTargetEngine(refEngine, refHubRx)
					s.refLaprfMgr.SetTargetEngine(refEngine)
					s.refRhMgr.SetTargetEngine(refEngine)
					s.refFpvgateMgr.SetTargetEngine(refEngine)
				}
				if s.stream != nil {
					s.stream.broadcastEnvelope("benchmark", apiSrv.RealBenchmark().Snapshot())
					s.stream.broadcastStateSync("POST", "/v1/benchmark:swap")
				}
			}
		},
		OnModeChanged: func(simRunning bool) {
			if s.persistWorker != nil {
				s.persistWorker.SaveMode(simRunning)
			}
			if simRunning && s.simHubUSBConnected.Load() {
				s.ingestRawHubStream(simHubRx, simEngine, sim.BuildHubHelloStream())
			}
			reconcileRealHardwareLinks(simRunning, true)
			if s.stream != nil {
				s.stream.broadcastStateSync("PATCH", "/v1/sim")
			}
		},
		OnTimingStarted: func() {
			if !sim.IsRunning() && domain.IsSlapRFMode(realEngine.TimingHardwareMode()) {
				wasSurvey := s.realHubRx.SurveyActive()
				_ = s.realHubRx.SetSurvey(false)
				s.activeSlapRFManager().SendToHub("SCAN STOP\nCHANNELS RESET\nRF 1")
				if !wasSurvey {
					s.realHubRx.PushActiveChannels()
				}
			}
		},
		OnChannelsUpdated: func() {
			if !sim.IsRunning() && domain.IsSlapRFMode(realEngine.TimingHardwareMode()) {
				wasSurvey := s.realHubRx.SurveyActive()
				_ = s.realHubRx.SetSurvey(false)
				if wasSurvey {
					s.activeSlapRFManager().SendToHub("SCAN STOP\nCHANNELS RESET\nRF 1")
					s.appLog.Infof("[%s] 5.8 GHz Raceband survey active=false (pilot channels updated)", s.activeSlapRFManager().Transport().Name())
				} else {
					s.realHubRx.PushActiveChannels()
				}
			}
			if bc := apiSrv.RealBenchmark().Config(); !sim.IsRunning() && bc.Enabled && domain.IsSlapRFMode(bc.ReferenceMode) {
				s.refHubRx.PushActiveChannels()
			}
		},
		OnStorageReset: func() {
			s.resetAuthConfig()
			enFalse := false
			apiSrv.RealBenchmark().SetConfig(&enFalse, nil)
			apiSrv.RealBenchmark().Reset()
			apiSrv.SimBenchmark().SetConfig(&enFalse, nil)
			apiSrv.SimBenchmark().Reset()
			if s.persistWorker != nil {
				s.persistWorker.WipeAndReconcile()
			}
			s.realHubRx.ClearSlotBindings()
			s.simHubRx.Reset()
			reconcileRealHardwareLinks(sim.IsRunning(), false)
			if !sim.IsRunning() && domain.IsSlapRFMode(realEngine.TimingHardwareMode()) {
				s.activeSlapRFManager().RebindConnectedTimers()
			}
			if s.stream != nil {
				s.stream.broadcastStateSync("POST", "/v1/storage:reset")
			}
		},
		OnStorageImport: func() {
			if s.persistWorker != nil {
				s.persistWorker.ReconcileAllNow()
			}
			s.realHubRx.ClearSlotBindings()
			s.simHubRx.Reset()
			reconcileRealHardwareLinks(sim.IsRunning(), true)
			if !sim.IsRunning() && domain.IsSlapRFMode(realEngine.TimingHardwareMode()) {
				s.activeSlapRFManager().RebindConnectedTimers()
			}
			if s.stream != nil {
				s.stream.broadcastStateSync("PUT", "/v1/storage")
			}
		},
		OnLogLevelChanged: func(level string) {
			if s.store != nil {
				_ = s.store.PutJSON(storage.KeyLogLevel, level)
			}
		},
		OnUICommand: func(cmd api.UICommandRequest) int {
			if s.stream == nil {
				return 0
			}
			return s.stream.broadcastEnvelope("ui_command", cmd)
		},
		OnUIRPC: func(ctx context.Context, method string, params any, timeout time.Duration) (any, error) {
			if s.stream == nil {
				return nil, api.ErrNoOpenUITab
			}
			res, err := s.stream.requestUIRPC(ctx, method, params, timeout)
			if errors.Is(err, errNoOpenUITab) {
				return nil, api.ErrNoOpenUITab
			}
			return res, err
		},
		ConnectedUIClients: func() int {
			if s.stream == nil {
				return 0
			}
			s.stream.mu.Lock()
			n := len(s.stream.clients)
			s.stream.mu.Unlock()
			return n
		},
	})

	// Build internal `/v1/*` mux and attach native MCP server (`POST`/`GET`/`DELETE /mcp` + `stdio`)
	s.mcpMgr = newMCPServerManagerWithOptions(
		s.store,
		appLogger,
		func() int {
			if s.mcpSrv != nil {
				return s.mcpSrv.ToolCount()
			}
			return 41
		},
		func() {
			if s.mcpSrv != nil {
				s.mcpSrv.DropAllSessions()
			}
		},
		cfg.DisableHostAIProbes,
	)
	coreAPIMux := http.NewServeMux()
	s.RegisterAPIRoutes(coreAPIMux)
	s.mcpSrv = mcp.NewServer(mcp.Config{
		Version:      cfg.Version,
		AppLog:       appLogger,
		APIMux:       coreAPIMux,
		IsSimRunning: sim.IsRunning,
		OnMutatingCall: func(method, path string) {
			if s.stream != nil {
				s.stream.broadcastStateSync(method, path)
			}
		},
	})
	s.stream.mcpEvents = s.mcpSrv.Events()
	for _, pair := range []struct {
		tr  string
		mgr *slaprf.Manager
	}{
		{"usb", s.usbMgr},
		{"bluetooth", s.bleMgr},
		{"network", s.netMgr},
	} {
		trName := pair.tr
		pair.mgr.Subscribe(func(ev slaprf.Event) {
			s.mcpSrv.Events().PublishHardwareEvent(trName, ev.Type, fmt.Sprintf("%s %s (slot %d)", trName, ev.Type, ev.SlotIndex), ev)
		})
	}

	// Restore persisted hardware links & LapRF emulator listener
	reconcileRealHardwareLinks(initialSimMode, true)

	appLogger.Infof("[Server] SlapRF %s (%s/%s) ready: db=%s log=%s level=%s simRunning=%v hwMode=%s timers=%d",
		cfg.Version, runtime.GOOS, runtime.GOARCH, s.DBPath(), s.LogPath(), appLogger.Level().String(),
		initialSimMode, realEngine.TimingHardwareMode(), len(realEngine.DetectedTimersSnapshot()))

	// Background 100 ms race/heat clock ticker so countdowns, timed heats, and Open Qualifier clocks
	// advance continuously on the Go server even when all browser tabs are closed.
	go func() {
		ticker := time.NewTicker(100 * time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-s.stopCh:
				return
			case <-ticker.C:
				if sim.IsRunning() {
					simEngine.TickRaceClock()
				} else {
					realEngine.TickRaceClock()
				}
			}
		}
	}()

	return s
}

func (s *Server) ingestRawHubStream(rx *ingest.HubFrameDecoder, eng *tracker.Engine, raw []byte) {
	nowUs := eng.NowUs()
	pos := 0
	for pos+2 <= len(raw) {
		if raw[pos] != 0x1E {
			pos++
			continue
		}
		pktLen := int(raw[pos+1])
		if pos+2+pktLen > len(raw) {
			break
		}
		rx.IngestPacket(raw[pos+2:pos+2+pktLen], nowUs)
		pos += 2 + pktLen
	}
}

func (s *Server) setSimHubUSBConnected(connected bool) {
	s.simHubUSBConnected.Store(connected)
	if s.store != nil {
		_ = s.store.PutJSON("sim.hub_usb_connected", connected)
	}
	if !connected {
		if domain.IsSlapRFMode(s.simEngine.TimingHardwareMode()) {
			s.simEngine.SetAllTimersOffline()
		}
		return
	}
	if s.sim.IsRunning() && domain.IsSlapRFMode(s.simEngine.TimingHardwareMode()) {
		s.simHubRx.Reset()
		s.ingestRawHubStream(s.simHubRx, s.simEngine, s.sim.BuildHubHelloStream())
	}
}

func (s *Server) subscribeSimHubBytes(fn func([]byte)) func() {
	s.simHubSubMu.Lock()
	s.simHubSubNextID++
	id := s.simHubSubNextID
	s.simHubSubs[id] = fn
	s.simHubSubMu.Unlock()
	return func() {
		s.simHubSubMu.Lock()
		delete(s.simHubSubs, id)
		s.simHubSubMu.Unlock()
	}
}

func (s *Server) logf(format string, args ...any) {
	if s.appLog != nil {
		msg := strings.TrimSpace(fmt.Sprintf(format, args...))
		s.appLog.Infof("%s", msg)
		return
	}
	if s.cfg.Log != nil {
		s.cfg.Log.Printf(format, args...)
	}
}

// DBPath returns the active `bbolt` database file path.
func (s *Server) DBPath() string {
	if s.store != nil {
		return s.store.Path()
	}
	return s.cfg.DBPath
}

// LogPath returns the active rolling `slaprf.log` file path (or `""` if memory-only).
func (s *Server) LogPath() string {
	return s.appLog.Path()
}

// AppLog returns the server's structured diagnostic logger.
func (s *Server) AppLog() *applog.Logger {
	return s.appLog
}

// MCPServer returns the server's Model Context Protocol (MCP) instance for `stdio` or HTTP serving.
func (s *Server) MCPServer() *mcp.Server {
	return s.mcpSrv
}

func (s *Server) activeSlapRFManager() *slaprf.Manager {
	if s.realEngine != nil {
		switch s.realEngine.TimingHardwareMode() {
		case domain.HardwareModeSlapRFBLE:
			return s.bleMgr
		case domain.HardwareModeSlapRFNet, domain.HardwareModeSlapRFWiFi:
			return s.netMgr
		}
	}
	return s.usbMgr
}

// Close flushes pending `bbolt` writes and shuts down all background goroutines and hardware links.
func (s *Server) Close() {
	s.stopOnce.Do(func() {
		close(s.stopCh)
	})
	// Flush persisted state (including active simulatorRunning mode) BEFORE stopping simulator/engines.
	if s.persistWorker != nil {
		s.persistWorker.Stop()
	}
	if s.sim != nil {
		s.sim.SetRunning(false)
	}
	if s.laprfEmulatorMgr != nil {
		s.laprfEmulatorMgr.close()
	}
	if s.laprfMgr != nil {
		s.laprfMgr.close()
	}
	if s.refLaprfMgr != nil {
		s.refLaprfMgr.close()
	}
	if s.rhMgr != nil {
		s.rhMgr.close()
	}
	if s.refRhMgr != nil {
		s.refRhMgr.close()
	}
	if s.fpvgateMgr != nil {
		s.fpvgateMgr.close()
	}
	if s.refFpvgateMgr != nil {
		s.refFpvgateMgr.close()
	}
	if s.netMgr != nil {
		s.netMgr.Close()
	}
	if s.refNetMgr != nil {
		s.refNetMgr.Close()
	}
	if s.refBleMgr != nil {
		s.refBleMgr.Close()
	}
	if s.refUsbMgr != nil {
		s.refUsbMgr.Close()
	}
	if s.bleMgr != nil {
		s.bleMgr.Close()
	}
	if s.usbMgr != nil {
		s.usbMgr.Close()
	}
	if s.stream != nil {
		s.stream.close()
	}
	if s.mcpSrv != nil {
		s.mcpSrv.Close()
	}
	if s.aiMgr != nil {
		s.aiMgr.close()
	}
	if s.gatecamSrv != nil {
		s.gatecamSrv.Close()
	}
	if s.realTraceStore != nil {
		_ = s.realTraceStore.Close()
	}
	if s.simTraceStore != nil {
		_ = s.simTraceStore.Close()
	}
	if s.store != nil {
		_ = s.store.Close()
	}
	if s.tempDBPath != "" {
		_ = os.Remove(s.tempDBPath)
	}
	if s.fwCache != nil {
		s.fwCache.close()
	}
	if s.ownsAppLog {
		_ = s.appLog.Close()
	}
}

// RegisterAPIRoutes attaches all native Go `/v1/*` endpoints onto mux.
func (s *Server) RegisterAPIRoutes(mux *http.ServeMux) {
	// Core engine, simulator, race sessions, practice sessions, pilots, gates, and storage routes
	s.apiSrv.RegisterRoutes(mux)

	// Server capabilities, authentication & bbolt storage status
	mux.HandleFunc("GET /v1/capabilities", s.handleCapabilities)
	mux.HandleFunc("POST /v1/auth/sessions", s.handleAuthLogin)
	mux.HandleFunc("GET /v1/auth/config", s.handleAuthConfig)
	mux.HandleFunc("PUT /v1/auth/config", s.handleAuthConfig)
	mux.HandleFunc("GET /v1/storage/status", s.handleStorageStatus)
	mux.HandleFunc("POST /v1/storage:recordBackup", s.handleStorageBackupRecorded)

	// Real-time event + binary telemetry WebSocket stream
	mux.HandleFunc("GET /v1/ws/stream", s.handleStreamWS)

	// SlapRF USB-C serial & ESP32-C5 ROM bootloader flasher
	mux.HandleFunc("GET /v1/slaprf/usb/ports", s.handleUSBPorts)
	mux.HandleFunc("GET /v1/slaprf/usb/connections", s.handleUSBStatus)
	mux.HandleFunc("POST /v1/slaprf/usb/connections", s.handleUSBConnect)
	mux.HandleFunc("POST /v1/slaprf/usb/connections:disconnectAll", s.handleUSBDisconnectAll)
	mux.HandleFunc("PUT /v1/slaprf/usb/connections/{slotIndex}", s.handleUSBConnect)
	mux.HandleFunc("DELETE /v1/slaprf/usb/connections/{slotIndex}", s.handleUSBDisconnectSlot)
	mux.HandleFunc("GET /v1/slaprf/usb/debug-slot", s.handleUSBDebugSlot)
	mux.HandleFunc("PUT /v1/slaprf/usb/debug-slot", s.handleUSBDebugSlot)
	mux.HandleFunc("POST /v1/slaprf/usb:command", s.handleUSBCommand)
	mux.HandleFunc("GET /v1/slaprf/usb/survey", s.handleUSBSurvey)
	mux.HandleFunc("PUT /v1/slaprf/usb/survey", s.handleUSBSurvey)
	mux.HandleFunc("GET /v1/sim/slaprf/hub-usb", s.handleSimHubUSB)
	mux.HandleFunc("PUT /v1/sim/slaprf/hub-usb", s.handleSimHubUSB)
	mux.HandleFunc("GET /v1/ws/slaprf/usb", s.handleUSBWS)
	mux.HandleFunc("GET /v1/ws/slaprf/usb-raw", s.handleUSBRawWS)

	// Pure-Go ESP32-C5 / ESP32-P4 / ESP32-S3 ROM bootloader firmware catalog, detection, readout, flash & erase
	mux.HandleFunc("GET /v1/firmware/images", s.handleFirmwareImages)
	mux.HandleFunc("GET /v1/wifi/networks", s.handleWiFiNetworks)
	mux.HandleFunc("POST /v1/firmware:detect", s.handleFirmwareDetect)
	mux.HandleFunc("POST /v1/firmware:read", s.handleFirmwareRead)
	mux.HandleFunc("POST /v1/firmware:flash", s.handleFirmwareFlash)
	mux.HandleFunc("POST /v1/firmware:erase", s.handleFirmwareErase)

	// Built-in AI Race Director & Voice Assistant (Antigravity `agy` & Claude Code `claude`) + Raw YAML API Specs
	mux.HandleFunc("GET /v1/ai/status", s.handleAIStatus)
	mux.HandleFunc("PUT /v1/ai/config", s.handleAIConfig)
	mux.HandleFunc("GET /v1/ai/providers/{provider}/key", s.handleAIProviderKey)
	mux.HandleFunc("POST /v1/ai/providers/{provider}", func(w http.ResponseWriter, r *http.Request) {
		raw := r.PathValue("provider")
		if strings.HasSuffix(raw, ":login") {
			s.handleAIProviderLogin(w, r)
			return
		}
		if strings.HasSuffix(raw, ":logout") {
			s.handleAIProviderLogout(w, r)
			return
		}
		http.NotFound(w, r)
	})
	mux.HandleFunc("POST /v1/ai/chat", s.handleAIChatStream)
	mux.HandleFunc("POST /v1/ai/prewarm", s.handleAIPrewarm)
	mux.HandleFunc("POST /v1/ai/tts", s.handleAITTS)
	mux.HandleFunc("POST /v1/ai/tts/prewarm", s.handleAITTSPrewarm)
	mux.HandleFunc("POST /v1/ai:reset", s.handleAIReset)
	mux.HandleFunc("POST /v1/ai:cancel", s.handleAICancel)
	mux.HandleFunc("GET /v1/mcp/status", s.handleMCPStatus)
	mux.HandleFunc("PUT /v1/mcp/config", s.handleMCPConfig)
	mux.HandleFunc("POST /v1/mcp/clients/{clientId}", s.handleMCPClientAction)
	mcp.RegisterSpecRoutes(mux)

	// SlapRF Bluetooth LE Hub
	mux.HandleFunc("GET /v1/slaprf/bluetooth/ports", s.handleBluetoothPorts)
	mux.HandleFunc("GET /v1/slaprf/bluetooth/connections", s.handleBluetoothStatus)
	mux.HandleFunc("POST /v1/slaprf/bluetooth/connections", s.handleBluetoothConnect)
	mux.HandleFunc("POST /v1/slaprf/bluetooth/connections:disconnectAll", s.handleBluetoothDisconnectAll)
	mux.HandleFunc("PUT /v1/slaprf/bluetooth/connections/{slotIndex}", s.handleBluetoothConnect)
	mux.HandleFunc("DELETE /v1/slaprf/bluetooth/connections/{slotIndex}", s.handleBluetoothDisconnectSlot)
	mux.HandleFunc("POST /v1/slaprf/bluetooth:command", s.handleBluetoothCommand)
	mux.HandleFunc("GET /v1/slaprf/bluetooth/survey", s.handleBluetoothSurvey)
	mux.HandleFunc("PUT /v1/slaprf/bluetooth/survey", s.handleBluetoothSurvey)
	mux.HandleFunc("GET /v1/ws/slaprf/bluetooth", s.handleBluetoothWS)

	// SlapRF PoE Ethernet / TCP Serial Bridge
	mux.HandleFunc("GET /v1/slaprf/network/ports", s.handleNetworkPorts)
	mux.HandleFunc("GET /v1/slaprf/network/devices", s.handleNetworkDevices)
	mux.HandleFunc("GET /v1/slaprf/network/bridge", s.handleNetworkBridgeStatus)
	mux.HandleFunc("POST /v1/slaprf/network/bridge:action", s.handleNetworkBridgeAction)
	mux.HandleFunc("GET /v1/slaprf/network/connections", s.handleNetworkStatus)
	mux.HandleFunc("POST /v1/slaprf/network/connections", s.handleNetworkConnect)
	mux.HandleFunc("POST /v1/slaprf/network/connections:disconnectAll", s.handleNetworkDisconnectAll)
	mux.HandleFunc("PUT /v1/slaprf/network/connections/{slotIndex}", s.handleNetworkConnect)
	mux.HandleFunc("DELETE /v1/slaprf/network/connections/{slotIndex}", s.handleNetworkDisconnectSlot)
	mux.HandleFunc("POST /v1/slaprf/network:command", s.handleNetworkCommand)
	mux.HandleFunc("GET /v1/slaprf/network/survey", s.handleNetworkSurvey)
	mux.HandleFunc("PUT /v1/slaprf/network/survey", s.handleNetworkSurvey)
	mux.HandleFunc("GET /v1/ws/slaprf/network", s.handleNetworkWS)

	// Shared SlapRF timer inventory
	mux.HandleFunc("DELETE /v1/slaprf/known-timers/{fp}", s.handleSlapRFKnownForget)

	// ImmersionRC LapRF 8-Way hardware links
	mux.HandleFunc("GET /v1/laprf/network/devices", s.handleLapRFDiscover)
	mux.HandleFunc("GET /v1/laprf/usb/ports", s.handleLapRFUSBPorts)
	mux.HandleFunc("GET /v1/laprf/connections", s.handleLapRFStatus)
	mux.HandleFunc("POST /v1/laprf/connections", s.handleLapRFConnect)
	mux.HandleFunc("POST /v1/laprf/connections/{timerId}", s.handleLapRFSessionAction)
	mux.HandleFunc("DELETE /v1/laprf/connections/{timerId}", s.handleLapRFDisconnect)
	mux.HandleFunc("POST /v1/laprf:sync", s.handleLapRFSync)

	// RotorHazard hardware links
	mux.HandleFunc("GET /v1/rotorhazard/network/devices", s.handleRotorHazardDiscover)
	mux.HandleFunc("GET /v1/rotorhazard/usb/ports", s.handleRHUSBPorts)
	mux.HandleFunc("GET /v1/rotorhazard/connections", s.handleRHStatus)
	mux.HandleFunc("POST /v1/rotorhazard/connections", s.handleRHConnect)
	mux.HandleFunc("POST /v1/rotorhazard/connections/{timerId}", s.handleRHSessionAction)
	mux.HandleFunc("DELETE /v1/rotorhazard/connections/{timerId}", s.handleRHDisconnect)
	mux.HandleFunc("POST /v1/rotorhazard:sync", s.handleRHSync)

	// FPVGate hardware links (S3 HTTP/SSE & C5MK USB serial)
	mux.HandleFunc("GET /v1/fpvgate/network/devices", s.handleFPVGateDiscover)
	mux.HandleFunc("GET /v1/fpvgate/usb/ports", s.handleFPVGateUSBPorts)
	mux.HandleFunc("GET /v1/fpvgate/connections", s.handleFPVGateStatus)
	mux.HandleFunc("POST /v1/fpvgate/connections", s.handleFPVGateConnect)
	mux.HandleFunc("POST /v1/fpvgate/connections/{timerId}", s.handleFPVGateSessionAction)
	mux.HandleFunc("DELETE /v1/fpvgate/connections/{timerId}", s.handleFPVGateDisconnect)
	mux.HandleFunc("POST /v1/fpvgate:sync", s.handleFPVGateSync)

	// Native Go LapRF :5403 TCP emulator
	mux.HandleFunc("GET /v1/laprf-emulator", s.handleLapRFEmulatorStatus)
	mux.HandleFunc("PUT /v1/laprf-emulator", s.handleLapRFEmulatorConfig)
	mux.HandleFunc("PATCH /v1/laprf-emulator", s.handleLapRFEmulatorConfig)

	// Official MultiGP WebService proxy
	mux.HandleFunc("POST /v1/race/multigp/proxy/{subPath...}", s.handleMultiGPProxy)
	mux.HandleFunc("PUT /v1/race/multigp/proxy/{subPath...}", s.handleMultiGPProxy)

	// In-process GateCam optical verification routes (/v1/gatecam/*)
	if s.gatecamSrv != nil {
		s.gatecamSrv.RegisterAPIRoutes(mux)
	}
}

// ServeFirmwareAsset serves `GET /firmware/<filename>` and `HEAD /firmware/<filename>` using
// local staging/cache first and on-demand GitHub Releases CDN fetch + disk caching when needed.
func (s *Server) ServeFirmwareAsset(w http.ResponseWriter, r *http.Request) {
	s.handleStaticFirmwareAsset(w, r)
}

// Handler returns a complete http.Handler with CORS/Private-Network-Access support, `/v1/*`, `/mcp`, and embedded SPA.
func (s *Server) Handler() http.Handler {
	apiMux := http.NewServeMux()
	s.RegisterAPIRoutes(apiMux)
	if s.mcpSrv != nil {
		mcpHandler := s.serveMCPHandler()
		apiMux.Handle("/mcp", mcpHandler)
		apiMux.Handle("/mcp/", mcpHandler)
	}
	apiMux.HandleFunc("/firmware/", s.handleStaticFirmwareAsset)

	if s.cfg.StaticFS == nil {
		return s.withCORSAndPNA(apiMux)
	}

	staticMux := http.NewServeMux()
	fileServer := http.FileServer(http.FS(s.cfg.StaticFS))
	staticMux.HandleFunc("/firmware/", s.handleStaticFirmwareAsset)
	staticMux.HandleFunc("/sw.js", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = io.WriteString(w, "// SlapRF Portable: service worker disabled (assets served locally from binary)\nself.addEventListener('install', () => self.skipWaiting());\nself.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));\n")
	})
	staticMux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/fly" {
			target := "/fly/"
			if r.URL.RawQuery != "" {
				target += "?" + r.URL.RawQuery
			}
			http.Redirect(w, r, target, http.StatusMovedPermanently)
			return
		}
		if r.URL.Path == "/docs" || strings.HasPrefix(r.URL.Path, "/docs/") {
			if _, docsErr := fs.Stat(s.cfg.StaticFS, "docs/index.html"); docsErr != nil {
				target := "https://slaprf.app" + r.URL.Path
				if target == "https://slaprf.app/docs" {
					target = "https://slaprf.app/docs/"
				}
				if r.URL.RawQuery != "" {
					target += "?" + r.URL.RawQuery
				}
				http.Redirect(w, r, target, http.StatusFound)
				return
			}
			if r.URL.Path == "/docs" {
				http.Redirect(w, r, "/docs/", http.StatusMovedPermanently)
				return
			}
		}
		cleanPath := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
		if strings.HasPrefix(cleanPath, "vendor/") || strings.HasPrefix(cleanPath, "models/") {
			w.Header().Set("Cache-Control", "public, max-age=3600")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		if cleanPath == "" {
			cleanPath = "index.html"
		}
		// Native Go Server Mode never serves WASM, legacy unversioned /api paths, or /.well-known/* probes as SPA HTML.
		if cleanPath == "wasm" || strings.HasPrefix(cleanPath, "wasm/") || cleanPath == "api" || strings.HasPrefix(cleanPath, "api/") || cleanPath == ".well-known" || strings.HasPrefix(cleanPath, ".well-known/") {
			http.NotFound(w, r)
			return
		}
		if _, err := fs.Stat(s.cfg.StaticFS, cleanPath); err != nil {
			if cleanPath != "docs" && !strings.HasPrefix(cleanPath, "docs/") && !strings.Contains(path.Base(cleanPath), ".") {
				if indexBytes, readErr := fs.ReadFile(s.cfg.StaticFS, "index.html"); readErr == nil {
					w.Header().Set("Content-Type", "text/html; charset=utf-8")
					_, _ = w.Write(indexBytes)
					return
				}
			}
		}
		fileServer.ServeHTTP(w, r)
	})

	combined := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if isVersionedAPIPath(r.URL.Path) || isMCPPath(r.URL.Path) {
			apiMux.ServeHTTP(w, r)
			return
		}
		staticMux.ServeHTTP(w, r)
	})
	return s.withCORSAndPNA(combined)
}

// IsLoopbackRemoteAddr reports whether an http.Request.RemoteAddr originates from loopback (127.0.0.0/8 or ::1).
func IsLoopbackRemoteAddr(remoteAddr string) bool {
	host := strings.TrimSpace(remoteAddr)
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	host = strings.Trim(host, "[]")
	if ip := net.ParseIP(host); ip != nil {
		return ip.IsLoopback()
	}
	return strings.EqualFold(host, "localhost")
}

// SetLANPort records the active TCP port bound for LAN Radio Link / SlapRF Fly traffic (0 when unbound).
func (s *Server) SetLANPort(port int) {
	if s == nil {
		return
	}
	if port < 0 || port > 65535 {
		port = 0
	}
	s.lanPort.Store(int32(port))
}

// LANPort returns the active TCP port bound for LAN Radio Link / SlapRF Fly traffic (0 when unbound).
func (s *Server) LANPort() int {
	if s == nil {
		return 0
	}
	return int(s.lanPort.Load())
}

// RadioLinkLANHandler returns a sandboxed HTTP handler for non-loopback LAN clients when Radio Link
// is enabled without full `-lan` remote admin access. It exposes ONLY:
//   - Binary `/v1/radio/frame`, binary `/v1/radio:frame`, and `/v1/radio/scripts` (UID & role-gated)
//   - Static `/fly/*` Pilot Companion assets and shared `/i18n/*`, `/sounds/*`, `/icons/*`, `/styles/*`
//
// Any attempt to access `/v1/*` admin endpoints returns 403 Forbidden, and removing `/fly` from a
// browser URL redirects (`302 Found`) straight back to `/fly/`.
func (s *Server) RadioLinkLANHandler() http.Handler {
	apiMux := http.NewServeMux()
	s.RegisterAPIRoutes(apiMux)

	var fileServer http.Handler
	if s.cfg.StaticFS != nil {
		fileServer = http.FileServer(http.FS(s.cfg.StaticFS))
	}

	sandboxed := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := r.URL.Path
		if isVersionedAPIPath(p) || isMCPPath(p) || strings.HasPrefix(p, "/firmware/") || p == "/api" || strings.HasPrefix(p, "/api/") {
			if isRadioLinkPublicAPIRequest(r) {
				if isMobileLinkClientRequest(r) {
					if !s.IsMobileLinkEnabled() {
						writeJSONNoStore(w, http.StatusForbidden, map[string]any{
							"error": "mobile link is disabled",
						})
						return
					}
				} else if !s.IsHandsetRadioLinkEnabled() {
					// Allow /v1/version when either Radio Link or Mobile Link is enabled so About version checks work.
					if p != "/v1/version" || !s.IsRadioLinkEnabled() {
						writeJSONNoStore(w, http.StatusForbidden, map[string]any{
							"error": "radio link is disabled",
						})
						return
					}
				}
				apiMux.ServeHTTP(w, r)
				return
			}
			writeJSONNoStore(w, http.StatusForbidden, map[string]any{
				"error": "remote LAN access is restricted to Mobile Link and Radio Link",
			})
			return
		}

		if p == "/fly" {
			target := "/fly/"
			if r.URL.RawQuery != "" {
				target += "?" + r.URL.RawQuery
			}
			http.Redirect(w, r, target, http.StatusFound)
			return
		}
		if p == "/sw.js" || p == "/fly/sw.js" {
			w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
			w.Header().Set("Cache-Control", "no-store")
			_, _ = io.WriteString(w, "// SlapRF Fly LAN: service worker disabled\nself.addEventListener('install', () => self.skipWaiting());\nself.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));\n")
			return
		}

		cleanPath := strings.TrimPrefix(path.Clean("/"+p), "/")
		isAllowedStatic := cleanPath == "fly" ||
			strings.HasPrefix(cleanPath, "fly/") ||
			strings.HasPrefix(cleanPath, "i18n/") ||
			strings.HasPrefix(cleanPath, "sounds/") ||
			strings.HasPrefix(cleanPath, "icons/") ||
			strings.HasPrefix(cleanPath, "styles/") ||
			strings.HasPrefix(cleanPath, "vendor/") ||
			strings.HasPrefix(cleanPath, "models/") ||
			cleanPath == "favicon.ico"

		if !isAllowedStatic {
			if (r.Method == http.MethodGet || r.Method == http.MethodHead) &&
				(cleanPath == "" || cleanPath == "index.html" ||
					cleanPath == "docs" || strings.HasPrefix(cleanPath, "docs/") ||
					cleanPath == "link" || strings.HasPrefix(cleanPath, "link/") ||
					!strings.Contains(path.Base(cleanPath), ".")) {
				target := "/fly/"
				if r.URL.RawQuery != "" {
					target += "?" + r.URL.RawQuery
				}
				http.Redirect(w, r, target, http.StatusFound)
				return
			}
			writeJSONNoStore(w, http.StatusForbidden, map[string]any{
				"error": "remote LAN access is restricted to SlapRF Fly and Radio Link",
			})
			return
		}

		if s.cfg.StaticFS == nil || fileServer == nil {
			http.NotFound(w, r)
			return
		}

		if strings.HasPrefix(cleanPath, "vendor/") || strings.HasPrefix(cleanPath, "models/") {
			w.Header().Set("Cache-Control", "public, max-age=3600")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		if cleanPath == "fly" {
			cleanPath = "fly/index.html"
		}
		if strings.HasPrefix(cleanPath, "fly/") {
			if _, err := fs.Stat(s.cfg.StaticFS, cleanPath); err != nil {
				if cleanPath == "fly/index.html" || !strings.Contains(path.Base(cleanPath), ".") {
					if indexBytes, readErr := fs.ReadFile(s.cfg.StaticFS, "fly/index.html"); readErr == nil {
						w.Header().Set("Content-Type", "text/html; charset=utf-8")
						_, _ = w.Write(indexBytes)
						return
					}
					http.NotFound(w, r)
					return
				}
			}
		}
		fileServer.ServeHTTP(w, r)
	})

	return s.withCORSAndPNA(sandboxed)
}

// NewStaticBrowserHandler returns a pure static HTTP handler that mimics https://slaprf.app
// (Standalone Browser Demo Mode: serves index.html, dist/app.js, wasm/slaprf.wasm, wasm/wasm_exec.js,
// styles, icons, and sounds with zero Go `/v1/*` backend routes and zero `slaprf.db`).
func NewStaticBrowserHandler(siteFS fs.FS) http.Handler {
	mux := http.NewServeMux()
	if siteFS == nil {
		return mux
	}
	fileServer := http.FileServer(http.FS(siteFS))
	mux.HandleFunc("/v1", http.NotFound)
	mux.HandleFunc("/v1/", http.NotFound)
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/fly" {
			target := "/fly/"
			if r.URL.RawQuery != "" {
				target += "?" + r.URL.RawQuery
			}
			http.Redirect(w, r, target, http.StatusMovedPermanently)
			return
		}
		if r.URL.Path == "/docs" || strings.HasPrefix(r.URL.Path, "/docs/") {
			if _, docsErr := fs.Stat(siteFS, "docs/index.html"); docsErr != nil {
				target := "https://slaprf.app" + r.URL.Path
				if target == "https://slaprf.app/docs" {
					target = "https://slaprf.app/docs/"
				}
				if r.URL.RawQuery != "" {
					target += "?" + r.URL.RawQuery
				}
				http.Redirect(w, r, target, http.StatusFound)
				return
			}
			if r.URL.Path == "/docs" {
				http.Redirect(w, r, "/docs/", http.StatusMovedPermanently)
				return
			}
		}
		cleanPath := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
		if strings.HasPrefix(cleanPath, "vendor/") || strings.HasPrefix(cleanPath, "models/") {
			w.Header().Set("Cache-Control", "public, max-age=3600")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		if cleanPath == "" {
			cleanPath = "index.html"
		}
		if strings.HasSuffix(strings.ToLower(cleanPath), ".wasm") {
			w.Header().Set("Content-Type", "application/wasm")
		}
		if _, err := fs.Stat(siteFS, cleanPath); err != nil {
			if cleanPath != "docs" && !strings.HasPrefix(cleanPath, "docs/") && !strings.Contains(path.Base(cleanPath), ".") {
				if indexBytes, readErr := fs.ReadFile(siteFS, "index.html"); readErr == nil {
					w.Header().Set("Content-Type", "text/html; charset=utf-8")
					_, _ = w.Write(indexBytes)
					return
				}
			}
		}
		fileServer.ServeHTTP(w, r)
	})
	return mux
}

func isLoopbackHost(h string) bool {
	h = strings.ToLower(strings.Trim(h, "[]"))
	return h == "127.0.0.1" || h == "localhost" || h == "::1"
}

func (s *Server) handleCapabilities(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if !s.isAllowedOrigin(r) {
		http.Error(w, "forbidden origin", http.StatusForbidden)
		return
	}
	resp := CapabilitiesResponse{
		Portable:            true,
		Version:             s.cfg.Version,
		Hostname:            s.hostname,
		StorageBackend:      "bbolt",
		NativeEngine:        true,
		NativeUSB:           !s.cfg.DisableUSB,
		GateCamSupported:    runtime.GOOS == "linux" || runtime.GOOS == "darwin" || runtime.GOOS == "windows" || runtime.GOOS == "android",
		LanIPs:              LanIPs(),
		LanPort:             s.LANPort(),
		LanRaceControl:      s.cfg.AllowLANOrigins,
		LaprfEmulator:       true,
		LaprfClient:         true,
		RotorHazardDiscover: true,
		FPVGateDiscover:     true,
		MultigpProxy:        true,
		AuthRequired:        s.isAuthEnabled(),
		Authenticated:       s.isRequestAuthenticated(r),
		McpEndpoint:         s.mcpSrv != nil && isDesktopAIAssistantSupported(),
	}
	writeJSONNoStore(w, http.StatusOK, resp)
}

func (s *Server) handleStorageStatus(w http.ResponseWriter, r *http.Request) {
	if !s.isAllowedOrigin(r) {
		http.Error(w, "forbidden origin", http.StatusForbidden)
		return
	}
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if s.store == nil {
		writeJSONNoStore(w, http.StatusOK, storage.Status{Backend: "memory"})
		return
	}
	writeJSONNoStore(w, http.StatusOK, s.store.Status())
}

func (s *Server) handleStorageBackupRecorded(w http.ResponseWriter, r *http.Request) {
	if !s.isAllowedOrigin(r) {
		http.Error(w, "forbidden origin", http.StatusForbidden)
		return
	}
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if s.store == nil {
		writeJSONNoStore(w, http.StatusOK, storage.Status{Backend: "memory"})
		return
	}
	_ = s.store.RecordBackupTimestamp(time.Now().UnixMilli())
	s.appLog.Infof("[Storage] Exported application data backup")
	writeJSONNoStore(w, http.StatusOK, s.store.Status())
}

// --- MultiGP Reverse Proxy (/v1/race/multigp/proxy/*) ---

func isSafeMultiGPPath(sub string) bool {
	if sub == "" || strings.Contains(sub, "..") || strings.HasPrefix(sub, "/") {
		return false
	}
	for i := 0; i < len(sub); i++ {
		c := sub[i]
		valid := (c >= 'a' && c <= 'z') ||
			(c >= 'A' && c <= 'Z') ||
			(c >= '0' && c <= '9') ||
			c == '/' || c == '_' || c == '-'
		if !valid {
			return false
		}
	}
	return true
}

func (s *Server) handleMultiGPProxy(w http.ResponseWriter, r *http.Request) {
	if !s.isAllowedOrigin(r) {
		http.Error(w, "forbidden origin", http.StatusForbidden)
		return
	}
	if r.Method != http.MethodPost && r.Method != http.MethodPut {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	sub := r.PathValue("subPath")
	if sub == "" {
		sub = strings.TrimPrefix(r.URL.Path, "/v1/race/multigp/proxy/")
	}
	sub = strings.Trim(sub, "/")
	if !isSafeMultiGPPath(sub) {
		http.Error(w, "invalid MultiGP endpoint path", http.StatusBadRequest)
		return
	}

	targetURL := s.cfg.MultiGPBaseURL + "/" + sub
	if r.URL.RawQuery != "" {
		targetURL += "?" + r.URL.RawQuery
	}

	bodyBytes, err := io.ReadAll(io.LimitReader(r.Body, 2<<20))
	if err != nil {
		http.Error(w, "failed to read request body", http.StatusBadRequest)
		return
	}

	upReq, err := http.NewRequestWithContext(r.Context(), r.Method, targetURL, bytes.NewReader(bodyBytes))
	if err != nil {
		http.Error(w, "failed to build upstream request", http.StatusInternalServerError)
		return
	}
	upReq.Header.Set("Content-Type", "application/json")
	upReq.Header.Set("Accept", "application/json")
	upReq.Header.Set("User-Agent", "SlapRF/"+s.cfg.Version)

	resp, err := s.httpClient.Do(upReq)
	if err != nil {
		writeJSONNoStore(w, http.StatusBadGateway, map[string]any{
			"status":            false,
			"statusDescription": fmt.Sprintf("MultiGP upstream request failed: %v", err),
		})
		return
	}
	defer resp.Body.Close()

	respBytes, _ := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	ct := resp.Header.Get("Content-Type")
	if ct == "" {
		ct = "application/json; charset=utf-8"
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(resp.StatusCode)
	_, _ = w.Write(respBytes)
}

// --- LAN Target Validation & Discovery (/v1/laprf/network/devices & /v1/rotorhazard/network/devices) ---

func isAllowedLapRFTargetIP(ip net.IP, allowLoopback bool) bool {
	if ip == nil || ip.IsUnspecified() || ip.IsMulticast() {
		return false
	}
	if v4 := ip.To4(); v4 != nil {
		if v4[0] == 169 && v4[1] == 254 && v4[2] == 169 && v4[3] == 254 {
			return false
		}
	}
	if ip.IsLoopback() {
		return allowLoopback
	}
	return ip.IsPrivate() || ip.IsLinkLocalUnicast()
}

func resolveAllowedLapRFAddr(ctx context.Context, host string, port int, allowLoopback bool) (string, error) {
	host = strings.TrimSpace(host)
	if host == "" {
		return "", errors.New("missing target host")
	}
	if port < 1 || port > 65535 {
		return "", fmt.Errorf("invalid TCP port %d", port)
	}
	if ip := net.ParseIP(host); ip != nil {
		if !isAllowedLapRFTargetIP(ip, allowLoopback) {
			return "", fmt.Errorf("target IP %s is not a private LAN or link-local address", ip)
		}
		return net.JoinHostPort(ip.String(), strconv.Itoa(port)), nil
	}
	ips, err := net.DefaultResolver.LookupIPAddr(ctx, host)
	if err != nil || len(ips) == 0 {
		return "", fmt.Errorf("cannot resolve host %q", host)
	}
	for _, ipa := range ips {
		if isAllowedLapRFTargetIP(ipa.IP, allowLoopback) {
			return net.JoinHostPort(ipa.IP.String(), strconv.Itoa(port)), nil
		}
	}
	return "", fmt.Errorf("host %q did not resolve to a local LAN address", host)
}

func (s *Server) handleLapRFDiscover(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if !s.isAllowedOrigin(r) {
		http.Error(w, "forbidden origin", http.StatusForbidden)
		return
	}
	port := DefaultLapRFPort
	if pStr := r.URL.Query().Get("port"); pStr != "" {
		if p, err := strconv.Atoi(pStr); err == nil && p >= 1 && p <= 65535 {
			port = p
		}
	}

	var candidates []string
	if explicitHosts := strings.TrimSpace(r.URL.Query().Get("hosts")); explicitHosts != "" {
		for _, raw := range strings.Split(explicitHosts, ",") {
			raw = strings.TrimSpace(raw)
			if ip := net.ParseIP(raw); ip != nil && isAllowedLapRFTargetIP(ip, true) {
				candidates = append(candidates, ip.String())
			}
		}
	} else if subnet := strings.TrimSpace(r.URL.Query().Get("subnet")); subnet != "" {
		parts := strings.Split(subnet, ".")
		if len(parts) == 3 {
			for hostOctet := 1; hostOctet <= 254; hostOctet++ {
				ipStr := fmt.Sprintf("%s.%d", subnet, hostOctet)
				if ip := net.ParseIP(ipStr); ip != nil && isAllowedLapRFTargetIP(ip, false) {
					candidates = append(candidates, ipStr)
				}
			}
		}
	} else {
		selfIPs := make(map[string]bool)
		emulPort := s.laprfEmulatorMgr.listeningPort()
		for _, ipStr := range LanIPs() {
			if emulPort == port {
				selfIPs[ipStr] = true
			}
		}
		seenPrefix := make(map[string]bool)
		for _, ipStr := range LanIPs() {
			ip := net.ParseIP(ipStr).To4()
			if ip == nil || !ip.IsPrivate() {
				continue
			}
			prefix := fmt.Sprintf("%d.%d.%d", ip[0], ip[1], ip[2])
			if seenPrefix[prefix] || len(seenPrefix) >= 4 {
				continue
			}
			seenPrefix[prefix] = true
			for hostOctet := 1; hostOctet <= 254; hostOctet++ {
				cand := fmt.Sprintf("%s.%d", prefix, hostOctet)
				if !selfIPs[cand] {
					candidates = append(candidates, cand)
				}
			}
		}
	}

	// Exclude already-connected LapRF TCP endpoints so clicking Discover never opens a second
	// concurrent TCP socket against an STM32/LwIP stack that is already actively streaming.
	connectedHosts := make(map[string]DiscoveredLapRFDevice)
	if s.laprfMgr != nil {
		for _, snap := range s.laprfMgr.Snapshots() {
			if !snap.Connected || strings.EqualFold(snap.Transport, "usb") {
				continue
			}
			h, pStr, err := net.SplitHostPort(snap.Endpoint)
			if err != nil {
				continue
			}
			p, _ := strconv.Atoi(pStr)
			if p == 0 {
				p = DefaultLapRFPort
			}
			if p == port && h != "" {
				connectedHosts[h] = DiscoveredLapRFDevice{Host: h, Port: p, Verified: true}
			}
		}
	}
	if len(connectedHosts) > 0 {
		filtered := candidates[:0]
		for _, c := range candidates {
			if _, already := connectedHosts[c]; !already {
				filtered = append(filtered, c)
			}
		}
		candidates = filtered
	}

	found := ProbeLapRFHosts(r.Context(), candidates, port, 450*time.Millisecond)
	for _, dev := range connectedHosts {
		found = append([]DiscoveredLapRFDevice{dev}, found...)
	}
	writeJSONNoStore(w, http.StatusOK, map[string]any{
		"devices": found,
	})
}

// ProbeLapRFHosts probes candidate hosts in parallel on port and verifies whether they emit a valid
// 0x5A...0x5B LapRF frame when queried with the ImmersionRC 0xDA0C [0x02, 0x00] RTC_TIME request.
// Probes are lightly paced (3 ms stagger, concurrency 16) so embedded STM32/LwIP Ethernet stacks
// like the ImmersionRC LapRF 8-Way do not overflow their small RX pbuf pool during a /24 ARP sweep.
func ProbeLapRFHosts(ctx context.Context, hosts []string, port int, dialTimeout time.Duration) []DiscoveredLapRFDevice {
	if len(hosts) == 0 {
		return []DiscoveredLapRFDevice{}
	}
	sem := make(chan struct{}, 16)
	var mu sync.Mutex
	out := make([]DiscoveredLapRFDevice, 0)
	var wg sync.WaitGroup
	probePkt := laprf.BuildTimeSyncRequest()
	pace := len(hosts) > 16

	for idx, h := range hosts {
		host := h
		if pace && idx > 0 {
			select {
			case <-ctx.Done():
				break
			case <-time.After(3 * time.Millisecond):
			}
		}
		wg.Add(1)
		go func() {
			defer wg.Done()
			select {
			case sem <- struct{}{}:
				defer func() { <-sem }()
			case <-ctx.Done():
				return
			}
			d := net.Dialer{Timeout: dialTimeout}
			conn, err := d.DialContext(ctx, "tcp", net.JoinHostPort(host, strconv.Itoa(port)))
			if err != nil {
				return
			}
			defer conn.Close()

			verified := false
			// Send the ImmersionRC 0xDA0C [0x02, 0x00] RTC_TIME request so physical LapRF 8-Way
			// units reply immediately (< 20 ms) without waiting for the 2.0 s idle STATUS heartbeat.
			_ = conn.SetDeadline(time.Now().Add(800 * time.Millisecond))
			_, _ = conn.Write(probePkt)
			acc := make([]byte, 0, 512)
			chunk := make([]byte, 512)
			for !verified && len(acc) < 2048 {
				n, readErr := conn.Read(chunk)
				if n > 0 {
					acc = append(acc, chunk[:n]...)
					for i := 0; i < len(acc); i++ {
						if acc[i] == laprf.ByteSOR {
							for j := i + 1; j < len(acc); j++ {
								if acc[j] == laprf.ByteEOR {
									if _, decErr := laprf.DecodeFrame(acc[i : j+1]); decErr == nil {
										verified = true
										break
									}
								}
							}
						}
						if verified {
							break
						}
					}
				}
				if readErr != nil {
					break
				}
			}

			mu.Lock()
			out = append(out, DiscoveredLapRFDevice{
				Host:     host,
				Port:     port,
				Verified: verified,
			})
			mu.Unlock()
		}()
	}
	wg.Wait()
	sort.Slice(out, func(i, j int) bool {
		if out[i].Verified != out[j].Verified {
			return out[i].Verified
		}
		return out[i].Host < out[j].Host
	})
	return out
}

func (s *Server) handleRotorHazardDiscover(w http.ResponseWriter, r *http.Request) {
	if !s.isAllowedOrigin(r) {
		http.Error(w, "forbidden origin", http.StatusForbidden)
		return
	}
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	port := DefaultRotorHazardPort
	if pStr := strings.TrimSpace(r.URL.Query().Get("port")); pStr != "" {
		if p, err := strconv.Atoi(pStr); err == nil && p >= 1 && p <= 65535 {
			port = p
		}
	}

	isDefaultScan := false
	var candidates []string
	if explicitHosts := strings.TrimSpace(r.URL.Query().Get("hosts")); explicitHosts != "" {
		for _, raw := range strings.Split(explicitHosts, ",") {
			raw = strings.TrimSpace(raw)
			if ip := net.ParseIP(raw); ip != nil && isAllowedLapRFTargetIP(ip, true) {
				candidates = append(candidates, ip.String())
			}
		}
	} else if subnet := strings.TrimSpace(r.URL.Query().Get("subnet")); subnet != "" {
		parts := strings.Split(subnet, ".")
		if len(parts) == 3 {
			for hostOctet := 1; hostOctet <= 254; hostOctet++ {
				ipStr := fmt.Sprintf("%s.%d", subnet, hostOctet)
				if ip := net.ParseIP(ipStr); ip != nil && isAllowedLapRFTargetIP(ip, false) {
					candidates = append(candidates, ipStr)
				}
			}
		}
	} else {
		isDefaultScan = true
		candidates = append(candidates, "127.0.0.1")
		seenPrefix := make(map[string]bool)
		for _, ipStr := range LanIPs() {
			ip := net.ParseIP(ipStr).To4()
			if ip == nil || !ip.IsPrivate() {
				continue
			}
			prefix := fmt.Sprintf("%d.%d.%d", ip[0], ip[1], ip[2])
			if seenPrefix[prefix] || len(seenPrefix) >= 4 {
				continue
			}
			seenPrefix[prefix] = true
			for hostOctet := 1; hostOctet <= 254; hostOctet++ {
				candidates = append(candidates, fmt.Sprintf("%s.%d", prefix, hostOctet))
			}
		}
	}

	found := ProbeRotorHazardHosts(r.Context(), candidates, port, 450*time.Millisecond)
	// On macOS, AirPlay Receiver occupies port 5000, so local RotorHazard instances often run on
	// an alternate port (5050, 5001, 8000). Probe localhost fallback ports automatically on default scans.
	if isDefaultScan && port == DefaultRotorHazardPort {
		for _, altPort := range []int{5050, 5001, 8000} {
			altFound := ProbeRotorHazardHosts(r.Context(), []string{"127.0.0.1"}, altPort, 200*time.Millisecond)
			found = append(found, altFound...)
		}
	}
	writeJSONNoStore(w, http.StatusOK, map[string]any{
		"devices": found,
	})
}

// ProbeRotorHazardHosts probes candidate LAN hosts in parallel on port (default 5000) via an
// Engine.IO v4 HTTP polling handshake (`/socket.io/?EIO=4&transport=polling`) and verifies `0{...}`.
func ProbeRotorHazardHosts(ctx context.Context, hosts []string, port int, timeout time.Duration) []DiscoveredRotorHazardDevice {
	if len(hosts) == 0 {
		return []DiscoveredRotorHazardDevice{}
	}
	sem := make(chan struct{}, 64)
	var mu sync.Mutex
	out := make([]DiscoveredRotorHazardDevice, 0)
	var wg sync.WaitGroup

	hc := &http.Client{Timeout: timeout}
	for _, h := range hosts {
		host := h
		wg.Add(1)
		go func() {
			defer wg.Done()
			select {
			case sem <- struct{}{}:
				defer func() { <-sem }()
			case <-ctx.Done():
				return
			}
			target := fmt.Sprintf("http://%s/socket.io/?EIO=4&transport=polling", net.JoinHostPort(host, strconv.Itoa(port)))
			req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
			if err != nil {
				return
			}
			resp, err := hc.Do(req)
			if err != nil {
				return
			}
			bodyBytes, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
			_ = resp.Body.Close()

			verified := false
			for _, pkt := range rotorhazard.SplitEIOPayload(string(bodyBytes)) {
				if openPkt, decErr := rotorhazard.DecodeEIOOpen(pkt); decErr == nil && openPkt.SID != "" {
					verified = true
					break
				}
			}
			if !verified {
				return
			}
			mu.Lock()
			out = append(out, DiscoveredRotorHazardDevice{
				Host:     host,
				Port:     port,
				Verified: true,
			})
			mu.Unlock()
		}()
	}
	wg.Wait()
	sort.Slice(out, func(i, j int) bool {
		return out[i].Host < out[j].Host
	})
	return out
}

func isVirtualBridgeInterface(name string) bool {
	lower := strings.ToLower(strings.TrimSpace(name))
	for _, pfx := range []string{"docker", "br-", "virbr", "veth", "cni", "flannel", "podman", "lxcbr"} {
		if strings.HasPrefix(lower, pfx) {
			return true
		}
	}
	return false
}

// IsRadioLinkEnabled reports whether any Pilot Link LAN surface (Radio Link or Mobile Link) is enabled
// in either the real or simulator workspace.
func (s *Server) IsRadioLinkEnabled() bool {
	if s == nil {
		return false
	}
	if s.realEngine != nil {
		c := s.realEngine.RadioLinkConfig()
		if c.Enabled || c.MobileEnabled {
			return true
		}
	}
	if s.simEngine != nil {
		c := s.simEngine.RadioLinkConfig()
		if c.Enabled || c.MobileEnabled {
			return true
		}
	}
	return false
}

// IsHandsetRadioLinkEnabled reports whether EdgeTX Radio Link (`cfg.Enabled`) is enabled in either workspace.
func (s *Server) IsHandsetRadioLinkEnabled() bool {
	if s == nil {
		return false
	}
	if s.sim != nil && s.sim.IsRunning() && s.simEngine != nil {
		return s.simEngine.RadioLinkConfig().Enabled
	}
	if s.realEngine != nil && s.realEngine.RadioLinkConfig().Enabled {
		return true
	}
	if s.simEngine != nil && s.simEngine.RadioLinkConfig().Enabled {
		return true
	}
	return false
}

// IsMobileLinkEnabled reports whether Mobile Link (`cfg.MobileEnabled`) is enabled in the active (or either) workspace.
func (s *Server) IsMobileLinkEnabled() bool {
	if s == nil {
		return false
	}
	if s.sim != nil && s.sim.IsRunning() && s.simEngine != nil {
		return s.simEngine.RadioLinkConfig().MobileEnabled
	}
	if s.realEngine != nil && s.realEngine.RadioLinkConfig().MobileEnabled {
		return true
	}
	if s.simEngine != nil && s.simEngine.RadioLinkConfig().MobileEnabled {
		return true
	}
	return false
}

// LanIPs returns this machine's active, non-loopback IPv4 addresses (excluding down interfaces
// and local container/VM bridges like docker0 so USB-Ethernet and Wi-Fi adapters are never crowded out).
func LanIPs() []string {
	var out []string
	if ifaces, err := net.Interfaces(); err == nil {
		for _, iface := range ifaces {
			if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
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
				if ipn, ok := a.(*net.IPNet); ok && !ipn.IP.IsLoopback() && !ipn.IP.IsLinkLocalUnicast() {
					if v4 := ipn.IP.To4(); v4 != nil {
						out = append(out, v4.String())
					}
				}
			}
		}
	}
	if len(out) == 0 {
		if addrs, err := net.InterfaceAddrs(); err == nil {
			for _, a := range addrs {
				if ipn, ok := a.(*net.IPNet); ok && !ipn.IP.IsLoopback() && !ipn.IP.IsLinkLocalUnicast() {
					if v4 := ipn.IP.To4(); v4 != nil {
						out = append(out, v4.String())
					}
				}
			}
		}
	}
	// Fallback for Android 11+ where SELinux restricts netlink InterfaceAddrs():
	// a connectionless UDP dial queries the kernel routing table without sending any packet.
	if len(out) == 0 {
		if c, err := net.Dial("udp4", "192.0.2.1:80"); err == nil {
			if ua, ok := c.LocalAddr().(*net.UDPAddr); ok && ua.IP != nil && !ua.IP.IsLoopback() {
				if v4 := ua.IP.To4(); v4 != nil {
					out = append(out, v4.String())
				}
			}
			_ = c.Close()
		}
	}
	if out == nil {
		return []string{}
	}
	return out
}

// Ensure websocket package is referenced cleanly
var _ = websocket.StatusNormalClosure
