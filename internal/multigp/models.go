package multigp

import (
	"bytes"
	"encoding/json"
	"math"
	"strconv"
	"strings"
)

// MultiGP ScoringFormat constants (MultiGP WebService v1.0.4).
const (
	ScoringAggregateLaps       = 0 // Aggregate Laps / Points
	ScoringFastestLap          = 1 // Fastest Single Lap
	ScoringFastest3Consecutive = 2 // Fastest 3 Consecutive Laps
	ScoringFastest2Consecutive = 6 // Fastest 2 Consecutive Laps
)

func parseFlexString(raw json.RawMessage) string {
	raw = bytes.TrimSpace(raw)
	if len(raw) == 0 || bytes.Equal(raw, []byte("null")) {
		return ""
	}
	if raw[0] == '"' {
		var s string
		if err := json.Unmarshal(raw, &s); err == nil {
			return s
		}
	}
	var b bool
	if err := json.Unmarshal(raw, &b); err == nil {
		if b {
			return "1"
		}
		return "0"
	}
	var f float64
	if err := json.Unmarshal(raw, &f); err == nil {
		if f == math.Trunc(f) {
			return strconv.FormatInt(int64(f), 10)
		}
		return strconv.FormatFloat(f, 'f', -1, 64)
	}
	return strings.Trim(string(raw), `"`)
}

func parseFlexInt(raw json.RawMessage) int {
	raw = bytes.TrimSpace(raw)
	if len(raw) == 0 || bytes.Equal(raw, []byte("null")) {
		return 0
	}
	var n int
	if err := json.Unmarshal(raw, &n); err == nil {
		return n
	}
	var b bool
	if err := json.Unmarshal(raw, &b); err == nil {
		if b {
			return 1
		}
		return 0
	}
	var f float64
	if err := json.Unmarshal(raw, &f); err == nil {
		return int(math.Round(f))
	}
	s := strings.TrimSpace(parseFlexString(raw))
	if s == "" || strings.EqualFold(s, "null") || strings.EqualFold(s, "none") || strings.EqualFold(s, "false") {
		return 0
	}
	if strings.EqualFold(s, "true") {
		return 1
	}
	if v, err := strconv.Atoi(s); err == nil {
		return v
	}
	if fv, err := strconv.ParseFloat(s, 64); err == nil {
		return int(math.Round(fv))
	}
	return 0
}

func parseFlexFloat(raw json.RawMessage) float64 {
	raw = bytes.TrimSpace(raw)
	if len(raw) == 0 || bytes.Equal(raw, []byte("null")) {
		return 0
	}
	var f float64
	if err := json.Unmarshal(raw, &f); err == nil {
		return f
	}
	var b bool
	if err := json.Unmarshal(raw, &b); err == nil {
		if b {
			return 1
		}
		return 0
	}
	s := strings.TrimSpace(parseFlexString(raw))
	if s == "" || strings.EqualFold(s, "null") || strings.EqualFold(s, "none") {
		return 0
	}
	if fv, err := strconv.ParseFloat(s, 64); err == nil {
		return fv
	}
	return 0
}

func parseFlexBool(raw json.RawMessage) bool {
	raw = bytes.TrimSpace(raw)
	if len(raw) == 0 || bytes.Equal(raw, []byte("null")) {
		return false
	}
	var b bool
	if err := json.Unmarshal(raw, &b); err == nil {
		return b
	}
	return parseFlexInt(raw) != 0
}

// FindChapterResponse is returned by POST /chapter/findChapterFromApiKey.
type FindChapterResponse struct {
	Status            bool   `json:"status"`
	StatusDescription string `json:"statusDescription,omitempty"`
	ChapterID         int    `json:"chapterId,omitempty"`
	ChapterName       string `json:"chapterName,omitempty"`
}

func (r *FindChapterResponse) UnmarshalJSON(data []byte) error {
	var m map[string]json.RawMessage
	if err := json.Unmarshal(data, &m); err != nil {
		return err
	}
	r.Status = parseFlexBool(m["status"])
	r.StatusDescription = parseFlexString(m["statusDescription"])
	r.ChapterID = parseFlexInt(m["chapterId"])
	r.ChapterName = parseFlexString(m["chapterName"])
	return nil
}

// RaceSummary is one row in POST /race/list or POST /race/listForChapter.
type RaceSummary struct {
	ID                        string `json:"id"`
	Name                      string `json:"name"`
	StartDate                 string `json:"startDate,omitempty"`
	Status                    string `json:"status,omitempty"`
	RaceClassString           string `json:"raceClassString,omitempty"`
	ChapterID                 string `json:"chapterId,omitempty"`
	ChapterName               string `json:"chapterName,omitempty"`
	ScoringFormat             int    `json:"scoringFormat"`
	DisableSlotAutoPopulation int    `json:"disableSlotAutoPopulation"`
	PilotCount                int    `json:"pilotCount"`
	CycleCount                int    `json:"cycleCount"`
}

func (r *RaceSummary) UnmarshalJSON(data []byte) error {
	var m map[string]json.RawMessage
	if err := json.Unmarshal(data, &m); err != nil {
		return err
	}
	r.ID = parseFlexString(m["id"])
	r.Name = parseFlexString(m["name"])
	r.StartDate = parseFlexString(m["startDate"])
	r.Status = parseFlexString(m["status"])
	r.RaceClassString = parseFlexString(m["raceClassString"])
	r.ChapterID = parseFlexString(m["chapterId"])
	r.ChapterName = parseFlexString(m["chapterName"])
	r.ScoringFormat = parseFlexInt(m["scoringFormat"])
	r.DisableSlotAutoPopulation = parseFlexInt(m["disableSlotAutoPopulation"])
	pc := parseFlexInt(m["pilotCount"])
	if pc == 0 {
		pc = parseFlexInt(m["entryCount"])
	}
	if pc == 0 {
		pc = parseFlexInt(m["raceEntryCount"])
	}
	if pc == 0 {
		pc = parseFlexInt(m["participantCount"])
	}
	r.PilotCount = pc
	cc := parseFlexInt(m["cycleCount"])
	if cc == 0 {
		cc = parseFlexInt(m["roundCount"])
	}
	r.CycleCount = cc
	return nil
}

// ListForChapterResponse is returned by POST /race/list and POST /race/listForChapter.
type ListForChapterResponse struct {
	Status            bool          `json:"status"`
	StatusDescription string        `json:"statusDescription,omitempty"`
	Data              []RaceSummary `json:"data"`
}

// RaceEntry represents a pilot registered in a MultiGP race (`data.entries[]`).
type RaceEntry struct {
	PilotID     int    `json:"pilotId"`
	UserName    string `json:"userName"`
	FirstName   string `json:"firstName,omitempty"`
	LastName    string `json:"lastName,omitempty"`
	DisplayName string `json:"displayName,omitempty"`
	Phonetic    string `json:"phonetic,omitempty"`
	Band        string `json:"band,omitempty"`
	Channel     string `json:"channel,omitempty"`
	Frequency   int    `json:"frequency,omitempty"`
}

func (e *RaceEntry) UnmarshalJSON(data []byte) error {
	var m map[string]json.RawMessage
	if err := json.Unmarshal(data, &m); err != nil {
		return err
	}
	e.PilotID = parseFlexInt(m["pilotId"])
	if e.PilotID == 0 {
		e.PilotID = parseFlexInt(m["id"])
	}
	e.UserName = parseFlexString(m["userName"])
	if e.UserName == "" {
		e.UserName = parseFlexString(m["pilotUserName"])
	}
	e.FirstName = parseFlexString(m["firstName"])
	e.LastName = parseFlexString(m["lastName"])
	e.DisplayName = parseFlexString(m["displayName"])
	if e.DisplayName == "" {
		e.DisplayName = parseFlexString(m["pilotName"])
	}
	e.Phonetic = parseFlexString(m["phonetic"])
	e.Band = parseFlexString(m["band"])
	e.Channel = parseFlexString(m["channel"])
	e.Frequency = parseFlexInt(m["frequency"])
	return nil
}

// HeatEntry represents one pilot slot in a scheduled MultiGP heat (`rounds[].heats[].entries[]`),
// including any synced `assignSlot` timing results.
type HeatEntry struct {
	Slot                        int     `json:"slot"` // 1..8
	PilotID                     int     `json:"pilotId"`
	UserName                    string  `json:"userName,omitempty"`
	Band                        string  `json:"band,omitempty"`
	Channel                     string  `json:"channel,omitempty"`
	Frequency                   int     `json:"frequency,omitempty"`
	Score                       float64 `json:"score,omitempty"`
	TotalLaps                   int     `json:"totalLaps,omitempty"`
	TotalTime                   float64 `json:"totalTime,omitempty"`
	FastestLapTime              float64 `json:"fastestLapTime,omitempty"`
	Fastest2ConsecutiveLapsTime float64 `json:"fastest2ConsecutiveLapsTime,omitempty"`
	Fastest3ConsecutiveLapsTime float64 `json:"fastest3ConsecutiveLapsTime,omitempty"`
	SyncedAt                    string  `json:"syncedAt,omitempty"`
}

func (e *HeatEntry) UnmarshalJSON(data []byte) error {
	var m map[string]json.RawMessage
	if err := json.Unmarshal(data, &m); err != nil {
		return err
	}
	e.Slot = parseFlexInt(m["slot"])
	if e.Slot == 0 {
		e.Slot = parseFlexInt(m["groupSlot"])
	}
	e.PilotID = parseFlexInt(m["pilotId"])
	e.UserName = parseFlexString(m["userName"])
	if e.UserName == "" {
		e.UserName = parseFlexString(m["displayName"])
	}
	e.Band = parseFlexString(m["band"])
	e.Channel = parseFlexString(m["channel"])
	e.Frequency = parseFlexInt(m["frequency"])
	e.Score = parseFlexFloat(m["score"])
	e.TotalLaps = parseFlexInt(m["totalLaps"])
	e.TotalTime = parseFlexFloat(m["totalTime"])
	e.FastestLapTime = parseFlexFloat(m["fastestLapTime"])
	if e.FastestLapTime == 0 {
		e.FastestLapTime = parseFlexFloat(m["fastestLap"])
	}
	e.Fastest2ConsecutiveLapsTime = parseFlexFloat(m["fastest2ConsecutiveLapsTime"])
	if e.Fastest2ConsecutiveLapsTime == 0 {
		e.Fastest2ConsecutiveLapsTime = parseFlexFloat(m["fastest2Laps"])
	}
	e.Fastest3ConsecutiveLapsTime = parseFlexFloat(m["fastest3ConsecutiveLapsTime"])
	if e.Fastest3ConsecutiveLapsTime == 0 {
		e.Fastest3ConsecutiveLapsTime = parseFlexFloat(m["fastest3Laps"])
	}
	e.SyncedAt = parseFlexString(m["syncedAt"])
	return nil
}

// ScheduleHeat represents one heat inside a MultiGP round.
type ScheduleHeat struct {
	HeatNumber int         `json:"heatNumber"` // 1..H
	Name       string      `json:"name"`
	Entries    []HeatEntry `json:"entries"`
}

func (h *ScheduleHeat) UnmarshalJSON(data []byte) error {
	var m map[string]json.RawMessage
	if err := json.Unmarshal(data, &m); err != nil {
		return err
	}
	h.HeatNumber = parseFlexInt(m["heatNumber"])
	h.Name = parseFlexString(m["name"])
	if rawEntries := bytes.TrimSpace(m["entries"]); len(rawEntries) > 0 && rawEntries[0] == '[' {
		if err := json.Unmarshal(rawEntries, &h.Entries); err != nil {
			return err
		}
	}
	return nil
}

// ScheduleRound represents one round (`cycle`) inside a MultiGP race schedule.
type ScheduleRound struct {
	RoundNumber  int            `json:"roundNumber"` // 1..R
	CurrentRound int            `json:"currentRound,omitempty"`
	RoundType    int            `json:"roundType,omitempty"`
	Name         string         `json:"name"`
	IsZippyQ     bool           `json:"isZippyQ,omitempty"`
	Heats        []ScheduleHeat `json:"heats"`
}

func (r *ScheduleRound) UnmarshalJSON(data []byte) error {
	var m map[string]json.RawMessage
	if err := json.Unmarshal(data, &m); err != nil {
		return err
	}
	r.RoundNumber = parseFlexInt(m["roundNumber"])
	r.CurrentRound = parseFlexInt(m["currentRound"])
	if r.RoundNumber == 0 && r.CurrentRound > 0 {
		r.RoundNumber = r.CurrentRound
	}
	r.RoundType = parseFlexInt(m["roundType"])
	r.Name = parseFlexString(m["name"])
	r.IsZippyQ = parseFlexBool(m["isZippyQ"])
	if rawHeats := bytes.TrimSpace(m["heats"]); len(rawHeats) > 0 && rawHeats[0] == '[' {
		if err := json.Unmarshal(rawHeats, &r.Heats); err != nil {
			return err
		}
	}
	return nil
}

// RaceSchedule wraps `rounds` inside `RaceViewData`.
type RaceSchedule struct {
	Rounds []ScheduleRound `json:"rounds"`
}

func (s *RaceSchedule) UnmarshalJSON(data []byte) error {
	trimmed := bytes.TrimSpace(data)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) || bytes.Equal(trimmed, []byte("[]")) {
		s.Rounds = nil
		return nil
	}
	if trimmed[0] == '[' {
		return json.Unmarshal(trimmed, &s.Rounds)
	}
	var m map[string]json.RawMessage
	if err := json.Unmarshal(trimmed, &m); err != nil {
		return err
	}
	if rawRounds := bytes.TrimSpace(m["rounds"]); len(rawRounds) > 0 && rawRounds[0] == '[' {
		return json.Unmarshal(rawRounds, &s.Rounds)
	}
	s.Rounds = nil
	return nil
}

// OverallResultEntry represents one podium/final placement pushed via `captureOverallRaceResult`.
type OverallResultEntry struct {
	OrderNumber int    `json:"orderNumber"` // 1 = 1st place
	PilotID     int    `json:"pilotId"`
	UserName    string `json:"userName,omitempty"`
}

func (o *OverallResultEntry) UnmarshalJSON(data []byte) error {
	var m map[string]json.RawMessage
	if err := json.Unmarshal(data, &m); err != nil {
		return err
	}
	o.OrderNumber = parseFlexInt(m["orderNumber"])
	o.PilotID = parseFlexInt(m["pilotId"])
	o.UserName = parseFlexString(m["userName"])
	return nil
}

// RaceViewData is the full race payload returned by POST /race/view?id={raceId}.
type RaceViewData struct {
	ID                        int                  `json:"id"`
	Name                      string               `json:"name"`
	StartDate                 string               `json:"startDate,omitempty"`
	Status                    string               `json:"status,omitempty"`
	ChapterID                 int                  `json:"chapterId"`
	ChapterName               string               `json:"chapterName"`
	RaceType                  int                  `json:"raceType"`
	ScoringFormat             int                  `json:"scoringFormat"`
	ScoringDisabled           int                  `json:"scoringDisabled"`
	DisableSlotAutoPopulation int                  `json:"disableSlotAutoPopulation"` // 0 = Controlled, 1 = ZippyQ
	AutoQueueZippyQ           bool                 `json:"autoQueueZippyQ,omitempty"`
	CycleCount                int                  `json:"cycleCount"`
	MaxLaps                   int                  `json:"maxLaps"`
	RaceTimeSec               int                  `json:"raceTimeSec"`
	Entries                   []RaceEntry          `json:"entries"`
	Schedule                  RaceSchedule         `json:"schedule"`
	OverallResults            []OverallResultEntry `json:"overallResults,omitempty"`
	OverallSyncedAt           string               `json:"overallSyncedAt,omitempty"`
}

func (v *RaceViewData) UnmarshalJSON(data []byte) error {
	var m map[string]json.RawMessage
	if err := json.Unmarshal(data, &m); err != nil {
		return err
	}
	v.ID = parseFlexInt(m["id"])
	v.Name = parseFlexString(m["name"])
	v.StartDate = parseFlexString(m["startDate"])
	v.Status = parseFlexString(m["status"])
	v.ChapterID = parseFlexInt(m["chapterId"])
	v.ChapterName = parseFlexString(m["chapterName"])
	v.RaceType = parseFlexInt(m["raceType"])
	v.ScoringFormat = parseFlexInt(m["scoringFormat"])
	v.ScoringDisabled = parseFlexInt(m["scoringDisabled"])
	v.DisableSlotAutoPopulation = parseFlexInt(m["disableSlotAutoPopulation"])
	v.AutoQueueZippyQ = parseFlexBool(m["autoQueueZippyQ"])
	v.CycleCount = parseFlexInt(m["cycleCount"])
	v.MaxLaps = parseFlexInt(m["maxLaps"])
	v.RaceTimeSec = parseFlexInt(m["raceTimeSec"])
	if v.RaceTimeSec == 0 {
		v.RaceTimeSec = parseFlexInt(m["targetTime"])
	}
	if rawEntries := bytes.TrimSpace(m["entries"]); len(rawEntries) > 0 && rawEntries[0] == '[' {
		if err := json.Unmarshal(rawEntries, &v.Entries); err != nil {
			return err
		}
	}
	if rawSched, ok := m["schedule"]; ok {
		if err := json.Unmarshal(rawSched, &v.Schedule); err != nil {
			return err
		}
	} else if rawRounds := bytes.TrimSpace(m["rounds"]); len(rawRounds) > 0 && rawRounds[0] == '[' {
		if err := json.Unmarshal(rawRounds, &v.Schedule.Rounds); err != nil {
			return err
		}
	}
	if rawOverall := bytes.TrimSpace(m["overallResults"]); len(rawOverall) > 0 && rawOverall[0] == '[' {
		if err := json.Unmarshal(rawOverall, &v.OverallResults); err != nil {
			return err
		}
	}
	v.OverallSyncedAt = parseFlexString(m["overallSyncedAt"])
	return nil
}

// RaceViewResponse is returned by POST /race/view.
type RaceViewResponse struct {
	Status            bool         `json:"status"`
	StatusDescription string       `json:"statusDescription,omitempty"`
	Data              RaceViewData `json:"data"`
}

// AdditionalRoundsResponse is returned by POST /race/getAdditionalRounds.
type AdditionalRoundsResponse struct {
	Status            bool         `json:"status"`
	StatusDescription string       `json:"statusDescription,omitempty"`
	CycleCount        int          `json:"cycleCount"`
	Data              RaceSchedule `json:"data"`
}

// AssignSlotData is the inner `data` object sent to PUT/POST /race/assignslot.
type AssignSlotData struct {
	PilotID                     int     `json:"pilotId"`
	PilotCallsign               string  `json:"pilotCallsign,omitempty"`
	Score                       float64 `json:"score"`
	TotalLaps                   int     `json:"totalLaps"`
	TotalTime                   float64 `json:"totalTime"`
	FastestLapTime              float64 `json:"fastestLapTime"`
	Fastest2ConsecutiveLapsTime float64 `json:"fastest2ConsecutiveLapsTime"`
	Fastest3ConsecutiveLapsTime float64 `json:"fastest3ConsecutiveLapsTime"`
}

func (d *AssignSlotData) UnmarshalJSON(data []byte) error {
	var m map[string]json.RawMessage
	if err := json.Unmarshal(data, &m); err != nil {
		return err
	}
	d.PilotID = parseFlexInt(m["pilotId"])
	d.PilotCallsign = parseFlexString(m["pilotCallsign"])
	d.Score = parseFlexFloat(m["score"])
	d.TotalLaps = parseFlexInt(m["totalLaps"])
	d.TotalTime = parseFlexFloat(m["totalTime"])
	d.FastestLapTime = parseFlexFloat(m["fastestLapTime"])
	if d.FastestLapTime == 0 {
		d.FastestLapTime = parseFlexFloat(m["fastestLap"])
	}
	d.Fastest2ConsecutiveLapsTime = parseFlexFloat(m["fastest2ConsecutiveLapsTime"])
	if d.Fastest2ConsecutiveLapsTime == 0 {
		d.Fastest2ConsecutiveLapsTime = parseFlexFloat(m["fastest2Laps"])
	}
	d.Fastest3ConsecutiveLapsTime = parseFlexFloat(m["fastest3ConsecutiveLapsTime"])
	if d.Fastest3ConsecutiveLapsTime == 0 {
		d.Fastest3ConsecutiveLapsTime = parseFlexFloat(m["fastest3Laps"])
	}
	return nil
}

// AssignSlotRequest is the request body for PUT/POST /race/assignslot.
type AssignSlotRequest struct {
	APIKey string         `json:"apiKey"`
	Data   AssignSlotData `json:"data"`
}

// CaptureOverallData is the inner `data` object sent to PUT/POST /race/captureOverallRaceResult.
type CaptureOverallData struct {
	RaceID         int                  `json:"raceId"`
	BracketResults []OverallResultEntry `json:"bracketResults"`
}

func (c *CaptureOverallData) UnmarshalJSON(data []byte) error {
	var m map[string]json.RawMessage
	if err := json.Unmarshal(data, &m); err != nil {
		return err
	}
	c.RaceID = parseFlexInt(m["raceId"])
	if rawRes := bytes.TrimSpace(m["bracketResults"]); len(rawRes) > 0 && rawRes[0] == '[' {
		if err := json.Unmarshal(rawRes, &c.BracketResults); err != nil {
			return err
		}
	}
	return nil
}

// CaptureOverallRequest is the request body for PUT/POST /race/captureOverallRaceResult?id={raceId}.
type CaptureOverallRequest struct {
	APIKey string             `json:"apiKey"`
	Data   CaptureOverallData `json:"data"`
}

// GenericStatusResponse is the standard MultiGP status envelope.
type GenericStatusResponse struct {
	Status            bool   `json:"status"`
	StatusDescription string `json:"statusDescription,omitempty"`
}
