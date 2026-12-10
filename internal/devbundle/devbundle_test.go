package devbundle

import (
	"path/filepath"
	"strings"
	"testing"
)

// The pure-Go esbuild bundle of web/src must compile and include the app's main components.
func TestBundleTypeScript(t *testing.T) {
	js, err := BundleTypeScript(filepath.Join("..", "..", "web"))
	if err != nil {
		t.Fatalf("BundleTypeScript: %v", err)
	}
	body := string(js)
	for _, name := range []string{"AppShell", "LiveView", "AllPilotsPanel", "PilotPanel", "LapTimesCard", "PilotView", "LapPicker", "LapComparison", "PilotRssiChart", "PilotLaps", "SetupView", "TrackEditor", "NetworkView", "TimerFlasher", "Announcer", "TimingRulesEditor"} {
		if !strings.Contains(body, name) {
			t.Fatalf("compiled TypeScript bundle missing %s", name)
		}
	}

	vtJS, err := BundleDocsVoiceTester(filepath.Join("..", "..", "web"))
	if err != nil {
		t.Fatalf("BundleDocsVoiceTester: %v", err)
	}
	if !strings.Contains(string(vtJS), "VoiceTester") {
		t.Fatalf("compiled docs voice tester bundle missing VoiceTester")
	}

	gcJS, err := BundleDocsGateCamViewer(filepath.Join("..", "..", "web"))
	if err != nil {
		t.Fatalf("BundleDocsGateCamViewer: %v", err)
	}
	if !strings.Contains(string(gcJS), "GateCamBenchmarkViewer") {
		t.Fatalf("compiled docs gatecam viewer bundle missing GateCamBenchmarkViewer")
	}

	dspJS, err := BundleDocsDspChart(filepath.Join("..", "..", "web"))
	if err != nil {
		t.Fatalf("BundleDocsDspChart: %v", err)
	}
	if !strings.Contains(string(dspJS), "DspFilterChart") {
		t.Fatalf("compiled docs dsp chart bundle missing DspFilterChart")
	}
}
