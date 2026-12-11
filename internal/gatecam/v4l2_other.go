//go:build !(linux && !android && (amd64 || arm64)) && !(darwin && !ios && cgo) && !(windows && (amd64 || arm64))

package gatecam

import "errors"

type V4L2DeviceInfo struct {
	Path          string `json:"path"`
	Card          string `json:"card"`
	BusInfo       string `json:"busInfo"`
	GlobalShutter bool   `json:"globalShutter"`
	External      bool   `json:"external"`
	MaxFPS        int    `json:"maxFps"`
	SupportedFPS  []int  `json:"supportedFps"`
}

func DiscoverV4L2Devices() []V4L2DeviceInfo {
	return nil
}

func HasLocalV4L2Camera() bool {
	return false
}

func HasPreferredAutoUSBCamera() bool {
	return false
}

type V4L2CameraProvider struct{}

func NewV4L2CameraProvider(_ CameraConfig, _ bool) *V4L2CameraProvider {
	return &V4L2CameraProvider{}
}

func (p *V4L2CameraProvider) Close()                      {}
func (p *V4L2CameraProvider) SetStreaming(_ bool)         {}
func (p *V4L2CameraProvider) CurrentSensorClockNs() int64 { return 0 }
func (p *V4L2CameraProvider) Status() CameraStatus {
	return CameraStatus{
		Active:     false,
		SourceMode: "usb",
		LastError:  "direct USB camera capture is not enabled on this build target",
	}
}
func (p *V4L2CameraProvider) Configure(_ CameraConfig) (CameraStatus, error) {
	return p.Status(), errors.New("direct USB camera capture is not enabled on this build target")
}
func (p *V4L2CameraProvider) TriggerFocusLock(_, _ float64) error { return nil }
func (p *V4L2CameraProvider) LatestPreviewJPEG() ([]byte, int64, error) {
	return nil, 0, errors.New("direct USB camera capture is not enabled on this build target")
}
func (p *V4L2CameraProvider) ExtractAndAnalyzeBurst(_ LookbackRequest) ([]FrameObservation, error) {
	return nil, errors.New("direct USB camera capture is not enabled on this build target")
}
