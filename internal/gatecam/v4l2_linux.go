//go:build linux && !android && (amd64 || arm64)

package gatecam

import (
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"
	"sync"
	"time"
	"unsafe"

	"golang.org/x/sys/unix"
)

// Exact 64-bit Linux V4L2 ioctl constants & struct sizes verified against <linux/videodev2.h>.
const (
	v4l2QueryCap          = 0x80685600 // sizeof(v4l2_capability) = 104
	v4l2EnumFmt           = 0xc0405602 // sizeof(v4l2_fmtdesc) = 64
	v4l2EnumFrameSizes    = 0xc02c564a // sizeof(v4l2_frmsizeenum) = 44
	v4l2EnumFrameInterval = 0xc034564b // sizeof(v4l2_frmivalenum) = 52
	v4l2GFmt              = 0xc0d05604 // sizeof(v4l2_format) = 208 (pix at offset 8)
	v4l2SFmt              = 0xc0d05605
	v4l2GParm             = 0xc0cc5615 // sizeof(v4l2_streamparm) = 204 (timeperframe at offset 12)
	v4l2SParm             = 0xc0cc5616
	v4l2ReqBufs           = 0xc0145608 // sizeof(v4l2_requestbuffers) = 20
	v4l2QueryBuf          = 0xc0585609 // sizeof(v4l2_buffer) = 88
	v4l2QBuf              = 0xc058560f
	v4l2DQBuf             = 0xc0585611
	v4l2StreamOn          = 0x40045612
	v4l2StreamOff         = 0x40045613
	v4l2QueryCtrl         = 0xc0445624 // sizeof(v4l2_queryctrl) = 68 (min@40, max@44, def@52)
	v4l2GCtrl             = 0xc008561b // sizeof(v4l2_control) = 8
	v4l2SCtrl             = 0xc008561c

	v4l2BufTypeVideoCapture = 1
	v4l2MemoryMmap          = 1

	v4l2CapVideoCapture = 0x00000001
	v4l2CapStreaming    = 0x04000000
	v4l2CapDeviceCaps   = 0x80000000

	v4l2PixFmtMJPG = uint32('M') | uint32('J')<<8 | uint32('P')<<16 | uint32('G')<<24

	v4l2FrmSizeTypeDiscrete = 1
	v4l2FrmIvalTypeDiscrete = 1

	v4l2CIDExposureAuto         = 0x009a0901 // 1 = Manual Mode, 3 = Aperture Priority (Auto)
	v4l2CIDExposureAbsolute     = 0x009a0902 // 100 us units (5 = 500 us = 1/2000s)
	v4l2CIDExposureAutoPriority = 0x009a0903 // 0 = constant framerate
	v4l2CIDGain                 = 0x00980913

	v4l2RingCapacity = 900 // 4.5 s @ 200 FPS (~20 MB pre-allocated MJPG ring)
	v4l2MmapBufCount = 6
)

// V4L2Mode describes one hardware MJPG resolution + discrete FPS combination.
type V4L2Mode struct {
	Width  int
	Height int
	FPS    int
}

// V4L2DeviceInfo summarizes a USB/local video capture device capable of streaming into GateCam.
type V4L2DeviceInfo struct {
	Path          string     `json:"path"`
	Card          string     `json:"card"`
	BusInfo       string     `json:"busInfo"`
	GlobalShutter bool       `json:"globalShutter"`
	External      bool       `json:"external"`
	MaxFPS        int        `json:"maxFps"`
	SupportedFPS  []int      `json:"supportedFps"`
	Modes         []V4L2Mode `json:"-"`
}

func v4l2Ioctl(fd int, req uintptr, arg unsafe.Pointer) error {
	for {
		_, _, errno := unix.Syscall(unix.SYS_IOCTL, uintptr(fd), req, uintptr(arg))
		if errno == unix.EINTR {
			continue
		}
		if errno != 0 {
			return errno
		}
		return nil
	}
}

func cString(b []byte) string {
	if idx := bytes.IndexByte(b, 0); idx >= 0 {
		b = b[:idx]
	}
	return strings.TrimSpace(string(b))
}

// DiscoverV4L2Devices enumerates connected MJPG-capable Linux V4L2 capture cameras (`/dev/video0..15`),
// sorted with the highest-FPS camera (such as a 200 FPS Global Shutter camera) first.
func DiscoverV4L2Devices() []V4L2DeviceInfo {
	var out []V4L2DeviceInfo
	for i := 0; i < 16; i++ {
		devPath := fmt.Sprintf("/dev/video%d", i)
		info, ok := inspectV4L2Device(devPath)
		if ok {
			out = append(out, info)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].GlobalShutter != out[j].GlobalShutter {
			return out[i].GlobalShutter
		}
		if out[i].External != out[j].External {
			return out[i].External
		}
		if out[i].MaxFPS != out[j].MaxFPS {
			return out[i].MaxFPS > out[j].MaxFPS
		}
		return out[i].Path < out[j].Path
	})
	return out
}

func inspectV4L2Device(devPath string) (V4L2DeviceInfo, bool) {
	fd, err := unix.Open(devPath, unix.O_RDWR|unix.O_NONBLOCK|unix.O_CLOEXEC, 0)
	if err != nil {
		return V4L2DeviceInfo{}, false
	}
	defer unix.Close(fd)

	var capBuf [104]byte
	if err := v4l2Ioctl(fd, v4l2QueryCap, unsafe.Pointer(&capBuf[0])); err != nil {
		return V4L2DeviceInfo{}, false
	}
	card := cString(capBuf[16:48])
	busInfo := cString(capBuf[48:80])
	caps := binary.LittleEndian.Uint32(capBuf[84:88])
	devCaps := caps
	if caps&v4l2CapDeviceCaps != 0 {
		devCaps = binary.LittleEndian.Uint32(capBuf[88:92])
	}
	if devCaps&(v4l2CapVideoCapture|v4l2CapStreaming) != (v4l2CapVideoCapture | v4l2CapStreaming) {
		return V4L2DeviceInfo{}, false
	}

	hasMJPG := false
	for idx := uint32(0); idx < 32; idx++ {
		var fmtBuf [64]byte
		binary.LittleEndian.PutUint32(fmtBuf[0:4], idx)
		binary.LittleEndian.PutUint32(fmtBuf[4:8], v4l2BufTypeVideoCapture)
		if err := v4l2Ioctl(fd, v4l2EnumFmt, unsafe.Pointer(&fmtBuf[0])); err != nil {
			break
		}
		pixFmt := binary.LittleEndian.Uint32(fmtBuf[44:48])
		if pixFmt == v4l2PixFmtMJPG {
			hasMJPG = true
			break
		}
	}
	if !hasMJPG {
		return V4L2DeviceInfo{}, false
	}

	var modes []V4L2Mode
	fpsSet := make(map[int]struct{})
	maxFPS := 0

	for sIdx := uint32(0); sIdx < 32; sIdx++ {
		var szBuf [44]byte
		binary.LittleEndian.PutUint32(szBuf[0:4], sIdx)
		binary.LittleEndian.PutUint32(szBuf[4:8], v4l2PixFmtMJPG)
		if err := v4l2Ioctl(fd, v4l2EnumFrameSizes, unsafe.Pointer(&szBuf[0])); err != nil {
			break
		}
		szType := binary.LittleEndian.Uint32(szBuf[8:12])
		if szType != v4l2FrmSizeTypeDiscrete {
			continue
		}
		w := int(binary.LittleEndian.Uint32(szBuf[12:16]))
		h := int(binary.LittleEndian.Uint32(szBuf[16:20]))
		if w < 320 || h < 240 {
			continue
		}

		for fIdx := uint32(0); fIdx < 32; fIdx++ {
			var ivBuf [52]byte
			binary.LittleEndian.PutUint32(ivBuf[0:4], fIdx)
			binary.LittleEndian.PutUint32(ivBuf[4:8], v4l2PixFmtMJPG)
			binary.LittleEndian.PutUint32(ivBuf[8:12], uint32(w))
			binary.LittleEndian.PutUint32(ivBuf[12:16], uint32(h))
			if err := v4l2Ioctl(fd, v4l2EnumFrameInterval, unsafe.Pointer(&ivBuf[0])); err != nil {
				break
			}
			ivType := binary.LittleEndian.Uint32(ivBuf[16:20])
			if ivType != v4l2FrmIvalTypeDiscrete {
				continue
			}
			num := binary.LittleEndian.Uint32(ivBuf[20:24])
			den := binary.LittleEndian.Uint32(ivBuf[24:28])
			if num == 0 || den == 0 {
				continue
			}
			fps := int(math.Round(float64(den) / float64(num)))
			if fps < 15 {
				continue
			}
			modes = append(modes, V4L2Mode{Width: w, Height: h, FPS: fps})
			fpsSet[fps] = struct{}{}
			if fps > maxFPS {
				maxFPS = fps
			}
		}
	}

	if len(modes) == 0 {
		// Fallback for webcams that do not support ENUM_FRAMESIZES
		modes = append(modes, V4L2Mode{Width: 1280, Height: 720, FPS: 60})
		fpsSet[60] = struct{}{}
		maxFPS = 60
	}

	// Present clean UI FPS tiers supported by the camera (e.g. 60, 120, 200 or 30, 60)
	var supFPS []int
	for _, tier := range []int{30, 60, 120, 150, 200, 240} {
		if _, ok := fpsSet[tier]; ok {
			if tier == 30 && maxFPS >= 120 {
				continue // Hide 30 FPS clutter on high-speed 120/200 FPS gate cameras
			}
			if tier == 150 && maxFPS >= 200 {
				continue // Keep selector compact: 60 | 120 | 200
			}
			supFPS = append(supFPS, tier)
		}
	}
	if len(supFPS) == 0 && maxFPS > 0 {
		supFPS = append(supFPS, maxFPS)
	}

	lowerCard := strings.ToLower(card)
	isGlobal := strings.Contains(lowerCard, "global shutter")
	isIntegrated := strings.Contains(lowerCard, "integrated") ||
		strings.Contains(lowerCard, "facetime") ||
		strings.Contains(lowerCard, "built-in") ||
		strings.Contains(lowerCard, "front camera")
	isExternal := !isIntegrated && (strings.Contains(strings.ToLower(busInfo), "usb") || maxFPS >= 100 || isGlobal)
	return V4L2DeviceInfo{
		Path:          devPath,
		Card:          card,
		BusInfo:       busInfo,
		GlobalShutter: isGlobal,
		External:      isExternal,
		MaxFPS:        maxFPS,
		SupportedFPS:  supFPS,
		Modes:         modes,
	}, true
}

func selectBestV4L2Mode(modes []V4L2Mode, wantFPS int) V4L2Mode {
	if len(modes) == 0 {
		if wantFPS <= 0 {
			wantFPS = 120
		}
		return V4L2Mode{Width: 1280, Height: 720, FPS: wantFPS}
	}

	// Score candidate modes: prioritize matching FPS (or highest available if wantFPS exceeds max),
	// 16:9 aspect ratio (1280x720 preferred for low-latency 21 KB JPEGs at 120/200 FPS), and HD clarity.
	best := modes[0]
	bestScore := -1e12
	for _, m := range modes {
		fpsDiff := math.Abs(float64(m.FPS - wantFPS))
		score := -fpsDiff * 1000.0
		is16x9 := math.Abs(float64(m.Width)/float64(m.Height)-16.0/9.0) < 0.05
		if is16x9 {
			score += 200.0
		}
		if m.Width == 1280 && m.Height == 720 {
			score += 150.0
		} else if m.Width >= 640 && m.Width <= 1920 {
			score += float64(m.Width) * 0.05
		}
		if score > bestScore {
			bestScore = score
			best = m
		}
	}
	return best
}

type v4l2RingSlot struct {
	jpeg        []byte
	sensorTsNs  int64
	exposureNs  int64
	skewNs      int64
	width       int
	height      int
}

// V4L2CameraProvider captures live high-speed MJPG frames (up to 200+ FPS) from a Linux V4L2 UVC
// camera using kernel `CLOCK_MONOTONIC` Start-Of-Exposure timestamps and a pre-allocated circular ring.
type V4L2CameraProvider struct {
	mu          sync.RWMutex
	cfg         CameraConfig
	streaming   bool
	active      bool
	devInfo     V4L2DeviceInfo
	captureW    int
	captureH    int
	actualFPS   float64
	exposureUs  int
	lastErr     string

	ring        [v4l2RingCapacity]v4l2RingSlot
	ringHead    int
	ringFilled  int
	newestTsNs  int64
	lastPreview []byte
	lastPrevTs  int64
	lastPrevAt  time.Time

	wakeCh      chan struct{}
	stopCh      chan struct{}
	stopOnce    sync.Once
}

// NewV4L2CameraProvider creates a Linux V4L2 camera provider. Call `SetStreaming(true)` to open `/dev/video*`.
func NewV4L2CameraProvider(initialCfg CameraConfig, startStreaming bool) *V4L2CameraProvider {
	if initialCfg.TargetFPS <= 0 {
		initialCfg.TargetFPS = 200
	}
	if initialCfg.LookbackHalfMs <= 0 {
		initialCfg.LookbackHalfMs = 450
	}
	if initialCfg.Sensitivity <= 0 {
		initialCfg.Sensitivity = 16
	}
	p := &V4L2CameraProvider{
		cfg:       initialCfg,
		streaming: startStreaming,
		wakeCh:    make(chan struct{}, 1),
		stopCh:    make(chan struct{}),
	}
	if devs := DiscoverV4L2Devices(); len(devs) > 0 {
		p.devInfo = devs[0]
		// Default to camera's max FPS (e.g. 200 FPS on Global Shutter camera) if default 120 wasn't explicitly lowered
		if initialCfg.TargetFPS == 120 && devs[0].MaxFPS == 200 {
			p.cfg.TargetFPS = 200
		}
	}
	go p.captureSupervisor()
	return p
}

// HasLocalV4L2Camera reports whether at least one local video capture device is currently attached.
func HasLocalV4L2Camera() bool {
	return len(DiscoverV4L2Devices()) > 0
}

// HasPreferredAutoUSBCamera reports whether an external USB or high-speed (>= 100 FPS) camera
// is plugged directly into this host (ignoring built-in 30/60 FPS laptop lid webcams so "auto"
// mode does not hijack a laptop's selfie webcam when a 200 FPS LAN bridge is available).
func HasPreferredAutoUSBCamera() bool {
	for _, d := range DiscoverV4L2Devices() {
		if d.GlobalShutter || d.External || d.MaxFPS >= 100 {
			return true
		}
	}
	return false
}

func (p *V4L2CameraProvider) Close() {
	p.stopOnce.Do(func() {
		close(p.stopCh)
	})
}

// SetStreaming opens or releases `/dev/video*` so zero USB bandwidth or CPU is used when GateCam is turned off.
func (p *V4L2CameraProvider) SetStreaming(active bool) {
	p.mu.Lock()
	changed := p.streaming != active
	p.streaming = active
	if !active {
		p.lastPreview = nil
		p.lastPrevTs = 0
	}
	p.mu.Unlock()
	if changed {
		p.signalWake()
	}
}

func (p *V4L2CameraProvider) signalWake() {
	select {
	case p.wakeCh <- struct{}{}:
	default:
	}
}

func (p *V4L2CameraProvider) CurrentSensorClockNs() int64 {
	var ts unix.Timespec
	if err := unix.ClockGettime(unix.CLOCK_MONOTONIC, &ts); err == nil {
		return int64(ts.Sec)*1_000_000_000 + int64(ts.Nsec)
	}
	return time.Now().UnixNano()
}

func (p *V4L2CameraProvider) Status() CameraStatus {
	p.mu.RLock()
	defer p.mu.RUnlock()

	sup := p.devInfo.SupportedFPS
	if len(sup) == 0 {
		sup = []int{60, 120, 200}
	}
	capW := p.captureW
	capH := p.captureH
	if capW <= 0 {
		capW = 1280
		capH = 720
	}
	refW := 640
	refH := (640*capH + capW/2) / capW
	if refH <= 0 {
		refH = 360
	}
	var spanMs float64
	if p.ringFilled > 1 && p.actualFPS > 1 {
		spanMs = round1(float64(p.ringFilled) * 1000.0 / p.actualFPS)
	}
	return CameraStatus{
		Active:          p.active,
		Simulated:       false,
		SourceMode:      "usb",
		DeviceName:      p.devInfo.Card,
		DevicePath:      p.devInfo.Path,
		GlobalShutter:   p.devInfo.GlobalShutter,
		FixedFocus:      true,
		CaptureWidth:    capW,
		CaptureHeight:   capH,
		FrameWidth:      refW,
		FrameHeight:     refH,
		ActualFPS:       round1(p.actualFPS),
		SupportedFPS:    append([]int(nil), sup...),
		ShutterUs:       p.cfg.ShutterUs,
		ExposureUs:      p.exposureUs,
		ZoomRatio:       1.0,
		MinZoomRatio:    1.0,
		FocusMode:       p.cfg.FocusMode,
		FocusLocked:     true,
		RingCapacity:    v4l2RingCapacity,
		RingFilled:      p.ringFilled,
		RingSpanMs:      spanMs,
		NewestSensorNs:  p.newestTsNs,
		TimestampSource: 0, // CLOCK_MONOTONIC
		OpenCVVersion:   "pure-go-v4l2",
		LastError:       p.lastErr,
	}
}

func (p *V4L2CameraProvider) Configure(cfg CameraConfig) (CameraStatus, error) {
	if cfg.TargetFPS <= 0 {
		cfg.TargetFPS = 200
	}
	if cfg.LookbackHalfMs <= 0 {
		cfg.LookbackHalfMs = 450
	}
	if cfg.Sensitivity <= 0 {
		cfg.Sensitivity = 16
	}
	p.mu.Lock()
	p.cfg = cfg
	p.mu.Unlock()
	p.signalWake()

	// Brief wait if actively reconfiguring so Status() reflects the updated mode
	deadline := time.Now().Add(220 * time.Millisecond)
	for time.Now().Before(deadline) {
		st := p.Status()
		if !p.isStreaming() || (st.Active && math.Abs(st.ActualFPS-float64(cfg.TargetFPS)) < 25) {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	return p.Status(), nil
}

func (p *V4L2CameraProvider) isStreaming() bool {
	p.mu.RLock()
	defer p.mu.RUnlock()
	return p.streaming
}

func (p *V4L2CameraProvider) TriggerFocusLock(_, _ float64) error {
	return nil
}

func (p *V4L2CameraProvider) LatestPreviewJPEG() ([]byte, int64, error) {
	p.mu.RLock()
	defer p.mu.RUnlock()
	if p.ringFilled == 0 {
		if p.streaming && p.lastErr == "" && len(p.lastPreview) > 0 && !p.lastPrevAt.IsZero() && time.Since(p.lastPrevAt) <= 1800*time.Millisecond {
			out := make([]byte, len(p.lastPreview))
			copy(out, p.lastPreview)
			return out, p.lastPrevTs, nil
		}
		errMsg := p.lastErr
		if errMsg == "" {
			errMsg = "waiting for first V4L2 camera frame"
		}
		return nil, 0, errors.New(errMsg)
	}
	latestIdx := (p.ringHead - 1 + v4l2RingCapacity) % v4l2RingCapacity
	slot := p.ring[latestIdx]
	out := make([]byte, len(slot.jpeg))
	copy(out, slot.jpeg)
	return out, slot.sensorTsNs, nil
}

func (p *V4L2CameraProvider) ExtractAndAnalyzeBurst(req LookbackRequest) ([]FrameObservation, error) {
	raw := p.sliceRingFrames(req.StartSensorNs, req.EndSensorNs)
	if len(raw) == 0 {
		return nil, errors.New("no V4L2 frames buffered in requested lookback window")
	}
	return AnalyzeMJPGBurst(raw, req)
}

func (p *V4L2CameraProvider) sliceRingFrames(startNs, endNs int64) []CapturedMJPGFrame {
	p.mu.RLock()
	filled := p.ringFilled
	head := p.ringHead
	if filled == 0 {
		p.mu.RUnlock()
		return nil
	}
	startIdx := (head - filled + v4l2RingCapacity) % v4l2RingCapacity
	var out []CapturedMJPGFrame
	for i := 0; i < filled; i++ {
		idx := (startIdx + i) % v4l2RingCapacity
		slot := &p.ring[idx]
		if slot.sensorTsNs < startNs || slot.sensorTsNs > endNs || len(slot.jpeg) == 0 {
			continue
		}
		cp := make([]byte, len(slot.jpeg))
		copy(cp, slot.jpeg)
		out = append(out, CapturedMJPGFrame{
			JPEG:                 cp,
			SensorTimestampNs:    slot.sensorTsNs,
			ExposureTimeNs:       slot.exposureNs,
			RollingShutterSkewNs: slot.skewNs,
			CaptureWidth:         slot.width,
			CaptureHeight:        slot.height,
		})
	}
	p.mu.RUnlock()

	sort.Slice(out, func(i, j int) bool {
		return out[i].SensorTimestampNs < out[j].SensorTimestampNs
	})
	return out
}

func (p *V4L2CameraProvider) captureSupervisor() {
	for {
		select {
		case <-p.stopCh:
			return
		default:
		}

		p.mu.RLock()
		wantStream := p.streaming
		cfg := p.cfg
		p.mu.RUnlock()

		if !wantStream {
			p.mu.Lock()
			p.active = false
			p.lastErr = ""
			p.mu.Unlock()
			select {
			case <-p.stopCh:
				return
			case <-p.wakeCh:
				continue
			}
		}

		err := p.runV4L2Session(cfg)
		if err != nil {
			p.mu.Lock()
			p.active = false
			p.lastErr = err.Error()
			p.lastPreview = nil
			p.lastPrevTs = 0
			p.lastPrevAt = time.Time{}
			p.mu.Unlock()
			select {
			case <-p.stopCh:
				return
			case <-p.wakeCh:
			case <-time.After(900 * time.Millisecond):
			}
		}
	}
}

func queryV4L2CtrlRange(fd int, id uint32) (minVal, maxVal, defVal int32, ok bool) {
	var buf [68]byte
	binary.LittleEndian.PutUint32(buf[0:4], id)
	if err := v4l2Ioctl(fd, v4l2QueryCtrl, unsafe.Pointer(&buf[0])); err != nil {
		return 0, 0, 0, false
	}
	minVal = int32(binary.LittleEndian.Uint32(buf[40:44]))
	maxVal = int32(binary.LittleEndian.Uint32(buf[44:48]))
	defVal = int32(binary.LittleEndian.Uint32(buf[52:56]))
	return minVal, maxVal, defVal, maxVal > minVal
}

func applyV4L2ExposureControls(fd int, shutterUs int, isGlobalShutter bool) int {
	// Always lock constant frame rate (`exposure_dynamic_framerate = 0`)
	setV4L2Ctrl(fd, v4l2CIDExposureAutoPriority, 0)
	_, maxGain, defGain, hasGain := queryV4L2CtrlRange(fd, v4l2CIDGain)

	if shutterUs <= 0 {
		// Aperture Priority / Auto Exposure + default sensor gain
		setV4L2Ctrl(fd, v4l2CIDExposureAuto, 3)
		if hasGain {
			setV4L2Ctrl(fd, v4l2CIDGain, defGain)
		}
		return 0
	}

	// AR0234 Global Shutter UVC cameras (`default=156`, `max=10000`) clock `exposure_time_absolute`
	// in ~16 us row-integration steps (`312` = full 5.0 ms frame @ 200 FPS), whereas generic UVC uses 100 us steps.
	unitUs := 100
	if isGlobalShutter {
		unitUs = 16
	}
	steps := int32((shutterUs + unitUs/2) / unitUs)
	if steps < 1 {
		steps = 1
	}
	if steps > 10000 {
		steps = 10000
	}
	setV4L2Ctrl(fd, v4l2CIDExposureAuto, 1)
	setV4L2Ctrl(fd, v4l2CIDExposureAbsolute, steps)
	// When auto_exposure switches to Manual (1), UVC disables auto-gain; boost analog gain so fast shutters stay visible.
	if hasGain {
		setV4L2Ctrl(fd, v4l2CIDGain, maxGain)
	}
	return int(steps) * unitUs
}

func setV4L2Ctrl(fd int, id uint32, val int32) {
	var buf [8]byte
	binary.LittleEndian.PutUint32(buf[0:4], id)
	binary.LittleEndian.PutUint32(buf[4:8], uint32(val))
	_ = v4l2Ioctl(fd, v4l2SCtrl, unsafe.Pointer(&buf[0]))
}

func getV4L2Ctrl(fd int, id uint32) (int32, error) {
	var buf [8]byte
	binary.LittleEndian.PutUint32(buf[0:4], id)
	if err := v4l2Ioctl(fd, v4l2GCtrl, unsafe.Pointer(&buf[0])); err != nil {
		return 0, err
	}
	return int32(binary.LittleEndian.Uint32(buf[4:8])), nil
}

func (p *V4L2CameraProvider) runV4L2Session(initialCfg CameraConfig) error {
	devs := DiscoverV4L2Devices()
	if len(devs) == 0 {
		return errors.New("no USB V4L2 MJPG camera connected")
	}
	chosenDev := devs[0]
	if wantPath := strings.TrimSpace(initialCfg.USBDevice); wantPath != "" {
		for _, d := range devs {
			if d.Path == wantPath {
				chosenDev = d
				break
			}
		}
	}

	mode := selectBestV4L2Mode(chosenDev.Modes, initialCfg.TargetFPS)

	fd, err := unix.Open(chosenDev.Path, unix.O_RDWR|unix.O_NONBLOCK|unix.O_CLOEXEC, 0)
	if err != nil {
		return fmt.Errorf("open %s: %w", chosenDev.Path, err)
	}
	defer unix.Close(fd)

	// 1. Set MJPG pixel format + resolution (`v4l2_format`, 208 bytes, `fmt.pix` at offset 8)
	var fmtBuf [208]byte
	binary.LittleEndian.PutUint32(fmtBuf[0:4], v4l2BufTypeVideoCapture)
	binary.LittleEndian.PutUint32(fmtBuf[8:12], uint32(mode.Width))
	binary.LittleEndian.PutUint32(fmtBuf[12:16], uint32(mode.Height))
	binary.LittleEndian.PutUint32(fmtBuf[16:20], v4l2PixFmtMJPG)
	binary.LittleEndian.PutUint32(fmtBuf[20:24], 1) // V4L2_FIELD_NONE
	if err := v4l2Ioctl(fd, v4l2SFmt, unsafe.Pointer(&fmtBuf[0])); err != nil {
		return fmt.Errorf("VIDIOC_S_FMT %dx%d MJPG: %w", mode.Width, mode.Height, err)
	}
	actualW := int(binary.LittleEndian.Uint32(fmtBuf[8:12]))
	actualH := int(binary.LittleEndian.Uint32(fmtBuf[12:16]))
	if actualW <= 0 {
		actualW = mode.Width
		actualH = mode.Height
	}

	// 2. Set target frame rate (`v4l2_streamparm`, 204 bytes, `timeperframe` = 1 / FPS at offset 12)
	var parmBuf [204]byte
	binary.LittleEndian.PutUint32(parmBuf[0:4], v4l2BufTypeVideoCapture)
	_ = v4l2Ioctl(fd, v4l2GParm, unsafe.Pointer(&parmBuf[0]))
	binary.LittleEndian.PutUint32(parmBuf[0:4], v4l2BufTypeVideoCapture)
	binary.LittleEndian.PutUint32(parmBuf[12:16], 1)
	binary.LittleEndian.PutUint32(parmBuf[16:20], uint32(mode.FPS))
	_ = v4l2Ioctl(fd, v4l2SParm, unsafe.Pointer(&parmBuf[0]))

	num := binary.LittleEndian.Uint32(parmBuf[12:16])
	den := binary.LittleEndian.Uint32(parmBuf[16:20])
	nominalFPS := float64(mode.FPS)
	if num > 0 && den > 0 {
		nominalFPS = float64(den) / float64(num)
	}

	appliedShutterUs := initialCfg.ShutterUs
	expUs := applyV4L2ExposureControls(fd, appliedShutterUs, chosenDev.GlobalShutter)

	// 3. Request & mmap kernel capture buffers (`v4l2_requestbuffers`, 20 bytes)
	var reqBuf [20]byte
	binary.LittleEndian.PutUint32(reqBuf[0:4], v4l2MmapBufCount)
	binary.LittleEndian.PutUint32(reqBuf[4:8], v4l2BufTypeVideoCapture)
	binary.LittleEndian.PutUint32(reqBuf[8:12], v4l2MemoryMmap)
	if err := v4l2Ioctl(fd, v4l2ReqBufs, unsafe.Pointer(&reqBuf[0])); err != nil {
		return fmt.Errorf("VIDIOC_REQBUFS: %w", err)
	}
	bufCount := int(binary.LittleEndian.Uint32(reqBuf[0:4]))
	if bufCount < 2 {
		return fmt.Errorf("insufficient V4L2 mmap buffers (%d)", bufCount)
	}

	mapped := make([][]byte, 0, bufCount)
	defer func() {
		var typ uint32 = v4l2BufTypeVideoCapture
		_ = v4l2Ioctl(fd, v4l2StreamOff, unsafe.Pointer(&typ))
		for _, m := range mapped {
			_ = unix.Munmap(m)
		}
	}()

	for i := 0; i < bufCount; i++ {
		var qBuf [88]byte
		binary.LittleEndian.PutUint32(qBuf[0:4], uint32(i))
		binary.LittleEndian.PutUint32(qBuf[4:8], v4l2BufTypeVideoCapture)
		binary.LittleEndian.PutUint32(qBuf[60:64], v4l2MemoryMmap)
		if err := v4l2Ioctl(fd, v4l2QueryBuf, unsafe.Pointer(&qBuf[0])); err != nil {
			return fmt.Errorf("VIDIOC_QUERYBUF[%d]: %w", i, err)
		}
		offset := int64(binary.LittleEndian.Uint32(qBuf[64:68]))
		length := int(binary.LittleEndian.Uint32(qBuf[72:76]))
		mem, err := unix.Mmap(fd, offset, length, unix.PROT_READ|unix.PROT_WRITE, unix.MAP_SHARED)
		if err != nil {
			return fmt.Errorf("mmap V4L2 buffer[%d]: %w", i, err)
		}
		mapped = append(mapped, mem)
		if err := v4l2Ioctl(fd, v4l2QBuf, unsafe.Pointer(&qBuf[0])); err != nil {
			return fmt.Errorf("VIDIOC_QBUF[%d]: %w", i, err)
		}
	}

	var streamType uint32 = v4l2BufTypeVideoCapture
	if err := v4l2Ioctl(fd, v4l2StreamOn, unsafe.Pointer(&streamType)); err != nil {
		return fmt.Errorf("VIDIOC_STREAMON: %w", err)
	}

	skewNs := int64(6_000_000)
	if chosenDev.GlobalShutter {
		skewNs = 0
	}

	p.mu.Lock()
	if p.devInfo.Path != "" && p.devInfo.Path != chosenDev.Path {
		p.lastPreview = nil
		p.lastPrevTs = 0
		p.lastPrevAt = time.Time{}
	}
	p.devInfo = chosenDev
	p.captureW = actualW
	p.captureH = actualH
	p.actualFPS = nominalFPS
	p.exposureUs = expUs
	p.active = true
	p.lastErr = ""
	p.ringHead = 0
	p.ringFilled = 0
	p.mu.Unlock()

	var prevTsNs int64
	emaFPS := nominalFPS
	pollFds := []unix.PollFd{{Fd: int32(fd), Events: unix.POLLIN}}
	var dqBuf [88]byte

	for {
		select {
		case <-p.stopCh:
			return nil
		case <-p.wakeCh:
			p.mu.RLock()
			stillStream := p.streaming
			nextCfg := p.cfg
			p.mu.RUnlock()
			if !stillStream {
				return nil
			}
			nextMode := selectBestV4L2Mode(chosenDev.Modes, nextCfg.TargetFPS)
			wantDev := strings.TrimSpace(nextCfg.USBDevice)
			if nextMode.Width != mode.Width || nextMode.Height != mode.Height || nextMode.FPS != mode.FPS ||
				(wantDev != "" && wantDev != chosenDev.Path) {
				// Restart V4L2 session with new resolution / FPS
				return nil
			}
			if nextCfg.ShutterUs != appliedShutterUs {
				appliedShutterUs = nextCfg.ShutterUs
				expUs = applyV4L2ExposureControls(fd, appliedShutterUs, chosenDev.GlobalShutter)
				p.mu.Lock()
				p.exposureUs = expUs
				p.mu.Unlock()
			}
		default:
		}

		nReady, err := unix.Poll(pollFds, 200)
		if err == unix.EINTR {
			continue
		}
		if err != nil {
			return fmt.Errorf("V4L2 poll: %w", err)
		}
		if nReady == 0 {
			continue
		}
		if pollFds[0].Revents&(unix.POLLERR|unix.POLLHUP|unix.POLLNVAL) != 0 {
			return errors.New("USB camera disconnected")
		}

		for i := range dqBuf {
			dqBuf[i] = 0
		}
		binary.LittleEndian.PutUint32(dqBuf[4:8], v4l2BufTypeVideoCapture)
		binary.LittleEndian.PutUint32(dqBuf[60:64], v4l2MemoryMmap)
		if err := v4l2Ioctl(fd, v4l2DQBuf, unsafe.Pointer(&dqBuf[0])); err != nil {
			if err == unix.EAGAIN {
				continue
			}
			return fmt.Errorf("VIDIOC_DQBUF: %w", err)
		}

		bIdx := int(binary.LittleEndian.Uint32(dqBuf[0:4]))
		bytesUsed := int(binary.LittleEndian.Uint32(dqBuf[8:12]))
		tvSec := int64(binary.LittleEndian.Uint64(dqBuf[24:32]))
		tvUsec := int64(binary.LittleEndian.Uint64(dqBuf[32:40]))
		tsNs := tvSec*1_000_000_000 + tvUsec*1_000
		if tsNs <= 0 {
			tsNs = p.CurrentSensorClockNs()
		}

		if bIdx >= 0 && bIdx < len(mapped) && bytesUsed > 128 && bytesUsed <= len(mapped[bIdx]) {
			raw := mapped[bIdx][:bytesUsed]
			// Sanity check JPEG SOI (0xFFD8) so corrupt startup USB transfers never enter ring
			if raw[0] == 0xFF && raw[1] == 0xD8 {
				if prevTsNs > 0 && tsNs > prevTsNs {
					dtNs := tsNs - prevTsNs
					if dtNs > 1_000_000 && dtNs < 250_000_000 {
						instFPS := 1e9 / float64(dtNs)
						emaFPS = emaFPS*0.92 + instFPS*0.08
					}
				}
				prevTsNs = tsNs

				p.mu.Lock()
				slot := &p.ring[p.ringHead]
				slot.jpeg = append(slot.jpeg[:0], raw...)
				slot.sensorTsNs = tsNs
				slot.exposureNs = int64(expUs) * 1000
				slot.skewNs = skewNs
				slot.width = actualW
				slot.height = actualH
				p.lastPreview = append(p.lastPreview[:0], raw...)
				p.lastPrevTs = tsNs
				p.lastPrevAt = time.Now()
				curIdx := p.ringHead
				p.ringHead = (p.ringHead + 1) % v4l2RingCapacity
				if p.ringFilled < v4l2RingCapacity {
					p.ringFilled++
				}
				p.newestTsNs = tsNs
				// Compute exact mean frame rate across up to 64 recent ring frames (avoids 1/dt Jensen bias)
				if p.ringFilled >= 4 {
					spanFrames := 64
					if p.ringFilled-1 < spanFrames {
						spanFrames = p.ringFilled - 1
					}
					oldIdx := (curIdx - spanFrames + v4l2RingCapacity) % v4l2RingCapacity
					dtSpanNs := tsNs - p.ring[oldIdx].sensorTsNs
					if dtSpanNs > 1_000_000 {
						emaFPS = float64(spanFrames) * 1e9 / float64(dtSpanNs)
					}
				}
				p.actualFPS = emaFPS
				p.mu.Unlock()
			}
		}

		if err := v4l2Ioctl(fd, v4l2QBuf, unsafe.Pointer(&dqBuf[0])); err != nil {
			return fmt.Errorf("VIDIOC_QBUF requeue: %w", err)
		}
	}
}
