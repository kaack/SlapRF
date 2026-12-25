package tracker

import (
	"testing"

	"slaprf/internal/domain"
)

type captureRaceSub struct {
	events []*domain.RaceAnnouncement
}

func (c *captureRaceSub) OnTelemetryFrame(domain.TimerTelemetryFrame)                {}
func (c *captureRaceSub) OnGateCrossing(domain.GateCrossingEvent)                    {}
func (c *captureRaceSub) OnDetectionFiltered(domain.FilteredDetection)               {}
func (c *captureRaceSub) OnLapCompleted(domain.LapRecord, []domain.PilotTrackSummary) {}
func (c *captureRaceSub) OnConfigUpdated([]domain.PilotSlot, []domain.TrackGate)     {}
func (c *captureRaceSub) OnRaceUpdated(_ domain.RaceTournamentState, _ domain.EventManagerState, ann *domain.RaceAnnouncement) {
	if ann != nil {
		cp := *ann
		c.events = append(c.events, &cp)
	}
}

func TestPilotReadyAndRadioEventsPublishToEngineRaceStream(t *testing.T) {
	eng := NewEngine()
	sub := &captureRaceSub{}
	eng.Subscribe(sub)

	if !eng.SetPilotSeatReady("W1-1", 2, true) {
		t.Fatalf("expected first SetPilotSeatReady(true) to report changed=true")
	}
	// Duplicate call with same state is idempotent (no duplicate stream spam)
	if eng.SetPilotSeatReady("W1-1", 2, true) {
		t.Fatalf("expected duplicate SetPilotSeatReady(true) to report changed=false")
	}
	if !eng.IsPilotSeatReady("W1-1", 2) || !eng.PilotReadySeatsSnapshot()["W1-1:2"] {
		t.Fatalf("expected W1-1:2 marked ready in engine snapshot")
	}
	if len(sub.events) != 1 || sub.events[0].Kind != "pilot_ready" || sub.events[0].HeatID != "W1-1" || sub.events[0].SlotIndex != 2 {
		t.Fatalf("expected 1 pilot_ready stream event, got %+v", sub.events)
	}

	if !eng.SetPilotSeatReady("W1-1", 2, false) {
		t.Fatalf("expected SetPilotSeatReady(false) to report changed=true")
	}
	if eng.IsPilotSeatReady("W1-1", 2) {
		t.Fatalf("expected W1-1:2 cleared")
	}
	if len(sub.events) != 2 || sub.events[1].Kind != "pilot_unready" {
		t.Fatalf("expected pilot_unready stream event, got %+v", sub.events)
	}

	eng.PublishRadioRaceEvent("pilot_queued", "OQ-3", 2, "")
	if len(sub.events) != 3 || sub.events[2].Kind != "pilot_queued" || sub.events[2].HeatID != "OQ-3" {
		t.Fatalf("expected pilot_queued stream event, got %+v", sub.events)
	}

	// Clearing ready state for a heat on Re-run (reset) removes only that heat's seats.
	eng.SetPilotSeatReady("W1-1", 1, true)
	eng.SetPilotSeatReady("W1-1", 2, true)
	eng.SetPilotSeatReady("W1-2", 3, true)
	eng.mu.Lock()
	eng.clearPilotReadyForHeatLocked("W1-1")
	eng.mu.Unlock()
	if eng.IsPilotSeatReady("W1-1", 1) || eng.IsPilotSeatReady("W1-1", 2) {
		t.Fatalf("expected W1-1 pilot ready flags cleared after heat reset")
	}
	if !eng.IsPilotSeatReady("W1-2", 3) {
		t.Fatalf("expected W1-2 pilot ready flag preserved when clearing W1-1")
	}
}
