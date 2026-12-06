//go:build android

#include "jni_bridge.h"
#include <stdlib.h>
#include <string.h>

static JavaVM *g_jvm = NULL;
static jclass g_usb_shim_cls = NULL;

static jmethodID g_mid_list_ports = NULL;
static jmethodID g_mid_open_port = NULL;
static jmethodID g_mid_last_open_err = NULL;
static jmethodID g_mid_read_port = NULL;
static jmethodID g_mid_write_port = NULL;
static jmethodID g_mid_set_dtr_rts = NULL;
static jmethodID g_mid_close_port = NULL;

// Optional app.slaprf.SlapRFBleShim (Bluetooth Hub link). When missing, BLE ports are simply absent.
static jclass g_ble_shim_cls = NULL;
static jmethodID g_ble_mid_list_ports = NULL;
static jmethodID g_ble_mid_open_port = NULL;
static jmethodID g_ble_mid_last_open_err = NULL;
static jmethodID g_ble_mid_read_port = NULL;
static jmethodID g_ble_mid_write_port = NULL;
static jmethodID g_ble_mid_close_port = NULL;

// Optional app.slaprf.gatecam.GateCamShim (Camera2 + OpenCV optical verification).
static jclass g_gc_shim_cls = NULL;
static jmethodID g_gc_mid_clock_ns = NULL;
static jmethodID g_gc_mid_status = NULL;
static jmethodID g_gc_mid_configure = NULL;
static jmethodID g_gc_mid_focus = NULL;
static jmethodID g_gc_mid_preview_jpg = NULL;
static jmethodID g_gc_mid_analyze = NULL;
static jmethodID g_gc_mid_burst_jpg = NULL;
static jmethodID g_gc_mid_release_burst = NULL;
static jclass g_host_cls = NULL;
static jmethodID g_host_mid_gc_enabled = NULL;

static JNIEnv* get_env(void) {
    if (g_jvm == NULL) {
        return NULL;
    }
    JNIEnv *env = NULL;
    jint rc = (*g_jvm)->GetEnv(g_jvm, (void**)&env, JNI_VERSION_1_6);
    if (rc == JNI_OK) {
        return env;
    }
    if (rc == JNI_EDETACHED) {
        if ((*g_jvm)->AttachCurrentThreadAsDaemon(g_jvm, &env, NULL) == JNI_OK) {
            return env;
        }
    }
    return NULL;
}

static int clear_exception_if_any(JNIEnv *env) {
    if ((*env)->ExceptionCheck(env)) {
        (*env)->ExceptionClear(env);
        return 1;
    }
    return 0;
}

static char* jstring_to_cstr(JNIEnv *env, jstring jstr) {
    if (jstr == NULL) {
        return NULL;
    }
    const char *utf = (*env)->GetStringUTFChars(env, jstr, NULL);
    if (utf == NULL) {
        clear_exception_if_any(env);
        return NULL;
    }
    char *copy = strdup(utf);
    (*env)->ReleaseStringUTFChars(env, jstr, utf);
    return copy;
}

static void init_ble_shim(JNIEnv *env) {
    jclass local_cls = (*env)->FindClass(env, "app/slaprf/SlapRFBleShim");
    if (local_cls == NULL || clear_exception_if_any(env)) {
        return;
    }
    jclass cls = (jclass)(*env)->NewGlobalRef(env, local_cls);
    (*env)->DeleteLocalRef(env, local_cls);
    if (cls == NULL) {
        return;
    }
    g_ble_mid_list_ports    = (*env)->GetStaticMethodID(env, cls, "listPortsJson", "()Ljava/lang/String;");
    g_ble_mid_open_port     = (*env)->GetStaticMethodID(env, cls, "openPort", "(Ljava/lang/String;I)I");
    g_ble_mid_last_open_err = (*env)->GetStaticMethodID(env, cls, "getLastOpenError", "()Ljava/lang/String;");
    g_ble_mid_read_port     = (*env)->GetStaticMethodID(env, cls, "readPort", "(I[BII)I");
    g_ble_mid_write_port    = (*env)->GetStaticMethodID(env, cls, "writePort", "(I[BI)I");
    g_ble_mid_close_port    = (*env)->GetStaticMethodID(env, cls, "closePort", "(I)V");
    if (clear_exception_if_any(env) ||
        !g_ble_mid_list_ports || !g_ble_mid_open_port || !g_ble_mid_last_open_err ||
        !g_ble_mid_read_port || !g_ble_mid_write_port || !g_ble_mid_close_port) {
        (*env)->DeleteGlobalRef(env, cls);
        g_ble_mid_list_ports = g_ble_mid_open_port = g_ble_mid_last_open_err = NULL;
        g_ble_mid_read_port = g_ble_mid_write_port = g_ble_mid_close_port = NULL;
        return;
    }
    g_ble_shim_cls = cls;
}

JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM *vm, void *reserved) {
    (void)reserved;
    g_jvm = vm;
    JNIEnv *env = NULL;
    if ((*vm)->GetEnv(vm, (void**)&env, JNI_VERSION_1_6) != JNI_OK || env == NULL) {
        return JNI_ERR;
    }

    jclass local_cls = (*env)->FindClass(env, "app/slaprf/SlapRFUsbShim");
    if (local_cls == NULL || clear_exception_if_any(env)) {
        return JNI_ERR;
    }
    g_usb_shim_cls = (jclass)(*env)->NewGlobalRef(env, local_cls);
    (*env)->DeleteLocalRef(env, local_cls);
    if (g_usb_shim_cls == NULL) {
        return JNI_ERR;
    }

    g_mid_list_ports    = (*env)->GetStaticMethodID(env, g_usb_shim_cls, "listPortsJson", "()Ljava/lang/String;");
    g_mid_open_port     = (*env)->GetStaticMethodID(env, g_usb_shim_cls, "openPort", "(Ljava/lang/String;I)I");
    g_mid_last_open_err = (*env)->GetStaticMethodID(env, g_usb_shim_cls, "getLastOpenError", "()Ljava/lang/String;");
    g_mid_read_port     = (*env)->GetStaticMethodID(env, g_usb_shim_cls, "readPort", "(I[BII)I");
    g_mid_write_port    = (*env)->GetStaticMethodID(env, g_usb_shim_cls, "writePort", "(I[BI)I");
    g_mid_set_dtr_rts   = (*env)->GetStaticMethodID(env, g_usb_shim_cls, "setDtrRts", "(IZZ)I");
    g_mid_close_port    = (*env)->GetStaticMethodID(env, g_usb_shim_cls, "closePort", "(I)V");

    if (clear_exception_if_any(env) ||
        !g_mid_list_ports || !g_mid_open_port || !g_mid_last_open_err ||
        !g_mid_read_port || !g_mid_write_port || !g_mid_set_dtr_rts || !g_mid_close_port) {
        return JNI_ERR;
    }

    init_ble_shim(env);

    {
        jclass local_gc = (*env)->FindClass(env, "app/slaprf/gatecam/GateCamShim");
        if (local_gc != NULL && !clear_exception_if_any(env)) {
            jclass gc_cls = (jclass)(*env)->NewGlobalRef(env, local_gc);
            (*env)->DeleteLocalRef(env, local_gc);
            if (gc_cls != NULL) {
                g_gc_mid_clock_ns      = (*env)->GetStaticMethodID(env, gc_cls, "currentSensorClockNs", "()J");
                g_gc_mid_status        = (*env)->GetStaticMethodID(env, gc_cls, "statusJson", "()Ljava/lang/String;");
                g_gc_mid_configure     = (*env)->GetStaticMethodID(env, gc_cls, "configureJson", "(Ljava/lang/String;)Ljava/lang/String;");
                g_gc_mid_focus         = (*env)->GetStaticMethodID(env, gc_cls, "triggerFocusLock", "(DD)Ljava/lang/String;");
                g_gc_mid_preview_jpg   = (*env)->GetStaticMethodID(env, gc_cls, "latestPreviewJpeg", "()[B");
                g_gc_mid_analyze       = (*env)->GetStaticMethodID(env, gc_cls, "extractAndAnalyzeJson", "(Ljava/lang/String;)Ljava/lang/String;");
                g_gc_mid_burst_jpg     = (*env)->GetStaticMethodID(env, gc_cls, "getBurstFrameJpeg", "(IIZ)[B");
                g_gc_mid_release_burst = (*env)->GetStaticMethodID(env, gc_cls, "releaseBurst", "(I)V");
                if (!clear_exception_if_any(env) &&
                    g_gc_mid_clock_ns && g_gc_mid_status && g_gc_mid_configure &&
                    g_gc_mid_focus && g_gc_mid_preview_jpg && g_gc_mid_analyze &&
                    g_gc_mid_burst_jpg && g_gc_mid_release_burst) {
                    g_gc_shim_cls = gc_cls;
                } else {
                    (*env)->DeleteGlobalRef(env, gc_cls);
                }
            }
        }
        jclass local_host = (*env)->FindClass(env, "app/slaprf/SlapRFHost");
        if (local_host != NULL && !clear_exception_if_any(env)) {
            jclass host_cls = (jclass)(*env)->NewGlobalRef(env, local_host);
            (*env)->DeleteLocalRef(env, local_host);
            if (host_cls != NULL) {
                g_host_mid_gc_enabled = (*env)->GetStaticMethodID(env, host_cls, "onNativeGateCamEnabledChanged", "(Z)V");
                if (!clear_exception_if_any(env) && g_host_mid_gc_enabled) {
                    g_host_cls = host_cls;
                } else {
                    (*env)->DeleteGlobalRef(env, host_cls);
                }
            }
        }
    }

    return JNI_VERSION_1_6;
}

uintptr_t slaprf_jni_alloc_buf(int size) {
    JNIEnv *env = get_env();
    if (!env || size <= 0) {
        return 0;
    }
    jbyteArray local_arr = (*env)->NewByteArray(env, (jsize)size);
    if (local_arr == NULL || clear_exception_if_any(env)) {
        return 0;
    }
    jobject global_ref = (*env)->NewGlobalRef(env, local_arr);
    (*env)->DeleteLocalRef(env, local_arr);
    return (uintptr_t)global_ref;
}

void slaprf_jni_free_buf(uintptr_t global_ref) {
    if (global_ref == 0) {
        return;
    }
    JNIEnv *env = get_env();
    if (!env) {
        return;
    }
    (*env)->DeleteGlobalRef(env, (jobject)global_ref);
}

char* slaprf_usb_list_ports_json(void) {
    JNIEnv *env = get_env();
    if (!env || !g_usb_shim_cls || !g_mid_list_ports) {
        return strdup("[]");
    }
    jstring jres = (jstring)(*env)->CallStaticObjectMethod(env, g_usb_shim_cls, g_mid_list_ports);
    if (clear_exception_if_any(env) || jres == NULL) {
        return strdup("[]");
    }
    char *out = jstring_to_cstr(env, jres);
    (*env)->DeleteLocalRef(env, jres);
    return out ? out : strdup("[]");
}

int slaprf_usb_open_port(const char *port_name, int baud_rate, char **err_out) {
    if (err_out) {
        *err_out = NULL;
    }
    JNIEnv *env = get_env();
    if (!env || !g_usb_shim_cls || !g_mid_open_port) {
        if (err_out) *err_out = strdup("Android USB JNI bridge not initialized");
        return -1;
    }
    jstring jname = (*env)->NewStringUTF(env, port_name ? port_name : "");
    if (jname == NULL || clear_exception_if_any(env)) {
        if (err_out) *err_out = strdup("failed to allocate JNI port name");
        return -1;
    }
    jint handle = (*env)->CallStaticIntMethod(env, g_usb_shim_cls, g_mid_open_port, jname, (jint)baud_rate);
    (*env)->DeleteLocalRef(env, jname);
    if (clear_exception_if_any(env)) {
        if (err_out) *err_out = strdup("exception in SlapRFUsbShim.openPort");
        return -1;
    }
    if (handle <= 0 && err_out && g_mid_last_open_err) {
        jstring jerr = (jstring)(*env)->CallStaticObjectMethod(env, g_usb_shim_cls, g_mid_last_open_err);
        if (!clear_exception_if_any(env) && jerr != NULL) {
            *err_out = jstring_to_cstr(env, jerr);
            (*env)->DeleteLocalRef(env, jerr);
        }
    }
    return (int)handle;
}

int slaprf_usb_read_port(int handle, uintptr_t rx_buf_ref, void *out_ptr, int max_len, int timeout_ms) {
    if (handle <= 0 || rx_buf_ref == 0 || out_ptr == NULL || max_len <= 0) {
        return -1;
    }
    JNIEnv *env = get_env();
    if (!env || !g_usb_shim_cls || !g_mid_read_port) {
        return -1;
    }
    jbyteArray jbuf = (jbyteArray)rx_buf_ref;
    jint n = (*env)->CallStaticIntMethod(env, g_usb_shim_cls, g_mid_read_port, (jint)handle, jbuf, (jint)max_len, (jint)timeout_ms);
    if (clear_exception_if_any(env)) {
        return -1;
    }
    if (n > 0) {
        if (n > max_len) {
            n = max_len;
        }
        (*env)->GetByteArrayRegion(env, jbuf, 0, n, (jbyte*)out_ptr);
        if (clear_exception_if_any(env)) {
            return -1;
        }
    }
    return (int)n;
}

int slaprf_usb_write_port(int handle, uintptr_t tx_buf_ref, const void *data_ptr, int len) {
    if (handle <= 0 || tx_buf_ref == 0 || data_ptr == NULL || len <= 0) {
        return -1;
    }
    JNIEnv *env = get_env();
    if (!env || !g_usb_shim_cls || !g_mid_write_port) {
        return -1;
    }
    jbyteArray jbuf = (jbyteArray)tx_buf_ref;
    (*env)->SetByteArrayRegion(env, jbuf, 0, (jsize)len, (const jbyte*)data_ptr);
    if (clear_exception_if_any(env)) {
        return -1;
    }
    jint written = (*env)->CallStaticIntMethod(env, g_usb_shim_cls, g_mid_write_port, (jint)handle, jbuf, (jint)len);
    if (clear_exception_if_any(env)) {
        return -1;
    }
    return (int)written;
}

int slaprf_usb_set_dtr_rts(int handle, int dtr, int rts) {
    if (handle <= 0) {
        return -1;
    }
    JNIEnv *env = get_env();
    if (!env || !g_usb_shim_cls || !g_mid_set_dtr_rts) {
        return -1;
    }
    jint rc = (*env)->CallStaticIntMethod(
        env,
        g_usb_shim_cls,
        g_mid_set_dtr_rts,
        (jint)handle,
        dtr ? JNI_TRUE : JNI_FALSE,
        rts ? JNI_TRUE : JNI_FALSE
    );
    if (clear_exception_if_any(env)) {
        return -1;
    }
    return (int)rc;
}

void slaprf_usb_close_port(int handle) {
    if (handle <= 0) {
        return;
    }
    JNIEnv *env = get_env();
    if (!env || !g_usb_shim_cls || !g_mid_close_port) {
        return;
    }
    (*env)->CallStaticVoidMethod(env, g_usb_shim_cls, g_mid_close_port, (jint)handle);
    clear_exception_if_any(env);
}

// ---------------------------------------------------------------------------
// app.slaprf.SlapRFBleShim (Bluetooth Hub link). Same byte-stream contract as the USB shim.
// ---------------------------------------------------------------------------

int slaprf_ble_available(void) {
    return g_ble_shim_cls != NULL ? 1 : 0;
}

char* slaprf_ble_list_ports_json(void) {
    JNIEnv *env = get_env();
    if (!env || !g_ble_shim_cls || !g_ble_mid_list_ports) {
        return strdup("[]");
    }
    jstring jres = (jstring)(*env)->CallStaticObjectMethod(env, g_ble_shim_cls, g_ble_mid_list_ports);
    if (clear_exception_if_any(env) || jres == NULL) {
        return strdup("[]");
    }
    char *out = jstring_to_cstr(env, jres);
    (*env)->DeleteLocalRef(env, jres);
    return out ? out : strdup("[]");
}

int slaprf_ble_open_port(const char *port_name, int baud_rate, char **err_out) {
    if (err_out) {
        *err_out = NULL;
    }
    JNIEnv *env = get_env();
    if (!env || !g_ble_shim_cls || !g_ble_mid_open_port) {
        if (err_out) *err_out = strdup("Android Bluetooth JNI bridge not initialized");
        return -1;
    }
    jstring jname = (*env)->NewStringUTF(env, port_name ? port_name : "");
    if (jname == NULL || clear_exception_if_any(env)) {
        if (err_out) *err_out = strdup("failed to allocate JNI port name");
        return -1;
    }
    jint handle = (*env)->CallStaticIntMethod(env, g_ble_shim_cls, g_ble_mid_open_port, jname, (jint)baud_rate);
    (*env)->DeleteLocalRef(env, jname);
    if (clear_exception_if_any(env)) {
        if (err_out) *err_out = strdup("exception in SlapRFBleShim.openPort");
        return -1;
    }
    if (handle <= 0 && err_out && g_ble_mid_last_open_err) {
        jstring jerr = (jstring)(*env)->CallStaticObjectMethod(env, g_ble_shim_cls, g_ble_mid_last_open_err);
        if (!clear_exception_if_any(env) && jerr != NULL) {
            *err_out = jstring_to_cstr(env, jerr);
            (*env)->DeleteLocalRef(env, jerr);
        }
    }
    return (int)handle;
}

int slaprf_ble_read_port(int handle, uintptr_t rx_buf_ref, void *out_ptr, int max_len, int timeout_ms) {
    if (handle <= 0 || rx_buf_ref == 0 || out_ptr == NULL || max_len <= 0) {
        return -1;
    }
    JNIEnv *env = get_env();
    if (!env || !g_ble_shim_cls || !g_ble_mid_read_port) {
        return -1;
    }
    jbyteArray jbuf = (jbyteArray)rx_buf_ref;
    jint n = (*env)->CallStaticIntMethod(env, g_ble_shim_cls, g_ble_mid_read_port, (jint)handle, jbuf, (jint)max_len, (jint)timeout_ms);
    if (clear_exception_if_any(env)) {
        return -1;
    }
    if (n > 0) {
        if (n > max_len) {
            n = max_len;
        }
        (*env)->GetByteArrayRegion(env, jbuf, 0, n, (jbyte*)out_ptr);
        if (clear_exception_if_any(env)) {
            return -1;
        }
    }
    return (int)n;
}

int slaprf_ble_write_port(int handle, uintptr_t tx_buf_ref, const void *data_ptr, int len) {
    if (handle <= 0 || tx_buf_ref == 0 || data_ptr == NULL || len <= 0) {
        return -1;
    }
    JNIEnv *env = get_env();
    if (!env || !g_ble_shim_cls || !g_ble_mid_write_port) {
        return -1;
    }
    jbyteArray jbuf = (jbyteArray)tx_buf_ref;
    (*env)->SetByteArrayRegion(env, jbuf, 0, (jsize)len, (const jbyte*)data_ptr);
    if (clear_exception_if_any(env)) {
        return -1;
    }
    jint written = (*env)->CallStaticIntMethod(env, g_ble_shim_cls, g_ble_mid_write_port, (jint)handle, jbuf, (jint)len);
    if (clear_exception_if_any(env)) {
        return -1;
    }
    return (int)written;
}

void slaprf_ble_close_port(int handle) {
    if (handle <= 0) {
        return;
    }
    JNIEnv *env = get_env();
    if (!env || !g_ble_shim_cls || !g_ble_mid_close_port) {
        return;
    }
    (*env)->CallStaticVoidMethod(env, g_ble_shim_cls, g_ble_mid_close_port, (jint)handle);
    clear_exception_if_any(env);
}

static uint8_t* gc_jbytes_dup(JNIEnv *env, jbyteArray arr, int *out_len) {
    if (out_len) *out_len = 0;
    if (!arr) return NULL;
    jsize n = (*env)->GetArrayLength(env, arr);
    if (n <= 0) {
        (*env)->DeleteLocalRef(env, arr);
        return NULL;
    }
    uint8_t *buf = (uint8_t*)malloc((size_t)n);
    if (!buf) {
        (*env)->DeleteLocalRef(env, arr);
        return NULL;
    }
    (*env)->GetByteArrayRegion(env, arr, 0, n, (jbyte*)buf);
    clear_exception_if_any(env);
    (*env)->DeleteLocalRef(env, arr);
    if (out_len) *out_len = (int)n;
    return buf;
}

int slaprf_gatecam_available(void) {
    return g_gc_shim_cls != NULL ? 1 : 0;
}

int64_t slaprf_gatecam_current_sensor_clock_ns(void) {
    JNIEnv *env = get_env();
    if (!env || !g_gc_shim_cls) return 0;
    jlong v = (*env)->CallStaticLongMethod(env, g_gc_shim_cls, g_gc_mid_clock_ns);
    clear_exception_if_any(env);
    return (int64_t)v;
}

char* slaprf_gatecam_status_json(void) {
    JNIEnv *env = get_env();
    if (!env || !g_gc_shim_cls) return NULL;
    jstring s = (jstring)(*env)->CallStaticObjectMethod(env, g_gc_shim_cls, g_gc_mid_status);
    if (clear_exception_if_any(env)) return NULL;
    char *cp = jstring_to_cstr(env, s);
    if (s) (*env)->DeleteLocalRef(env, s);
    return cp;
}

char* slaprf_gatecam_configure_json(const char *cfg_json) {
    JNIEnv *env = get_env();
    if (!env || !g_gc_shim_cls) return NULL;
    jstring arg = (*env)->NewStringUTF(env, cfg_json ? cfg_json : "{}");
    jstring s = (jstring)(*env)->CallStaticObjectMethod(env, g_gc_shim_cls, g_gc_mid_configure, arg);
    if (arg) (*env)->DeleteLocalRef(env, arg);
    if (clear_exception_if_any(env)) return NULL;
    char *cp = jstring_to_cstr(env, s);
    if (s) (*env)->DeleteLocalRef(env, s);
    return cp;
}

char* slaprf_gatecam_trigger_focus_lock(double norm_x, double norm_y) {
    JNIEnv *env = get_env();
    if (!env || !g_gc_shim_cls) return NULL;
    jstring s = (jstring)(*env)->CallStaticObjectMethod(env, g_gc_shim_cls, g_gc_mid_focus, (jdouble)norm_x, (jdouble)norm_y);
    if (clear_exception_if_any(env)) return NULL;
    char *cp = jstring_to_cstr(env, s);
    if (s) (*env)->DeleteLocalRef(env, s);
    return cp;
}

uint8_t* slaprf_gatecam_latest_preview_jpeg(int *out_len) {
    JNIEnv *env = get_env();
    if (!env || !g_gc_shim_cls) return NULL;
    jbyteArray arr = (jbyteArray)(*env)->CallStaticObjectMethod(env, g_gc_shim_cls, g_gc_mid_preview_jpg);
    if (clear_exception_if_any(env)) return NULL;
    return gc_jbytes_dup(env, arr, out_len);
}

char* slaprf_gatecam_extract_and_analyze_json(const char *req_json) {
    JNIEnv *env = get_env();
    if (!env || !g_gc_shim_cls) return NULL;
    jstring arg = (*env)->NewStringUTF(env, req_json ? req_json : "{}");
    jstring s = (jstring)(*env)->CallStaticObjectMethod(env, g_gc_shim_cls, g_gc_mid_analyze, arg);
    if (arg) (*env)->DeleteLocalRef(env, arg);
    if (clear_exception_if_any(env)) return NULL;
    char *cp = jstring_to_cstr(env, s);
    if (s) (*env)->DeleteLocalRef(env, s);
    return cp;
}

uint8_t* slaprf_gatecam_get_burst_jpeg(int burst_id, int frame_idx, int is_mask, int *out_len) {
    JNIEnv *env = get_env();
    if (!env || !g_gc_shim_cls) return NULL;
    jbyteArray arr = (jbyteArray)(*env)->CallStaticObjectMethod(env, g_gc_shim_cls, g_gc_mid_burst_jpg,
        (jint)burst_id, (jint)frame_idx, is_mask ? JNI_TRUE : JNI_FALSE);
    if (clear_exception_if_any(env)) return NULL;
    return gc_jbytes_dup(env, arr, out_len);
}

void slaprf_gatecam_release_burst(int burst_id) {
    JNIEnv *env = get_env();
    if (!env || !g_gc_shim_cls) return;
    (*env)->CallStaticVoidMethod(env, g_gc_shim_cls, g_gc_mid_release_burst, (jint)burst_id);
    clear_exception_if_any(env);
}

void slaprf_gatecam_set_enabled(int enabled) {
    JNIEnv *env = get_env();
    if (!env || !g_host_cls || !g_host_mid_gc_enabled) return;
    (*env)->CallStaticVoidMethod(env, g_host_cls, g_host_mid_gc_enabled, enabled ? JNI_TRUE : JNI_FALSE);
    clear_exception_if_any(env);
}
