package api

import (
	"encoding/json"
	"net/http"

	"slaprf/internal/domain"
	"slaprf/internal/tracker"
)

func (s *Server) activeBenchmark() *tracker.BenchmarkCoordinator {
	if s.simulator.IsRunning() {
		return s.simBenchmark
	}
	return s.realBenchmark
}

// RealBenchmark returns the real-hardware Timer Benchmark coordinator ("Timer A vs. Timer B").
func (s *Server) RealBenchmark() *tracker.BenchmarkCoordinator {
	return s.realBenchmark
}

// SimBenchmark returns the simulation-mode Timer Benchmark coordinator.
func (s *Server) SimBenchmark() *tracker.BenchmarkCoordinator {
	return s.simBenchmark
}

func (s *Server) handleGetBenchmark(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, s.activeBenchmark().Snapshot())
}

func (s *Server) handlePutBenchmarkConfig(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Enabled       *bool                      `json:"enabled,omitempty"`
		ReferenceMode *domain.TimingHardwareMode `json:"referenceMode,omitempty"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	s.activeBenchmark().SetConfig(body.Enabled, body.ReferenceMode)
	if s.hooks.OnBenchmarkConfigChanged != nil {
		s.hooks.OnBenchmarkConfigChanged()
	} else if s.hooks.OnMutation != nil {
		s.hooks.OnMutation()
	}
	writeJSON(w, http.StatusOK, s.activeBenchmark().Snapshot())
}

func (s *Server) handlePutBenchmarkThresholds(w http.ResponseWriter, r *http.Request) {
	var body struct {
		SlotIndex        int      `json:"slotIndex"`
		EnterThreshold   *float32 `json:"enterThreshold,omitempty"`
		ExitThreshold    *float32 `json:"exitThreshold,omitempty"`
		LapRFThreshold   *float32 `json:"laprfThreshold,omitempty"`
		RHEnterThreshold *float32 `json:"rhEnterThreshold,omitempty"`
		RHExitThreshold  *float32 `json:"rhExitThreshold,omitempty"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	if body.SlotIndex < 0 || body.SlotIndex > domain.MaxPilotPoolSize {
		writeErrorJSON(w, http.StatusBadRequest, "slotIndex out of range")
		return
	}
	snap := s.activeBenchmark().UpdateThresholds(
		body.SlotIndex,
		body.EnterThreshold,
		body.ExitThreshold,
		body.LapRFThreshold,
		body.RHEnterThreshold,
		body.RHExitThreshold,
	)
	if s.hooks.OnMutation != nil {
		s.hooks.OnMutation()
	}
	writeJSON(w, http.StatusOK, snap)
}

func (s *Server) handleResetBenchmark(w http.ResponseWriter, _ *http.Request) {
	snap := s.activeBenchmark().Reset()
	if s.hooks.OnMutation != nil {
		s.hooks.OnMutation()
	}
	writeJSON(w, http.StatusOK, snap)
}

func (s *Server) handleSwapBenchmarkRoles(w http.ResponseWriter, _ *http.Request) {
	s.activeBenchmark().SwapRoles()
	if s.hooks.OnBenchmarkSwap != nil {
		s.hooks.OnBenchmarkSwap()
	} else if s.hooks.OnMutation != nil {
		s.hooks.OnMutation()
	}
	writeJSON(w, http.StatusOK, s.activeBenchmark().Snapshot())
}
