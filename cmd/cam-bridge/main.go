// Command cam-bridge runs the lightweight SlapRF high-speed USB V4L2 -> Ethernet/Wi-Fi
// GateCam bridge daemon (`TCP + UDP :5485`) for trackside mini PCs / SBCs (such as Beelink).
//
// It keeps a 4.5-second 200 FPS MJPG ring buffer in local RAM with Linux kernel
// `CLOCK_MONOTONIC` Start-Of-Exposure timestamps, answers UDP `:5485` LAN discovery probes,
// provides Cristian min-RTT clock sync + live viewfinder JPEGs, and executes multi-core
// crossing burst extraction on demand when SlapRF triggers a gate crossing.
package main

import (
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"slaprf/internal/gatecam"
)

func main() {
	addr := flag.String("addr", fmt.Sprintf("0.0.0.0:%d", gatecam.DefaultCamBridgePort), "TCP HTTP listen address")
	usbDev := flag.String("device", "", "Optional explicit V4L2 device path (e.g. /dev/video0; default: auto)")
	fps := flag.Int("fps", 200, "Initial target FPS (60, 120, 200)")
	shutterUs := flag.Int("shutter-us", 0, "Initial shutter exposure in microseconds (0 = Auto, 500 = 1/2000s)")
	idleSec := flag.Int("idle-timeout-sec", 60, "Pause USB camera after N seconds with no client requests (0 = keep always hot)")
	useSim := flag.Bool("sim", false, "Use simulated camera instead of Linux V4L2 hardware")
	flag.Parse()

	cfg := gatecam.DefaultCameraConfig()
	cfg.USBDevice = *usbDev
	cfg.TargetFPS = *fps
	cfg.ShutterUs = *shutterUs

	var cam gatecam.CameraProvider
	if *useSim {
		sim := gatecam.NewSimCameraProvider()
		_, _ = sim.Configure(cfg)
		cam = sim
	} else {
		v4l2Cam := gatecam.NewV4L2CameraProvider(cfg, false)
		defer v4l2Cam.Close()
		cam = v4l2Cam
	}

	_, portStr, err := net.SplitHostPort(*addr)
	port := gatecam.DefaultCamBridgePort
	if err == nil {
		if p, pErr := strconv.Atoi(portStr); pErr == nil && p > 0 {
			port = p
		}
	}

	bridge := gatecam.NewCamBridgeServer(cam, port)
	defer bridge.Close()

	if err := bridge.StartUDPResponder(port); err != nil {
		log.Printf("[cam-bridge] WARNING: UDP :%d discovery responder unavailable: %v", port, err)
	}
	if *idleSec > 0 {
		bridge.StartIdleWatchdog(time.Duration(*idleSec) * time.Second)
	} else if lc, ok := cam.(interface{ SetStreaming(bool) }); ok {
		lc.SetStreaming(true)
	}

	httpSrv := &http.Server{
		Addr:              *addr,
		Handler:           bridge.Handler(),
		ReadHeaderTimeout: 5 * time.Second,
	}

	go func() {
		sigCh := make(chan os.Signal, 1)
		signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
		<-sigCh
		bridge.Close()
		_ = httpSrv.Close()
	}()

	devs := gatecam.DiscoverV4L2Devices()
	if len(devs) > 0 {
		log.Printf("[cam-bridge] Detected V4L2 camera: %s (%s, max %d FPS, globalShutter=%v)",
			devs[0].Card, devs[0].Path, devs[0].MaxFPS, devs[0].GlobalShutter)
	} else if !*useSim {
		log.Printf("[cam-bridge] Waiting for USB V4L2 camera hotplug...")
	}
	log.Printf("[cam-bridge] Listening on TCP/UDP %s", *addr)
	if err := httpSrv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatalf("[cam-bridge] HTTP server error: %v", err)
	}
}
