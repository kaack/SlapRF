package tracker

import (
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"slaprf/internal/domain"
	"slaprf/internal/dsp"
	"slaprf/internal/elrsosd"
)

// PracticeEventSubscriber is an optional interface implemented by EventSubscribers (such as the
// WASM bridge) that want real-time PracticeManagerState updates.
type PracticeEventSubscriber interface {
	OnPracticeUpdated(state domain.PracticeManagerState)
}

// PracticeActionPayload represents a Practice Session CRUD, RF activation, or session pilot action.
type PracticeActionPayload struct {
	Action           string      `json:"action"` // "create_session" | "select_session" | "rename_session" | "set_session_tags" | "delete_session" | "start_session" | "resume_session" | "pause_session" | "stop_session" | "add_session_pilot" | "remove_session_pilot" | "set_session_pilot_channel" | "clear_session_laps" | "toggle_session_lap" | "set_pack_loop" | "seal_and_split_pack" | "set_training_verified"
	SessionID        string      `json:"sessionId,omitempty"`
	Name             string      `json:"name,omitempty"`
	Tags             []string    `json:"tags,omitempty"`
	DontSelect       bool        `json:"dontSelect,omitempty"`
	PreemptOngoing   bool        `json:"preemptOngoing,omitempty"`
	SlotIndex        int         `json:"slotIndex,omitempty"`
	Callsign         string      `json:"callsign,omitempty"`
	PhoneticName     string      `json:"phoneticName,omitempty"`
	Band               domain.Band `json:"band,omitempty"`
	Channel            uint8       `json:"channel,omitempty"`
	AllowSharedChannel bool        `json:"allowSharedChannel,omitempty"`
	LeaveUnassigned    bool        `json:"leaveUnassigned,omitempty"`
	LapID              uint64      `json:"lapId,omitempty"`
	PackLoopEnabled  *bool       `json:"packLoopEnabled,omitempty"`
	PackLoopQuietSec *int        `json:"packLoopQuietSec,omitempty"`
	TrainingVerified *bool       `json:"trainingVerified,omitempty"`
	DirectorRadioUID string      `json:"directorRadioUid,omitempty"`
}

func clonePracticeSession(s domain.PracticeSession) domain.PracticeSession {
	out := s
	out.Tags = append([]string(nil), s.Tags...)
	out.Pilots = append([]domain.PracticeSessionPilot(nil), s.Pilots...)
	out.TrackSnapshot = cloneTrackGates(s.TrackSnapshot)
	if s.Rules != nil {
		cp := s.Rules.Normalized()
		out.Rules = &cp
	}
	out.Laps = cloneLaps(s.Laps)
	out.Crossings = append([]domain.GateCrossingEvent(nil), s.Crossings...)
	out.Breaks = append([]domain.PracticeBreakMark(nil), s.Breaks...)
	out.Filtered = append([]domain.FilteredDetection(nil), s.Filtered...)
	out.TeacherHardNegs = append([]domain.TeacherNegativeMark(nil), s.TeacherHardNegs...)
	out.ManualDeletedCrossings = append([]domain.ManualDeletedCrossing(nil), s.ManualDeletedCrossings...)
	out.Summaries = make([]domain.PilotTrackSummary, len(s.Summaries))
	for i, sum := range s.Summaries {
		cp := sum
		cp.SectorStats = append([]domain.SectorBottleneckStat(nil), sum.SectorStats...)
		out.Summaries[i] = cp
	}
	return out
}

func clonePracticeManagerState(st domain.PracticeManagerState) domain.PracticeManagerState {
	out := domain.PracticeManagerState{
		Initialized:          st.Initialized,
		ActiveSessionID:      st.ActiveSessionID,
		SelectedSessionID:    st.SelectedSessionID,
		PackLoopEnabled:      st.PackLoopEnabled,
		PackLoopQuietSec:     st.PackLoopQuietSec,
		PackLoopQuietElapsed: st.PackLoopQuietElapsed,
		PackLoopState:        st.PackLoopState,
		LastSealedSessionID:  st.LastSealedSessionID,
		LastSealedLapCount:   st.LastSealedLapCount,
		Sessions:             make([]domain.PracticeSession, len(st.Sessions)),
	}
	for i, s := range st.Sessions {
		out.Sessions[i] = clonePracticeSession(s)
	}
	return out
}

func (e *Engine) findAnyOngoingRaceLocked() *domain.RaceTournamentState {
	if e.raceState.RaceID != "" && isRaceOngoing(&e.raceState) {
		return &e.raceState
	}
	for i := range e.eventState.Races {
		if isRaceOngoing(&e.eventState.Races[i]) {
			return &e.eventState.Races[i]
		}
	}
	return nil
}

func (e *Engine) findOtherOngoingRaceLocked(excludeRaceID string) *domain.RaceTournamentState {
	for i := range e.eventState.Races {
		r := &e.eventState.Races[i]
		if r.RaceID != "" && r.RaceID != excludeRaceID && isRaceOngoing(r) {
			return r
		}
	}
	return nil
}

func raceDisplayName(r *domain.RaceTournamentState) string {
	if r == nil {
		return "Race"
	}
	if n := strings.TrimSpace(r.Config.EventName); n != "" {
		return n
	}
	if r.RaceID != "" {
		return r.RaceID
	}
	return "Race"
}

func (e *Engine) ensurePracticeStateInitializedLocked() {
	now := nowISO()
	if !e.practiceState.Initialized {
		initPilots := make([]domain.PracticeSessionPilot, 0, domain.MaxPilotSlots)
		for _, p := range e.pilots {
			if !p.Enabled || len(initPilots) >= domain.MaxPilotSlots {
				continue
			}
			band := p.Band
			if band == 0 {
				band = domain.BandRaceband
			}
			freq := p.FrequencyMHz
			if freq == 0 && p.Channel > 0 {
				freq = domain.FrequencyForBandChannel(band, p.Channel)
			}
			initPilots = append(initPilots, domain.PracticeSessionPilot{
				SlotIndex:    p.SlotIndex,
				Callsign:     p.Callsign,
				PhoneticName: p.PhoneticName,
				Color:        p.Color,
				Band:         band,
				Channel:      p.Channel,
				FrequencyMHz: freq,
			})
		}

		isActive := e.findAnyOngoingRaceLocked() == nil && !e.isLiveRaceHeatActiveLocked() && e.raceArmed
		sessID := e.nextUniqueIDLocked("session")
		sess := domain.PracticeSession{
			SessionID:        sessID,
			Name:             "Open Practice",
			Tags:             []string{},
			Active:           isActive,
			CreatedAt:        now,
			UpdatedAt:        now,
			Pilots:           initPilots,
			TrackInitialized: true,
			TrackSnapshot:    e.snapshotOrderedGatesLocked(),
			Rules:            cloneTimingRulesPtr(nil, e.rules),
			Laps:             cloneLaps(e.laps),
			Crossings:        append([]domain.GateCrossingEvent(nil), e.crossings...),
			Filtered:         append([]domain.FilteredDetection(nil), e.filtered...),
		}
		sess.Summaries = e.computePracticeSessionSummariesLocked(&sess)

		activeID := ""
		if isActive {
			activeID = sessID
		}
		e.practiceState = domain.PracticeManagerState{
			Initialized:       true,
			ActiveSessionID:   activeID,
			SelectedSessionID: sessID,
			Sessions:          []domain.PracticeSession{sess},
		}
		return
	}

	if e.practiceState.Sessions == nil {
		e.practiceState.Sessions = []domain.PracticeSession{}
	}

	globalBySlot := make(map[int]domain.PilotSlot, len(e.pilots))
	for _, p := range e.pilots {
		globalBySlot[p.SlotIndex] = p
	}

	ongoingRace := e.findAnyOngoingRaceLocked() != nil || e.isLiveRaceHeatActiveLocked()
	foundActiveID := ""
	foundSelected := false

	for i := range e.practiceState.Sessions {
		s := &e.practiceState.Sessions[i]
		s.Tags = domain.NormalizeRaceTags(s.Tags)
		if s.Pilots == nil {
			s.Pilots = []domain.PracticeSessionPilot{}
		}
		if s.Laps == nil {
			s.Laps = []domain.LapRecord{}
		}
		if s.Crossings == nil {
			s.Crossings = []domain.GateCrossingEvent{}
		}
		if s.Filtered == nil {
			s.Filtered = []domain.FilteredDetection{}
		} else {
			validFiltered := s.Filtered[:0]
			for _, f := range s.Filtered {
				if f.Reason.IsValid() {
					validFiltered = append(validFiltered, f)
				}
			}
			s.Filtered = validFiltered
		}
		for pi := range s.Pilots {
			if gp, ok := globalBySlot[s.Pilots[pi].SlotIndex]; ok {
				s.Pilots[pi].Callsign = gp.Callsign
				s.Pilots[pi].PhoneticName = gp.PhoneticName
				if gp.Color != "" {
					s.Pilots[pi].Color = gp.Color
				}
			}
			if s.Pilots[pi].Band == 0 {
				s.Pilots[pi].Band = domain.BandRaceband
			}
			if s.Pilots[pi].Channel == 0 {
				s.Pilots[pi].FrequencyMHz = 0
			} else if s.Pilots[pi].FrequencyMHz == 0 {
				s.Pilots[pi].FrequencyMHz = domain.FrequencyForBandChannel(s.Pilots[pi].Band, s.Pilots[pi].Channel)
			}
		}

		if ongoingRace {
			s.Active = false
		} else if s.Active || (e.practiceState.ActiveSessionID != "" && s.SessionID == e.practiceState.ActiveSessionID) {
			if foundActiveID == "" {
				s.Active = true
				s.Paused = false
				foundActiveID = s.SessionID
			} else {
				s.Active = false
			}
		} else {
			s.Active = false
		}

		if s.SessionID == e.practiceState.SelectedSessionID {
			foundSelected = true
		}
		e.ensurePracticeTrackInitializedLocked(s)
		if s.Active {
			e.loadTrackAndRulesIntoLiveEngineLocked(s.TrackSnapshot, s.Rules)
		}
		e.recomputePracticeSessionLapsLocked(s)
		s.Summaries = e.computePracticeSessionSummariesLocked(s)
	}
	e.disambiguateDuplicatePracticeNamesLocked()

	e.practiceState.ActiveSessionID = foundActiveID
	if !foundSelected {
		if foundActiveID != "" {
			e.practiceState.SelectedSessionID = foundActiveID
		} else if len(e.practiceState.Sessions) > 0 {
			e.practiceState.SelectedSessionID = e.practiceState.Sessions[0].SessionID
		} else {
			e.practiceState.SelectedSessionID = ""
		}
	}
}

func (e *Engine) findPracticeSessionLocked(sessionID string) *domain.PracticeSession {
	if sessionID == "" {
		return nil
	}
	for i := range e.practiceState.Sessions {
		if e.practiceState.Sessions[i].SessionID == sessionID {
			return &e.practiceState.Sessions[i]
		}
	}
	return nil
}

func (e *Engine) findDuplicatePracticeBySlugLocked(name string, excludeSessionID string) *domain.PracticeSession {
	want := domain.SlugifyPracticeName(name)
	for i := range e.practiceState.Sessions {
		s := &e.practiceState.Sessions[i]
		if excludeSessionID != "" && s.SessionID == excludeSessionID {
			continue
		}
		if domain.SlugifyPracticeName(s.Name) == want {
			return s
		}
	}
	return nil
}

func (e *Engine) nextDefaultPracticeNameLocked() string {
	n := len(e.practiceState.Sessions) + 1
	if n < 1 {
		n = 1
	}
	for {
		cand := fmt.Sprintf("Session %d", n)
		if e.findDuplicatePracticeBySlugLocked(cand, "") == nil {
			return cand
		}
		n++
	}
}

func (e *Engine) disambiguateDuplicatePracticeNamesLocked() {
	seen := make(map[string]bool, len(e.practiceState.Sessions))
	for i := range e.practiceState.Sessions {
		s := &e.practiceState.Sessions[i]
		base := strings.TrimSpace(s.Name)
		if base == "" {
			base = fmt.Sprintf("Session %d", i+1)
		}
		slug := domain.SlugifyPracticeName(base)
		if !seen[slug] {
			seen[slug] = true
			if s.Name != base {
				s.Name = base
			}
			continue
		}
		for suffix := 2; ; suffix++ {
			cand := fmt.Sprintf("%s (%d)", base, suffix)
			candSlug := domain.SlugifyPracticeName(cand)
			if !seen[candSlug] {
				seen[candSlug] = true
				s.Name = cand
				break
			}
		}
	}
}

// syncPracticeIDHighWaterLocked advances `e.nextLapID` and `e.nextEventID` past any IDs already
// present in `sessions` so newly created or repaired laps, crossings, and breaks never collide
// with restored or imported records.
func (e *Engine) syncPracticeIDHighWaterLocked(sessions []domain.PracticeSession) {
	for si := range sessions {
		for _, l := range sessions[si].Laps {
			if l.LapID > e.nextLapID {
				e.nextLapID = l.LapID
			}
		}
		for _, c := range sessions[si].Crossings {
			if c.EventID > e.nextEventID {
				e.nextEventID = c.EventID
			}
		}
		for _, br := range sessions[si].Breaks {
			if br.BreakID > e.nextEventID {
				e.nextEventID = br.BreakID
			}
		}
	}
}

// syncSinglePracticeSessionHighWaterLocked bumps `e.nextLapID` and `e.nextEventID` from `sess`.
func (e *Engine) syncSinglePracticeSessionHighWaterLocked(sess *domain.PracticeSession) {
	if sess == nil {
		return
	}
	for _, l := range sess.Laps {
		if l.LapID > e.nextLapID {
			e.nextLapID = l.LapID
		}
	}
	for _, c := range sess.Crossings {
		if c.EventID > e.nextEventID {
			e.nextEventID = c.EventID
		}
	}
	for _, br := range sess.Breaks {
		if br.BreakID > e.nextEventID {
			e.nextEventID = br.BreakID
		}
	}
}

// recomputePracticeSessionLapsLocked ensures unique non-zero IDs, wall-clock CompletedAtMs
// timestamps, and personal bests/deltas/sector split badges across valid (non-invalidated) laps.
func (e *Engine) recomputePracticeSessionLapsLocked(sess *domain.PracticeSession) {
	if sess == nil {
		return
	}
	e.syncPracticeIDHighWaterLocked(e.practiceState.Sessions)
	e.syncSinglePracticeSessionHighWaterLocked(sess)
	if len(sess.Crossings) > 1 {
		sortCrossingsChronological(sess.Crossings)
	}
	if len(sess.Crossings) > 0 {
		seenEvents := make(map[uint64]struct{}, len(sess.Crossings))
		for i := range sess.Crossings {
			eid := sess.Crossings[i].EventID
			if _, dup := seenEvents[eid]; eid == 0 || dup {
				e.nextEventID++
				eid = e.nextEventID
				sess.Crossings[i].EventID = eid
			}
			seenEvents[eid] = struct{}{}
		}
	}
	if len(sess.Breaks) > 0 {
		seenBreaks := make(map[uint64]struct{}, len(sess.Breaks))
		for i := range sess.Breaks {
			bid := sess.Breaks[i].BreakID
			if _, dup := seenBreaks[bid]; bid == 0 || dup {
				e.nextEventID++
				bid = e.nextEventID
				sess.Breaks[i].BreakID = bid
			}
			seenBreaks[bid] = struct{}{}
		}
	}
	if len(sess.Filtered) > 1 {
		sort.SliceStable(sess.Filtered, func(a, b int) bool {
			return sess.Filtered[a].TimestampUs < sess.Filtered[b].TimestampUs
		})
	}
	if len(sess.Laps) == 0 {
		return
	}
	sort.SliceStable(sess.Laps, func(a, b int) bool {
		if sess.Laps[a].CompletedAtUs != sess.Laps[b].CompletedAtUs {
			return sess.Laps[a].CompletedAtUs < sess.Laps[b].CompletedAtUs
		}
		if sess.Laps[a].LapNumber != sess.Laps[b].LapNumber {
			return sess.Laps[a].LapNumber < sess.Laps[b].LapNumber
		}
		return sess.Laps[a].LapID < sess.Laps[b].LapID
	})
	seenLaps := make(map[uint64]struct{}, len(sess.Laps))
	for i := range sess.Laps {
		lid := sess.Laps[i].LapID
		if _, dup := seenLaps[lid]; lid == 0 || dup {
			e.nextLapID++
			lid = e.nextLapID
			sess.Laps[i].LapID = lid
		}
		seenLaps[lid] = struct{}{}
	}
	var baseTime time.Time
	if sess.CreatedAt != "" {
		if parsed, err := time.Parse(time.RFC3339, sess.CreatedAt); err == nil {
			baseTime = parsed
		}
	}
	var minUs uint64
	for i, l := range sess.Laps {
		if i == 0 || l.CompletedAtUs < minUs {
			minUs = l.CompletedAtUs
		}
	}
	bestBySlot := make(map[int]float64)
	overallBestSec := make(map[string]float64)
	pilotBestSec := make(map[string]float64)

	for i := range sess.Laps {
		l := &sess.Laps[i]
		if l.CompletedAtMs <= 0 {
			if !baseTime.IsZero() && l.CompletedAtUs >= minUs {
				l.CompletedAtMs = baseTime.Add(time.Duration(l.CompletedAtUs-minUs)*time.Microsecond + 15*time.Second).UnixMilli()
			} else {
				l.CompletedAtMs = e.wallClockMsForTimestampLocked(l.CompletedAtUs)
			}
		}
		if l.Invalidated || !(l.LapTimeSec > 0) {
			continue
		}
		if cur, ok := bestBySlot[l.SlotIndex]; !ok || l.LapTimeSec < cur {
			bestBySlot[l.SlotIndex] = l.LapTimeSec
		}
		for _, split := range l.Sectors {
			if !(split.SplitSeconds > 0) {
				continue
			}
			pKey := pairKey(split.FromGateID, split.ToGateID)
			sKey := sectorKey(l.SlotIndex, pKey)
			if cur, ok := overallBestSec[pKey]; !ok || split.SplitSeconds < cur {
				overallBestSec[pKey] = split.SplitSeconds
			}
			if cur, ok := pilotBestSec[sKey]; !ok || split.SplitSeconds < cur {
				pilotBestSec[sKey] = split.SplitSeconds
			}
		}
	}

	for i := range sess.Laps {
		l := &sess.Laps[i]
		if l.Invalidated {
			l.IsBestLap = false
			continue
		}
		bestLap := bestBySlot[l.SlotIndex]
		if bestLap > 0 {
			l.IsBestLap = math.Abs(l.LapTimeSec-bestLap) < 0.0005
			if l.IsBestLap {
				l.DeltaToBest = 0
			} else {
				l.DeltaToBest = round3(l.LapTimeSec - bestLap)
			}
		}
		for si := range l.Sectors {
			sp := &l.Sectors[si]
			pKey := pairKey(sp.FromGateID, sp.ToGateID)
			sKey := sectorKey(l.SlotIndex, pKey)
			pBest := pilotBestSec[sKey]
			oBest := overallBestSec[pKey]
			if pBest > 0 {
				sp.DeltaToBestSec = round3(sp.SplitSeconds - pBest)
			} else {
				sp.DeltaToBestSec = 0
			}
			switch {
			case oBest > 0 && sp.SplitSeconds <= oBest+0.0005:
				sp.Badge = domain.BadgeOverallBest
			case pBest > 0 && sp.SplitSeconds <= pBest+0.0005:
				sp.Badge = domain.BadgePersonalBest
			case pBest > 0 && sp.SplitSeconds > pBest*1.10:
				sp.Badge = domain.BadgeOffPace
			default:
				sp.Badge = domain.BadgeNormal
			}
		}
	}
}

func (e *Engine) syncActivePracticeLapsLocked(target *domain.PracticeSession) {
	if target == nil || !target.Active || e.practiceState.ActiveSessionID != target.SessionID || e.isLiveRaceHeatActiveLocked() {
		return
	}
	e.laps = cloneLaps(target.Laps)
	e.overallBestSec = make(map[string]float64)
	e.pilotBestSec = make(map[string]float64)
	e.sectorHistory = make(map[string][]domain.SectorSplit)
	for _, lap := range e.laps {
		if lap.Invalidated {
			continue
		}
		for _, split := range lap.Sectors {
			pKey := pairKey(split.FromGateID, split.ToGateID)
			sKey := sectorKey(lap.SlotIndex, pKey)
			e.sectorHistory[sKey] = append(e.sectorHistory[sKey], split)
			if split.SplitSeconds > 0 {
				if e.overallBestSec[pKey] == 0 || split.SplitSeconds < e.overallBestSec[pKey] {
					e.overallBestSec[pKey] = split.SplitSeconds
				}
				if e.pilotBestSec[sKey] == 0 || split.SplitSeconds < e.pilotBestSec[sKey] {
					e.pilotBestSec[sKey] = split.SplitSeconds
				}
			}
		}
	}
}

func (e *Engine) clearActivePilotLapBuffersLocked(slotIndex int) {
	delete(e.progress, slotIndex)
	e.clearPilotEarlyPassLocked(slotIndex)
	suffix := fmt.Sprintf(":%d", slotIndex)
	for k := range e.lastAcceptedUs {
		if strings.HasSuffix(k, suffix) {
			delete(e.lastAcceptedUs, k)
		}
	}
	for k := range e.passProfiles {
		if k.slotIndex == slotIndex {
			delete(e.passProfiles, k)
		}
	}
	keptCrossings := make([]domain.GateCrossingEvent, 0, len(e.crossings))
	for _, c := range e.crossings {
		if c.SlotIndex != slotIndex {
			keptCrossings = append(keptCrossings, c)
		}
	}
	e.crossings = keptCrossings
	keptFiltered := make([]domain.FilteredDetection, 0, len(e.filtered))
	for _, f := range e.filtered {
		if f.SlotIndex != slotIndex {
			keptFiltered = append(keptFiltered, f)
		}
	}
	e.filtered = keptFiltered
}

// computePracticeSessionSummariesLocked computes PilotTrackSummary rows strictly for the pilots
// currently assigned in `sess.Pilots`, derived from `sess.Laps`.
func (e *Engine) computePracticeSessionSummariesLocked(sess *domain.PracticeSession) []domain.PilotTrackSummary {
	if sess == nil || len(sess.Pilots) == 0 {
		return []domain.PilotTrackSummary{}
	}
	isActive := sess.Active && sess.SessionID == e.practiceState.ActiveSessionID && !e.isLiveRaceHeatActiveLocked()
	var ordered []domain.TrackGate
	var detected map[uint8]*domain.DetectedTimer
	if sess.TrackInitialized {
		ordered = orderAndNormalizeGatesSlice(sess.TrackSnapshot)
		if isActive {
			detected = e.detected
		}
	} else if !sess.Active && len(sess.TrackSnapshot) > 0 {
		ordered = orderAndNormalizeGatesSlice(sess.TrackSnapshot)
	} else {
		ordered = e.orderedGatesLocked()
		detected = e.detected
	}
	numSectors := len(ordered)

	// Index sector splits per (slotIndex, "from>to") from valid sess.Laps
	secHist := make(map[string][]domain.SectorSplit)
	for _, l := range sess.Laps {
		if l.Invalidated {
			continue
		}
		for _, split := range l.Sectors {
			sKey := sectorKey(l.SlotIndex, pairKey(split.FromGateID, split.ToGateID))
			secHist[sKey] = append(secHist[sKey], split)
		}
	}

	summaries := make([]domain.PilotTrackSummary, 0, len(sess.Pilots))
	for _, sp := range sess.Pilots {
		var lapsCompleted int
		var lastLapSec, bestLapSec float64
		for _, l := range sess.Laps {
			if l.Invalidated {
				continue
			}
			if l.SlotIndex == sp.SlotIndex {
				lapsCompleted++
				lastLapSec = l.LapTimeSec
				if bestLapSec == 0 || l.LapTimeSec < bestLapSec {
					bestLapSec = l.LapTimeSec
				}
			}
		}

		sectorStats := make([]domain.SectorBottleneckStat, 0, numSectors)
		var theoreticalBest float64
		allSectorsHaveBest := numSectors >= 1

		for sIdx := 1; sIdx <= numSectors; sIdx++ {
			fromGate := ordered[(sIdx-1)%numSectors].GateID
			toGate := ordered[sIdx%numSectors].GateID
			hist := secHist[sectorKey(sp.SlotIndex, pairKey(fromGate, toGate))]
			stat := domain.SectorBottleneckStat{
				SectorIndex: sIdx,
				Label:       sectionLabelFromGates(ordered, detected, fromGate, toGate),
				FromGateID:  fromGate,
				ToGateID:    toGate,
			}
			if len(hist) == 0 {
				allSectorsHaveBest = false
				sectorStats = append(sectorStats, stat)
				continue
			}

			best := hist[0].SplitSeconds
			var sum, speedSum float64
			for _, h := range hist {
				best = math.Min(best, h.SplitSeconds)
				sum += h.SplitSeconds
				speedSum += h.ExitSpeedMph
			}
			avg := sum / float64(len(hist))
			var varianceSum float64
			for _, h := range hist {
				varianceSum += (h.SplitSeconds - avg) * (h.SplitSeconds - avg)
			}
			theoreticalBest += best

			stat.BestSplitSec = round3(best)
			stat.AverageSplitSec = round3(avg)
			stat.StdDevSec = round3(math.Sqrt(varianceSum / float64(len(hist))))
			stat.AvgTimeLostSec = round3(avg - best)
			stat.AverageExitSpeedMph = math.Round(speedSum/float64(len(hist))*10) / 10
			sectorStats = append(sectorStats, stat)
		}

		if !allSectorsHaveBest {
			theoreticalBest = 0
		}
		var potentialGain float64
		if bestLapSec > 0 && theoreticalBest > 0 && bestLapSec > theoreticalBest {
			potentialGain = round3(bestLapSec - theoreticalBest)
		}

		curSector := 1
		var lastGate uint8 = 1
		if isActive {
			if prog, ok := e.progress[sp.SlotIndex]; ok && prog.lastGateID > 0 {
				curSector = len(prog.currentSectors) + 1
				lastGate = prog.lastGateID
			}
		} else if len(sess.Crossings) > 0 {
			for ci := len(sess.Crossings) - 1; ci >= 0; ci-- {
				if sess.Crossings[ci].SlotIndex == sp.SlotIndex {
					lastGate = sess.Crossings[ci].GateID
					break
				}
			}
		}

		summaries = append(summaries, domain.PilotTrackSummary{
			SlotIndex:          sp.SlotIndex,
			Callsign:           sp.Callsign,
			Color:              sp.Color,
			ChannelLabel:       sp.ChannelLabel(),
			LapsCompleted:      lapsCompleted,
			LastLapSec:         lastLapSec,
			BestLapSec:         bestLapSec,
			TheoreticalBestSec: round3(theoreticalBest),
			PotentialGainSec:   potentialGain,
			CurrentSectorIndex: curSector,
			LastGateID:         lastGate,
			SectorStats:        sectorStats,
		})
	}

	sort.Slice(summaries, func(i, j int) bool {
		a, b := summaries[i], summaries[j]
		if a.BestLapSec > 0 && b.BestLapSec > 0 {
			return a.BestLapSec < b.BestLapSec
		}
		if a.BestLapSec > 0 != (b.BestLapSec > 0) {
			return a.BestLapSec > 0
		}
		return a.SlotIndex < b.SlotIndex
	})
	return summaries
}

// syncActivePracticeRecordsLocked flushes the engine's live practice buffers (`e.laps`,
// `e.crossings`, `e.filtered`) into whichever PracticeSession is currently `Active`.
func (e *Engine) syncActivePracticeRecordsLocked() {
	e.ensurePracticeStateInitializedLocked()
	if e.isLiveRaceHeatActiveLocked() || e.practiceState.ActiveSessionID == "" {
		return
	}
	sess := e.findPracticeSessionLocked(e.practiceState.ActiveSessionID)
	if sess == nil {
		return
	}
	sess.TrackInitialized = true
	sess.TrackSnapshot = e.snapshotOrderedGatesLocked()
	sess.Laps = cloneLaps(e.laps)
	sess.Crossings = append([]domain.GateCrossingEvent(nil), e.crossings...)
	sess.Filtered = append([]domain.FilteredDetection(nil), e.filtered...)
	sess.UpdatedAt = nowISO()
	sess.Summaries = e.computePracticeSessionSummariesLocked(sess)
}

// appendActivePracticeLiveEventsLocked incrementally updates the active `PracticeSession` during
// high-rate telemetry ingestion without re-cloning thousands of historical laps or recomputing
// session summaries twice on every single gate crossing.
func (e *Engine) appendActivePracticeLiveEventsLocked(
	accepted []domain.GateCrossingEvent,
	filtered []domain.FilteredDetection,
	completedLaps []domain.LapRecord,
) {
	e.ensurePracticeStateInitializedLocked()
	if e.isLiveRaceHeatActiveLocked() || e.practiceState.ActiveSessionID == "" {
		return
	}
	sess := e.findPracticeSessionLocked(e.practiceState.ActiveSessionID)
	if sess == nil {
		return
	}
	if !sess.TrackInitialized || len(sess.TrackSnapshot) != len(e.gates) {
		sess.TrackInitialized = true
		sess.TrackSnapshot = e.snapshotOrderedGatesLocked()
	}
	for _, ev := range accepted {
		sess.Crossings = append(sess.Crossings, ev)
	}
	if len(sess.Crossings) > maxStoredCrossings {
		sess.Crossings = append([]domain.GateCrossingEvent(nil), sess.Crossings[len(sess.Crossings)-maxStoredCrossings:]...)
	}
	for _, f := range filtered {
		if f.Reason == domain.FilterSpike {
			dst := sess.Crossings[:0]
			for _, c := range sess.Crossings {
				if c.GateID == f.GateID && c.SlotIndex == f.SlotIndex && c.TimestampUs == f.TimestampUs {
					continue
				}
				dst = append(dst, c)
			}
			sess.Crossings = dst
		}
		sess.Filtered = append(sess.Filtered, f)
	}
	if len(sess.Filtered) > maxStoredFiltered {
		sess.Filtered = append([]domain.FilteredDetection(nil), sess.Filtered[len(sess.Filtered)-maxStoredFiltered:]...)
	}
	if len(completedLaps) > 0 {
		sess.Laps = cloneLaps(e.laps)
		sess.Summaries = e.computePracticeSessionSummariesLocked(sess)
	}
	sess.UpdatedAt = nowISO()
}

// syncActivePracticePilotsFromEngineLocked mirrors direct `e.pilots` RF slot changes (e.g. from
// UpdatePilotSlot or ApplyLapRFSetup when no race heat is running) into the active PracticeSession.
func (e *Engine) syncActivePracticePilotsFromEngineLocked() {
	e.ensurePracticeStateInitializedLocked()
	if e.isLiveRaceHeatActiveLocked() || e.practiceState.ActiveSessionID == "" {
		return
	}
	sess := e.findPracticeSessionLocked(e.practiceState.ActiveSessionID)
	if sess == nil {
		return
	}
	prevBySlot := make(map[int]domain.PracticeSessionPilot, len(sess.Pilots))
	for _, sp := range sess.Pilots {
		prevBySlot[sp.SlotIndex] = sp
	}
	nextPilots := make([]domain.PracticeSessionPilot, 0, len(e.pilots))
	seenSlot := make(map[int]bool, len(e.pilots))
	enabledCount := 0
	for _, p := range e.pilots {
		if !p.Enabled || enabledCount >= domain.MaxPilotSlots {
			continue
		}
		enabledCount++
		band := p.Band
		if band == 0 {
			band = domain.BandRaceband
		}
		freq := p.FrequencyMHz
		if freq == 0 && p.Channel > 0 {
			freq = domain.FrequencyForBandChannel(band, p.Channel)
		}
		prev := prevBySlot[p.SlotIndex]
		seenSlot[p.SlotIndex] = true
		nextPilots = append(nextPilots, domain.PracticeSessionPilot{
			SlotIndex:    p.SlotIndex,
			Callsign:     p.Callsign,
			PhoneticName: p.PhoneticName,
			Color:        p.Color,
			Band:         band,
			Channel:      p.Channel,
			FrequencyMHz: freq,
			AllowShared:  prev.AllowShared,
		})
	}
	// Preserve session pilots who are sharing a channel (currently waiting on bench) or muted in pits!
	globalBySlot := make(map[int]domain.PilotSlot, len(e.pilots))
	for _, p := range e.pilots {
		globalBySlot[p.SlotIndex] = p
	}
	for _, prev := range sess.Pilots {
		if seenSlot[prev.SlotIndex] {
			continue
		}
		if !prev.AllowShared && prev.Channel != 0 {
			continue
		}
		gp, ok := globalBySlot[prev.SlotIndex]
		if !ok {
			continue
		}
		cp := prev
		cp.Callsign = gp.Callsign
		cp.PhoneticName = gp.PhoneticName
		if gp.Color != "" {
			cp.Color = gp.Color
		}
		nextPilots = append(nextPilots, cp)
	}
	sess.Pilots = nextPilots
	sess.UpdatedAt = nowISO()
	sess.Summaries = e.computePracticeSessionSummariesLocked(sess)
}

func healPracticeSessionPilotsFromEvents(s *domain.PracticeSession) {
	if s == nil {
		return
	}
	knownSlots := make(map[int]bool, len(s.Pilots))
	for _, sp := range s.Pilots {
		if sp.SlotIndex > 0 {
			knownSlots[sp.SlotIndex] = true
		}
	}
	freqBySlot := make(map[int]uint16)
	nameBySlot := make(map[int]string)
	var orderedMissing []int
	noteEvent := func(slot int, callsign string, freq uint16) {
		if slot <= 0 || knownSlots[slot] {
			return
		}
		if _, seen := nameBySlot[slot]; !seen {
			orderedMissing = append(orderedMissing, slot)
			nameBySlot[slot] = strings.TrimSpace(callsign)
		} else if nameBySlot[slot] == "" && strings.TrimSpace(callsign) != "" {
			nameBySlot[slot] = strings.TrimSpace(callsign)
		}
		if freq > 0 && freqBySlot[slot] == 0 {
			freqBySlot[slot] = freq
		}
	}
	for _, l := range s.Laps {
		noteEvent(l.SlotIndex, l.Callsign, 0)
	}
	for _, c := range s.Crossings {
		noteEvent(c.SlotIndex, c.Callsign, c.FrequencyMHz)
	}
	for _, slot := range orderedMissing {
		name := nameBySlot[slot]
		if name == "" {
			name = fmt.Sprintf("Pilot %d", slot)
		}
		freq := freqBySlot[slot]
		band := domain.BandRaceband
		var ch uint8
		if freq > 0 {
			if b, c, ok := domain.LookupBandChannelByFreqMHz(freq); ok {
				band, ch = b, c
			}
		}
		s.Pilots = append(s.Pilots, domain.PracticeSessionPilot{
			SlotIndex:    slot,
			Callsign:     name,
			Color:        domain.PilotColorForSlot(slot),
			Band:         band,
			Channel:      ch,
			FrequencyMHz: freq,
		})
	}
}

// syncGlobalPilotsToPracticeSessionsLocked refreshes pilot metadata on unflown/active Practice
// sessions while keeping completed historical Practice sessions (`!s.Active` with recorded laps,
// crossings, or `.rfbin` samples) frozen to the exact pilots & channels that flew them.
func (e *Engine) syncGlobalPilotsToPracticeSessionsLocked(removedSlot int) {
	e.ensurePracticeStateInitializedLocked()
	globalBySlot := make(map[int]domain.PilotSlot, len(e.pilots))
	for _, p := range e.pilots {
		globalBySlot[p.SlotIndex] = p
	}
	for i := range e.practiceState.Sessions {
		s := &e.practiceState.Sessions[i]
		healPracticeSessionPilotsFromEvents(s)
		hasRecordedHistory := len(s.Laps) > 0 || len(s.Crossings) > 0 || s.TraceSampleCount > 0
		if !s.Active && hasRecordedHistory {
			// Freeze historical session pilot lineup so deleting/renaming/re-importing global pilots
			// never strips or rewrites pilots from past Practice sessions.
			s.Summaries = e.computePracticeSessionSummariesLocked(s)
			continue
		}
		slotHasEvents := make(map[int]bool)
		for _, l := range s.Laps {
			slotHasEvents[l.SlotIndex] = true
		}
		for _, c := range s.Crossings {
			slotHasEvents[c.SlotIndex] = true
		}
		filtered := make([]domain.PracticeSessionPilot, 0, len(s.Pilots))
		for _, sp := range s.Pilots {
			if removedSlot > 0 && sp.SlotIndex == removedSlot {
				if slotHasEvents[sp.SlotIndex] {
					sp.Channel = 0
					sp.FrequencyMHz = 0
					filtered = append(filtered, sp)
				}
				continue
			}
			if gp, ok := globalBySlot[sp.SlotIndex]; ok {
				sp.Callsign = gp.Callsign
				sp.PhoneticName = gp.PhoneticName
				if gp.Color != "" {
					sp.Color = gp.Color
				}
			}
			filtered = append(filtered, sp)
		}
		s.Pilots = filtered
		s.Summaries = e.computePracticeSessionSummariesLocked(s)
	}
}

// shouldSyncPracticeSessionRFSlotsLocked reports whether `sess`'s pilot lineup should currently
// drive `e.pilots` RF hardware channels (either because `sess` is the live active Practice session,
// or because no Race / other Practice session is running and `sess` is the selected Practice session
// whose Signals / Overview workspace the user is viewing).
func (e *Engine) shouldSyncPracticeSessionRFSlotsLocked(sess *domain.PracticeSession) bool {
	if sess == nil || e.isLiveRaceHeatActiveLocked() || e.findAnyOngoingRaceLocked() != nil {
		return false
	}
	if sess.Active && e.practiceState.ActiveSessionID == sess.SessionID {
		return true
	}
	return e.practiceState.ActiveSessionID == "" && e.practiceState.SelectedSessionID == sess.SessionID
}

// syncPracticeSessionRFSlotsLocked tunes `e.pilots` RF slots to `sess.Pilots` (disabling non-session
// pilots while keeping their global default channels untouched on `#/pilots`).
// When multiple pilots share the same 5.8 GHz frequency in `sess.Pilots`, the pilot whose EdgeTX radio
// is currently ARMED (or most recently armed, breaking ties by claim order) receives `Enabled = true`.
func (e *Engine) syncPracticeSessionRFSlotsLocked(sess *domain.PracticeSession) {
	if sess == nil {
		for i := range e.pilots {
			e.pilots[i].Enabled = false
		}
		return
	}
	nowUs := e.NowUs()
	bySlot := make(map[int]domain.PracticeSessionPilot, len(sess.Pilots))
	var orderedFreqs []uint16
	pilotsByFreq := make(map[uint16][]domain.PracticeSessionPilot)
	for _, sp := range sess.Pilots {
		bySlot[sp.SlotIndex] = sp
		fk := practiceChannelFreqKey(sp.Band, sp.Channel, sp.FrequencyMHz)
		if fk == 0 {
			continue
		}
		if _, exists := pilotsByFreq[fk]; !exists {
			orderedFreqs = append(orderedFreqs, fk)
		}
		pilotsByFreq[fk] = append(pilotsByFreq[fk], sp)
	}

	winnerBySlot := make(map[int]bool, domain.MaxPilotSlots)
	for fi, fk := range orderedFreqs {
		if fi >= domain.MaxPilotSlots {
			break
		}
		group := pilotsByFreq[fk]
		bestSlot := group[0].SlotIndex
		bestArmed := e.isPilotRadioArmedLocked(bestSlot, nowUs)
		var bestPres radioPilotPresence
		if e.radioPresence != nil {
			bestPres = e.radioPresence[bestSlot]
		}
		for gi := 1; gi < len(group); gi++ {
			candSlot := group[gi].SlotIndex
			candArmed := e.isPilotRadioArmedLocked(candSlot, nowUs)
			var candPres radioPilotPresence
			if e.radioPresence != nil {
				candPres = e.radioPresence[candSlot]
			}
			better := false
			if candArmed != bestArmed {
				better = candArmed
			} else if candArmed && bestArmed {
				// Both armed simultaneously on a shared channel: keep the pilot who armed FIRST on RF!
				if candPres.lastArmedAtUs > 0 && (bestPres.lastArmedAtUs == 0 || candPres.lastArmedAtUs < bestPres.lastArmedAtUs) {
					better = true
				}
			} else {
				// Neither currently armed: prefer most recently armed (supports coasting across finish after disarm), then latest claim.
				if candPres.lastArmedAtUs != bestPres.lastArmedAtUs {
					better = candPres.lastArmedAtUs > bestPres.lastArmedAtUs
				} else if candPres.claimOrderSeq != bestPres.claimOrderSeq {
					better = candPres.claimOrderSeq > bestPres.claimOrderSeq
				}
			}
			if better {
				bestSlot = candSlot
				bestArmed = candArmed
				bestPres = candPres
			}
		}
		winnerBySlot[bestSlot] = true
	}

	for i := range e.pilots {
		if sp, ok := bySlot[e.pilots[i].SlotIndex]; ok {
			band := sp.Band
			if band == 0 {
				band = domain.BandRaceband
			}
			ch := sp.Channel
			freq := sp.FrequencyMHz
			if ch == 0 {
				freq = 0
			} else if freq == 0 {
				freq = domain.FrequencyForBandChannel(band, ch)
			}
			e.pilots[i].Band = band
			e.pilots[i].Channel = ch
			e.pilots[i].FrequencyMHz = freq
			e.pilots[i].Enabled = ch > 0 && winnerBySlot[e.pilots[i].SlotIndex]
		} else {
			e.pilots[i].Enabled = false
		}
	}
}

// applyPracticeSessionToEngineLocked loads `sess`'s pilots and recorded laps/crossings into the
// live engine buffers and arms practice timing.
func (e *Engine) applyPracticeSessionToEngineLocked(sess *domain.PracticeSession) {
	if sess != nil {
		e.ensurePracticeTrackInitializedLocked(sess)
		e.loadTrackAndRulesIntoLiveEngineLocked(sess.TrackSnapshot, sess.Rules)
	}
	e.syncPracticeSessionRFSlotsLocked(sess)
	e.resetSessionLocked()
	if sess == nil {
		e.raceArmed = false
		return
	}
	e.raceArmed = true
	e.laps = cloneLaps(sess.Laps)
	e.crossings = append([]domain.GateCrossingEvent(nil), sess.Crossings...)
	e.filtered = append([]domain.FilteredDetection(nil), sess.Filtered...)
	for _, lap := range e.laps {
		if lap.LapID > e.nextLapID {
			e.nextLapID = lap.LapID
		}
		if lap.Invalidated {
			continue
		}
		for _, split := range lap.Sectors {
			pKey := pairKey(split.FromGateID, split.ToGateID)
			sKey := sectorKey(lap.SlotIndex, pKey)
			e.sectorHistory[sKey] = append(e.sectorHistory[sKey], split)
			if split.SplitSeconds > 0 {
				if e.overallBestSec[pKey] == 0 || split.SplitSeconds < e.overallBestSec[pKey] {
					e.overallBestSec[pKey] = split.SplitSeconds
				}
				if e.pilotBestSec[sKey] == 0 || split.SplitSeconds < e.pilotBestSec[sKey] {
					e.pilotBestSec[sKey] = split.SplitSeconds
				}
			}
		}
	}
	for _, ev := range e.crossings {
		if ev.EventID > e.nextEventID {
			e.nextEventID = ev.EventID
		}
		ckey := detectorKey(ev.GateID, ev.SlotIndex)
		if ev.TimestampUs > e.lastAcceptedUs[ckey] {
			e.lastAcceptedUs[ckey] = ev.TimestampUs
		}
	}
}

// stopActivePracticeSessionLocked saves any recorded buffers into the currently active PracticeSession
// and marks all PracticeSessions inactive (`ActiveSessionID = ""`). Returns true if an active
// PracticeSession was stopped.
func (e *Engine) stopActivePracticeSessionLocked() bool {
	return e.deactivateActivePracticeSessionLocked(false)
}

func (e *Engine) pauseActivePracticeSessionLocked() bool {
	return e.deactivateActivePracticeSessionLocked(true)
}

func (e *Engine) deactivateActivePracticeSessionLocked(markPaused bool) bool {
	e.ensurePracticeStateInitializedLocked()
	if e.practiceState.ActiveSessionID == "" {
		return false
	}
	e.syncActivePracticeRecordsLocked()
	ts := e.ensureTraceStoreLocked()
	now := nowISO()
	for i := range e.practiceState.Sessions {
		if e.practiceState.Sessions[i].Active || e.practiceState.Sessions[i].SessionID == e.practiceState.ActiveSessionID {
			e.ensurePracticeTrackInitializedLocked(&e.practiceState.Sessions[i])
			sum := ts.SealSession(e.practiceState.Sessions[i].SessionID)
			if sum.SampleCount > e.practiceState.Sessions[i].TraceSampleCount {
				e.practiceState.Sessions[i].TraceSampleCount = sum.SampleCount
			}
			if sum.DurationSec > e.practiceState.Sessions[i].TraceDurationSec {
				e.practiceState.Sessions[i].TraceDurationSec = math.Round(sum.DurationSec*100) / 100
			}
			e.practiceState.Sessions[i].Paused = markPaused
			e.practiceState.Sessions[i].UpdatedAt = now
		}
		e.practiceState.Sessions[i].Active = false
	}
	e.practiceState.ActiveSessionID = ""
	e.practiceState.PackLoopState = ""
	e.practiceState.PackLoopQuietElapsed = 0
	e.packLoopQuietSinceUs = 0
	e.activeTraceFirstTsUs = 0
	for i := range e.practiceState.Sessions {
		e.practiceState.Sessions[i].Summaries = e.computePracticeSessionSummariesLocked(&e.practiceState.Sessions[i])
	}
	if e.raceState.Mode != domain.ModeRace {
		e.practiceSnap = domain.PracticeSnapshot{}
	}
	if !e.isLiveRaceHeatActiveLocked() {
		e.raceArmed = false
		if e.findAnyOngoingRaceLocked() == nil {
			e.syncPracticeSessionRFSlotsLocked(e.findPracticeSessionLocked(e.practiceState.SelectedSessionID))
		} else {
			for i := range e.pilots {
				e.pilots[i].Enabled = false
			}
		}
	}
	return true
}

func (e *Engine) ensureRadioPresenceLocked() {
	if e.radioPresence == nil {
		e.radioPresence = make(map[int]radioPilotPresence)
	}
}

func (e *Engine) isPilotRadioOnlineLocked(slotIndex int, nowUs uint64) bool {
	if slotIndex <= 0 || e.radioPresence == nil {
		return false
	}
	p, ok := e.radioPresence[slotIndex]
	if !ok || p.lastSeenAtUs == 0 {
		return false
	}
	if nowUs < p.lastSeenAtUs {
		return true
	}
	return (nowUs - p.lastSeenAtUs) <= radioPilotPresenceTimeoutUs
}

func (e *Engine) isPilotRadioArmedLocked(slotIndex int, nowUs uint64) bool {
	if !e.isPilotRadioOnlineLocked(slotIndex, nowUs) {
		return false
	}
	return e.radioPresence[slotIndex].armed
}

func (e *Engine) targetPracticeSessionForRFSlotsLocked() *domain.PracticeSession {
	if e.practiceState.ActiveSessionID != "" {
		if s := e.findPracticeSessionLocked(e.practiceState.ActiveSessionID); s != nil {
			return s
		}
	}
	if e.practiceState.SelectedSessionID != "" {
		return e.findPracticeSessionLocked(e.practiceState.SelectedSessionID)
	}
	return nil
}

func practiceChannelFreqKey(band domain.Band, ch uint8, freq uint16) uint16 {
	if ch == 0 {
		return 0
	}
	if band == 0 {
		band = domain.BandRaceband
	}
	if freq == 0 {
		freq = domain.FrequencyForBandChannel(band, ch)
	}
	if freq > 0 {
		return freq
	}
	return (uint16(band) << 8) | uint16(ch)
}

func (e *Engine) snapshotPracticeManagerWithRadioLocked() domain.PracticeManagerState {
	snap := clonePracticeManagerState(e.practiceState)
	nowUs := e.NowUs()
	enabledBySlot := make(map[int]bool, len(e.pilots))
	for _, p := range e.pilots {
		if p.Enabled && p.Channel > 0 {
			enabledBySlot[p.SlotIndex] = true
		}
	}
	targetID := snap.ActiveSessionID
	if targetID == "" {
		targetID = snap.SelectedSessionID
	}
	for si := range snap.Sessions {
		s := &snap.Sessions[si]
		isLiveTarget := s.SessionID == targetID && !e.isLiveRaceHeatActiveLocked()
		freqCounts := make(map[uint16]int, len(s.Pilots))
		for _, sp := range s.Pilots {
			if fk := practiceChannelFreqKey(sp.Band, sp.Channel, sp.FrequencyMHz); fk != 0 {
				freqCounts[fk]++
			}
		}
		for pi := range s.Pilots {
			sp := &s.Pilots[pi]
			fk := practiceChannelFreqKey(sp.Band, sp.Channel, sp.FrequencyMHz)
			if fk != 0 {
				sp.SharedCount = freqCounts[fk]
			} else {
				sp.SharedCount = 0
			}
			if isLiveTarget {
				sp.RadioOnline = e.isPilotRadioOnlineLocked(sp.SlotIndex, nowUs)
				sp.RadioArmed = e.isPilotRadioArmedLocked(sp.SlotIndex, nowUs)
				sp.ActiveOnRF = fk != 0 && enabledBySlot[sp.SlotIndex]
			} else {
				sp.RadioOnline = false
				sp.RadioArmed = false
				sp.ActiveOnRF = false
			}
		}
	}
	return snap
}

// SetPilotRadioHeartbeat records a live heartbeat and CH5 arm switch state from an EdgeTX pilot radio.
// When multiple pilots share a Practice channel, arming automatically routes live 5.8 GHz lap attribution
// and ExpressLRS Goggles OSD callouts to the currently armed pilot.
func (e *Engine) SetPilotRadioHeartbeat(slotIndex int, armed bool) bool {
	if slotIndex <= 0 {
		return false
	}
	e.mu.Lock()
	e.ensureRadioPresenceLocked()
	nowUs := e.NowUs()
	wasOnline := e.isPilotRadioOnlineLocked(slotIndex, nowUs)
	wasArmed := e.isPilotRadioArmedLocked(slotIndex, nowUs)

	pres := e.radioPresence[slotIndex]
	pres.lastSeenAtUs = nowUs
	if armed != wasArmed || (armed && pres.lastArmedAtUs == 0) {
		pres.lastArmedAtUs = nowUs
	}
	pres.armed = armed
	e.radioPresence[slotIndex] = pres

	stateChanged := (!wasOnline) || (wasArmed != armed)
	rfSwitched := false
	var pilotsCopy []domain.PilotSlot
	var gatesCopy []domain.TrackGate
	var subs []EventSubscriber
	var disp *elrsosd.Dispatcher

	targetSess := e.targetPracticeSessionForRFSlotsLocked()
	if e.shouldSyncPracticeSessionRFSlotsLocked(targetSess) {
		prevEnabled := make(map[int]bool, len(e.pilots))
		for _, p := range e.pilots {
			if p.Enabled && p.Channel > 0 {
				prevEnabled[p.SlotIndex] = true
			}
		}
		e.syncPracticeSessionRFSlotsLocked(targetSess)
		for _, p := range e.pilots {
			nowEn := p.Enabled && p.Channel > 0
			if nowEn != prevEnabled[p.SlotIndex] {
				rfSwitched = true
				if nowEn {
					// Start a clean lap stint when shared-channel ownership hands off to a newly armed pilot.
					delete(e.progress, p.SlotIndex)
					delete(e.earlyPassStates, detKey{1, p.SlotIndex})
				}
			}
		}
	}

	if rfSwitched || stateChanged {
		subs = append([]EventSubscriber(nil), e.subscribers...)
		if rfSwitched {
			pilotsCopy = append([]domain.PilotSlot(nil), e.pilots...)
			gatesCopy = append([]domain.TrackGate(nil), e.gates...)
			disp = e.elrsDispatcher
		}
	}
	e.mu.Unlock()

	if rfSwitched {
		if disp != nil {
			disp.SyncPilots(pilotsCopy)
		}
		for _, s := range subs {
			s.OnConfigUpdated(pilotsCopy, gatesCopy)
		}
	}
	if (rfSwitched || stateChanged) && len(subs) > 0 {
		e.notifyPracticeUpdated(domain.PracticeManagerState{}, subs)
	}
	return rfSwitched || stateChanged
}

// IsPilotRadioOnline reports whether a pilot's EdgeTX Practice Pilot radio has sent a heartbeat within 6s.
func (e *Engine) IsPilotRadioOnline(slotIndex int) bool {
	e.mu.RLock()
	defer e.mu.RUnlock()
	return e.isPilotRadioOnlineLocked(slotIndex, e.NowUs())
}

// IsPilotRadioArmed reports whether a pilot's EdgeTX radio has sent an active armed heartbeat within 6s.
func (e *Engine) IsPilotRadioArmed(slotIndex int) bool {
	e.mu.RLock()
	defer e.mu.RUnlock()
	return e.isPilotRadioArmedLocked(slotIndex, e.NowUs())
}

func (e *Engine) notifyPracticeUpdated(_ domain.PracticeManagerState, subs []EventSubscriber) {
	if len(subs) == 0 {
		return
	}
	e.mu.RLock()
	latestSnap := e.snapshotPracticeManagerWithRadioLocked()
	e.mu.RUnlock()
	for _, s := range subs {
		if ps, ok := s.(PracticeEventSubscriber); ok {
			ps.OnPracticeUpdated(latestSnap)
		}
	}
}

// LivePracticeStreamSnapshot returns a point-in-time copy of `practiceState` under `e.mu.RLock()`
// for serialized real-time WebSocket broadcasting.
func (e *Engine) LivePracticeStreamSnapshot() domain.PracticeManagerState {
	e.mu.RLock()
	snap := e.snapshotPracticeManagerWithRadioLocked()
	e.mu.RUnlock()
	return snap
}

// PracticeSnapshot returns a deep copy of the PracticeManagerState with up-to-date active session records.
func (e *Engine) PracticeSnapshot() domain.PracticeManagerState {
	e.mu.Lock()
	e.ensureEventStateInitializedLocked()
	e.ensurePracticeStateInitializedLocked()
	if !e.isLiveRaceHeatActiveLocked() && e.practiceState.ActiveSessionID != "" {
		e.syncActivePracticeRecordsLocked()
	}
	snap := e.snapshotPracticeManagerWithRadioLocked()
	e.mu.Unlock()
	return snap
}

// PracticeAction executes a PracticeSession CRUD, RF start/stop, or pilot assignment operation.
func (e *Engine) PracticeAction(req PracticeActionPayload) (domain.PracticeManagerState, error) {
	e.mu.Lock()
	e.ensureEventStateInitializedLocked()
	e.syncActiveRaceToEventLocked()
	e.ensurePracticeStateInitializedLocked()
	if !e.isLiveRaceHeatActiveLocked() && e.practiceState.ActiveSessionID != "" {
		e.syncActivePracticeRecordsLocked()
	}

	now := nowISO()
	cfgChanged := false
	raceChanged := false

	resolveTargetID := func() string {
		id := strings.TrimSpace(req.SessionID)
		if id == "" {
			id = e.practiceState.SelectedSessionID
		}
		if id == "" {
			id = e.practiceState.ActiveSessionID
		}
		return id
	}

	switch req.Action {
	case "create_session":
		sessionID := e.nextUniqueIDLocked("session")
		name := strings.TrimSpace(req.Name)
		if name == "" {
			name = e.nextDefaultPracticeNameLocked()
		} else if dup := e.findDuplicatePracticeBySlugLocked(name, ""); dup != nil {
			snap := clonePracticeManagerState(e.practiceState)
			e.mu.Unlock()
			return snap, fmt.Errorf("a practice session named %q already exists (names must have unique URL slugs)", dup.Name)
		}
		newSess := domain.PracticeSession{
			SessionID:        sessionID,
			Name:             name,
			Tags:             domain.NormalizeRaceTags(req.Tags),
			Active:           false,
			CreatedAt:        now,
			UpdatedAt:        now,
			Pilots:           []domain.PracticeSessionPilot{},
			TrackInitialized: true,
			TrackSnapshot:    e.defaultNewTrackGatesLocked(),
			Rules:            cloneTimingRulesPtr(nil, domain.DefaultTimingRules()),
			Laps:             []domain.LapRecord{},
			Crossings:        []domain.GateCrossingEvent{},
			Filtered:         []domain.FilteredDetection{},
			Summaries:        []domain.PilotTrackSummary{},
		}
		e.practiceState.Sessions = append(e.practiceState.Sessions, newSess)
		if !req.DontSelect || e.practiceState.SelectedSessionID == "" {
			e.practiceState.SelectedSessionID = sessionID
			if sel := e.findPracticeSessionLocked(sessionID); e.shouldSyncPracticeSessionRFSlotsLocked(sel) {
				e.syncPracticeSessionRFSlotsLocked(sel)
				cfgChanged = true
			}
		}

	case "select_session":
		targetID := strings.TrimSpace(req.SessionID)
		sel := e.findPracticeSessionLocked(targetID)
		if sel == nil {
			snap := clonePracticeManagerState(e.practiceState)
			e.mu.Unlock()
			return snap, fmt.Errorf("practice session %q not found", targetID)
		}
		e.practiceState.SelectedSessionID = targetID
		if e.shouldSyncPracticeSessionRFSlotsLocked(sel) {
			e.syncPracticeSessionRFSlotsLocked(sel)
			cfgChanged = true
		}

	case "rename_session":
		target := e.findPracticeSessionLocked(resolveTargetID())
		if target == nil {
			snap := clonePracticeManagerState(e.practiceState)
			e.mu.Unlock()
			return snap, fmt.Errorf("practice session not found")
		}
		name := strings.TrimSpace(req.Name)
		if name == "" {
			snap := clonePracticeManagerState(e.practiceState)
			e.mu.Unlock()
			return snap, fmt.Errorf("practice session name cannot be empty")
		}
		if dup := e.findDuplicatePracticeBySlugLocked(name, target.SessionID); dup != nil {
			snap := clonePracticeManagerState(e.practiceState)
			e.mu.Unlock()
			return snap, fmt.Errorf("a practice session named %q already exists (names must have unique URL slugs)", dup.Name)
		}
		target.Name = name
		target.UpdatedAt = now

	case "set_session_tags":
		target := e.findPracticeSessionLocked(resolveTargetID())
		if target == nil {
			snap := clonePracticeManagerState(e.practiceState)
			e.mu.Unlock()
			return snap, fmt.Errorf("practice session not found")
		}
		target.Tags = domain.NormalizeRaceTags(req.Tags)
		target.UpdatedAt = now

	case "set_director":
		target := e.findPracticeSessionLocked(resolveTargetID())
		if target == nil {
			snap := clonePracticeManagerState(e.practiceState)
			e.mu.Unlock()
			return snap, fmt.Errorf("practice session not found")
		}
		target.DirectorRadioUID = strings.ToUpper(strings.TrimSpace(req.DirectorRadioUID))
		target.DirectorSlotIndex = req.SlotIndex
		target.DirectorCallsign = strings.TrimSpace(req.Callsign)
		target.UpdatedAt = now

	case "delete_session":
		targetID := strings.TrimSpace(req.SessionID)
		idx := -1
		for i := range e.practiceState.Sessions {
			if e.practiceState.Sessions[i].SessionID == targetID {
				idx = i
				break
			}
		}
		if idx < 0 {
			snap := clonePracticeManagerState(e.practiceState)
			e.mu.Unlock()
			return snap, fmt.Errorf("practice session not found")
		}
		if e.practiceState.Sessions[idx].Active || e.practiceState.ActiveSessionID == targetID {
			sName := e.practiceState.Sessions[idx].Name
			snap := clonePracticeManagerState(e.practiceState)
			e.mu.Unlock()
			return snap, fmt.Errorf("cannot delete live practice session %q — pause it first", sName)
		}
		e.practiceState.Sessions = append(e.practiceState.Sessions[:idx], e.practiceState.Sessions[idx+1:]...)
		_ = e.ensureTraceStoreLocked().DeleteSession(targetID)
		if e.practiceState.SelectedSessionID == targetID {
			if e.practiceState.ActiveSessionID != "" {
				e.practiceState.SelectedSessionID = e.practiceState.ActiveSessionID
			} else if len(e.practiceState.Sessions) > 0 {
				e.practiceState.SelectedSessionID = e.practiceState.Sessions[0].SessionID
			} else {
				e.practiceState.SelectedSessionID = ""
			}
			if e.practiceState.ActiveSessionID == "" && !e.isLiveRaceHeatActiveLocked() && e.findAnyOngoingRaceLocked() == nil {
				e.syncPracticeSessionRFSlotsLocked(e.findPracticeSessionLocked(e.practiceState.SelectedSessionID))
				cfgChanged = true
			}
		}

	case "start_session", "resume_session":
		if ongoing := e.findAnyOngoingRaceLocked(); ongoing != nil {
			if req.PreemptOngoing {
				if e.pauseAllOtherOngoingRacesLocked("") {
					e.raceState.Mode = domain.ModePractice
					e.practiceSnap = domain.PracticeSnapshot{}
					e.syncActiveRaceToEventLocked()
					raceChanged = true
					cfgChanged = true
				}
			} else {
				snap := clonePracticeManagerState(e.practiceState)
				e.mu.Unlock()
				return snap, fmt.Errorf("cannot start practice session while race %q is ongoing — pause or complete the race first", raceDisplayName(ongoing))
			}
		}
		if e.raceState.Mode == domain.ModeRace || e.practiceSnap.Saved {
			e.raceState.Mode = domain.ModePractice
			e.practiceSnap = domain.PracticeSnapshot{}
			if e.raceState.Generated {
				e.syncActiveRaceToEventLocked()
			}
			raceChanged = true
		}
		targetID := resolveTargetID()
		target := e.findPracticeSessionLocked(targetID)
		if target == nil {
			snap := clonePracticeManagerState(e.practiceState)
			e.mu.Unlock()
			return snap, fmt.Errorf("practice session not found")
		}
		if e.practiceState.ActiveSessionID != "" && e.practiceState.ActiveSessionID != targetID {
			e.syncActivePracticeRecordsLocked()
			for i := range e.practiceState.Sessions {
				if e.practiceState.Sessions[i].Active || e.practiceState.Sessions[i].SessionID == e.practiceState.ActiveSessionID {
					e.practiceState.Sessions[i].Paused = true
					e.practiceState.Sessions[i].UpdatedAt = now
				}
				e.practiceState.Sessions[i].Active = false
			}
		}
		// Refresh pointer in case slice mutated
		for i := range e.practiceState.Sessions {
			wasActive := e.practiceState.Sessions[i].Active
			nowActive := (e.practiceState.Sessions[i].SessionID == targetID)
			if wasActive && !nowActive {
				e.practiceState.Sessions[i].Paused = true
			}
			e.practiceState.Sessions[i].Active = nowActive
			if nowActive {
				e.practiceState.Sessions[i].Paused = false
			}
			if wasActive && !nowActive {
				e.practiceState.Sessions[i].Summaries = e.computePracticeSessionSummariesLocked(&e.practiceState.Sessions[i])
			}
		}
		target = e.findPracticeSessionLocked(targetID)
		e.practiceState.ActiveSessionID = targetID
		e.practiceState.SelectedSessionID = targetID
		e.activeTraceFirstTsUs = 0
		e.packLoopQuietSinceUs = 0
		e.practiceState.PackLoopQuietElapsed = 0
		if e.practiceState.PackLoopEnabled {
			e.practiceState.PackLoopState = "waiting_vtx"
		}
		e.resetMLSessionDetectorsLocked()
		target.Paused = false
		target.UpdatedAt = now
		e.applyPracticeSessionToEngineLocked(target)
		target.Summaries = e.computePracticeSessionSummariesLocked(target)
		cfgChanged = true

	case "pause_session":
		targetID := resolveTargetID()
		target := e.findPracticeSessionLocked(targetID)
		if target == nil {
			snap := clonePracticeManagerState(e.practiceState)
			e.mu.Unlock()
			return snap, fmt.Errorf("practice session not found")
		}
		if target.Active || e.practiceState.ActiveSessionID == targetID {
			e.stopActivePracticeSessionLocked()
			target = e.findPracticeSessionLocked(targetID)
			if target != nil {
				target.Paused = true
				target.UpdatedAt = now
				target.Summaries = e.computePracticeSessionSummariesLocked(target)
			}
			cfgChanged = true
		}

	case "stop_session":
		targetID := resolveTargetID()
		target := e.findPracticeSessionLocked(targetID)
		if target == nil {
			snap := clonePracticeManagerState(e.practiceState)
			e.mu.Unlock()
			return snap, fmt.Errorf("practice session not found")
		}
		if target.Active || e.practiceState.ActiveSessionID == targetID {
			e.stopActivePracticeSessionLocked()
			target = e.findPracticeSessionLocked(targetID)
			if target != nil {
				target.Paused = false
				target.UpdatedAt = now
				target.Summaries = e.computePracticeSessionSummariesLocked(target)
			}
			cfgChanged = true
		} else if target.Paused {
			target.Paused = false
			target.UpdatedAt = now
		}

	case "add_session_pilot":
		target := e.findPracticeSessionLocked(resolveTargetID())
		if target == nil {
			snap := clonePracticeManagerState(e.practiceState)
			e.mu.Unlock()
			return snap, fmt.Errorf("practice session not found")
		}
		slotIdx := req.SlotIndex
		// Support creating a brand-new global pilot on the fly when slotIndex <= 0 and callsign is given
		if slotIdx <= 0 && strings.TrimSpace(req.Callsign) != "" {
			trimmedCallsign := strings.TrimSpace(req.Callsign)
			if e.hasPilotCallsignLocked(trimmedCallsign, 0) {
				snap := clonePracticeManagerState(e.practiceState)
				e.mu.Unlock()
				return snap, fmt.Errorf("pilot callsign %q already exists", trimmedCallsign)
			}
			maxSlot := 0
			for _, p := range e.pilots {
				if p.SlotIndex > maxSlot {
					maxSlot = p.SlotIndex
				}
			}
			slotIdx = maxSlot + 1
			newPilot := domain.PilotSlot{
				SlotIndex:       slotIdx,
				Callsign:        strings.TrimSpace(req.Callsign),
				PhoneticName:    strings.TrimSpace(req.PhoneticName),
				Enabled:         false,
				Band:            domain.BandRaceband,
				Channel:         0,
				FrequencyMHz:    0,
				EnterThreshold:  -58.0,
				ExitThreshold:   -68.0,
				AttenuationGain: 52,
				Color:           domain.DefaultPilotColors[(slotIdx-1)%len(domain.DefaultPilotColors)],
			}
			e.pilots = append(e.pilots, newPilot)
			e.initDetectorsLocked()
			e.syncGlobalPilotsToOpenEventsLocked(&newPilot, 0)
			if e.raceState.Generated {
				e.resolveActiveTournamentLocked()
			} else {
				e.syncActiveRaceToEventLocked()
			}
			cfgChanged = true
			raceChanged = true
		}

		var gp *domain.PilotSlot
		for i := range e.pilots {
			if e.pilots[i].SlotIndex == slotIdx {
				gp = &e.pilots[i]
				break
			}
		}
		if gp == nil {
			snap := clonePracticeManagerState(e.practiceState)
			e.mu.Unlock()
			return snap, fmt.Errorf("pilot slot %d not found in global directory", slotIdx)
		}

		existingIdx := -1
		usedFreq := make(map[uint16]bool)
		for i, sp := range target.Pilots {
			if sp.SlotIndex == slotIdx {
				existingIdx = i
			} else if sp.Channel >= 1 && sp.Channel <= 8 {
				fk := sp.FrequencyMHz
				if fk == 0 {
					fk = domain.FrequencyForBandChannel(sp.Band, sp.Channel)
				}
				if fk > 0 {
					usedFreq[fk] = true
				}
			}
		}

		var band domain.Band
		var chosenCh uint8
		var freq uint16

		if req.Channel > 0 {
			if req.Band > 0 {
				band = req.Band
				chosenCh = req.Channel
				freq = domain.FrequencyForBandChannel(band, chosenCh)
			} else if b, ch, f, ok := domain.DecodeBandChannel(req.Channel); ok {
				band, chosenCh, freq = b, ch, f
			}
		}

		if chosenCh == 0 {
			gpBand := gp.Band
			if gpBand == 0 {
				gpBand = domain.BandRaceband
			}
			gpFreq := domain.FrequencyForBandChannel(gpBand, gp.Channel)
			if gp.Channel >= 1 && gpFreq > 0 && !usedFreq[gpFreq] {
				band = gpBand
				chosenCh = gp.Channel
				freq = gpFreq
			} else if !req.LeaveUnassigned {
				band = domain.BandRaceband
				for ch := uint8(1); ch <= 8; ch++ {
					rf := domain.RacebandFrequenciesMHz[ch-1]
					if !usedFreq[rf] {
						chosenCh = ch
						freq = rf
						break
					}
				}
			}
		} else if freq > 0 && usedFreq[freq] && !req.AllowSharedChannel {
			// Explicit channel chosen without sharing: blank out the other session pilot holding this RF frequency
			for i := range target.Pilots {
				if target.Pilots[i].SlotIndex == slotIdx || target.Pilots[i].Channel == 0 {
					continue
				}
				otherFreq := target.Pilots[i].FrequencyMHz
				if otherFreq == 0 {
					otherFreq = domain.FrequencyForBandChannel(target.Pilots[i].Band, target.Pilots[i].Channel)
				}
				if otherFreq == freq {
					target.Pilots[i].Channel = 0
					target.Pilots[i].FrequencyMHz = 0
					target.Pilots[i].AllowShared = false
				}
			}
		} else if freq > 0 && usedFreq[freq] && req.AllowSharedChannel {
			for i := range target.Pilots {
				otherFreq := target.Pilots[i].FrequencyMHz
				if otherFreq == 0 && target.Pilots[i].Channel > 0 {
					otherFreq = domain.FrequencyForBandChannel(target.Pilots[i].Band, target.Pilots[i].Channel)
				}
				if otherFreq == freq {
					target.Pilots[i].AllowShared = true
				}
			}
		}
		if band == 0 {
			band = domain.BandRaceband
		}
		e.ensureRadioPresenceLocked()
		e.radioClaimSeq++
		pres := e.radioPresence[gp.SlotIndex]
		pres.claimOrderSeq = e.radioClaimSeq
		e.radioPresence[gp.SlotIndex] = pres

		entry := domain.PracticeSessionPilot{
			SlotIndex:    gp.SlotIndex,
			Callsign:     gp.Callsign,
			PhoneticName: gp.PhoneticName,
			Color:        gp.Color,
			Band:         band,
			Channel:      chosenCh,
			FrequencyMHz: freq,
			AllowShared:  req.AllowSharedChannel,
		}
		if existingIdx >= 0 {
			target.Pilots[existingIdx] = entry
		} else {
			target.Pilots = append(target.Pilots, entry)
		}
		target.UpdatedAt = now
		if e.shouldSyncPracticeSessionRFSlotsLocked(target) {
			e.syncPracticeSessionRFSlotsLocked(target)
			cfgChanged = true
		}
		target.Summaries = e.computePracticeSessionSummariesLocked(target)

	case "remove_session_pilot":
		target := e.findPracticeSessionLocked(resolveTargetID())
		if target == nil {
			snap := clonePracticeManagerState(e.practiceState)
			e.mu.Unlock()
			return snap, fmt.Errorf("practice session not found")
		}
		filtered := make([]domain.PracticeSessionPilot, 0, len(target.Pilots))
		for _, sp := range target.Pilots {
			if sp.SlotIndex != req.SlotIndex {
				filtered = append(filtered, sp)
			}
		}
		target.Pilots = filtered
		target.UpdatedAt = now
		// NOTE: target.Laps & target.Crossings are intentionally retained so re-adding this pilot
		// restores their session lap history and sector splits immediately!
		if e.shouldSyncPracticeSessionRFSlotsLocked(target) {
			e.syncPracticeSessionRFSlotsLocked(target)
			cfgChanged = true
		}
		target.Summaries = e.computePracticeSessionSummariesLocked(target)

	case "set_session_pilot_channel":
		target := e.findPracticeSessionLocked(resolveTargetID())
		if target == nil {
			snap := clonePracticeManagerState(e.practiceState)
			e.mu.Unlock()
			return snap, fmt.Errorf("practice session not found")
		}
		pIdx := -1
		for i := range target.Pilots {
			if target.Pilots[i].SlotIndex == req.SlotIndex {
				pIdx = i
				break
			}
		}
		if pIdx < 0 {
			snap := clonePracticeManagerState(e.practiceState)
			e.mu.Unlock()
			return snap, fmt.Errorf("pilot slot %d is not in this session", req.SlotIndex)
		}
		var band domain.Band
		var ch uint8
		var freq uint16
		if req.Channel > 0 {
			if req.Band > 0 {
				band = req.Band
				ch = req.Channel
				freq = domain.FrequencyForBandChannel(band, ch)
			} else if b, decodedCh, decodedFreq, ok := domain.DecodeBandChannel(req.Channel); ok {
				band, ch, freq = b, decodedCh, decodedFreq
			}
		}
		if band == 0 {
			band = target.Pilots[pIdx].Band
			if band == 0 {
				band = domain.BandRaceband
			}
		}
		if ch >= 1 && freq > 0 {
			if !req.AllowSharedChannel {
				for i := range target.Pilots {
					if i == pIdx || target.Pilots[i].Channel == 0 {
						continue
					}
					otherFreq := target.Pilots[i].FrequencyMHz
					if otherFreq == 0 {
						otherFreq = domain.FrequencyForBandChannel(target.Pilots[i].Band, target.Pilots[i].Channel)
					}
					if otherFreq == freq || (target.Pilots[i].Band == band && target.Pilots[i].Channel == ch) {
						target.Pilots[i].Channel = 0
						target.Pilots[i].FrequencyMHz = 0
						target.Pilots[i].AllowShared = false
					}
				}
			} else {
				for i := range target.Pilots {
					if i == pIdx || target.Pilots[i].Channel == 0 {
						continue
					}
					otherFreq := target.Pilots[i].FrequencyMHz
					if otherFreq == 0 {
						otherFreq = domain.FrequencyForBandChannel(target.Pilots[i].Band, target.Pilots[i].Channel)
					}
					if otherFreq == freq || (target.Pilots[i].Band == band && target.Pilots[i].Channel == ch) {
						target.Pilots[i].AllowShared = true
					}
				}
			}
			e.ensureRadioPresenceLocked()
			e.radioClaimSeq++
			pres := e.radioPresence[req.SlotIndex]
			pres.claimOrderSeq = e.radioClaimSeq
			e.radioPresence[req.SlotIndex] = pres
		} else {
			ch = 0
			freq = 0
		}
		target.Pilots[pIdx].Band = band
		target.Pilots[pIdx].Channel = ch
		target.Pilots[pIdx].FrequencyMHz = freq
		if req.AllowSharedChannel && ch > 0 {
			target.Pilots[pIdx].AllowShared = true
		} else if ch == 0 {
			target.Pilots[pIdx].AllowShared = false
		}
		target.UpdatedAt = now
		if e.shouldSyncPracticeSessionRFSlotsLocked(target) {
			e.syncPracticeSessionRFSlotsLocked(target)
			cfgChanged = true
		}
		target.Summaries = e.computePracticeSessionSummariesLocked(target)

	case "clear_session_laps":
		target := e.findPracticeSessionLocked(resolveTargetID())
		if target == nil {
			snap := clonePracticeManagerState(e.practiceState)
			e.mu.Unlock()
			return snap, fmt.Errorf("practice session not found")
		}
		target.Laps = []domain.LapRecord{}
		target.Crossings = []domain.GateCrossingEvent{}
		target.Breaks = nil
		target.Filtered = []domain.FilteredDetection{}
		target.UpdatedAt = now
		if target.Active && e.practiceState.ActiveSessionID == target.SessionID && !e.isLiveRaceHeatActiveLocked() {
			e.resetSessionLocked()
		}
		target.Summaries = e.computePracticeSessionSummariesLocked(target)

	case "toggle_session_lap":
		target := e.findPracticeSessionLocked(resolveTargetID())
		if target == nil {
			snap := clonePracticeManagerState(e.practiceState)
			e.mu.Unlock()
			return snap, fmt.Errorf("practice session not found")
		}
		foundLap := false
		for i := range target.Laps {
			if target.Laps[i].LapID == req.LapID {
				target.Laps[i].Invalidated = !target.Laps[i].Invalidated
				foundLap = true
				break
			}
		}
		if !foundLap {
			snap := clonePracticeManagerState(e.practiceState)
			e.mu.Unlock()
			return snap, fmt.Errorf("lap %d not found in session", req.LapID)
		}
		e.recomputePracticeSessionLapsLocked(target)
		target.UpdatedAt = now
		e.syncActivePracticeLapsLocked(target)
		target.Summaries = e.computePracticeSessionSummariesLocked(target)

	case "delete_session_lap":
		target := e.findPracticeSessionLocked(resolveTargetID())
		if target == nil {
			snap := clonePracticeManagerState(e.practiceState)
			e.mu.Unlock()
			return snap, fmt.Errorf("practice session not found")
		}
		delIdx := -1
		for i := range target.Laps {
			if target.Laps[i].LapID == req.LapID {
				delIdx = i
				break
			}
		}
		if delIdx < 0 {
			snap := clonePracticeManagerState(e.practiceState)
			e.mu.Unlock()
			return snap, fmt.Errorf("lap %d not found in session", req.LapID)
		}
		delLap := target.Laps[delIdx]
		deletedSlot := delLap.SlotIndex
		tEnd := delLap.CompletedAtUs
		durUs := uint64(math.Round(delLap.LapTimeSec * 1e6))
		tStart := uint64(0)
		if tEnd > durUs {
			tStart = tEnd - durUs
		}

		// Remove the deleted lap from `target.Laps` WITHOUT renumbering surviving laps so mental lap
		// numbers (`L4 -> Break -> L6`) stay stable across edits.
		target.Laps = append(target.Laps[:delIdx], target.Laps[delIdx+1:]...)

		remainingPilotLaps := 0
		hasPrevAdjacentLap := false
		hasNextAdjacentLap := false
		for _, l := range target.Laps {
			if l.SlotIndex != deletedSlot {
				continue
			}
			remainingPilotLaps++
			if tStart > 0 && absDiffUs(l.CompletedAtUs, tStart) <= 60_000 {
				hasPrevAdjacentLap = true
			}
			lDurUs := uint64(math.Round(l.LapTimeSec * 1e6))
			lStartUs := uint64(0)
			if l.CompletedAtUs > lDurUs {
				lStartUs = l.CompletedAtUs - lDurUs
			}
			if tEnd > 0 && absDiffUs(lStartUs, tEnd) <= 60_000 {
				hasNextAdjacentLap = true
			}
		}

		isActive := target.Active && e.practiceState.ActiveSessionID == target.SessionID && !e.isLiveRaceHeatActiveLocked()
		if isActive && !hasNextAdjacentLap && tEnd > 0 {
			for _, c := range target.Crossings {
				if c.SlotIndex == deletedSlot && c.InvalidReason == "" && c.TimestampUs > tEnd+60_000 {
					hasNextAdjacentLap = true
					break
				}
			}
		}

		if remainingPilotLaps == 0 {
			keptCrossings := make([]domain.GateCrossingEvent, 0, len(target.Crossings))
			for _, c := range target.Crossings {
				if c.SlotIndex != deletedSlot {
					keptCrossings = append(keptCrossings, c)
				}
			}
			target.Crossings = keptCrossings
			keptBreaks := target.Breaks[:0]
			for _, b := range target.Breaks {
				if b.SlotIndex != deletedSlot {
					keptBreaks = append(keptBreaks, b)
				}
			}
			target.Breaks = keptBreaks
			keptFiltered := make([]domain.FilteredDetection, 0, len(target.Filtered))
			for _, f := range target.Filtered {
				if f.SlotIndex != deletedSlot {
					keptFiltered = append(keptFiltered, f)
				}
			}
			target.Filtered = keptFiltered
			if isActive {
				e.clearActivePilotLapBuffersLocked(deletedSlot)
			}
		} else if len(target.Crossings) > 0 && tEnd > tStart {
			// Preserve shared Start/Finish boundary crossings belonging to adjacent consecutive laps,
			// strip only crossings strictly inside `(tStart, tEnd)`, and insert a Break across the gap!
			keptCrossings := make([]domain.GateCrossingEvent, 0, len(target.Crossings))
			for _, c := range target.Crossings {
				if c.SlotIndex != deletedSlot {
					keptCrossings = append(keptCrossings, c)
					continue
				}
				if tStart > 0 && absDiffUs(c.TimestampUs, tStart) <= 50_000 {
					if hasPrevAdjacentLap {
						keptCrossings = append(keptCrossings, c)
					}
					continue
				}
				if absDiffUs(c.TimestampUs, tEnd) <= 50_000 {
					if hasNextAdjacentLap {
						keptCrossings = append(keptCrossings, c)
					}
					continue
				}
				if c.TimestampUs > tStart+50_000 && c.TimestampUs+50_000 < tEnd {
					continue
				}
				keptCrossings = append(keptCrossings, c)
			}
			target.Crossings = keptCrossings

			midUs := tStart + (tEnd-tStart)/2
			if midUs > 0 {
				hasExistingBreak := false
				for _, b := range target.Breaks {
					if b.SlotIndex == deletedSlot && b.TimestampUs >= tStart && b.TimestampUs <= tEnd {
						hasExistingBreak = true
						break
					}
				}
				if !hasExistingBreak {
					e.nextEventID++
					bid := e.nextEventID
					for _, b := range target.Breaks {
						if b.BreakID >= bid {
							bid = b.BreakID + 1
							e.nextEventID = bid
						}
					}
					for _, c := range target.Crossings {
						if c.EventID >= bid {
							bid = c.EventID + 1
							e.nextEventID = bid
						}
					}
					target.Breaks = append(target.Breaks, domain.PracticeBreakMark{
						BreakID:     bid,
						SlotIndex:   deletedSlot,
						TimestampUs: midUs,
					})
					sort.Slice(target.Breaks, func(a, b int) bool {
						return target.Breaks[a].TimestampUs < target.Breaks[b].TimestampUs
					})
				}
			}

			orderedGates := e.orderedGatesForPracticeSessionLocked(target)
			sessionRules := e.rules
			if target.Rules != nil {
				sessionRules = target.Rules.Normalized()
			}
			target.Crossings, target.Laps = e.replayPilotCrossingsWithBreaksLocked(
				target.Crossings,
				target.Laps,
				orderedGates,
				e.detected,
				sessionRules,
				deletedSlot,
				delLap.Callsign,
				target.Breaks,
			)
			if isActive {
				e.crossings = append([]domain.GateCrossingEvent(nil), target.Crossings...)
				e.rebuildPilotLiveProgressFromCrossingsLocked(deletedSlot, orderedGates)
			}
		}
		e.recomputePracticeSessionLapsLocked(target)
		target.UpdatedAt = now
		e.syncActivePracticeLapsLocked(target)
		target.Summaries = e.computePracticeSessionSummariesLocked(target)

	case "clear_pilot_laps":
		target := e.findPracticeSessionLocked(resolveTargetID())
		if target == nil {
			snap := clonePracticeManagerState(e.practiceState)
			e.mu.Unlock()
			return snap, fmt.Errorf("practice session not found")
		}
		if req.SlotIndex < 1 || req.SlotIndex > domain.MaxPilotPoolSize {
			snap := clonePracticeManagerState(e.practiceState)
			e.mu.Unlock()
			return snap, fmt.Errorf("invalid pilot slotIndex %d", req.SlotIndex)
		}
		keptLaps := make([]domain.LapRecord, 0, len(target.Laps))
		for _, l := range target.Laps {
			if l.SlotIndex != req.SlotIndex {
				keptLaps = append(keptLaps, l)
			}
		}
		target.Laps = keptLaps
		keptCrossings := make([]domain.GateCrossingEvent, 0, len(target.Crossings))
		for _, c := range target.Crossings {
			if c.SlotIndex != req.SlotIndex {
				keptCrossings = append(keptCrossings, c)
			}
		}
		target.Crossings = keptCrossings
		keptBreaks := target.Breaks[:0]
		for _, b := range target.Breaks {
			if b.SlotIndex != req.SlotIndex {
				keptBreaks = append(keptBreaks, b)
			}
		}
		target.Breaks = keptBreaks
		keptFiltered := make([]domain.FilteredDetection, 0, len(target.Filtered))
		for _, f := range target.Filtered {
			if f.SlotIndex != req.SlotIndex {
				keptFiltered = append(keptFiltered, f)
			}
		}
		target.Filtered = keptFiltered
		e.recomputePracticeSessionLapsLocked(target)
		target.UpdatedAt = now
		if target.Active && e.practiceState.ActiveSessionID == target.SessionID && !e.isLiveRaceHeatActiveLocked() {
			e.clearActivePilotLapBuffersLocked(req.SlotIndex)
		}
		e.syncActivePracticeLapsLocked(target)
		target.Summaries = e.computePracticeSessionSummariesLocked(target)

	case "set_pack_loop":
		if req.PackLoopQuietSec != nil {
			q := *req.PackLoopQuietSec
			if q < minPackLoopQuietSec {
				q = minPackLoopQuietSec
			} else if q > maxPackLoopQuietSec {
				q = maxPackLoopQuietSec
			}
			e.practiceState.PackLoopQuietSec = q
		} else if e.practiceState.PackLoopQuietSec < minPackLoopQuietSec {
			e.practiceState.PackLoopQuietSec = defaultPackLoopQuietSec
		}
		if req.PackLoopEnabled != nil {
			want := *req.PackLoopEnabled
			e.practiceState.PackLoopEnabled = want
			if !want {
				e.practiceState.PackLoopState = ""
				e.practiceState.PackLoopQuietElapsed = 0
				e.packLoopQuietSinceUs = 0
				if e.practiceState.ActiveSessionID != "" {
					e.stopActivePracticeSessionLocked()
					cfgChanged = true
				}
			} else {
				if ongoing := e.findAnyOngoingRaceLocked(); ongoing != nil && req.PreemptOngoing {
					if e.pauseAllOtherOngoingRacesLocked("") {
						e.raceState.Mode = domain.ModePractice
						e.practiceSnap = domain.PracticeSnapshot{}
						e.syncActiveRaceToEventLocked()
						raceChanged = true
					}
				}
				if e.practiceState.ActiveSessionID == "" {
					_ = e.sealAndAdvancePackLocked()
					cfgChanged = true
				} else {
					e.practiceState.PackLoopState = "waiting_vtx"
				}
			}
		}

	case "seal_and_split_pack":
		if e.practiceState.PackLoopQuietSec < minPackLoopQuietSec {
			e.practiceState.PackLoopQuietSec = defaultPackLoopQuietSec
		}
		e.practiceState.PackLoopEnabled = true
		_ = e.sealAndAdvancePackLocked()
		cfgChanged = true

	case "set_training_verified":
		target := e.findPracticeSessionLocked(resolveTargetID())
		if target == nil {
			snap := clonePracticeManagerState(e.practiceState)
			e.mu.Unlock()
			return snap, fmt.Errorf("practice session not found")
		}
		if req.TrainingVerified != nil {
			target.TrainingVerified = *req.TrainingVerified
		} else {
			target.TrainingVerified = !target.TrainingVerified
		}
		target.UpdatedAt = now

	default:
		snap := clonePracticeManagerState(e.practiceState)
		e.mu.Unlock()
		return snap, fmt.Errorf("unknown practice action %q", req.Action)
	}

	// Ensure dsp detectors exist if new pilot added
	_ = dsp.NewChannelDetector

	practiceSnap := e.snapshotPracticeManagerWithRadioLocked()
	var pilotsCopy []domain.PilotSlot
	var gatesCopy []domain.TrackGate
	var raceSnap domain.RaceTournamentState
	if cfgChanged {
		pilotsCopy = append([]domain.PilotSlot(nil), e.pilots...)
		gatesCopy = append([]domain.TrackGate(nil), e.gates...)
	}
	if raceChanged {
		raceSnap = cloneRaceState(e.raceState)
	}
	subs := append([]EventSubscriber(nil), e.subscribers...)
	e.mu.Unlock()

	if cfgChanged {
		for _, s := range subs {
			s.OnConfigUpdated(pilotsCopy, gatesCopy)
		}
	}
	if raceChanged {
		e.notifyRaceUpdated(raceSnap, nil, subs)
	}
	e.notifyPracticeUpdated(practiceSnap, subs)
	return practiceSnap, nil
}
