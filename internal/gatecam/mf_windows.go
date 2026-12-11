//go:build windows && (amd64 || arm64)

package gatecam

import (
	"bytes"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"math"
	"runtime"
	"sort"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"
)

const (
	mfRingCapacity = 640 // 3.2 s @ 200 FPS

	mfVersion                  = 0x00020070 // (MF_SDK_VERSION=2 << 16) | MF_API_VERSION=0x0070
	mfStartupLite              = 0x1
	coinitMultithreaded        = 0x0
	mfFirstVideoStream  uint32 = 0xFFFFFFFC
	mfENoMoreTypes      uint32 = 0xC00D36B9

	fccMJPG uint32 = 0x47504A4D // 'MJPG'
	fccNV12 uint32 = 0x3231564E // 'NV12'
	fccYUY2 uint32 = 0x32595559 // 'YUY2'

	cameraControlExposure    = 4
	cameraControlFlagsAuto   = 0x1
	cameraControlFlagsManual = 0x2
	videoProcAmpGain         = 9
)

type winGUID struct {
	Data1 uint32
	Data2 uint16
	Data3 uint16
	Data4 [8]byte
}

func makeVideoSubtypeGUID(fcc uint32) winGUID {
	return winGUID{
		Data1: fcc,
		Data2: 0x0000,
		Data3: 0x0010,
		Data4: [8]byte{0x80, 0x00, 0x00, 0xAA, 0x00, 0x38, 0x9B, 0x71},
	}
}

var (
	guidMFDevSourceAttrSourceType         = winGUID{0xc60ac5fe, 0x252a, 0x478f, [8]byte{0xa0, 0xef, 0xbc, 0x8f, 0xa5, 0xf7, 0xca, 0xd3}}
	guidMFDevSourceAttrSourceTypeVidcap   = winGUID{0x8ac3587a, 0x4ae7, 0x42d8, [8]byte{0x99, 0xe0, 0x0a, 0x60, 0x13, 0xee, 0xf9, 0x0f}}
	guidMFDevSourceAttrFriendlyName       = winGUID{0x60d0e559, 0x52f8, 0x4fa2, [8]byte{0xbb, 0xce, 0xac, 0xdb, 0x34, 0xa8, 0xec, 0x01}}
	guidMFDevSourceAttrVidcapSymbolicLink = winGUID{0x58f0aad8, 0x22bf, 0x4f8a, [8]byte{0xbb, 0x3d, 0xd2, 0xc4, 0x97, 0x8c, 0x6e, 0x2f}}

	guidMFMTMajorType  = winGUID{0x48eba18e, 0xf8c9, 0x4687, [8]byte{0xbf, 0x11, 0x0a, 0x74, 0xc9, 0xf9, 0x6a, 0x8f}}
	guidMFMTSubtype    = winGUID{0xf7e34c9a, 0x42e8, 0x4714, [8]byte{0xb7, 0x4b, 0xcb, 0x29, 0xd7, 0x2c, 0x35, 0xe5}}
	guidMFMTFrameSize  = winGUID{0x1652c33d, 0xd6b2, 0x4012, [8]byte{0xb8, 0x34, 0x72, 0x03, 0x08, 0x49, 0xa3, 0x7d}}
	guidMFMTFrameRate  = winGUID{0xc459a2e8, 0x3d2c, 0x4e44, [8]byte{0xb1, 0x32, 0xfe, 0xe5, 0x15, 0x6c, 0x7b, 0xb0}}
	guidMFMediaTypeVid = winGUID{0x73646976, 0x0000, 0x0010, [8]byte{0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71}}

	guidMFReadWriteEnableHWTransforms = winGUID{0xa634a91c, 0x822b, 0x41b9, [8]byte{0xa4, 0x94, 0x4d, 0xe4, 0x64, 0x36, 0x12, 0xb0}}

	iidIMFMediaSource   = winGUID{0x279a808d, 0xaec7, 0x40c8, [8]byte{0x9c, 0x6b, 0xa6, 0xb4, 0x92, 0xc7, 0x8a, 0x66}}
	iidIAMCameraControl = winGUID{0xc6e13370, 0x30ac, 0x11d0, [8]byte{0xa1, 0x8c, 0x00, 0xa0, 0xc9, 0x11, 0x89, 0x56}}
	iidIAMVideoProcAmp  = winGUID{0xc6e13360, 0x30ac, 0x11d0, [8]byte{0xa1, 0x8c, 0x00, 0xa0, 0xc9, 0x11, 0x89, 0x56}}

	guidSubMJPG = makeVideoSubtypeGUID(fccMJPG)
	guidSubNV12 = makeVideoSubtypeGUID(fccNV12)
	guidSubYUY2 = makeVideoSubtypeGUID(fccYUY2)
)

var (
	modOle32       = syscall.NewLazyDLL("ole32.dll")
	modMFPlat      = syscall.NewLazyDLL("mfplat.dll")
	modMF          = syscall.NewLazyDLL("mf.dll")
	modMFReadWrite = syscall.NewLazyDLL("mfreadwrite.dll")
	modKernel32    = syscall.NewLazyDLL("kernel32.dll")

	procCoInitializeEx                      = modOle32.NewProc("CoInitializeEx")
	procCoTaskMemFree                       = modOle32.NewProc("CoTaskMemFree")
	procMFStartup                           = modMFPlat.NewProc("MFStartup")
	procMFCreateAttributes                  = modMFPlat.NewProc("MFCreateAttributes")
	procMFGetSystemTime                     = modMFPlat.NewProc("MFGetSystemTime")
	procMFEnumDeviceSources                 = modMF.NewProc("MFEnumDeviceSources")
	procMFCreateSourceReaderFromMediaSource = modMFReadWrite.NewProc("MFCreateSourceReaderFromMediaSource")
	procQueryPerformanceCounter             = modKernel32.NewProc("QueryPerformanceCounter")
	procQueryPerformanceFrequency           = modKernel32.NewProc("QueryPerformanceFrequency")

	mfStartupOnce sync.Once
	mfStartupErr  error

	winDevCacheMu sync.Mutex
	winDevCache   = map[string]V4L2DeviceInfo{}
)

func ensureMFStarted() error {
	_, _, _ = procCoInitializeEx.Call(0, coinitMultithreaded)
	mfStartupOnce.Do(func() {
		if err := procMFStartup.Find(); err != nil {
			mfStartupErr = fmt.Errorf("mfplat.dll unavailable: %w", err)
			return
		}
		if err := procMFEnumDeviceSources.Find(); err != nil {
			mfStartupErr = fmt.Errorf("mf.dll unavailable: %w", err)
			return
		}
		if err := procMFCreateSourceReaderFromMediaSource.Find(); err != nil {
			mfStartupErr = fmt.Errorf("mfreadwrite.dll unavailable: %w", err)
			return
		}
		hr, _, _ := procMFStartup.Call(mfVersion, mfStartupLite)
		if int32(hr) < 0 {
			mfStartupErr = fmt.Errorf("MFStartup failed: 0x%08X", uint32(hr))
		}
	})
	return mfStartupErr
}

func winSensorClockNs() int64 {
	if procMFGetSystemTime.Find() == nil {
		t100ns, _, _ := procMFGetSystemTime.Call()
		if int64(t100ns) > 0 {
			return int64(t100ns) * 100
		}
	}
	var cnt, freq int64
	_, _, _ = procQueryPerformanceCounter.Call(uintptr(unsafe.Pointer(&cnt)))
	_, _, _ = procQueryPerformanceFrequency.Call(uintptr(unsafe.Pointer(&freq)))
	if freq > 0 && cnt > 0 {
		sec := cnt / freq
		rem := cnt % freq
		return sec*1_000_000_000 + (rem*1_000_000_000)/freq
	}
	return time.Now().UnixNano()
}

// comCall invokes method `idx` on a 64-bit Windows COM interface pointer `obj`.
func comCall(obj uintptr, idx int, args ...uintptr) uintptr {
	vtbl := *(*uintptr)(unsafe.Pointer(obj))
	fn := *(*uintptr)(unsafe.Pointer(vtbl + uintptr(idx)*unsafe.Sizeof(uintptr(0))))
	all := make([]uintptr, 1+len(args))
	all[0] = obj
	copy(all[1:], args)
	r1, _, _ := syscall.SyscallN(fn, all...)
	return r1
}

func comRelease(obj uintptr) {
	if obj != 0 {
		_ = comCall(obj, 2) // IUnknown::Release
	}
}

func mfAttrSetGUID(attr uintptr, key *winGUID, val *winGUID) int32 {
	return int32(comCall(attr, 24, uintptr(unsafe.Pointer(key)), uintptr(unsafe.Pointer(val))))
}

func mfAttrSetUINT32(attr uintptr, key *winGUID, val uint32) int32 {
	return int32(comCall(attr, 21, uintptr(unsafe.Pointer(key)), uintptr(val)))
}

func mfAttrGetGUID(attr uintptr, key *winGUID, out *winGUID) int32 {
	return int32(comCall(attr, 10, uintptr(unsafe.Pointer(key)), uintptr(unsafe.Pointer(out))))
}

func mfAttrGetUINT64(attr uintptr, key *winGUID, out *uint64) int32 {
	return int32(comCall(attr, 8, uintptr(unsafe.Pointer(key)), uintptr(unsafe.Pointer(out))))
}

func mfAttrGetAllocatedString(attr uintptr, key *winGUID) string {
	var ptr *uint16
	var cch uint32
	hr := int32(comCall(attr, 13, uintptr(unsafe.Pointer(key)), uintptr(unsafe.Pointer(&ptr)), uintptr(unsafe.Pointer(&cch))))
	if hr < 0 || ptr == nil {
		return ""
	}
	defer procCoTaskMemFree.Call(uintptr(unsafe.Pointer(ptr)))
	if cch == 0 {
		return ""
	}
	u16 := unsafe.Slice(ptr, int(cch))
	return syscall.UTF16ToString(u16)
}

type mfMode struct {
	TypeIdx int
	Width   int
	Height  int
	FPS     int
	FourCC  uint32
}

// V4L2DeviceInfo summarizes a local video capture device on Windows (`Media Foundation`).
type V4L2DeviceInfo struct {
	Path          string   `json:"path"`
	Card          string   `json:"card"`
	BusInfo       string   `json:"busInfo"`
	GlobalShutter bool     `json:"globalShutter"`
	External      bool     `json:"external"`
	MaxFPS        int      `json:"maxFps"`
	SupportedFPS  []int    `json:"supportedFps"`
	Modes         []mfMode `json:"-"`
}

func classifyWindowsCamera(friendlyName, symLink string) (isGlobal, isExternal bool) {
	ln := strings.ToLower(friendlyName)
	ls := strings.ToLower(symLink)
	isGlobal = strings.Contains(ln, "global shutter") || strings.Contains(ls, "vid_32e4&pid_5234")
	if strings.Contains(ln, "integrated") || strings.Contains(ln, "built-in") ||
		strings.Contains(ln, "front") || strings.Contains(ln, "ir camera") ||
		strings.Contains(ln, "windows hello") {
		return isGlobal, isGlobal
	}
	isExternal = isGlobal || strings.Contains(ls, "usb#")
	return isGlobal, isExternal
}

func probeActivateModes(activate uintptr) ([]mfMode, int, []int) {
	var mediaSource uintptr
	// IMFActivate::ActivateObject (slot 33)
	hr := int32(comCall(activate, 33, uintptr(unsafe.Pointer(&iidIMFMediaSource)), uintptr(unsafe.Pointer(&mediaSource))))
	if hr < 0 || mediaSource == 0 {
		return nil, 30, []int{30}
	}
	defer func() {
		// IMFMediaSource::Shutdown (slot 12), Release, IMFActivate::ShutdownObject (slot 34)
		_ = comCall(mediaSource, 12)
		comRelease(mediaSource)
		_ = comCall(activate, 34)
	}()

	var reader uintptr
	rhr, _, _ := procMFCreateSourceReaderFromMediaSource.Call(mediaSource, 0, uintptr(unsafe.Pointer(&reader)))
	if int32(rhr) < 0 || reader == 0 {
		return nil, 30, []int{30}
	}
	defer comRelease(reader)

	var modes []mfMode
	maxFPS := 0
	fpsSet := map[int]struct{}{}

	for idx := uint32(0); idx < 512; idx++ {
		var mt uintptr
		// IMFSourceReader::GetNativeMediaType (slot 5)
		ghr := uint32(comCall(reader, 5, uintptr(mfFirstVideoStream), uintptr(idx), uintptr(unsafe.Pointer(&mt))))
		if ghr == mfENoMoreTypes {
			break
		}
		if int32(ghr) < 0 || mt == 0 {
			continue
		}
		var major, sub winGUID
		_ = mfAttrGetGUID(mt, &guidMFMTMajorType, &major)
		_ = mfAttrGetGUID(mt, &guidMFMTSubtype, &sub)
		var fsPacked, frPacked uint64
		_ = mfAttrGetUINT64(mt, &guidMFMTFrameSize, &fsPacked)
		_ = mfAttrGetUINT64(mt, &guidMFMTFrameRate, &frPacked)
		comRelease(mt)

		if major != guidMFMediaTypeVid {
			continue
		}
		var fcc uint32
		switch sub {
		case guidSubMJPG:
			fcc = fccMJPG
		case guidSubNV12:
			fcc = fccNV12
		case guidSubYUY2:
			fcc = fccYUY2
		default:
			continue
		}

		w := int(uint32(fsPacked >> 32))
		h := int(uint32(fsPacked & 0xFFFFFFFF))
		num := uint32(frPacked >> 32)
		den := uint32(frPacked & 0xFFFFFFFF)
		if w < 320 || h < 240 || den == 0 || num == 0 {
			continue
		}
		fps := int(math.Round(float64(num) / float64(den)))
		if fps < 15 {
			continue
		}
		if fps > maxFPS {
			maxFPS = fps
		}
		fpsSet[fps] = struct{}{}
		modes = append(modes, mfMode{
			TypeIdx: int(idx),
			Width:   w,
			Height:  h,
			FPS:     fps,
			FourCC:  fcc,
		})
	}

	if maxFPS == 0 {
		maxFPS = 30
		fpsSet[30] = struct{}{}
	}
	var sup []int
	for _, tier := range []int{30, 60, 120, 150, 200, 240} {
		if _, ok := fpsSet[tier]; ok {
			if tier == 30 && maxFPS >= 120 {
				continue
			}
			if tier == 150 && maxFPS >= 200 {
				continue
			}
			sup = append(sup, tier)
		}
	}
	if len(sup) == 0 {
		sup = []int{maxFPS}
	}
	return modes, maxFPS, sup
}

// DiscoverV4L2Devices enumerates connected Windows video capture cameras via Media Foundation (`MFEnumDeviceSources`).
func DiscoverV4L2Devices() []V4L2DeviceInfo {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()

	if ensureMFStarted() != nil {
		return nil
	}

	var attr uintptr
	hr, _, _ := procMFCreateAttributes.Call(uintptr(unsafe.Pointer(&attr)), 1)
	if int32(hr) < 0 || attr == 0 {
		return nil
	}
	defer comRelease(attr)

	if mfAttrSetGUID(attr, &guidMFDevSourceAttrSourceType, &guidMFDevSourceAttrSourceTypeVidcap) < 0 {
		return nil
	}

	var ppDevices *uintptr
	var count uint32
	ehr, _, _ := procMFEnumDeviceSources.Call(attr, uintptr(unsafe.Pointer(&ppDevices)), uintptr(unsafe.Pointer(&count)))
	if int32(ehr) < 0 || ppDevices == nil || count == 0 {
		return nil
	}
	defer procCoTaskMemFree.Call(uintptr(unsafe.Pointer(ppDevices)))

	activates := unsafe.Slice(ppDevices, int(count))
	defer func() {
		for _, act := range activates {
			comRelease(act)
		}
	}()

	seenLinks := map[string]struct{}{}
	out := make([]V4L2DeviceInfo, 0, len(activates))

	for _, act := range activates {
		if act == 0 {
			continue
		}
		name := strings.TrimSpace(mfAttrGetAllocatedString(act, &guidMFDevSourceAttrFriendlyName))
		sym := strings.TrimSpace(mfAttrGetAllocatedString(act, &guidMFDevSourceAttrVidcapSymbolicLink))
		if sym == "" {
			continue
		}
		if name == "" {
			name = "USB Camera"
		}
		seenLinks[sym] = struct{}{}

		winDevCacheMu.Lock()
		cached, hasCached := winDevCache[sym]
		winDevCacheMu.Unlock()
		if hasCached {
			out = append(out, cached)
			continue
		}

		isGlobal, isExt := classifyWindowsCamera(name, sym)
		modes, maxFPS, sup := probeActivateModes(act)
		info := V4L2DeviceInfo{
			Path:          sym,
			Card:          name,
			BusInfo:       sym,
			GlobalShutter: isGlobal,
			External:      isExt,
			MaxFPS:        maxFPS,
			SupportedFPS:  sup,
			Modes:         modes,
		}
		if len(modes) > 0 {
			winDevCacheMu.Lock()
			winDevCache[sym] = info
			winDevCacheMu.Unlock()
		}
		out = append(out, info)
	}

	// Evict unplugged devices from cache so hotplugs refresh cleanly
	winDevCacheMu.Lock()
	for k := range winDevCache {
		if _, ok := seenLinks[k]; !ok {
			delete(winDevCache, k)
		}
	}
	winDevCacheMu.Unlock()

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

func encodeWinNV12ToJPEG(nv12 []byte, w, h int) []byte {
	if len(nv12) < w*h*3/2 || w <= 0 || h <= 0 {
		return nil
	}
	img := &image.YCbCr{
		Y:              nv12[:w*h],
		Cb:             make([]byte, (w/2)*(h/2)),
		Cr:             make([]byte, (w/2)*(h/2)),
		YStride:        w,
		CStride:        w / 2,
		SubsampleRatio: image.YCbCrSubsampleRatio420,
		Rect:           image.Rect(0, 0, w, h),
	}
	uv := nv12[w*h:]
	n := (w / 2) * (h / 2)
	for i := 0; i < n; i++ {
		img.Cb[i] = uv[i*2]
		img.Cr[i] = uv[i*2+1]
	}
	var buf bytes.Buffer
	if jpeg.Encode(&buf, img, &jpeg.Options{Quality: 78}) != nil {
		return nil
	}
	return buf.Bytes()
}

func downsampleRawToNV12(src []byte, fcc uint32, srcW, srcH int) ([]byte, int, int) {
	dstW := 640
	dstH := ((640*srcH + srcW/2) / srcW) &^ 1
	if dstH < 180 {
		dstH = 360
	}
	out := make([]byte, dstW*dstH*3/2)
	dstUV := out[dstW*dstH:]

	switch fcc {
	case fccNV12:
		if len(src) < srcW*srcH*3/2 {
			return nil, 0, 0
		}
		srcUV := src[srcW*srcH:]
		for y := 0; y < dstH; y++ {
			sy := (y * srcH) / dstH
			sRow := src[sy*srcW:]
			dRow := out[y*dstW:]
			for x := 0; x < dstW; x++ {
				dRow[x] = sRow[(x*srcW)/dstW]
			}
		}
		dstUVH := dstH / 2
		srcUVH := srcH / 2
		dstPairs := dstW / 2
		srcPairs := srcW / 2
		for y := 0; y < dstUVH; y++ {
			sy := (y * srcUVH) / dstUVH
			sRow := srcUV[sy*srcW:]
			dRow := dstUV[y*dstW:]
			for p := 0; p < dstPairs; p++ {
				sp := ((p * srcPairs) / dstPairs) * 2
				dRow[p*2] = sRow[sp]
				dRow[p*2+1] = sRow[sp+1]
			}
		}
		return out, dstW, dstH

	case fccYUY2:
		if len(src) < srcW*srcH*2 {
			return nil, 0, 0
		}
		stride := srcW * 2
		for y := 0; y < dstH; y++ {
			sy := (y * srcH) / dstH
			sRow := src[sy*stride:]
			dRow := out[y*dstW:]
			for x := 0; x < dstW; x++ {
				sx := (x * srcW) / dstW
				dRow[x] = sRow[sx*2]
			}
		}
		dstUVH := dstH / 2
		dstPairs := dstW / 2
		for y := 0; y < dstUVH; y++ {
			sy := ((y * 2) * srcH) / dstH
			sRow := src[sy*stride:]
			dRow := dstUV[y*dstW:]
			for p := 0; p < dstPairs; p++ {
				sxPair := ((p * 2 * srcW) / dstW) &^ 1
				off := sxPair * 2
				if off+3 < len(sRow) {
					dRow[p*2] = sRow[off+1]
					dRow[p*2+1] = sRow[off+3]
				} else {
					dRow[p*2] = uint8(color.NYCbCrA{}.Cb)
					dRow[p*2+1] = 128
				}
			}
		}
		return out, dstW, dstH
	}
	return nil, 0, 0
}

type mfRingSlot struct {
	jpeg       []byte
	nv12       []byte
	ringW      int
	ringH      int
	sensorTsNs int64
	exposureNs int64
	skewNs     int64
	width      int
	height     int
}

// V4L2CameraProvider implements pure-Go Windows Media Foundation 200 FPS USB UVC capture.
type V4L2CameraProvider struct {
	mu         sync.RWMutex
	cfg        CameraConfig
	streaming  bool
	active     bool
	devInfo    V4L2DeviceInfo
	captureW   int
	captureH   int
	actualFPS  float64
	exposureUs int
	skewNs     int64
	lastErr    string

	ring        [mfRingCapacity]mfRingSlot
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
	p := &V4L2CameraProvider{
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
	go p.captureSupervisor()
	return p
}

func (p *V4L2CameraProvider) Close() {
	p.stopOnce.Do(func() {
		close(p.stopCh)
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
	return winSensorClockNs()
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
		RingCapacity:    mfRingCapacity,
		RingFilled:      p.ringFilled,
		RingSpanMs:      spanMs,
		NewestSensorNs:  p.newestTsNs,
		TimestampSource: 0,
		OpenCVVersion:   "pure-go-mediafoundation",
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
			errMsg = "waiting for first Media Foundation camera frame"
		}
		return nil, 0, errors.New(errMsg)
	}
	latestIdx := (p.ringHead - 1 + mfRingCapacity) % mfRingCapacity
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

	jpg := encodeWinNV12ToJPEG(nv12, rw, rh)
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
		return nil, errors.New("no Media Foundation frames buffered in requested lookback window")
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
	startIdx := (head - filled + mfRingCapacity) % mfRingCapacity
	var out []CapturedMJPGFrame
	for i := 0; i < filled; i++ {
		idx := (startIdx + i) % mfRingCapacity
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
			item.EncodeNV12JPEG = encodeWinNV12ToJPEG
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

func (p *V4L2CameraProvider) advanceRingLocked(tsNs int64) {
	curIdx := p.ringHead
	p.ringHead = (p.ringHead + 1) % mfRingCapacity
	if p.ringFilled < mfRingCapacity {
		p.ringFilled++
	}
	p.newestTsNs = tsNs
	if p.ringFilled >= 4 {
		spanFrames := 64
		if p.ringFilled-1 < spanFrames {
			spanFrames = p.ringFilled - 1
		}
		oldIdx := (curIdx - spanFrames + mfRingCapacity) % mfRingCapacity
		dtSpanNs := tsNs - p.ring[oldIdx].sensorTsNs
		if dtSpanNs > 1_000_000 {
			p.actualFPS = float64(spanFrames) * 1e9 / float64(dtSpanNs)
		}
	}
}

func selectBestMFMode(modes []mfMode, wantFPS int) (mfMode, bool) {
	if len(modes) == 0 {
		return mfMode{}, false
	}
	best := modes[0]
	bestScore := -1e12
	for _, m := range modes {
		fpsDiff := math.Abs(float64(m.FPS - wantFPS))
		score := -fpsDiff * 1000.0
		switch m.FourCC {
		case fccMJPG:
			score += 700.0
		case fccNV12:
			score += 500.0
		case fccYUY2:
			score += 300.0
		}
		if math.Abs(float64(m.Width)/float64(m.Height)-16.0/9.0) < 0.05 {
			score += 200.0
		}
		if m.Width == 1280 && m.Height == 720 {
			score += 180.0
		} else if m.Width >= 640 && m.Width <= 1920 {
			score += float64(m.Width) * 0.04
		}
		if score > bestScore {
			bestScore = score
			best = m
		}
	}
	return best, true
}

func applyMFExposureAndGain(mediaSource uintptr, shutterUs int) int {
	appliedUs := 0
	if shutterUs > 0 {
		appliedUs = shutterUs
	}

	var camCtrl uintptr
	// IUnknown::QueryInterface (slot 0)
	if int32(comCall(mediaSource, 0, uintptr(unsafe.Pointer(&iidIAMCameraControl)), uintptr(unsafe.Pointer(&camCtrl)))) >= 0 && camCtrl != 0 {
		defer comRelease(camCtrl)
		var minV, maxV, stepV, defV, caps int32
		// IAMCameraControl::GetRange (slot 3)
		if int32(comCall(
			camCtrl,
			3,
			cameraControlExposure,
			uintptr(unsafe.Pointer(&minV)),
			uintptr(unsafe.Pointer(&maxV)),
			uintptr(unsafe.Pointer(&stepV)),
			uintptr(unsafe.Pointer(&defV)),
			uintptr(unsafe.Pointer(&caps)),
		)) >= 0 {
			if shutterUs <= 0 {
				// IAMCameraControl::Set (slot 4)
				_ = comCall(camCtrl, 4, cameraControlExposure, uintptr(uint32(defV)), cameraControlFlagsAuto)
			} else {
				// DirectShow/MF Exposure is log2(seconds): e.g. 1/1000s -> log2(0.001) ~= -10
				log2Sec := int32(math.Round(math.Log2(float64(shutterUs) / 1e6)))
				if log2Sec < minV {
					log2Sec = minV
				}
				if log2Sec > maxV {
					log2Sec = maxV
				}
				_ = comCall(camCtrl, 4, cameraControlExposure, uintptr(uint32(log2Sec)), cameraControlFlagsManual)
				appliedUs = int(math.Round(math.Pow(2.0, float64(log2Sec)) * 1e6))
			}
		}
	}

	var procAmp uintptr
	if int32(comCall(mediaSource, 0, uintptr(unsafe.Pointer(&iidIAMVideoProcAmp)), uintptr(unsafe.Pointer(&procAmp)))) >= 0 && procAmp != 0 {
		defer comRelease(procAmp)
		var minG, maxG, stepG, defG, capsG int32
		// IAMVideoProcAmp::GetRange (slot 3)
		if int32(comCall(
			procAmp,
			3,
			videoProcAmpGain,
			uintptr(unsafe.Pointer(&minG)),
			uintptr(unsafe.Pointer(&maxG)),
			uintptr(unsafe.Pointer(&stepG)),
			uintptr(unsafe.Pointer(&defG)),
			uintptr(unsafe.Pointer(&capsG)),
		)) >= 0 {
			targetGain := defG
			if shutterUs > 0 {
				targetGain = maxG
			}
			// IAMVideoProcAmp::Set (slot 4)
			_ = comCall(procAmp, 4, videoProcAmpGain, uintptr(uint32(targetGain)), cameraControlFlagsManual)
		}
	}

	return appliedUs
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

		if err := p.runMFSession(cfg); err != nil {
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
		} else {
			// Give Windows FrameServer 220 ms to release USB endpoints cleanly before opening another device
			select {
			case <-p.stopCh:
				return
			case <-time.After(220 * time.Millisecond):
			}
		}
	}
}

func (p *V4L2CameraProvider) runMFSession(initialCfg CameraConfig) error {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()

	if err := ensureMFStarted(); err != nil {
		return err
	}

	devs := DiscoverV4L2Devices()
	if len(devs) == 0 {
		return errors.New("no camera connected on Windows")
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

	var attr uintptr
	hr, _, _ := procMFCreateAttributes.Call(uintptr(unsafe.Pointer(&attr)), 2)
	if int32(hr) < 0 || attr == 0 {
		return errors.New("MFCreateAttributes failed")
	}
	defer comRelease(attr)
	_ = mfAttrSetGUID(attr, &guidMFDevSourceAttrSourceType, &guidMFDevSourceAttrSourceTypeVidcap)

	var ppDevices *uintptr
	var count uint32
	ehr, _, _ := procMFEnumDeviceSources.Call(attr, uintptr(unsafe.Pointer(&ppDevices)), uintptr(unsafe.Pointer(&count)))
	if int32(ehr) < 0 || ppDevices == nil || count == 0 {
		return errors.New("MFEnumDeviceSources found no video cameras")
	}
	defer procCoTaskMemFree.Call(uintptr(unsafe.Pointer(ppDevices)))

	activates := unsafe.Slice(ppDevices, int(count))
	defer func() {
		for _, act := range activates {
			comRelease(act)
		}
	}()

	var chosenAct uintptr
	for _, act := range activates {
		if act == 0 {
			continue
		}
		if strings.TrimSpace(mfAttrGetAllocatedString(act, &guidMFDevSourceAttrVidcapSymbolicLink)) == chosenDev.Path {
			chosenAct = act
			break
		}
	}
	if chosenAct == 0 {
		chosenAct = activates[0]
	}

	var mediaSource uintptr
	if ahr := int32(comCall(chosenAct, 33, uintptr(unsafe.Pointer(&iidIMFMediaSource)), uintptr(unsafe.Pointer(&mediaSource)))); ahr < 0 || mediaSource == 0 {
		return fmt.Errorf("IMFActivate::ActivateObject failed: 0x%08X", uint32(ahr))
	}
	defer func() {
		_ = comCall(mediaSource, 12)
		comRelease(mediaSource)
		_ = comCall(chosenAct, 34)
	}()

	var readerAttr uintptr
	if rahr, _, _ := procMFCreateAttributes.Call(uintptr(unsafe.Pointer(&readerAttr)), 1); int32(rahr) >= 0 && readerAttr != 0 {
		_ = mfAttrSetUINT32(readerAttr, &guidMFReadWriteEnableHWTransforms, 1)
		defer comRelease(readerAttr)
	}

	var reader uintptr
	rhr, _, _ := procMFCreateSourceReaderFromMediaSource.Call(mediaSource, readerAttr, uintptr(unsafe.Pointer(&reader)))
	if int32(rhr) < 0 || reader == 0 {
		return fmt.Errorf("MFCreateSourceReaderFromMediaSource failed: 0x%08X", uint32(rhr))
	}
	defer comRelease(reader)

	// Deselect other streams and enable the first video stream
	_ = comCall(reader, 4, uintptr(uint32(0xFFFFFFFE)), 0)
	_ = comCall(reader, 4, uintptr(mfFirstVideoStream), 1)

	activeW, activeH, activeFPS, activeFCC := 1280, 720, initialCfg.TargetFPS, fccMJPG
	if bestMode, ok := selectBestMFMode(chosenDev.Modes, initialCfg.TargetFPS); ok {
		var mt uintptr
		if int32(comCall(reader, 5, uintptr(mfFirstVideoStream), uintptr(bestMode.TypeIdx), uintptr(unsafe.Pointer(&mt)))) >= 0 && mt != 0 {
			// IMFSourceReader::SetCurrentMediaType (slot 7)
			if int32(comCall(reader, 7, uintptr(mfFirstVideoStream), 0, mt)) >= 0 {
				activeW = bestMode.Width
				activeH = bestMode.Height
				activeFPS = bestMode.FPS
				activeFCC = bestMode.FourCC
			}
			comRelease(mt)
		}
	}

	// Verify active media type dimensions/subtype
	var curMT uintptr
	if int32(comCall(reader, 6, uintptr(mfFirstVideoStream), uintptr(unsafe.Pointer(&curMT)))) >= 0 && curMT != 0 {
		var sub winGUID
		var fsPacked uint64
		if mfAttrGetGUID(curMT, &guidMFMTSubtype, &sub) >= 0 {
			switch sub {
			case guidSubMJPG:
				activeFCC = fccMJPG
			case guidSubNV12:
				activeFCC = fccNV12
			case guidSubYUY2:
				activeFCC = fccYUY2
			}
		}
		if mfAttrGetUINT64(curMT, &guidMFMTFrameSize, &fsPacked) >= 0 {
			if w := int(uint32(fsPacked >> 32)); w > 0 {
				activeW = w
				activeH = int(uint32(fsPacked & 0xFFFFFFFF))
			}
		}
		comRelease(curMT)
	}

	appliedExp := applyMFExposureAndGain(mediaSource, initialCfg.ShutterUs)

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
	p.captureW = activeW
	p.captureH = activeH
	p.actualFPS = float64(activeFPS)
	p.exposureUs = appliedExp
	p.skewNs = skew
	p.ringHead = 0
	p.ringFilled = 0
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
			if wantDev != "" && wantDev != chosenDev.Path {
				return nil
			}
			if wantDev == "" {
				if freshDevs := DiscoverV4L2Devices(); len(freshDevs) > 0 && freshDevs[0].Path != chosenDev.Path {
					return nil
				}
			}
			if nextCfg.TargetFPS != appliedFPS {
				switchedInPlace := false
				if nextMode, ok := selectBestMFMode(chosenDev.Modes, nextCfg.TargetFPS); ok {
					// IMFSourceReader::Flush (slot 10) + SetCurrentMediaType (slot 7) switches FPS in-place without FrameServer teardown
					_ = comCall(reader, 10, uintptr(mfFirstVideoStream))
					var mt uintptr
					if int32(comCall(reader, 5, uintptr(mfFirstVideoStream), uintptr(nextMode.TypeIdx), uintptr(unsafe.Pointer(&mt)))) >= 0 && mt != 0 {
						if int32(comCall(reader, 7, uintptr(mfFirstVideoStream), 0, mt)) >= 0 {
							activeW = nextMode.Width
							activeH = nextMode.Height
							activeFPS = nextMode.FPS
							activeFCC = nextMode.FourCC
							appliedFPS = nextCfg.TargetFPS
							p.mu.Lock()
							p.captureW = activeW
							p.captureH = activeH
							p.actualFPS = float64(activeFPS)
							p.ringHead = 0
							p.ringFilled = 0
							p.mu.Unlock()
							switchedInPlace = true
						}
						comRelease(mt)
					}
				}
				if !switchedInPlace {
					return nil
				}
			}
			if nextCfg.ShutterUs != appliedShutter {
				appliedShutter = nextCfg.ShutterUs
				exp := applyMFExposureAndGain(mediaSource, appliedShutter)
				p.mu.Lock()
				p.exposureUs = exp
				p.mu.Unlock()
			}
		default:
		}

		var actualStream uint32
		var streamFlags uint32
		var llTimestamp int64
		var sample uintptr
		// IMFSourceReader::ReadSample (slot 9)
		shr := int32(comCall(
			reader,
			9,
			uintptr(mfFirstVideoStream),
			0,
			uintptr(unsafe.Pointer(&actualStream)),
			uintptr(unsafe.Pointer(&streamFlags)),
			uintptr(unsafe.Pointer(&llTimestamp)),
			uintptr(unsafe.Pointer(&sample)),
		))
		if shr < 0 {
			return fmt.Errorf("IMFSourceReader::ReadSample failed: 0x%08X", uint32(shr))
		}
		if sample == 0 {
			if (streamFlags & 0x1) != 0 { // MF_SOURCE_READERF_ERROR
				return errors.New("Windows camera stream disconnected")
			}
			continue
		}

		tsNs := llTimestamp * 100
		if tsNs <= 0 {
			tsNs = winSensorClockNs()
		}

		var mediaBuf uintptr
		// IMFSample::ConvertToContiguousBuffer (slot 41)
		if int32(comCall(sample, 41, uintptr(unsafe.Pointer(&mediaBuf)))) >= 0 && mediaBuf != 0 {
			var pData *byte
			var maxLen, curLen uint32
			// IMFMediaBuffer::Lock (slot 3)
			if int32(comCall(
				mediaBuf,
				3,
				uintptr(unsafe.Pointer(&pData)),
				uintptr(unsafe.Pointer(&maxLen)),
				uintptr(unsafe.Pointer(&curLen)),
			)) >= 0 && pData != nil && curLen > 64 {
				raw := unsafe.Slice(pData, int(curLen))
				p.ingestMFFrame(raw, activeFCC, tsNs, activeW, activeH)
				// IMFMediaBuffer::Unlock (slot 4)
				_ = comCall(mediaBuf, 4)
			}
			comRelease(mediaBuf)
		}
		comRelease(sample)
	}
}

func (p *V4L2CameraProvider) ingestMFFrame(raw []byte, fcc uint32, tsNs int64, w, h int) {
	if fcc == fccMJPG {
		// Locate SOI (0xFF 0xD8) in case UVC header padding precedes SOI
		start := 0
		for start+1 < len(raw) && start < 64 {
			if raw[start] == 0xFF && raw[start+1] == 0xD8 {
				break
			}
			start++
		}
		if start+1 >= len(raw) || raw[start] != 0xFF || raw[start+1] != 0xD8 {
			return
		}
		jpgRaw := raw[start:]
		p.mu.Lock()
		defer p.mu.Unlock()
		slot := &p.ring[p.ringHead]
		slot.jpeg = appendMJPGWithHuffman(slot.jpeg, jpgRaw)
		slot.nv12 = slot.nv12[:0]
		slot.sensorTsNs = tsNs
		expUs := p.exposureUs
		if expUs <= 0 {
			expUs = 1000
		}
		slot.exposureNs = int64(expUs) * 1000
		slot.skewNs = p.skewNs
		slot.width = w
		slot.height = h
		p.lastPreview = append(p.lastPreview[:0], slot.jpeg...)
		p.lastPrevTs = tsNs
		p.lastPrevAt = time.Now()
		p.advanceRingLocked(tsNs)
		return
	}

	nv12, rw, rh := downsampleRawToNV12(raw, fcc, w, h)
	if len(nv12) == 0 {
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	slot := &p.ring[p.ringHead]
	slot.nv12 = append(slot.nv12[:0], nv12...)
	slot.ringW = rw
	slot.ringH = rh
	slot.jpeg = slot.jpeg[:0]
	slot.sensorTsNs = tsNs
	expUs := p.exposureUs
	if expUs <= 0 {
		expUs = 1000
	}
	slot.exposureNs = int64(expUs) * 1000
	slot.skewNs = p.skewNs
	slot.width = w
	slot.height = h
	p.advanceRingLocked(tsNs)
}
