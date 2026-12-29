//go:build android

package main

/*
#include "jni_bridge.h"
#include <stdlib.h>
*/
import "C"

import (
	"context"
	"embed"
	"encoding/json"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unsafe"

	"slaprf/internal/applog"
	"slaprf/internal/portable"
)

//go:embed all:site
var embeddedSite embed.FS

type lanStatusPayload struct {
	Enabled bool     `json:"enabled"`
	Port    int      `json:"port"`
	URLs    []string `json:"urls"`
	Error   string   `json:"error,omitempty"`
}

var (
	srvMu       sync.Mutex
	activeSrv   *portable.Server
	loopbackLn  net.Listener
	loopbackSrv *http.Server
	loopbackURL string

	lanLn         net.Listener
	lanHttpSrv    *http.Server
	lanPort       int
	lanErrMsg     string
	stopLanBeacon func()
	allowFullLan  atomic.Bool
)

func goStringFromJString(env *C.JNIEnv, js C.jstring) string {
	cstr := C.slaprf_jstr_get(env, js)
	if cstr == nil {
		return ""
	}
	defer C.slaprf_jstr_rel(env, js, cstr)
	return C.GoString(cstr)
}

func jstringFromGoString(env *C.JNIEnv, s string) C.jstring {
	cs := C.CString(s)
	defer C.free(unsafe.Pointer(cs))
	return C.slaprf_jstr_new(env, cs)
}

func startLanLocked(handler http.Handler) {
	if lanLn != nil || handler == nil {
		return
	}
	lanErrMsg = ""
	var ln net.Listener
	var err error
	for _, candidate := range []string{"0.0.0.0:8090", "0.0.0.0:8091", "0.0.0.0:0"} {
		ln, err = net.Listen("tcp4", candidate)
		if err == nil {
			break
		}
	}
	if err != nil {
		lanErrMsg = err.Error()
		return
	}
	_, portStr, _ := net.SplitHostPort(ln.Addr().String())
	p, _ := strconv.Atoi(portStr)
	lanLn = ln
	lanPort = p
	if activeSrv != nil {
		activeSrv.SetLANPort(p)
	}
	srv := &http.Server{
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
	}
	lanHttpSrv = srv
	stopLanBeacon = portable.StartLANDiscoveryBeacon(context.Background(), "0.0.0.0:"+portStr, log.Default())
	go func() {
		_ = srv.Serve(ln)
	}()
}

func stopLanLocked() {
	if stopLanBeacon != nil {
		stopLanBeacon()
		stopLanBeacon = nil
	}
	if lanHttpSrv != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 1500*time.Millisecond)
		_ = lanHttpSrv.Shutdown(ctx)
		cancel()
		lanHttpSrv = nil
	}
	if lanLn != nil {
		_ = lanLn.Close()
		lanLn = nil
	}
	lanPort = 0
	lanErrMsg = ""
	if activeSrv != nil {
		activeSrv.SetLANPort(0)
	}
}

func dynamicMobileLanHandler(srv *portable.Server) http.Handler {
	full := srv.Handler()
	sandboxed := srv.RadioLinkLANHandler()
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if allowFullLan.Load() {
			full.ServeHTTP(w, r)
			return
		}
		sandboxed.ServeHTTP(w, r)
	})
}

func reconcileMobileLanLocked() {
	if activeSrv == nil {
		stopLanLocked()
		return
	}
	need := allowFullLan.Load() || activeSrv.IsRadioLinkEnabled()
	if need && lanLn == nil {
		startLanLocked(dynamicMobileLanHandler(activeSrv))
	} else if !need && lanLn != nil {
		stopLanLocked()
	}
}

func buildLanStatusLocked() string {
	st := lanStatusPayload{
		Enabled: lanLn != nil,
		Port:    lanPort,
		URLs:    []string{},
		Error:   lanErrMsg,
	}
	if st.Enabled && st.Port > 0 {
		pStr := strconv.Itoa(st.Port)
		for _, ip := range portable.LanIPs() {
			st.URLs = append(st.URLs, "http://"+net.JoinHostPort(ip, pStr))
		}
	}
	b, _ := json.Marshal(st)
	return string(b)
}

//export Java_app_slaprf_SlapRFHost_nativeStartServer
func Java_app_slaprf_SlapRFHost_nativeStartServer(env *C.JNIEnv, clazz C.jclass, jFilesDir C.jstring, jVersion C.jstring, jLanEnabled C.jboolean) C.jstring {
	_ = clazz
	filesDir := strings.TrimSpace(goStringFromJString(env, jFilesDir))
	ver := strings.TrimSpace(goStringFromJString(env, jVersion))
	if ver == "" {
		ver = "android"
	}
	wantLan := jLanEnabled != C.JNI_FALSE

	srvMu.Lock()
	defer srvMu.Unlock()
	allowFullLan.Store(wantLan)

	if activeSrv != nil && loopbackURL != "" {
		reconcileMobileLanLocked()
		return jstringFromGoString(env, loopbackURL)
	}

	siteFS, err := fs.Sub(embeddedSite, "site")
	if err != nil {
		return jstringFromGoString(env, "")
	}

	if filesDir != "" {
		_ = os.MkdirAll(filesDir, 0o755)
	}
	dbPath := ""
	logPath := ""
	if filesDir != "" {
		dbPath = filepath.Join(filesDir, "slaprf.db")
		logPath = filepath.Join(filesDir, applog.DefaultLogFileName)
	}

	var ln net.Listener
	for _, candidate := range []string{"127.0.0.1:18090", "127.0.0.1:18091", "127.0.0.1:0"} {
		ln, err = net.Listen("tcp4", candidate)
		if err == nil {
			break
		}
	}
	if err != nil {
		return jstringFromGoString(env, "")
	}

	pSrv := portable.NewServer(portable.Config{
		Version:          ver,
		StaticFS:         siteFS,
		DBPath:           dbPath,
		DisableTeacher:   true,
		LogPath:          logPath,
		AllowLANOrigins:  true,
		USBListPorts:     jniListUSBPorts,
		USBOpenPort:      jniOpenUSBPort,
		BLEListPorts:     jniListBLEPorts,
		BLEOpenPort:      jniOpenBLEPort,
		GateCamCamera:    resolveAndroidGateCamProvider(),
		OnGateCamEnabled: notifyAndroidGateCamEnabled,
		OnRadioLinkEnabled: func(_ bool) {
			srvMu.Lock()
			defer srvMu.Unlock()
			reconcileMobileLanLocked()
		},
	})
	log.SetFlags(0)
	log.SetOutput(pSrv.AppLog().StdLogger().Writer())
	handler := pSrv.Handler()

	hSrv := &http.Server{
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		ErrorLog:          pSrv.AppLog().StdLogger(),
	}
	go func() {
		_ = hSrv.Serve(ln)
	}()

	activeSrv = pSrv
	loopbackLn = ln
	loopbackSrv = hSrv
	loopbackURL = "http://" + ln.Addr().String()

	reconcileMobileLanLocked()
	pSrv.AppLog().Infof("[Android] Bound loopback server %s (lan=%v lanPort=%d)", loopbackURL, lanLn != nil, lanPort)

	return jstringFromGoString(env, loopbackURL)
}

//export Java_app_slaprf_SlapRFHost_nativeStopServer
func Java_app_slaprf_SlapRFHost_nativeStopServer(env *C.JNIEnv, clazz C.jclass) {
	_, _ = env, clazz
	srvMu.Lock()
	defer srvMu.Unlock()

	stopLanLocked()
	if loopbackSrv != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		_ = loopbackSrv.Shutdown(ctx)
		cancel()
		loopbackSrv = nil
	}
	if loopbackLn != nil {
		_ = loopbackLn.Close()
		loopbackLn = nil
	}
	if activeSrv != nil {
		activeSrv.Close()
		activeSrv = nil
	}
	loopbackURL = ""
}

//export Java_app_slaprf_SlapRFHost_nativeSetLanEnabled
func Java_app_slaprf_SlapRFHost_nativeSetLanEnabled(env *C.JNIEnv, clazz C.jclass, jEnabled C.jboolean) C.jstring {
	_ = clazz
	want := jEnabled != C.JNI_FALSE
	srvMu.Lock()
	defer srvMu.Unlock()
	allowFullLan.Store(want)
	reconcileMobileLanLocked()
	return jstringFromGoString(env, buildLanStatusLocked())
}

//export Java_app_slaprf_SlapRFHost_nativeGetLanStatusJson
func Java_app_slaprf_SlapRFHost_nativeGetLanStatusJson(env *C.JNIEnv, clazz C.jclass) C.jstring {
	_ = clazz
	srvMu.Lock()
	defer srvMu.Unlock()
	return jstringFromGoString(env, buildLanStatusLocked())
}

func main() {}
