package main

import (
	"bytes"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestIsHeadlessLinuxEnv(t *testing.T) {
	tests := []struct {
		name           string
		goos           string
		display        string
		waylandDisplay string
		want           bool
	}{
		{name: "headless linux ssh", goos: "linux", display: "", waylandDisplay: "", want: true},
		{name: "desktop x11", goos: "linux", display: ":0", waylandDisplay: "", want: false},
		{name: "desktop wayland", goos: "linux", display: "", waylandDisplay: "wayland-0", want: false},
		{name: "macos empty env", goos: "darwin", display: "", waylandDisplay: "", want: false},
		{name: "windows empty env", goos: "windows", display: "", waylandDisplay: "", want: false},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := isHeadlessLinuxEnv(tc.goos, tc.display, tc.waylandDisplay); got != tc.want {
				t.Fatalf("isHeadlessLinuxEnv(%q, %q, %q) = %v, want %v", tc.goos, tc.display, tc.waylandDisplay, got, tc.want)
			}
		})
	}
}

func TestFormatLANURLs(t *testing.T) {
	got := formatLANURLs("raspberrypi.local", []string{"10.0.0.59"}, "8090")
	want := []string{"http://raspberrypi.local:8090", "http://10.0.0.59:8090"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("formatLANURLs = %v, want %v", got, want)
	}
}

func TestWrapLoopbackLocalhostRedirect(t *testing.T) {
	h := wrapLoopbackLocalhostRedirect("127.0.0.1:8090", http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))

	// Top-level SPA load on localhost:8090 redirects to canonical 127.0.0.1:8090 origin.
	reqRoot := httptest.NewRequest(http.MethodGet, "http://localhost:8090/?voice=orus", nil)
	recRoot := httptest.NewRecorder()
	h.ServeHTTP(recRoot, reqRoot)
	if recRoot.Code != http.StatusTemporaryRedirect {
		t.Fatalf("GET / on localhost status = %d, want %d", recRoot.Code, http.StatusTemporaryRedirect)
	}
	if loc := recRoot.Header().Get("Location"); loc != "http://127.0.0.1:8090/?voice=orus" {
		t.Fatalf("Location = %q, want %q", loc, "http://127.0.0.1:8090/?voice=orus")
	}

	// API requests on localhost:8090/v1/* are served directly without redirect.
	reqAPI := httptest.NewRequest(http.MethodGet, "http://localhost:8090/v1/state", nil)
	recAPI := httptest.NewRecorder()
	h.ServeHTTP(recAPI, reqAPI)
	if recAPI.Code != http.StatusOK {
		t.Fatalf("GET /v1/state on localhost status = %d, want %d", recAPI.Code, http.StatusOK)
	}
}

func TestSkillSubcommandInstallAndPrint(t *testing.T) {
	var outBuf, errBuf bytes.Buffer
	if code := runSkillSubcommand([]string{"print"}, &outBuf, &errBuf); code != 0 {
		t.Fatalf("slaprf skill print exited %d: %s", code, errBuf.String())
	}
	printed := outBuf.String()
	if !strings.Contains(printed, "name: slaprf") || !strings.Contains(printed, "slaprf mcp") {
		t.Fatalf("unexpected printed SKILL.md content: %q", printed)
	}

	destDir := filepath.Join(t.TempDir(), "skills", "slaprf")
	outBuf.Reset()
	errBuf.Reset()
	if code := runSkillSubcommand([]string{"install", "-dir", destDir}, &outBuf, &errBuf); code != 0 {
		t.Fatalf("slaprf skill install exited %d: %s", code, errBuf.String())
	}
	diskBytes, err := os.ReadFile(filepath.Join(destDir, "SKILL.md"))
	if err != nil {
		t.Fatalf("read installed SKILL.md: %v", err)
	}
	if string(diskBytes) != printed {
		t.Fatalf("installed SKILL.md did not match printed SKILL.md")
	}
}

func TestBindPerInterfaceLANListenersPreservesPortAndDeduplicates(t *testing.T) {
	var attempted []string
	lns := bindPerInterfaceLANListeners(
		[]string{"127.0.0.1", "0.0.0.0", "192.168.10.5", "192.168.10.5", "10.251.0.2", "192.168.99.9"},
		"8090",
		func(network, addr string) (net.Listener, error) {
			attempted = append(attempted, network+":"+addr)
			if strings.HasPrefix(addr, "192.168.99.9:") {
				return nil, errors.New("cannot assign requested address")
			}
			// Return a real loopback ephemeral listener for clean Close()
			return net.Listen("tcp4", "127.0.0.1:0")
		},
	)
	defer func() {
		for _, l := range lns {
			_ = l.Close()
		}
	}()

	wantAttempted := []string{
		"tcp4:192.168.10.5:8090",
		"tcp4:10.251.0.2:8090",
		"tcp4:192.168.99.9:8090",
	}
	if !reflect.DeepEqual(attempted, wantAttempted) {
		t.Fatalf("attempted = %v, want %v", attempted, wantAttempted)
	}
	if len(lns) != 2 {
		t.Fatalf("bound listener count = %d, want 2", len(lns))
	}
}

func TestListenWithRetryRebindsReleasedPort(t *testing.T) {
	ln1, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("initial listen: %v", err)
	}
	addr := ln1.Addr().String()
	go func() {
		time.Sleep(35 * time.Millisecond)
		_ = ln1.Close()
	}()
	ln2, err := listenWithRetry("tcp4", addr, 10, 20*time.Millisecond)
	if err != nil {
		t.Fatalf("listenWithRetry failed after release: %v", err)
	}
	_ = ln2.Close()
}
