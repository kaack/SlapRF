// Command slaprf is the zero-install native Go SlapRF Server & Portable Desktop application.
//
// It runs the complete timing engine, physics simulator, single-file bbolt database (slaprf.db),
// native USB serial for SlapRF timers, LapRF 8-Way, RotorHazard, LapRF 8-Way :5403 emulator, and
// MultiGP cloud sync natively in Go, serving the embedded WASM-free UI and accepting connections
// from local or LAN browsers (including https://slaprf.app).
package main

import (
	"context"
	"embed"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"slaprf/internal/applog"
	"slaprf/internal/portable"
	"slaprf/internal/storage"
)

//go:embed all:site
var embeddedSite embed.FS

var version = "dev"

func main() {
	if len(os.Args) > 1 && os.Args[1] == "mcp" {
		os.Exit(runMCPSubcommand(os.Args[2:]))
	}
	if len(os.Args) > 1 && os.Args[1] == "skill" {
		os.Exit(runSkillSubcommand(os.Args[2:], os.Stdout, os.Stderr))
	}

	const defaultAddr = "127.0.0.1:8090"

	var pureBrowser bool
	addrFlag := flag.String("addr", defaultAddr, "HTTP listen address (e.g. 127.0.0.1:8090 or 0.0.0.0:8090)")
	lanFlag := flag.Bool("lan", false, "Listen on 0.0.0.0:8090 for LAN / Raspberry Pi trackside access (implies -no-browser)")
	flag.BoolVar(&pureBrowser, "browser", false, "Start in Pure Browser Mode (static SPA + WASM + IndexedDB only, like https://slaprf.app)")
	flag.BoolVar(&pureBrowser, "pure-browser", false, "Alias for -browser")
	flag.BoolVar(&pureBrowser, "browser-only", false, "Alias for -browser")
	dbFlag := flag.String("db", "", "Path to single-file bbolt database (default: slaprf.db next to executable)")
	logFlag := flag.String("log", "", "Path to rolling diagnostic log file (default: slaprf.log next to slaprf.db)")
	logLevelFlag := flag.String("log-level", "", "Diagnostic log level: trace, debug, info, warn, error (default: info)")
	allowOriginFlag := flag.String("allow-origin", "", "Comma-separated extra CORS origins allowed to connect")
	noBrowser := flag.Bool("no-browser", false, "Do not automatically open the browser on startup")
	noAuth := flag.Bool("no-auth", false, "Disable Basic authentication on startup (recovery mode if locked out)")
	mgpBase := flag.String("mgp-url", portable.DefaultMultiGPBaseURL, "Upstream MultiGP WebService base URL")
	showVersion := flag.Bool("version", false, "Print version and exit")
	flag.Parse()

	if *showVersion {
		fmt.Println("slaprf " + version)
		return
	}

	logger := log.New(os.Stdout, "", log.Ltime)

	siteFS, err := fs.Sub(embeddedSite, "site")
	if err != nil {
		logger.Fatalf("failed to load embedded site: %v", err)
	}

	addrExplicit := false
	lanExplicit := false
	noBrowserExplicit := false
	flag.Visit(func(f *flag.Flag) {
		switch f.Name {
		case "addr":
			addrExplicit = true
		case "lan":
			lanExplicit = true
		case "no-browser":
			noBrowserExplicit = true
		}
	})

	autoHeadlessLAN := !addrExplicit && !lanExplicit && isHeadlessLinux()
	useLAN := *lanFlag || autoHeadlessLAN

	listenAddr := *addrFlag
	if useLAN && !addrExplicit {
		listenAddr = "0.0.0.0:8090"
	}
	openBrowser := !*noBrowser
	if useLAN && !noBrowserExplicit {
		openBrowser = false
	}

	ln, err := net.Listen("tcp", listenAddr)
	if err != nil && !addrExplicit && !*lanFlag {
		if listenAddr == defaultAddr {
			// Fall back to 8091 (convenient when running Native Server + Pure Browser side-by-side), then any free port.
			ln, err = net.Listen("tcp", "127.0.0.1:8091")
			if err != nil {
				ln, err = net.Listen("tcp", "127.0.0.1:0")
			}
		} else if autoHeadlessLAN && listenAddr == "0.0.0.0:8090" {
			ln, err = net.Listen("tcp", "0.0.0.0:8091")
			if err != nil {
				ln, err = net.Listen("tcp", "0.0.0.0:0")
			}
		}
	}
	if err != nil {
		logger.Fatalf("cannot bind HTTP server on %s: %v", listenAddr, err)
	}

	boundAddr := ln.Addr().String()
	_, boundPortStr, _ := net.SplitHostPort(boundAddr)
	boundPort, _ := strconv.Atoi(boundPortStr)
	appURL := browserURLForAddr(boundAddr)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	var (
		pSrv            *portable.Server
		fullHandler     http.Handler
		lanOnlyHandler  http.Handler
		reconcileRadio  func(enabled bool)
		shutdownServers func()
	)

	if pureBrowser {
		fullHandler = portable.NewStaticBrowserHandler(siteFS)
		fmt.Printf("SlapRF Pure Browser Mode (%s) — Static Web Host (like https://slaprf.app)\n", version)
		fmt.Printf("  Web UI:      %s\n", appURL)
		fmt.Printf("  Engine:      In-browser WASM Demo Simulator (slaprf.wasm)\n")
		fmt.Printf("  Storage:     Browser IndexedDB (no slaprf.db opened)\n")
		fmt.Printf("  Backend:     Disabled (static files only — use \"Connect Server\" in UI to link a Go server)\n")
		fmt.Printf("  Press Ctrl+C to quit.\n\n")
		if _, wasmErr := fs.Stat(siteFS, "wasm/slaprf.wasm"); wasmErr != nil {
			logger.Printf("WARNING: embedded site/wasm/slaprf.wasm missing — rebuild with `go run ./cmd/build-portable`")
		}
	} else {
		dbPath := strings.TrimSpace(*dbFlag)
		if dbPath == "" {
			dbPath = storage.ResolveDefaultDBPath()
		}

		var extraOrigins []string
		if strings.TrimSpace(*allowOriginFlag) != "" {
			for _, part := range strings.Split(*allowOriginFlag, ",") {
				if clean := strings.TrimSpace(part); clean != "" {
					extraOrigins = append(extraOrigins, clean)
				}
			}
		}

		allowLAN := useLAN || strings.HasPrefix(boundAddr, "0.0.0.0:") || strings.HasPrefix(boundAddr, "[::]:")
		logPath := applog.ResolveDefaultLogPath(dbPath, *logFlag)
		appLogger := applog.New(applog.Options{
			FilePath: logPath,
			Console:  os.Stdout,
		})
		defer appLogger.Close()
		logger = appLogger.StdLogger()

		pSrv = portable.NewServer(portable.Config{
			Version:         version,
			StaticFS:        siteFS,
			DBPath:          dbPath,
			LogPath:         logPath,
			LogLevel:        *logLevelFlag,
			AppLog:          appLogger,
			AllowedOrigins:  extraOrigins,
			AllowLANOrigins: allowLAN,
			MultiGPBaseURL:  *mgpBase,
			DisableAuth:     *noAuth,
			Log:             logger,
			OnRadioLinkEnabled: func(enabled bool) {
				if reconcileRadio != nil {
					reconcileRadio(enabled)
				}
			},
		})
		fullHandler = pSrv.Handler()
		lanOnlyHandler = pSrv.RadioLinkLANHandler()
		if allowLAN && boundPort > 0 {
			pSrv.SetLANPort(boundPort)
		}

		fmt.Printf("SlapRF Server (%s) — Native Go Engine\n", version)
		fmt.Printf("  Web UI:      %s\n", appURL)
		if ips := portable.LanIPs(); len(ips) > 0 || allowLAN {
			if allowLAN {
				lanURLs := formatLANURLs(localMDNSHostname(), ips, boundPortStr)
				if len(lanURLs) > 0 {
					fmt.Printf("  LAN URLs:    %s\n", strings.Join(lanURLs, ", "))
				}
			} else {
				fmt.Printf("  LAN IPs:     %s (Radio Link & /fly/ auto-bind on Wi-Fi when enabled; pass -lan for full remote Race Control)\n", strings.Join(ips, ", "))
			}
		}
		fmt.Printf("  Database:    %s (bbolt)\n", pSrv.DBPath())
		if pSrv.LogPath() != "" {
			fmt.Printf("  Log file:    %s (level: %s; -log-level debug for detailed diagnostics)\n", pSrv.LogPath(), pSrv.AppLog().Level().String())
		}
		fmt.Printf("  Hardware:    Native Go USB (SlapRF timers), LapRF 8-Way, RotorHazard, LapRF Emulator :5403, MultiGP\n")
		fmt.Printf("  AI / MCP:    %s/mcp (Streamable HTTP) or `slaprf mcp` (stdio)\n", strings.TrimRight(appURL, "/"))
		if *noAuth {
			fmt.Printf("  Auth:        Disabled via -no-auth\n")
		}
		fmt.Printf("  Press Ctrl+C to quit.\n\n")
	}

	allowFullRemote := !pureBrowser && (useLAN || strings.HasPrefix(boundAddr, "0.0.0.0:") || strings.HasPrefix(boundAddr, "[::]:"))

	loopbackWrapped := wrapLoopbackLocalhostRedirect(boundAddr, fullHandler)
	dispatchHandler := loopbackWrapped
	if !pureBrowser && !allowFullRemote && lanOnlyHandler != nil {
		dispatchHandler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if portable.IsLoopbackRemoteAddr(r.RemoteAddr) {
				loopbackWrapped.ServeHTTP(w, r)
				return
			}
			lanOnlyHandler.ServeHTTP(w, r)
		})
	}

	var (
		lnMu            sync.Mutex
		curLn           = ln
		curSrv          *http.Server
		extraLanLns     []net.Listener
		extraLanSrvs    []*http.Server
		curRadioLAN     bool
		shuttingDown    bool
		activeHTTP      []*http.Server
		stopRadioBeacon func()
		fatalServeErr   = make(chan error, 1)
	)

	isActiveListenerLocked := func(lis net.Listener) bool {
		if lis == curLn {
			return true
		}
		for _, el := range extraLanLns {
			if lis == el {
				return true
			}
		}
		return false
	}

	spawnHTTPServerLocked := func(l net.Listener, h http.Handler) *http.Server {
		srv := &http.Server{
			Handler:           h,
			ReadHeaderTimeout: 10 * time.Second,
		}
		activeHTTP = append(activeHTTP, srv)
		go func(s *http.Server, lis net.Listener) {
			err := s.Serve(lis)
			if err == nil || errors.Is(err, http.ErrServerClosed) || errors.Is(err, net.ErrClosed) {
				return
			}
			lnMu.Lock()
			closing := shuttingDown || !isActiveListenerLocked(lis)
			lnMu.Unlock()
			if !closing {
				select {
				case fatalServeErr <- err:
				default:
				}
			}
		}(srv, l)
		return srv
	}

	closeExtraLANLocked := func() {
		for _, s := range extraLanSrvs {
			if s != nil {
				_ = s.Close()
			}
		}
		extraLanSrvs = nil
		for _, l := range extraLanLns {
			if l != nil {
				_ = l.Close()
			}
		}
		extraLanLns = nil
	}

	// If Radio Link or Mobile Link is already enabled in slaprf.db at startup, promote the
	// loopback listener to 0.0.0.0:<port> BEFORE serving any browser connections so Windows
	// never hits WSAEADDRINUSE trying to rebind over an active keep-alive/WebSocket socket.
	if !pureBrowser && !allowFullRemote && boundPortStr != "" && pSrv.IsRadioLinkEnabled() {
		oldLn := curLn
		curLn = nil
		if oldLn != nil {
			_ = oldLn.Close()
		}
		wildcardAddr := "0.0.0.0:" + boundPortStr
		if wLn, wErr := listenWithRetry("tcp4", wildcardAddr, 5, 25*time.Millisecond); wErr == nil {
			curLn = wLn
			curRadioLAN = true
			pSrv.SetLANPort(boundPort)
			stopRadioBeacon = portable.StartLANDiscoveryBeacon(ctx, wildcardAddr, logger, pSrv.IsHandsetRadioLinkEnabled)
			pSrv.AppLog().Infof("[PilotLink] Bound sandboxed LAN listener on %s at startup (/fly/ + /v1/radio/*)", wildcardAddr)
		} else {
			if reLn, reErr := listenWithRetry("tcp", boundAddr, 5, 25*time.Millisecond); reErr == nil {
				curLn = reLn
			}
		}
	}

	if curLn != nil {
		curSrv = spawnHTTPServerLocked(curLn, dispatchHandler)
	}

	if !pureBrowser && !allowFullRemote && boundPortStr != "" {
		reconcileRadio = func(wantLAN bool) {
			lnMu.Lock()
			defer lnMu.Unlock()
			if shuttingDown || wantLAN == curRadioLAN {
				return
			}
			if wantLAN {
				oldSrv := curSrv
				oldLn := curLn
				curSrv = nil
				curLn = nil
				if oldSrv != nil {
					_ = oldSrv.Close()
				}
				if oldLn != nil {
					_ = oldLn.Close()
				}
				wildcardAddr := "0.0.0.0:" + boundPortStr
				if wLn, wErr := listenWithRetry("tcp4", wildcardAddr, 6, 30*time.Millisecond); wErr == nil {
					curLn = wLn
					curRadioLAN = true
					pSrv.SetLANPort(boundPort)
					curSrv = spawnHTTPServerLocked(wLn, dispatchHandler)
					stopRadioBeacon = portable.StartLANDiscoveryBeacon(ctx, wildcardAddr, logger, pSrv.IsHandsetRadioLinkEnabled)
					pSrv.AppLog().Infof("[PilotLink] Bound sandboxed LAN listener on %s (/fly/ + /v1/radio/*)", wildcardAddr)
					return
				}
				// Re-restore loopback listener immediately.
				if reLn, reErr := listenWithRetry("tcp", boundAddr, 5, 25*time.Millisecond); reErr == nil {
					curLn = reLn
					curSrv = spawnHTTPServerLocked(reLn, dispatchHandler)
				}
				// Windows fallback: bind each local non-loopback IPv4 interface directly on the
				// SAME port (`<lanIP>:8090`) alongside `127.0.0.1:8090` so radios with manual
				// `SET IP` (port 8090) and `/fly/` keep working on `:8090` instead of moving to `:8091`.
				if ifLns := bindPerInterfaceLANListeners(portable.LanIPs(), boundPortStr, net.Listen); len(ifLns) > 0 {
					extraLanLns = ifLns
					curRadioLAN = true
					pSrv.SetLANPort(boundPort)
					boundAddrs := make([]string, 0, len(ifLns))
					for _, l := range ifLns {
						boundAddrs = append(boundAddrs, l.Addr().String())
						extraLanSrvs = append(extraLanSrvs, spawnHTTPServerLocked(l, lanOnlyHandler))
					}
					stopRadioBeacon = portable.StartLANDiscoveryBeacon(ctx, wildcardAddr, logger, pSrv.IsHandsetRadioLinkEnabled)
					pSrv.AppLog().Infof("[PilotLink] Bound sandboxed per-interface LAN listener(s) on %s (/fly/ + /v1/radio/*)", strings.Join(boundAddrs, ", "))
					return
				}
				for _, cand := range []string{"0.0.0.0:8091", "0.0.0.0:0"} {
					if sLn, sErr := net.Listen("tcp4", cand); sErr == nil {
						extraLanLns = []net.Listener{sLn}
						curRadioLAN = true
						_, sPortStr, _ := net.SplitHostPort(sLn.Addr().String())
						sPort, _ := strconv.Atoi(sPortStr)
						pSrv.SetLANPort(sPort)
						extraLanSrvs = []*http.Server{spawnHTTPServerLocked(sLn, lanOnlyHandler)}
						stopRadioBeacon = portable.StartLANDiscoveryBeacon(ctx, "0.0.0.0:"+sPortStr, logger, pSrv.IsHandsetRadioLinkEnabled)
						pSrv.AppLog().Infof("[PilotLink] Bound sandboxed secondary LAN listener on 0.0.0.0:%s (/fly/ + /v1/radio/*)", sPortStr)
						return
					}
				}
				pSrv.AppLog().Warnf("[RadioLink] Failed to bind 0.0.0.0 LAN listener for Radio Link")
			} else {
				if stopRadioBeacon != nil {
					stopRadioBeacon()
					stopRadioBeacon = nil
				}
				pSrv.SetLANPort(0)
				if len(extraLanLns) > 0 {
					closeExtraLANLocked()
					curRadioLAN = false
					pSrv.AppLog().Infof("[RadioLink] Closed secondary LAN listener(s)")
					return
				}
				oldSrv := curSrv
				oldLn := curLn
				curSrv = nil
				curLn = nil
				if oldSrv != nil {
					_ = oldSrv.Close()
				}
				if oldLn != nil {
					_ = oldLn.Close()
				}
				if reLn, reErr := listenWithRetry("tcp", boundAddr, 6, 30*time.Millisecond); reErr == nil {
					curLn = reLn
					curRadioLAN = false
					curSrv = spawnHTTPServerLocked(reLn, dispatchHandler)
					pSrv.AppLog().Infof("[RadioLink] Closed LAN listener; restored loopback-only %s", boundAddr)
				}
			}
		}
		if pSrv.IsRadioLinkEnabled() && !curRadioLAN {
			reconcileRadio(true)
		}
	}

	shutdownServers = func() {
		lnMu.Lock()
		shuttingDown = true
		if stopRadioBeacon != nil {
			stopRadioBeacon()
			stopRadioBeacon = nil
		}
		srvs := append([]*http.Server(nil), activeHTTP...)
		if curLn != nil {
			_ = curLn.Close()
		}
		closeExtraLANLocked()
		lnMu.Unlock()

		shutCtx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		for _, s := range srvs {
			_ = s.Shutdown(shutCtx)
		}
	}

	if _, statErr := fs.Stat(siteFS, "index.html"); statErr != nil {
		logger.Printf("WARNING: embedded site/index.html missing — build with `go run ./cmd/build-portable`")
	} else if openBrowser {
		launchBrowser(appURL)
	}

	if allowFullRemote {
		stopBeacon := portable.StartLANDiscoveryBeacon(ctx, boundAddr, logger)
		defer stopBeacon()
	}

	select {
	case <-ctx.Done():
		logger.Printf("Shutting down SlapRF...")
		if pSrv != nil {
			pSrv.Close()
		}
		shutdownServers()
	case sErr := <-fatalServeErr:
		if pSrv != nil {
			pSrv.Close()
		}
		shutdownServers()
		if sErr != nil && !errors.Is(sErr, http.ErrServerClosed) {
			logger.Fatalf("HTTP server stopped: %v", sErr)
		}
	}
}

func listenWithRetry(network, addr string, attempts int, delay time.Duration) (net.Listener, error) {
	if attempts < 1 {
		attempts = 1
	}
	var lastErr error
	for i := 0; i < attempts; i++ {
		if i > 0 && delay > 0 {
			time.Sleep(delay)
		}
		ln, err := net.Listen(network, addr)
		if err == nil {
			return ln, nil
		}
		lastErr = err
	}
	return nil, lastErr
}

func bindPerInterfaceLANListeners(
	ips []string,
	portStr string,
	listenFn func(network, addr string) (net.Listener, error),
) []net.Listener {
	if portStr == "" || listenFn == nil {
		return nil
	}
	seen := make(map[string]struct{}, len(ips))
	var out []net.Listener
	for _, raw := range ips {
		ip := strings.TrimSpace(raw)
		if ip == "" || ip == "127.0.0.1" || ip == "0.0.0.0" {
			continue
		}
		if _, dup := seen[ip]; dup {
			continue
		}
		seen[ip] = struct{}{}
		if l, err := listenFn("tcp4", net.JoinHostPort(ip, portStr)); err == nil {
			out = append(out, l)
		}
	}
	return out
}

func browserURLForAddr(bound string) string {
	host, port, err := net.SplitHostPort(bound)
	if err != nil {
		return "http://" + bound
	}
	if host == "" || host == "0.0.0.0" || host == "::" {
		host = "127.0.0.1"
	}
	return "http://" + net.JoinHostPort(host, port)
}

// wrapLoopbackLocalhostRedirect canonicalizes top-level SPA loads on `http://localhost:<port>/`
// to `http://127.0.0.1:<port>/` when listening on IPv4 so all local browser tabs share a single
// origin (localStorage, BroadcastChannel audio leader election, and OPFS neural voice cache),
// while keeping `/v1/*` REST and WebSocket requests on `localhost:<port>` untouched.
func wrapLoopbackLocalhostRedirect(bound string, next http.Handler) http.Handler {
	boundHost, boundPort, err := net.SplitHostPort(bound)
	if err != nil || boundPort == "" {
		return next
	}
	if boundHost != "" && boundHost != "127.0.0.1" && boundHost != "0.0.0.0" {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if (r.Method == http.MethodGet || r.Method == http.MethodHead) && r.URL.Path == "/" {
			reqHost := r.Host
			if h, _, splitErr := net.SplitHostPort(r.Host); splitErr == nil {
				reqHost = h
			}
			if strings.EqualFold(reqHost, "localhost") {
				target := "http://" + net.JoinHostPort("127.0.0.1", boundPort) + r.URL.RequestURI()
				http.Redirect(w, r, target, http.StatusTemporaryRedirect)
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

func isHeadlessLinux() bool {
	return isHeadlessLinuxEnv(runtime.GOOS, os.Getenv("DISPLAY"), os.Getenv("WAYLAND_DISPLAY"))
}

func isHeadlessLinuxEnv(goos, display, waylandDisplay string) bool {
	if goos != "linux" {
		return false
	}
	return strings.TrimSpace(display) == "" && strings.TrimSpace(waylandDisplay) == ""
}

func localMDNSHostname() string {
	h, err := os.Hostname()
	if err != nil {
		return ""
	}
	h = strings.TrimSpace(strings.TrimSuffix(h, ".local"))
	if h == "" || strings.EqualFold(h, "localhost") || strings.ContainsAny(h, ". \t") {
		return ""
	}
	return h + ".local"
}

func formatLANURLs(mdnsHost string, ips []string, portStr string) []string {
	var urls []string
	if mdnsHost != "" && portStr != "" {
		urls = append(urls, "http://"+net.JoinHostPort(mdnsHost, portStr))
	}
	for _, ip := range ips {
		urls = append(urls, "http://"+net.JoinHostPort(ip, portStr))
	}
	return urls
}

func launchBrowser(targetURL string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", targetURL)
	case "darwin":
		cmd = exec.Command("open", targetURL)
	default:
		cmd = exec.Command("xdg-open", targetURL)
	}
	_ = cmd.Start()
}
