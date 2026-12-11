#ifndef SLAPRF_GATECAM_AVF_DARWIN_H
#define SLAPRF_GATECAM_AVF_DARWIN_H

#include <stdint.h>
#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

// Returns current macOS CoreMedia HostTimeClock in nanoseconds (same clock domain as CMSampleBuffer PTS).
int64_t slaprf_avf_host_clock_ns(void);

// Returns a malloc'd UTF-8 JSON array describing connected macOS video capture devices. Caller must free().
char* slaprf_avf_discover_json(void);

// Starts an AVCaptureSession for `unique_id` (or best camera if empty) at `(width, height, fps, shutter_us)`
// pushing frames to `slaprfAVFOnFrame(cb_id, ...)`. Returns opaque session pointer, or NULL with `*out_err` malloc'd.
void* slaprf_avf_start_session(
    int cb_id,
    const char* unique_id,
    int width,
    int height,
    int fps,
    int shutter_us,
    int* out_actual_w,
    int* out_actual_h,
    int* out_exposure_us,
    char** out_err
);

// Updates manual/auto shutter exposure live on a running session; returns applied exposure_us.
int slaprf_avf_update_shutter(void* session_ptr, int shutter_us, int mean_luma_hint);

// Stops and releases an AVCaptureSession created by `slaprf_avf_start_session`.
void slaprf_avf_stop_session(void* session_ptr);

#ifdef __cplusplus
}
#endif

#endif // SLAPRF_GATECAM_AVF_DARWIN_H
