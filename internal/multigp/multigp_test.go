package multigp_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"slaprf/internal/domain"
	"slaprf/internal/multigp"
)

func TestComputeSeatMetricsHonorsInvalidatedLapsAndDQ(t *testing.T) {
	// 1. Scratched numbered lap (`LapNumber: 3, Invalidated: true`) must break consecutive streaks:
	//    L1 (13.5s) and L2 (12.1s) form a valid 2-lap streak (25.6s), while L3 breaks L1..L4 so
	//    there is NO valid 3-consecutive window!
	seat := domain.HeatSeat{
		PilotSlotIndex: 1,
		Status:         domain.PilotHeatFinished,
		Position:       1,
		Points:         10,
		Laps: []domain.HeatLap{
			{LapNumber: 0, SplitTimeSec: 1.420},
			{LapNumber: 1, SplitTimeSec: 13.500},
			{LapNumber: 2, SplitTimeSec: 12.100},
			{LapNumber: 3, SplitTimeSec: 11.800, Invalidated: true}, // scratched missed-gate lap!
			{LapNumber: 4, SplitTimeSec: 12.400},
		},
	}
	m := multigp.ComputeSeatMetrics(seat, false)
	if m.TotalLaps != 3 {
		t.Fatalf("expected 3 valid laps, got %d", m.TotalLaps)
	}
	if m.FastestLapTime != 12.1 {
		t.Fatalf("expected fastest valid lap 12.100, got %.3f", m.FastestLapTime)
	}
	if m.Fastest2ConsecutiveLapsTime != 25.6 {
		t.Fatalf("expected fastest 2 consecutive valid laps 25.600 (L1 13.5 + L2 12.1), got %.3f", m.Fastest2ConsecutiveLapsTime)
	}
	if m.Fastest3ConsecutiveLapsTime != 0 {
		t.Fatalf("expected fastest 3 consecutive valid laps 0 (broken by scratched L3), got %.3f", m.Fastest3ConsecutiveLapsTime)
	}
	if m.Score != 10 {
		t.Fatalf("expected score 10, got %.1f", m.Score)
	}

	// 2. Ignored false-trigger crossing (`LapNumber: -1, Invalidated: true`) merged into healed L3
	//    must NOT break the L1 + L2 + L3 consecutive streak!
	seatMerged := domain.HeatSeat{
		PilotSlotIndex: 1,
		Status:         domain.PilotHeatFinished,
		Position:       1,
		Points:         10,
		Laps: []domain.HeatLap{
			{LapNumber: 0, SplitTimeSec: 1.420},
			{LapNumber: 1, SplitTimeSec: 13.500},
			{LapNumber: 2, SplitTimeSec: 12.100},
			{LapNumber: -1, SplitTimeSec: 4.000, Invalidated: true}, // ignored mid-lap RF spike
			{LapNumber: 3, SplitTimeSec: 12.400},                    // healed full lap
		},
	}
	mMerged := multigp.ComputeSeatMetrics(seatMerged, false)
	if mMerged.Fastest2ConsecutiveLapsTime != 24.5 || mMerged.Fastest3ConsecutiveLapsTime != 38.0 {
		t.Fatalf("expected ignored crossing (-1) not to break consecutive streak (24.5 / 38.0), got %.3f / %.3f", mMerged.Fastest2ConsecutiveLapsTime, mMerged.Fastest3ConsecutiveLapsTime)
	}

	seat.Status = domain.PilotHeatDQ
	dqM := multigp.ComputeSeatMetrics(seat, false)
	if dqM.TotalLaps != 0 || dqM.Score != 0 {
		t.Fatalf("expected zeroed metrics for DQ pilot, got %+v", dqM)
	}
}

func TestSimBackendWebServiceLifecycle(t *testing.T) {
	sim := multigp.NewSimBackend()

	call := func(subPath, query string, body any) *httptest.ResponseRecorder {
		raw, _ := json.Marshal(body)
		url := "/v1/sim/multigp/" + subPath
		if query != "" {
			url += "?" + query
		}
		req := httptest.NewRequest(http.MethodPost, url, bytes.NewReader(raw))
		rec := httptest.NewRecorder()
		sim.ServeWebServiceHTTP(rec, req, subPath)
		return rec
	}

	// 1. Verify API key
	r1 := call("chapter/findChapterFromApiKey", "", map[string]any{"apiKey": multigp.DefaultSimAPIKey})
	if r1.Code != http.StatusOK {
		t.Fatalf("findChapter failed: %d %s", r1.Code, r1.Body.String())
	}
	var chResp multigp.FindChapterResponse
	_ = json.Unmarshal(r1.Body.Bytes(), &chResp)
	if !chResp.Status || chResp.ChapterName != "Bay Area FPV" {
		t.Fatalf("unexpected chapter response: %+v", chResp)
	}

	// 2. Push assignSlot result & captureOverallRaceResult
	r2 := call("race/assignSlot", "id=501&cycle=1&heat=1&slot=1", multigp.AssignSlotRequest{
		APIKey: multigp.DefaultSimAPIKey,
		Data: multigp.AssignSlotData{
			PilotID:                     1001,
			Score:                       6,
			TotalLaps:                   3,
			TotalTime:                   37.42,
			FastestLapTime:              12.11,
			Fastest2ConsecutiveLapsTime: 24.55,
			Fastest3ConsecutiveLapsTime: 37.42,
		},
	})
	if r2.Code != http.StatusOK {
		t.Fatalf("assignSlot failed: %d %s", r2.Code, r2.Body.String())
	}

	r3 := call("race/captureOverallRaceResult", "id=501", multigp.CaptureOverallRequest{
		APIKey: multigp.DefaultSimAPIKey,
		Data: multigp.CaptureOverallData{
			RaceID: 501,
			BracketResults: []multigp.OverallResultEntry{
				{OrderNumber: 1, PilotID: 1001},
				{OrderNumber: 2, PilotID: 1002},
			},
		},
	})
	if r3.Code != http.StatusOK {
		t.Fatalf("captureOverallRaceResult failed: %d %s", r3.Code, r3.Body.String())
	}

	// 3. Queue ZippyQ round on race 502 and pull getAdditionalRounds
	_, err := sim.ApplyAdminAction(multigp.SimAdminAction{Action: "queue-zippyq", RaceID: 502})
	if err != nil {
		t.Fatalf("queue-zippyq failed: %v", err)
	}
	r4 := call("race/getAdditionalRounds", "id=502&startFromRound=3", map[string]any{"apiKey": multigp.DefaultSimAPIKey})
	var addResp multigp.AdditionalRoundsResponse
	_ = json.Unmarshal(r4.Body.Bytes(), &addResp)
	if !addResp.Status || len(addResp.Data.Rounds) != 1 || addResp.Data.Rounds[0].RoundNumber != 3 {
		t.Fatalf("unexpected getAdditionalRounds: %+v", addResp)
	}

	// 4. Verify ZippyQ check-in & line-up + schedule editing actions
	st, err := sim.ApplyAdminAction(multigp.SimAdminAction{Action: "sim-zippyq-checkin", RaceID: 502})
	if err != nil {
		t.Fatalf("sim-zippyq-checkin failed: %v", err)
	}
	if len(st.Races[1].Entries) != 7 {
		t.Fatalf("expected 7 checked-in pilots after checkin, got %d", len(st.Races[1].Entries))
	}
	st, err = sim.ApplyAdminAction(multigp.SimAdminAction{Action: "sim-zippyq-lineup", RaceID: 502})
	if err != nil {
		t.Fatalf("sim-zippyq-lineup failed: %v", err)
	}
	// Round 2 originally had 2 occupied seats (FAERRY..BigRamon in R1, Red5 & SwampDog in R2); lining up fills seat 3 of Round 2!
	if st.Races[1].Schedule.Rounds[1].Heats[0].Entries[2].PilotID == 0 {
		t.Fatalf("expected Round 2 open seat 3 to be populated by line-up, got %+v", st.Races[1].Schedule.Rounds[1].Heats[0].Entries)
	}

	// Verify seat move/swap in race 501
	pA := st.Races[0].Schedule.Rounds[0].Heats[0].Entries[0].PilotID
	pB := st.Races[0].Schedule.Rounds[0].Heats[0].Entries[1].PilotID
	st, err = sim.ApplyAdminAction(multigp.SimAdminAction{
		Action:        "move-seat",
		RaceID:        501,
		FromRound:     1,
		FromHeat:      1,
		FromSeatIndex: 0,
		RoundNumber:   1,
		HeatNumber:    1,
		SeatIndex:     1,
	})
	if err != nil {
		t.Fatalf("move-seat failed: %v", err)
	}
	if st.Races[0].Schedule.Rounds[0].Heats[0].Entries[0].PilotID != pB ||
		st.Races[0].Schedule.Rounds[0].Heats[0].Entries[1].PilotID != pA {
		t.Fatalf("expected seats 0 and 1 to swap pilots")
	}

	// 5. Verify live MultiGP path-routed PUT `/race/assignslot/id/{id}/cycle/{cycle}/heat/{heat}/slot/{slot}`
	//    and `/race/list` endpoints.
	rawAssign, _ := json.Marshal(multigp.AssignSlotRequest{
		APIKey: multigp.DefaultSimAPIKey,
		Data: multigp.AssignSlotData{
			PilotID:                     1003,
			Score:                       10,
			TotalLaps:                   4,
			TotalTime:                   48.125,
			FastestLapTime:              11.5,
			Fastest2ConsecutiveLapsTime: 23.2,
			Fastest3ConsecutiveLapsTime: 35.1,
		},
	})
	putReq := httptest.NewRequest(http.MethodPut, "/v1/sim/multigp/race/assignslot/id/501/cycle/1/heat/1/slot/3", bytes.NewReader(rawAssign))
	putRec := httptest.NewRecorder()
	sim.ServeWebServiceHTTP(putRec, putReq, "race/assignslot/id/501/cycle/1/heat/1/slot/3")
	if putRec.Code != http.StatusOK {
		t.Fatalf("PUT assignslot path route failed: %d %s", putRec.Code, putRec.Body.String())
	}

	listRec := call("race/list", "currentPage=0&pageSize=25", map[string]any{
		"apiKey": multigp.DefaultSimAPIKey,
		"data":   map[string]any{"chapterId": 1042},
	})
	if listRec.Code != http.StatusOK {
		t.Fatalf("POST race/list failed: %d %s", listRec.Code, listRec.Body.String())
	}
	var listResp multigp.ListForChapterResponse
	if err := json.Unmarshal(listRec.Body.Bytes(), &listResp); err != nil || !listResp.Status || len(listResp.Data) < 3 {
		t.Fatalf("unexpected race/list response: err=%v %+v", err, listResp)
	}
}

func TestLiveMultiGPPHPJSONUnmarshaling(t *testing.T) {
	// Live MultiGP PHP/Yii responses encode numeric MySQL columns as strings, booleans or strings for
	// scoringDisabled, raceEntryCount instead of pilotCount, fastestLap/fastest2Laps/fastest3Laps on
	// heat entries, and currentRound on getAdditionalRounds.
	rawChapter := `{"status":true,"chapterId":"543","chapterName":"Bay Area Racing"}`
	var ch multigp.FindChapterResponse
	if err := json.Unmarshal([]byte(rawChapter), &ch); err != nil {
		t.Fatalf("unmarshal FindChapterResponse failed: %v", err)
	}
	if !ch.Status || ch.ChapterID != 543 || ch.ChapterName != "Bay Area Racing" {
		t.Fatalf("unexpected FindChapterResponse: %+v", ch)
	}

	rawList := `{
		"status": true,
		"data": [{
			"id": "32953",
			"name": "Sept 2026 Whoop Whoop",
			"startDate": "2026-09-29 05:30 pm",
			"status": "Open",
			"chapterId": "543",
			"chapterName": "Bay Area Racing",
			"scoringFormat": "2",
			"scoringDisabled": false,
			"disableSlotAutoPopulation": "1",
			"cycleCount": "42",
			"raceEntryCount": 12
		}]
	}`
	var lst multigp.ListForChapterResponse
	if err := json.Unmarshal([]byte(rawList), &lst); err != nil {
		t.Fatalf("unmarshal ListForChapterResponse failed: %v", err)
	}
	if len(lst.Data) != 1 || lst.Data[0].ScoringFormat != 2 || lst.Data[0].DisableSlotAutoPopulation != 1 || lst.Data[0].PilotCount != 12 || lst.Data[0].CycleCount != 42 {
		t.Fatalf("unexpected ListForChapterResponse item: %+v", lst.Data)
	}

	rawView := `{
		"status": true,
		"data": {
			"id": "32953",
			"name": "Sept 2026 Whoop Whoop",
			"chapterId": "543",
			"chapterName": "Bay Area Racing",
			"raceType": "0",
			"scoringFormat": "2",
			"scoringDisabled": "1",
			"disableSlotAutoPopulation": "1",
			"cycleCount": "42",
			"entries": [{
				"id": "405709",
				"pilotId": "18749",
				"userName": "Din",
				"frequency": null,
				"band": null,
				"channel": null
			}],
			"schedule": {
				"rounds": [{
					"name": "Round 1",
					"currentRound": "1",
					"roundType": "2",
					"heats": [{
						"name": "Race 3",
						"entries": [{
							"slot": 1,
							"pilotId": "18749",
							"userName": "Din",
							"frequency": 5658,
							"band": "R",
							"channel": "1",
							"score": "0",
							"totalLaps": null,
							"totalTime": null,
							"fastest3Laps": "49.6384",
							"fastest2Laps": "30.08",
							"fastestLap": "13.8639"
						}]
					}]
				}]
			}
		}
	}`
	var vw multigp.RaceViewResponse
	if err := json.Unmarshal([]byte(rawView), &vw); err != nil {
		t.Fatalf("unmarshal live RaceViewResponse failed: %v", err)
	}
	d := vw.Data
	if d.ID != 32953 || d.ChapterID != 543 || d.ScoringFormat != 2 || d.ScoringDisabled != 1 || d.DisableSlotAutoPopulation != 1 {
		t.Fatalf("unexpected RaceViewData scalars: %+v", d)
	}
	if len(d.Entries) != 1 || d.Entries[0].PilotID != 18749 || d.Entries[0].UserName != "Din" {
		t.Fatalf("unexpected RaceViewData entries: %+v", d.Entries)
	}
	if len(d.Schedule.Rounds) != 1 || d.Schedule.Rounds[0].RoundNumber != 1 {
		t.Fatalf("unexpected Schedule.Rounds: %+v", d.Schedule.Rounds)
	}
	he := d.Schedule.Rounds[0].Heats[0].Entries[0]
	if he.PilotID != 18749 || he.FastestLapTime != 13.8639 || he.Fastest2ConsecutiveLapsTime != 30.08 || he.Fastest3ConsecutiveLapsTime != 49.6384 {
		t.Fatalf("unexpected HeatEntry times: %+v", he)
	}

	// Verify PHP empty array `"schedule": []` unmarshals cleanly without error.
	var emptySchedView multigp.RaceViewData
	if err := json.Unmarshal([]byte(`{"id":"33326","name":"Empty","entries":null,"schedule":[]}`), &emptySchedView); err != nil {
		t.Fatalf("unmarshal PHP empty-array schedule failed: %v", err)
	}
	if emptySchedView.ID != 33326 || len(emptySchedView.Schedule.Rounds) != 0 {
		t.Fatalf("unexpected emptySchedView: %+v", emptySchedView)
	}
}
