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
		if HasLocalV4L2Camera() {
			return "usb"
		}
		if strings.TrimSpace(d.cfg.BridgeEndpoint) != "" || d.netCam.Status().Active {
			return "network"
		}
		if d.streaming && time.Since(d.lastBridgeScan) > 3*time.Second {
			d.lastBridgeScan = time.Now()
			ctx, cancel := context.WithTimeout(context.Background(), 220*time.Millisecond)
			devs := DiscoverCamBridges(ctx, DefaultCamBridgePort)
			cancel()
			d.hasLANBridge = len(devs) > 0
		}
		if d.hasLANBridge {
			return "network"
		}
		if d.isSimRunning != nil && d.isSimRunning() {
			return "sim"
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
