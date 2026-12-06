//go:build android

package main

/*
#include "jni_bridge.h"
#include <stdlib.h>
*/
import "C"

import (
	"encoding/json"
	"errors"
	"strings"
	"time"
	"unsafe"

	"slaprf/internal/gatecam"
)

type jniGateCamProvider struct{}

func resolveAndroidGateCamProvider() gatecam.CameraProvider {
	if C.slaprf_gatecam_available() == 0 {
		return nil
	}
	return jniGateCamProvider{}
}

func notifyAndroidGateCamEnabled(enabled bool) {
	if enabled {
		C.slaprf_gatecam_set_enabled(1)
	} else {
		C.slaprf_gatecam_set_enabled(0)
	}
}

func (jniGateCamProvider) CurrentSensorClockNs() int64 {
	v := int64(C.slaprf_gatecam_current_sensor_clock_ns())
	if v > 0 {
		return v
	}
	return time.Now().UnixNano()
}

func (jniGateCamProvider) Status() gatecam.CameraStatus {
	cs := C.slaprf_gatecam_status_json()
	if cs == nil {
		return gatecam.CameraStatus{LastError: "JNI camera shim unavailable"}
	}
	defer C.free(unsafe.Pointer(cs))
	var st gatecam.CameraStatus
	_ = json.Unmarshal([]byte(C.GoString(cs)), &st)
	return st
}

func (jniGateCamProvider) Configure(cfg gatecam.CameraConfig) (gatecam.CameraStatus, error) {
	b, _ := json.Marshal(cfg)
	cArg := C.CString(string(b))
	defer C.free(unsafe.Pointer(cArg))
	cs := C.slaprf_gatecam_configure_json(cArg)
	if cs == nil {
		return gatecam.CameraStatus{}, errors.New("JNI configureJson returned null")
	}
	defer C.free(unsafe.Pointer(cs))
	var st gatecam.CameraStatus
	if err := json.Unmarshal([]byte(C.GoString(cs)), &st); err != nil {
		return gatecam.CameraStatus{}, err
	}
	return st, nil
}

func (jniGateCamProvider) TriggerFocusLock(normX, normY float64) error {
	cs := C.slaprf_gatecam_trigger_focus_lock(C.double(normX), C.double(normY))
	if cs == nil {
		return nil
	}
	defer C.free(unsafe.Pointer(cs))
	errTxt := strings.TrimSpace(C.GoString(cs))
	if errTxt != "" {
		return errors.New(errTxt)
	}
	return nil
}

func (jniGateCamProvider) LatestPreviewJPEG() ([]byte, int64, error) {
	var n C.int
	ptr := C.slaprf_gatecam_latest_preview_jpeg(&n)
	if ptr == nil || n <= 0 {
		return nil, 0, errors.New("no preview frame buffered yet")
	}
	defer C.free(unsafe.Pointer(ptr))
	out := C.GoBytes(unsafe.Pointer(ptr), n)
	return out, int64(C.slaprf_gatecam_current_sensor_clock_ns()), nil
}

func (jniGateCamProvider) ExtractAndAnalyzeBurst(req gatecam.LookbackRequest) ([]gatecam.FrameObservation, error) {
	b, _ := json.Marshal(req)
	cArg := C.CString(string(b))
	defer C.free(unsafe.Pointer(cArg))

	cs := C.slaprf_gatecam_extract_and_analyze_json(cArg)
	if cs == nil {
		return nil, errors.New("JNI extractAndAnalyzeJson returned null")
	}
	defer C.free(unsafe.Pointer(cs))

	var resp struct {
		BurstID int                        `json:"burstId"`
		Error   string                     `json:"error,omitempty"`
		Frames  []gatecam.FrameObservation `json:"frames"`
	}
	if err := json.Unmarshal([]byte(C.GoString(cs)), &resp); err != nil {
		return nil, err
	}
	if resp.BurstID > 0 {
		defer C.slaprf_gatecam_release_burst(C.int(resp.BurstID))
	}
	if resp.Error != "" && len(resp.Frames) == 0 {
		return nil, errors.New(resp.Error)
	}

	for i := range resp.Frames {
		var jpgLen C.int
		if jpgPtr := C.slaprf_gatecam_get_burst_jpeg(C.int(resp.BurstID), C.int(i), 0, &jpgLen); jpgPtr != nil && jpgLen > 0 {
			resp.Frames[i].JPEG = C.GoBytes(unsafe.Pointer(jpgPtr), jpgLen)
			C.free(unsafe.Pointer(jpgPtr))
		}
		var maskLen C.int
		if maskPtr := C.slaprf_gatecam_get_burst_jpeg(C.int(resp.BurstID), C.int(i), 1, &maskLen); maskPtr != nil && maskLen > 0 {
			resp.Frames[i].MaskJPEG = C.GoBytes(unsafe.Pointer(maskPtr), maskLen)
			C.free(unsafe.Pointer(maskPtr))
		}
	}
	return resp.Frames, nil
}
