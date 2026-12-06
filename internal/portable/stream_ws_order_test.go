package portable

import (
	"encoding/json"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"

	"slaprf/internal/applog"
	"slaprf/internal/domain"
	"slaprf/internal/tracker"
)

type slowRaceSub struct {
	entered chan struct{}
	release chan struct{}
	armed   atomic.Bool
}

func (s *slowRaceSub) OnTelemetryFrame(domain.TimerTelemetryFrame)                     {}
func (s *slowRaceSub) OnGateCrossing(domain.GateCrossingEvent)                         {}
func (s *slowRaceSub) OnDetectionFiltered(domain.FilteredDetection)                    {}
func (s *slowRaceSub) OnLapCompleted(domain.LapRecord, []domain.PilotTrackSummary)     {}
func (s *slowRaceSub) OnConfigUpdated([]domain.PilotSlot, []domain.TrackGate)          {}
func (s *slowRaceSub) OnRaceUpdated(domain.RaceTournamentState, domain.EventManagerState, *domain.RaceAnnouncement) {
	if s.armed.CompareAndSwap(true, false) {
		close(s.entered)
		<-s.release
	}
}

// TestStreamForwarderNeverRevertsFinishedHeat deterministically reproduces the concurrency race
// where Goroutine A captured a "running" RaceTournamentState snapshot and paused before
// engineStreamForwarder.OnRaceUpdated while Goroutine B executed "stop" -> "finished" and broadcast
// "finished" first — verifying that the WebSocket stream never emits a stale "running" snapshot
// after "finished".
func TestStreamForwarderNeverRevertsFinishedHeat(t *testing.T) {
	eng := tracker.NewEngine()

	slowSub := &slowRaceSub{
		entered: make(chan struct{}),
		release: make(chan struct{}),
	}
	eng.Subscribe(slowSub)

	realEng := tracker.NewEngine()
	hub := newStreamHub(eng, realEng, func() bool { return true }, applog.New(applog.Options{Level: applog.LevelError}), nil)
	defer hub.close()

	cl := &wsStreamClient{ch: make(chan wsStreamMsg, 256)}
	hub.mu.Lock()
	hub.clients[cl] = struct{}{}
	hub.mu.Unlock()

	cfg := domain.DefaultRaceSetupConfig()
	cfg.CountdownSec = 1
	cfg.TargetLaps = 0
	cfg.TimeLimitSec = 120
	rs := eng.ConfigureAndGenerateRace(cfg, true)
	if len(rs.Heats) == 0 || len(rs.Heats[0].Seats) == 0 {
		t.Fatalf("expected generated heat with seated pilot")
	}
	heatID := rs.Heats[0].ID
	pilotSlot := rs.Heats[0].Seats[0].PilotSlotIndex

	if _, err := eng.RaceControlAction("start", heatID); err != nil {
		t.Fatalf("start heat: %v", err)
	}
	eng.AdvanceVirtualClockUs(2_000_000)
	eng.TickRaceClock()

	for len(cl.ch) > 0 {
		<-cl.ch
	}

	slowSub.armed.Store(true)

	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		eng.AdvanceVirtualClockUs(15_000_000)
		if _, err := eng.MarshalPilotAction(tracker.RaceMarshalPayload{
			HeatID:         heatID,
			PilotSlotIndex: pilotSlot,
			Action:         "add_lap",
		}); err != nil {
			t.Errorf("add_lap failed: %v", err)
		}
	}()

	select {
	case <-slowSub.entered:
	case <-time.After(3 * time.Second):
		t.Fatalf("timed out waiting for add_lap to enter slowSub.OnRaceUpdated")
	}

	// Stop the heat on a concurrent goroutine while Goroutine A is paused right before
	// engineStreamForwarder.OnRaceUpdated with a stale "running" state parameter!
	if _, err := eng.RaceControlAction("stop", heatID); err != nil {
		t.Fatalf("stop heat: %v", err)
	}
	close(slowSub.release)
	wg.Wait()

	var lastHeatState domain.HeatState
	sawFinished := false
	for len(cl.ch) > 0 {
		msg := <-cl.ch
		if msg.msgType != websocket.MessageText {
			continue
		}
		var env struct {
			Type    string `json:"type"`
			Payload struct {
				RaceState domain.RaceTournamentState `json:"raceState"`
			} `json:"payload"`
		}
		if err := json.Unmarshal(msg.data, &env); err != nil || env.Type != "race" {
			continue
		}
		if len(env.Payload.RaceState.Heats) > 0 {
			st := env.Payload.RaceState.Heats[0].State
			if st == domain.HeatFinished {
				sawFinished = true
			}
			if sawFinished && st == domain.HeatRunning {
				t.Fatalf("WebSocket stream reverted heat %s from finished back to running!", heatID)
			}
			lastHeatState = st
		}
	}
	if !sawFinished || lastHeatState != domain.HeatFinished {
		t.Fatalf("expected final streamed heat state to be finished, got %q (sawFinished=%v)", lastHeatState, sawFinished)
	}
}
