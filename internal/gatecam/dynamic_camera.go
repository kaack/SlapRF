package gatecam

import (
	"context"
	"strings"
	"sync"
	"time"
)

// DynamicCameraProvider multiplexes seamlessly between:
//   - "usb":     local Linux `V4L2CameraProvider` (`/dev/video*` 200 FPS Global Shutter camera)
//   - "network": LAN/Ethernet `BridgeCameraProvider` (`slaprf-cam-bridge` on `:5485`, e.g. Beelink SBC)
//   - "sim":     in-process `SimCameraProvider`
//   - "auto":    Local USB if `/dev/video*` attached -> LAN Network Bridge `:5485` if reachable -> Sim when simulator is running
type DynamicCameraProvider struct {
	isSimRunning func() bool

	mu             sync.RWMutex
	cfg            CameraConfig
	streaming      bool
	lastBridgeScan time.Time
	scanInFlight   bool
	hasLANBridge   bool

	simCam    *SimCameraProvider
	usbCam    *V4L2CameraProvider
	netCam    *BridgeCameraProvider
	activeKey string // "sim" | "usb" | "network"
}

// NewDynamicCameraProvider creates an auto-switching desktop/server camera provider.
func NewDynamicCameraProvider(isSimRunning func() bool) *DynamicCameraProvider {
	def := DefaultCameraConfig()
	def.SourceMode = "auto"
	d := &DynamicCameraProvider{
		isSimRunning: isSimRunning,
		cfg:          def,
		simCam:       NewSimCameraProvider(),
		usbCam:       NewV4L2CameraProvider(def, false),
		netCam:       NewBridgeCameraProvider(def, false),
	}
	d.reconcileActiveLocked()
	return d
}

func (d *DynamicCameraProvider) Close() {
	d.usbCam.Close()
	d.netCam.Close()
}

func (d *DynamicCameraProvider) SetStreaming(active bool) {
	d.mu.Lock()
	d.streaming = active
	d.reconcileActiveLocked()
	d.mu.Unlock()
}

func (d *DynamicCameraProvider) resolveDesiredKeyLocked() string {
	mode := strings.ToLower(strings.TrimSpace(d.cfg.SourceMode))
	switch mode {
	case "sim":
		return "sim"
	case "usb":
		return "usb"
	case "network":
		return "network"
	default: // "auto" or ""
		// 1. Prefer an external USB / high-speed (>= 100 FPS) camera plugged directly into this machine.
		if HasPreferredAutoUSBCamera() {
			return "usb"
		}
		// 2. Next prefer a configured, active, or previously discovered LAN camera bridge (:5485)
		// so a laptop's built-in 30/60 FPS lid webcam never hijacks "auto" mode on a transient Wi-Fi blip.
		if strings.TrimSpace(d.cfg.BridgeEndpoint) != "" || d.netCam.HasEndpoint() || d.netCam.Status().Active || d.hasLANBridge {
			return "network"
		}
		if d.streaming && !d.scanInFlight && time.Since(d.lastBridgeScan) > 4*time.Second {
			d.lastBridgeScan = time.Now()
			d.scanInFlight = true
			go d.scanLANBridgeAsync()
		}
		// 3. If Simulation Mode is ON and no dedicated gate camera/bridge is present, use SimCameraProvider.
		if d.isSimRunning != nil && d.isSimRunning() {
			return "sim"
		}
		// 4. Otherwise fall back to any local camera (such as a built-in MacBook/laptop webcam), else network search.
		if HasLocalV4L2Camera() {
			return "usb"
		}
		return "network"
	}
}

func (d *DynamicCameraProvider) reconcileActiveLocked() CameraProvider {
	want := d.resolveDesiredKeyLocked()
	if want != d.activeKey {
		d.activeKey = want
	}
	d.usbCam.SetStreaming(d.streaming && want == "usb")
	d.netCam.SetStreaming(d.streaming && want == "network")
	switch want {
	case "usb":
		return d.usbCam
	case "network":
		return d.netCam
	default:
		return d.simCam
	}
}

func (d *DynamicCameraProvider) activeProvider() CameraProvider {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.reconcileActiveLocked()
}

func (d *DynamicCameraProvider) CurrentSensorClockNs() int64 {
	return d.activeProvider().CurrentSensorClockNs()
}

func (d *DynamicCameraProvider) Status() CameraStatus {
	st := d.activeProvider().Status()
	if st.Simulated && st.SourceMode == "" {
		st.SourceMode = "sim"
	}
	return st
}

func (d *DynamicCameraProvider) Configure(cfg CameraConfig) (CameraStatus, error) {
	if strings.TrimSpace(cfg.SourceMode) == "" {
		cfg.SourceMode = "auto"
	}
	d.mu.Lock()
	d.cfg = cfg
	prov := d.reconcileActiveLocked()
	d.mu.Unlock()
	return prov.Configure(cfg)
}

func (d *DynamicCameraProvider) TriggerFocusLock(nx, ny float64) error {
	return d.activeProvider().TriggerFocusLock(nx, ny)
}

func (d *DynamicCameraProvider) LatestPreviewJPEG() ([]byte, int64, error) {
	return d.activeProvider().LatestPreviewJPEG()
}

func (d *DynamicCameraProvider) ExtractAndAnalyzeBurst(req LookbackRequest) ([]FrameObservation, error) {
	return d.activeProvider().ExtractAndAnalyzeBurst(req)
}

func (d *DynamicCameraProvider) scanLANBridgeAsync() {
	ctx, cancel := context.WithTimeout(context.Background(), 550*time.Millisecond)
	devs := DiscoverCamBridges(ctx, DefaultCamBridgePort)
	cancel()

	d.mu.Lock()
	d.scanInFlight = false
	d.hasLANBridge = len(devs) > 0
	if d.streaming {
		_ = d.reconcileActiveLocked()
	}
	d.mu.Unlock()
}
