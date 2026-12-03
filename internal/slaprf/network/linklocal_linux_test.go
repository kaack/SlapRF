//go:build linux && !android

package network

import "testing"

func TestParseNMCLIDevStatusLine(t *testing.T) {
	dev, typ, state, conn, ok := parseNMCLIDevStatusLine(`enx6c6e075a131a:ethernet:connecting (getting IP configuration):Wired connection 1`)
	if !ok || dev != "enx6c6e075a131a" || typ != "ethernet" || state != "connecting (getting IP configuration)" || conn != "Wired connection 1" {
		t.Fatalf("unexpected parse: ok=%v dev=%q typ=%q state=%q conn=%q", ok, dev, typ, state, conn)
	}

	// Escaped colon inside connection name:
	dev, typ, state, conn, ok = parseNMCLIDevStatusLine(`enp3s0:ethernet:connecting (getting IP configuration):USB\:PoE Adapter`)
	if !ok || dev != "enp3s0" || conn != "USB:PoE Adapter" {
		t.Fatalf("expected escaped colon preserved, got dev=%q conn=%q ok=%v", dev, conn, ok)
	}

	if !isCandidateWiredEthernetName("enx6c6e075a131a") || !isCandidateWiredEthernetName("enp0s31f6") || isCandidateWiredEthernetName("wlp131s0") || isCandidateWiredEthernetName("docker0") {
		t.Fatalf("unexpected wired ethernet candidate classification")
	}
}
