//go:build darwin && !ios && cgo

package gatecam

/*
#cgo darwin CFLAGS: -fobjc-arc -Wno-deprecated-declarations
#cgo darwin LDFLAGS: -framework Foundation -framework AVFoundation -framework CoreMedia -framework CoreVideo -framework CoreGraphics -framework CoreImage -framework ImageIO -framework IOKit

#include <stdlib.h>
#include "avf_darwin.h"
*/
import "C"

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unsafe"
)

const avfRingCapacity = 640 // 3.2 s @ 200 FPS (~220 MB lazy-allocated 640x360 NV12 slots, zero 200 Hz JPEG encoding)

type avfMode struct {
	Width  int  `json:"w"`
	Height int  `json:"h"`
	FPS    int  `json:"fps"`
	MJPG   bool `json:"mjpg"`
}

// V4L2DeviceInfo summarizes a local video capture device on macOS (`AVFoundation`) or Linux (`V4L2`).
type V4L2DeviceInfo struct {
	Path          string    `json:"path"`
	Card          string    `json:"card"`
	BusInfo       string    `json:"busInfo"`
	GlobalShutter bool      `json:"globalShutter"`
	External      bool      `json:"external"`
	MaxFPS        int       `json:"maxFps"`
	SupportedFPS  []int     `json:"supportedFps"`
	Modes         []avfMode `json:"-"`
}

var (
	avfNextCbID atomic.Int32
	avfRegistry sync.Map // int -> *V4L2CameraProvider
)

//export slaprfAVFOnNV12Frame
func slaprfAVFOnNV12Frame(cbID C.int, data unsafe.Pointer, length C.int, sensorTsNs C.int64_t, capW C.int, capH C.int, ringW C.int, ringH C.int) {
	if data == nil || length <= 0 {
		return
	}
	v, ok := avfRegistry.Load(int(cbID))
	if !ok {
		return
	}
	prov := v.(*V4L2CameraProvider)
	raw := unsafe.Slice((*byte)(data), int(length))
	prov.ingestNV12Frame(raw, int64(sensorTsNs), int(capW), int(capH), int(ringW), int(ringH))
}

//export slaprfAVFOnMJPGFrame
func slaprfAVFOnMJPGFrame(cbID C.int, data unsafe.Pointer, length C.int, sensorTsNs C.int64_t, capW C.int, capH C.int) {
	if data == nil || length <= 128 {
		return
	}
	v, ok := avfRegistry.Load(int(cbID))
	if !ok {
		return
	}
	prov := v.(*V4L2CameraProvider)
	raw := unsafe.Slice((*byte)(data), int(length))
	prov.ingestMJPGFrame(raw, int64(sensorTsNs), int(capW), int(capH))
}

func encodeNV12ToJPEG(nv12 []byte, w, h int) []byte {
	if len(nv12) < w*h*3/2 || w <= 0 || h <= 0 {
		return nil
	}
	var cPtr *C.uint8_t
	n := C.slaprf_avf_encode_nv12_jpeg((*C.uint8_t)(unsafe.Pointer(&nv12[0])), C.int(w), C.int(h), C.int(78), &cPtr)
	if n <= 0 || cPtr == nil {
		return nil
	}
	defer C.free(unsafe.Pointer(cPtr))
	return C.GoBytes(unsafe.Pointer(cPtr), n)
}

// DiscoverV4L2Devices enumerates connected macOS video capture cameras via `AVCaptureDeviceDiscoverySession`,
// including external UVC USB cameras (sorted with Global Shutter / high-FPS external cameras first).
func DiscoverV4L2Devices() []V4L2DeviceInfo {
	cStr := C.slaprf_avf_discover_json()
	if cStr == nil {
		return nil
	}
	defer C.free(unsafe.Pointer(cStr))

	var rawList []struct {
		Path          string    `json:"path"`
		Card          string    `json:"card"`
		BusInfo       string    `json:"busInfo"`
		GlobalShutter bool      `json:"globalShutter"`
		External      bool      `json:"external"`
		MaxFPS        int       `json:"maxFps"`
		AllFPS        []int     `json:"allFps"`
		Modes         []avfMode `json:"modes"`
	}
	if json.Unmarshal([]byte(C.GoString(cStr)), &rawList) != nil {
		return nil
	}

	out := make([]V4L2DeviceInfo, 0, len(rawList))
	for _, item := range rawList {
		fpsSet := make(map[int]struct{}, len(item.AllFPS))
		for _, f := range item.AllFPS {
			fpsSet[f] = struct{}{}
		}
		var sup []int
		for _, tier := range []int{30, 60, 120, 150, 200, 240} {
			if _, ok := fpsSet[tier]; ok {
				if tier == 30 && item.MaxFPS >= 120 {
					continue
				}
				if tier == 150 && item.MaxFPS >= 200 {
					continue
				}
				sup = append(sup, tier)
			}
		}
		if len(sup) == 0 && item.MaxFPS > 0 {
			sup = append(sup, item.MaxFPS)
		}
		out = append(out, V4L2DeviceInfo{
			Path:          item.Path,
			Card:          item.Card,
			BusInfo:       item.BusInfo,
			GlobalShutter: item.GlobalShutter,
			External:      item.External,
			MaxFPS:        item.MaxFPS,
			SupportedFPS:  sup,
			Modes:         item.Modes,
		})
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

func HasLocalV4L2Camera() bool {
	return len(DiscoverV4L2Devices()) > 0
}

func HasPreferredAutoUSBCamera() bool {
	for _, d := range DiscoverV4L2Devices() {
		if d.GlobalShutter || d.External || d.MaxFPS >= 100 {
			return true
		}
	}
	return false
}

type avfRingSlot struct {
	nv12       []byte
	ringW      int
	ringH      int
	jpeg       []byte
	sensorTsNs int64
	exposureNs int64
	skewNs     int64
	width      int
	height     int
}

// V4L2CameraProvider implements macOS `AVFoundation` + `IOKit` UVC high-speed USB capture.
type V4L2CameraProvider struct {
	cbID int

	mu          sync.RWMutex
	cfg         CameraConfig
	streaming   bool
	active      bool
	devInfo     V4L2DeviceInfo
	captureW    int
	captureH    int
	actualFPS   float64
	exposureUs  int
	skewNs      int64
	lastErr     string

	ring        [avfRingCapacity]avfRingSlot
	ringHead    int
	ringFilled  int
	newestTsNs  int64
	lastPreview []byte
	lastPrevTs  int64
	lastPrevAt  time.Time

	wakeCh   chan struct{}
	stopCh   chan struct{}
	stopOnce sync.Once
}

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
	id := int(avfNextCbID.Add(1))
	p := &V4L2CameraProvider{
		cbID:      id,
		cfg:       initialCfg,
		streaming: startStreaming,
		wakeCh:    make(chan struct{}, 1),
		stopCh:    make(chan struct{}),
	}
	if devs := DiscoverV4L2Devices(); len(devs) > 0 {
		p.devInfo = devs[0]
		if initialCfg.TargetFPS == 120 && devs[0].MaxFPS == 200 {
			p.cfg.TargetFPS = 200
		}
	}
	avfRegistry.Store(id, p)
	go p.captureSupervisor()
	return p
}

func (p *V4L2CameraProvider) Close() {
	p.stopOnce.Do(func() {
		close(p.stopCh)
		avfRegistry.Delete(p.cbID)
	})
}

func (p *V4L2CameraProvider) SetStreaming(active bool) {
	p.mu.Lock()
	changed := p.streaming != active
	p.streaming = active
	if !active {
		p.lastPreview = nil
		p.lastPrevTs = 0
		p.lastPrevAt = time.Time{}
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
	v := int64(C.slaprf_avf_host_clock_ns())
	if v > 0 {
		return v
	}
	return time.Now().UnixNano()
}

func (p *V4L2CameraProvider) ingestNV12Frame(raw []byte, tsNs int64, capW, capH, ringW, ringH int) {
	if len(raw) < ringW*ringH*3/2 {
		return
	}
	if tsNs <= 0 {
		tsNs = p.CurrentSensorClockNs()
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if capW > 0 && capH > 0 {
		p.captureW = capW
		p.captureH = capH
	}
	slot := &p.ring[p.ringHead]
	slot.nv12 = append(slot.nv12[:0], raw...)
	slot.ringW = ringW
	slot.ringH = ringH
	slot.jpeg = slot.jpeg[:0]
	slot.sensorTsNs = tsNs
	expUs := p.exposureUs
	if expUs <= 0 {
		expUs = 1000
	}
	slot.exposureNs = int64(expUs) * 1000
	slot.skewNs = p.skewNs
	slot.width = p.captureW
	slot.height = p.captureH
	p.advanceRingLocked(tsNs)
}

func (p *V4L2CameraProvider) ingestMJPGFrame(raw []byte, tsNs int64, capW, capH int) {
	if len(raw) < 128 || raw[0] != 0xFF || raw[1] != 0xD8 {
		return
	}
	if tsNs <= 0 {
		tsNs = p.CurrentSensorClockNs()
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if capW > 0 && capH > 0 {
		p.captureW = capW
		p.captureH = capH
	}
	slot := &p.ring[p.ringHead]
	slot.jpeg = appendMJPGWithHuffman(slot.jpeg, raw)
	slot.nv12 = slot.nv12[:0]
	slot.sensorTsNs = tsNs
	p.lastPreview = append(p.lastPreview[:0], slot.jpeg...)
	p.lastPrevTs = tsNs
	p.lastPrevAt = time.Now()
	expUs := p.exposureUs
	if expUs <= 0 {
		expUs = 1000
	}
	slot.exposureNs = int64(expUs) * 1000
	slot.skewNs = p.skewNs
	slot.width = p.captureW
	slot.height = p.captureH
	p.advanceRingLocked(tsNs)
}

func (p *V4L2CameraProvider) advanceRingLocked(tsNs int64) {
	curIdx := p.ringHead
	p.ringHead = (p.ringHead + 1) % avfRingCapacity
	if p.ringFilled < avfRingCapacity {
		p.ringFilled++
	}
	p.newestTsNs = tsNs
	if p.ringFilled >= 4 {
		spanFrames := 64
		if p.ringFilled-1 < spanFrames {
			spanFrames = p.ringFilled - 1
		}
		oldIdx := (curIdx - spanFrames + avfRingCapacity) % avfRingCapacity
		dtSpanNs := tsNs - p.ring[oldIdx].sensorTsNs
		if dtSpanNs > 1_000_000 {
			p.actualFPS = float64(spanFrames) * 1e9 / float64(dtSpanNs)
		}
	}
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
		FixedFocus:      p.devInfo.External || p.devInfo.GlobalShutter,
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
		RingCapacity:    avfRingCapacity,
		RingFilled:      p.ringFilled,
		RingSpanMs:      spanMs,
		NewestSensorNs:  p.newestTsNs,
		TimestampSource: 0,
		OpenCVVersion:   "pure-go-avfoundation",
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
	streaming := p.streaming
	p.mu.Unlock()
	p.signalWake()

	deadline := time.Now().Add(900 * time.Millisecond)
	for time.Now().Before(deadline) {
		st := p.Status()
		wantDev := strings.TrimSpace(cfg.USBDevice)
		devMatches := wantDev == "" || st.DevicePath == wantDev
		expectFPS := float64(cfg.TargetFPS)
		if len(st.SupportedFPS) > 0 {
			maxSup := float64(st.SupportedFPS[len(st.SupportedFPS)-1])
			if expectFPS > maxSup {
				expectFPS = maxSup
			}
		}
		if !streaming || (st.Active && devMatches && math.Abs(st.ActualFPS-expectFPS) < 35) {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	return p.Status(), nil
}

func (p *V4L2CameraProvider) TriggerFocusLock(_, _ float64) error {
	return nil
}

func (p *V4L2CameraProvider) LatestPreviewJPEG() ([]byte, int64, error) {
	p.mu.RLock()
	if p.ringFilled == 0 {
		if p.streaming && p.lastErr == "" && len(p.lastPreview) > 0 && !p.lastPrevAt.IsZero() && time.Since(p.lastPrevAt) <= 1800*time.Millisecond {
			out := make([]byte, len(p.lastPreview))
			copy(out, p.lastPreview)
			ts := p.lastPrevTs
			p.mu.RUnlock()
			return out, ts, nil
		}
		errMsg := p.lastErr
		p.mu.RUnlock()
		if errMsg == "" {
			errMsg = "waiting for first AVFoundation camera frame"
		}
		return nil, 0, errors.New(errMsg)
	}
	latestIdx := (p.ringHead - 1 + avfRingCapacity) % avfRingCapacity
	slot := &p.ring[latestIdx]
	ts := slot.sensorTsNs
	if len(slot.jpeg) > 0 {
		out := make([]byte, len(slot.jpeg))
		copy(out, slot.jpeg)
		p.mu.RUnlock()
		return out, ts, nil
	}
	nv12 := make([]byte, len(slot.nv12))
	copy(nv12, slot.nv12)
	rw, rh := slot.ringW, slot.ringH
	p.mu.RUnlock()

	jpg := encodeNV12ToJPEG(nv12, rw, rh)
	if len(jpg) == 0 {
		return nil, 0, errors.New("failed to encode NV12 preview JPEG")
	}
	p.mu.Lock()
	p.lastPreview = append(p.lastPreview[:0], jpg...)
	p.lastPrevTs = ts
	p.lastPrevAt = time.Now()
	p.mu.Unlock()
	return jpg, ts, nil
}

func (p *V4L2CameraProvider) ExtractAndAnalyzeBurst(req LookbackRequest) ([]FrameObservation, error) {
	raw := p.sliceRingFrames(req.StartSensorNs, req.EndSensorNs)
	if len(raw) == 0 {
		return nil, errors.New("no AVFoundation frames buffered in requested lookback window")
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
	startIdx := (head - filled + avfRingCapacity) % avfRingCapacity
	var out []CapturedMJPGFrame
	for i := 0; i < filled; i++ {
		idx := (startIdx + i) % avfRingCapacity
		slot := &p.ring[idx]
		if slot.sensorTsNs < startNs || slot.sensorTsNs > endNs || (len(slot.jpeg) == 0 && len(slot.nv12) == 0) {
			continue
		}
		item := CapturedMJPGFrame{
			SensorTimestampNs:    slot.sensorTsNs,
			ExposureTimeNs:       slot.exposureNs,
			RollingShutterSkewNs: slot.skewNs,
			CaptureWidth:         slot.width,
			CaptureHeight:        slot.height,
		}
		if len(slot.nv12) > 0 {
			cp := make([]byte, len(slot.nv12))
			copy(cp, slot.nv12)
			item.NV12 = cp
			item.NV12Width = slot.ringW
			item.NV12Height = slot.ringH
			item.EncodeNV12JPEG = encodeNV12ToJPEG
		} else {
			cp := make([]byte, len(slot.jpeg))
			copy(cp, slot.jpeg)
			item.JPEG = cp
		}
		out = append(out, item)
	}
	p.mu.RUnlock()

	sort.Slice(out, func(i, j int) bool {
		return out[i].SensorTimestampNs < out[j].SensorTimestampNs
	})
	return out
}

func selectBestAVFMode(modes []avfMode, wantFPS int) avfMode {
	if len(modes) == 0 {
		if wantFPS <= 0 {
			wantFPS = 120
		}
		return avfMode{Width: 1280, Height: 720, FPS: wantFPS, MJPG: true}
	}
	best := modes[0]
	bestScore := -1e12
	for _, m := range modes {
		fpsDiff := math.Abs(float64(m.FPS - wantFPS))
		score := -fpsDiff * 1000.0
		if m.MJPG {
			score += 600.0
		}
		if math.Abs(float64(m.Width)/float64(m.Height)-16.0/9.0) < 0.05 {
			score += 200.0
		}
		if m.Width == 1280 && m.Height == 720 {
			score += 150.0
		} else if m.Width >= 640 && m.Width <= 1920 {
			score += float64(m.Width) * 0.04
		}
		if score > bestScore {
			bestScore = score
			best = m
		}
	}
	return best
}

func (p *V4L2CameraProvider) captureSupervisor() {
	for {
		select {
		case <-p.stopCh:
			return
		default:
		}

		p.mu.RLock()
		want := p.streaming
		cfg := p.cfg
		p.mu.RUnlock()

		if !want {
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

		if err := p.runAVFSession(cfg); err != nil {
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
			case <-time.After(1200 * time.Millisecond):
			}
		}
	}
}

func (p *V4L2CameraProvider) runAVFSession(initialCfg CameraConfig) error {
	devs := DiscoverV4L2Devices()
	if len(devs) == 0 {
		return errors.New("no camera connected on macOS")
	}
	chosenDev := devs[0]
	if wantID := strings.TrimSpace(initialCfg.USBDevice); wantID != "" {
		for _, d := range devs {
			if d.Path == wantID {
				chosenDev = d
				break
			}
		}
	}

	mode := selectBestAVFMode(chosenDev.Modes, initialCfg.TargetFPS)
	cUID := C.CString(chosenDev.Path)
	defer C.free(unsafe.Pointer(cUID))

	skew := int64(6_000_000)
	if chosenDev.GlobalShutter {
		skew = 0
	}
	p.mu.Lock()
	if p.devInfo.Path != "" && p.devInfo.Path != chosenDev.Path {
		p.lastPreview = nil
		p.lastPrevTs = 0
		p.lastPrevAt = time.Time{}
	}
	p.devInfo = chosenDev
	p.skewNs = skew
	p.ringHead = 0
	p.ringFilled = 0
	p.mu.Unlock()

	var actualW, actualH, appliedExpUs C.int
	var cErr *C.char
	sess := C.slaprf_avf_start_session(
		C.int(p.cbID),
		cUID,
		C.int(mode.Width),
		C.int(mode.Height),
		C.int(mode.FPS),
		C.int(initialCfg.ShutterUs),
		&actualW,
		&actualH,
		&appliedExpUs,
		&cErr,
	)
	if sess == nil {
		errTxt := "failed to start AVFoundation session"
		if cErr != nil {
			errTxt = C.GoString(cErr)
			C.free(unsafe.Pointer(cErr))
		}
		return fmt.Errorf("%s", errTxt)
	}
	defer C.slaprf_avf_stop_session(sess)

	p.mu.Lock()
	p.captureW = int(actualW)
	p.captureH = int(actualH)
	if p.ringFilled < 4 {
		p.actualFPS = float64(mode.FPS)
	}
	p.exposureUs = int(appliedExpUs)
	p.active = true
	p.lastErr = ""
	p.mu.Unlock()

	appliedFPS := initialCfg.TargetFPS
	appliedShutter := initialCfg.ShutterUs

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
			wantDev := strings.TrimSpace(nextCfg.USBDevice)
			// Re-evaluate if explicit device changed, or in auto-USB mode if a higher-priority USB camera was plugged in!
			if wantDev != "" && wantDev != chosenDev.Path {
				return nil
			}
			if wantDev == "" {
				if freshDevs := DiscoverV4L2Devices(); len(freshDevs) > 0 && freshDevs[0].Path != chosenDev.Path {
					return nil
				}
			}
			if nextCfg.TargetFPS != appliedFPS {
				return nil
			}
			if nextCfg.ShutterUs != appliedShutter {
				appliedShutter = nextCfg.ShutterUs
				exp := int(C.slaprf_avf_update_shutter(sess, C.int(appliedShutter)))
				p.mu.Lock()
				p.exposureUs = exp
				p.mu.Unlock()
			}
		}
	}
}
