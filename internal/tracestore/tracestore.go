package tracestore

import (
	"bufio"
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"slaprf/internal/domain"
)

const (
	magicHeader = "SLRFTR01"

	recSlotMap  uint8 = 0x01
	recFullTs   uint8 = 0x02
	recDeltaTs  uint8 = 0x03
	recPilotMap uint8 = 0x04

	maxActiveSlotsPerRecord = 16
	maxCallsignRecordBytes  = 64
	defaultMaxTotalBytes    = 256 << 20 // 256 MB (~28 hours of 4-timer telemetry)
)

// PilotDescriptor records the self-describing pilot callsign and RF channel alongside
// `Sample.SlotIndices` inside `.rfbin` (`recPilotMap = 0x04`) so historical session traces remain
// viewable by pilot name + channel regardless of later changes to the global pilot roster.
type PilotDescriptor struct {
	SlotIndex    uint8       `json:"slotIndex"`
	Band         domain.Band `json:"band"`
	Channel      uint8       `json:"channel"`
	FrequencyMHz uint16      `json:"frequencyMhz"`
	Callsign     string      `json:"callsign"`
}

// Sample is a compact multi-slot raw RSSI observation for one gate timer inside a session trace.
type Sample struct {
	GateID        uint8             `json:"gateId"`
	SeqNum        uint32            `json:"seqNum"`
	TimestampUs   uint64            `json:"timestampUs"`
	NoiseFloorDbm float32           `json:"noiseFloorDbm"`
	SlotIndices   []uint8           `json:"slotIndices"`          // 1-based PilotSlot.SlotIndex values
	Pilots        []PilotDescriptor `json:"pilots,omitempty"`     // optional self-describing pilot metadata parallel to SlotIndices
	RSSIDbm       []float32         `json:"rssiDbm"`              // RSSI corresponding to SlotIndices
	RawRSSIDbm    []float32         `json:"rawRssiDbm,omitempty"` // optional unsmoothed raw RSSI preserved in-memory during replay
}

// Summary describes the stored size and duration of a session's `.rfbin` trace.
type Summary struct {
	SessionID   string  `json:"sessionId"`
	SampleCount int     `json:"sampleCount"`
	DurationSec float64 `json:"durationSec"`
	SizeBytes   int64   `json:"sizeBytes"`
}

// Store abstracts append-only `.rfbin` session trace persistence across native disk (`FileStore`)
// and pure-browser WASM / unit tests (`MemoryStore`).
type Store interface {
	Append(sessionID string, sample Sample)
	FlushSession(sessionID string)
	SealSession(sessionID string) Summary
	ReadSession(sessionID string) ([]Sample, error)
	ReadRawBytes(sessionID string) ([]byte, error)
	WriteRawBytes(sessionID string, raw []byte) (Summary, error)
	DeleteSession(sessionID string) error
	TotalBytes() int64
	ListSessionIDs() []string
	Close() error
}

func sanitizeSessionID(sessionID string) string {
	clean := strings.TrimSpace(sessionID)
	if clean == "" {
		return ""
	}
	var b strings.Builder
	b.Grow(len(clean))
	for i := 0; i < len(clean); i++ {
		c := clean[i]
		if (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-' || c == '_' {
			b.WriteByte(c)
		} else {
			b.WriteByte('_')
		}
	}
	return b.String()
}

func quantizeRssiQ20(dbm float32) int16 {
	if math.IsNaN(float64(dbm)) || math.IsInf(float64(dbm), 0) {
		return -2540 // -127.0 dBm
	}
	if dbm > 1500.0 {
		// High-range LapRF 8-Way ADC codes (1500.25 .. 8691.75) pack into otherwise-impossible
		// negative int16 codes (<= -4000, i.e. < -200 dBm) at 0.25-unit resolution while keeping
		// 100% backward compatibility with all existing SLRFTR01 .rfbin files.
		hi := -4000.0 - math.Round((float64(dbm)-1500.0)*4.0)
		if hi < -32767 {
			hi = -32767
		}
		return int16(hi)
	}
	v := math.Round(float64(dbm) * 20.0)
	if v < -3999 {
		v = -3999
	} else if v > 30000 {
		v = 30000
	}
	return int16(v)
}

func dequantizeRssiQ20(q int16) float32 {
	if q <= -4000 {
		return 1500.0 + float32(-4000-int32(q))*0.25
	}
	return float32(q) / 20.0
}

func slotsEqual(a, b []uint8) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func pilotsEqual(a, b []PilotDescriptor) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func truncateUTF8Bytes(s string, maxBytes int) string {
	s = strings.TrimSpace(s)
	if len(s) <= maxBytes {
		return s
	}
	cut := maxBytes
	for cut > 0 && (s[cut]&0xC0) == 0x80 {
		cut--
	}
	return s[:cut]
}

// streamEncoder maintains stateful slot-map, pilot-map, and delta-timestamp compression for one `.rfbin` stream.
type streamEncoder struct {
	wroteHeader bool
	curSlots    []uint8
	curPilots   []PilotDescriptor
	hasPrevTs   bool
	prevTsUs    uint64
	sampleCount int
	firstTsUs   uint64
	lastTsUs    uint64
	scratch     [64]byte
}

func (e *streamEncoder) encodeSample(w io.Writer, s Sample) error {
	if len(s.SlotIndices) == 0 || len(s.SlotIndices) != len(s.RSSIDbm) {
		return nil
	}
	count := len(s.SlotIndices)
	if count > maxActiveSlotsPerRecord {
		count = maxActiveSlotsPerRecord
	}
	slots := s.SlotIndices[:count]
	rssis := s.RSSIDbm[:count]

	if !e.wroteHeader {
		if _, err := w.Write([]byte(magicHeader)); err != nil {
			return err
		}
		e.wroteHeader = true
	}

	if !slotsEqual(e.curSlots, slots) {
		e.scratch[0] = recSlotMap
		e.scratch[1] = uint8(count)
		copy(e.scratch[2:2+count], slots)
		if _, err := w.Write(e.scratch[:2+count]); err != nil {
			return err
		}
		e.curSlots = append(e.curSlots[:0], slots...)
		if len(s.Pilots) < count {
			e.curPilots = e.curPilots[:0]
		}
	}

	if len(s.Pilots) >= count {
		pilots := make([]PilotDescriptor, count)
		for i := 0; i < count; i++ {
			p := s.Pilots[i]
			p.SlotIndex = slots[i]
			p.Callsign = truncateUTF8Bytes(p.Callsign, maxCallsignRecordBytes)
			if p.FrequencyMHz == 0 && p.Channel > 0 {
				band := p.Band
				if band == 0 {
					band = domain.BandRaceband
				}
				p.FrequencyMHz = domain.FrequencyForBandChannel(band, p.Channel)
			}
			pilots[i] = p
		}
		if !pilotsEqual(e.curPilots, pilots) {
			rec := make([]byte, 0, 2+count*20)
			rec = append(rec, recPilotMap, uint8(count))
			for _, p := range pilots {
				var fq [2]byte
				binary.LittleEndian.PutUint16(fq[:], p.FrequencyMHz)
				rec = append(rec, p.SlotIndex, uint8(p.Band), p.Channel, fq[0], fq[1], uint8(len(p.Callsign)))
				rec = append(rec, p.Callsign...)
			}
			if _, err := w.Write(rec); err != nil {
				return err
			}
			e.curPilots = append(e.curPilots[:0], pilots...)
		}
	}

	useDelta := false
	var dt100 uint16
	if e.hasPrevTs && s.TimestampUs >= e.prevTsUs {
		diffUs := s.TimestampUs - e.prevTsUs
		if diffUs <= 650_000_000 { // <= 6.5s fits in uint16 units of 100 us? Wait: 65535 * 100 us = 6_553_500 us (~6.55s)
			if diffUs <= 6_553_500 {
				useDelta = true
				dt100 = uint16((diffUs + 50) / 100)
			}
		}
	}

	if useDelta {
		e.scratch[0] = recDeltaTs
		e.scratch[1] = s.GateID
		e.scratch[2] = uint8(s.SeqNum)
		binary.LittleEndian.PutUint16(e.scratch[3:5], dt100)
		nfInt := int(math.Round(float64(s.NoiseFloorDbm)))
		if nfInt < -128 {
			nfInt = -128
		} else if nfInt > 127 {
			nfInt = 127
		}
		e.scratch[5] = byte(int8(nfInt))
		off := 6
		for i := 0; i < count; i++ {
			binary.LittleEndian.PutUint16(e.scratch[off:off+2], uint16(quantizeRssiQ20(rssis[i])))
			off += 2
		}
		if _, err := w.Write(e.scratch[:off]); err != nil {
			return err
		}
		// Advance prevTsUs by quantized delta so cumulative drift stays zero.
		e.prevTsUs += uint64(dt100) * 100
	} else {
		e.scratch[0] = recFullTs
		e.scratch[1] = s.GateID
		e.scratch[2] = uint8(s.SeqNum)
		binary.LittleEndian.PutUint64(e.scratch[3:11], s.TimestampUs)
		binary.LittleEndian.PutUint16(e.scratch[11:13], uint16(quantizeRssiQ20(s.NoiseFloorDbm)))
		off := 13
		for i := 0; i < count; i++ {
			binary.LittleEndian.PutUint16(e.scratch[off:off+2], uint16(quantizeRssiQ20(rssis[i])))
			off += 2
		}
		if _, err := w.Write(e.scratch[:off]); err != nil {
			return err
		}
		e.prevTsUs = s.TimestampUs
		e.hasPrevTs = true
	}

	if e.sampleCount == 0 || s.TimestampUs < e.firstTsUs {
		e.firstTsUs = s.TimestampUs
	}
	if s.TimestampUs > e.lastTsUs {
		e.lastTsUs = s.TimestampUs
	}
	e.sampleCount++
	return nil
}

// EncodeSamples serializes a slice of `Sample` records into `.rfbin` format.
func EncodeSamples(samples []Sample) ([]byte, error) {
	var buf bytes.Buffer
	var enc streamEncoder
	for _, s := range samples {
		if err := enc.encodeSample(&buf, s); err != nil {
			return nil, err
		}
	}
	return buf.Bytes(), nil
}

// DecodeSamples parses `.rfbin` bytes into `Sample` records, tolerating a truncated trailing
// record if power was lost mid-write.
func DecodeSamples(raw []byte) ([]Sample, error) {
	if len(raw) == 0 {
		return nil, nil
	}
	if len(raw) < len(magicHeader) || string(raw[:len(magicHeader)]) != magicHeader {
		return nil, errors.New("invalid .rfbin magic header")
	}

	r := bytes.NewReader(raw[len(magicHeader):])
	var curSlots []uint8
	var curPilots []PilotDescriptor
	var prevTsUs uint64
	var seqEpoch map[uint8]uint32
	prevSeqLo := make(map[uint8]uint8)
	seenGate := make(map[uint8]bool)
	seqEpoch = make(map[uint8]uint32)

	out := make([]Sample, 0, len(raw)/10)
	rssiArena := make([]float32, 0, len(raw)/8+16)
	var hdr [32]byte

	for {
		recType, err := r.ReadByte()
		if err == io.EOF {
			break
		}
		if err != nil {
			return out, nil
		}

		switch recType {
		case recSlotMap:
			cntByte, err := r.ReadByte()
			if err != nil {
				return out, nil
			}
			cnt := int(cntByte)
			if cnt == 0 || cnt > maxActiveSlotsPerRecord {
				return out, fmt.Errorf("invalid slot count %d in .rfbin", cnt)
			}
			slots := make([]uint8, cnt)
			if _, err := io.ReadFull(r, slots); err != nil {
				return out, nil
			}
			curSlots = slots
			if len(curPilots) != cnt {
				curPilots = nil
			}

		case recPilotMap:
			cntByte, err := r.ReadByte()
			if err != nil {
				return out, nil
			}
			cnt := int(cntByte)
			if cnt == 0 || cnt > maxActiveSlotsPerRecord {
				return out, fmt.Errorf("invalid pilot map count %d in .rfbin", cnt)
			}
			pilots := make([]PilotDescriptor, cnt)
			for i := 0; i < cnt; i++ {
				var fixed [6]byte
				if _, err := io.ReadFull(r, fixed[:]); err != nil {
					return out, nil
				}
				nameLen := int(fixed[5])
				if nameLen > maxCallsignRecordBytes {
					return out, fmt.Errorf("invalid pilot callsign length %d in .rfbin", nameLen)
				}
				var name string
				if nameLen > 0 {
					nb := hdr[:nameLen]
					if nameLen > len(hdr) {
						nb = make([]byte, nameLen)
					}
					if _, err := io.ReadFull(r, nb); err != nil {
						return out, nil
					}
					name = string(nb)
				}
				pilots[i] = PilotDescriptor{
					SlotIndex:    fixed[0],
					Band:         domain.Band(fixed[1]),
					Channel:      fixed[2],
					FrequencyMHz: binary.LittleEndian.Uint16(fixed[3:5]),
					Callsign:     name,
				}
			}
			curPilots = pilots

		case recFullTs:
			if len(curSlots) == 0 {
				return out, errors.New(".rfbin sample before slot map")
			}
			need := 12 + 2*len(curSlots)
			var buf []byte
			if need <= len(hdr) {
				buf = hdr[:need]
			} else {
				buf = make([]byte, need)
			}
			if _, err := io.ReadFull(r, buf); err != nil {
				return out, nil
			}
			gateID := buf[0]
			seqLo := buf[1]
			tsUs := binary.LittleEndian.Uint64(buf[2:10])
			nf := dequantizeRssiQ20(int16(binary.LittleEndian.Uint16(buf[10:12])))
			aStart := len(rssiArena)
			off := 12
			for range curSlots {
				rssiArena = append(rssiArena, dequantizeRssiQ20(int16(binary.LittleEndian.Uint16(buf[off:off+2]))))
				off += 2
			}
			rssis := rssiArena[aStart:len(rssiArena):len(rssiArena)]
			prevTsUs = tsUs
			if seenGate[gateID] && seqLo < prevSeqLo[gateID] {
				seqEpoch[gateID] += 256
			}
			seenGate[gateID] = true
			prevSeqLo[gateID] = seqLo
			slotsView := curSlots[:len(curSlots):len(curSlots)]
			var pilotsView []PilotDescriptor
			if len(curPilots) == len(curSlots) {
				pilotsView = curPilots[:len(curPilots):len(curPilots)]
			}
			out = append(out, Sample{
				GateID:        gateID,
				SeqNum:        seqEpoch[gateID] + uint32(seqLo),
				TimestampUs:   tsUs,
				NoiseFloorDbm: nf,
				SlotIndices:   slotsView,
				Pilots:        pilotsView,
				RSSIDbm:       rssis,
			})

		case recDeltaTs:
			if len(curSlots) == 0 {
				return out, errors.New(".rfbin delta sample before slot map")
			}
			need := 5 + 2*len(curSlots)
			var buf []byte
			if need <= len(hdr) {
				buf = hdr[:need]
			} else {
				buf = make([]byte, need)
			}
			if _, err := io.ReadFull(r, buf); err != nil {
				return out, nil
			}
			gateID := buf[0]
			seqLo := buf[1]
			dt100 := binary.LittleEndian.Uint16(buf[2:4])
			nf := float32(int8(buf[4]))
			aStart := len(rssiArena)
			off := 5
			for range curSlots {
				rssiArena = append(rssiArena, dequantizeRssiQ20(int16(binary.LittleEndian.Uint16(buf[off:off+2]))))
				off += 2
			}
			rssis := rssiArena[aStart:len(rssiArena):len(rssiArena)]
			tsUs := prevTsUs + uint64(dt100)*100
			prevTsUs = tsUs
			if seenGate[gateID] && seqLo < prevSeqLo[gateID] {
				seqEpoch[gateID] += 256
			}
			seenGate[gateID] = true
			prevSeqLo[gateID] = seqLo
			slotsView := curSlots[:len(curSlots):len(curSlots)]
			var pilotsView []PilotDescriptor
			if len(curPilots) == len(curSlots) {
				pilotsView = curPilots[:len(curPilots):len(curPilots)]
			}
			out = append(out, Sample{
				GateID:        gateID,
				SeqNum:        seqEpoch[gateID] + uint32(seqLo),
				TimestampUs:   tsUs,
				NoiseFloorDbm: nf,
				SlotIndices:   slotsView,
				Pilots:        pilotsView,
				RSSIDbm:       rssis,
			})

		default:
			return out, fmt.Errorf("unknown .rfbin record type 0x%02x", recType)
		}
	}
	return out, nil
}

// WindowOptions bounds `.rfbin` decoding by timestamp range, trailing duration, and/or maximum
// returned sample count so multi-hour `Open Practice` files (`100+ MB`) decode in milliseconds
// without allocating millions of historical `Sample` structs.
type WindowOptions struct {
	MinTsUs    uint64 // Inclusive lower timestamp bound (0 = unbounded unless TailUs > 0)
	MaxTsUs    uint64 // Inclusive upper timestamp bound (0 = unbounded)
	TailUs     uint64 // When > 0 and MinTsUs == 0, keeps only `[lastTsUs - TailUs, lastTsUs]`
	WarmupUs   uint64 // Optional DSP pre-roll before the effective lower bound
	MaxSamples int    // Hard cap on returned samples (> 0 peak-downsamples older history)
}

// ReadSessionWindow reads and decodes a bounded window of `sessionID`'s `.rfbin` trace, returning
// both the windowed/downsampled `Sample` slice and all `PilotDescriptor` metadata seen in the file.
func ReadSessionWindow(ts Store, sessionID string, opts WindowOptions) ([]Sample, []PilotDescriptor, error) {
	if ts == nil {
		return nil, nil, nil
	}
	raw, err := ts.ReadRawBytes(sessionID)
	if err != nil || len(raw) == 0 {
		return nil, nil, err
	}
	return DecodeSamplesWindow(raw, opts)
}

// DecodeSamplesWindow decodes `.rfbin` bytes using a zero-allocation metadata scan followed by
// a bounded decode pass honoring `opts`.
func DecodeSamplesWindow(raw []byte, opts WindowOptions) ([]Sample, []PilotDescriptor, error) {
	if len(raw) == 0 {
		return nil, nil, nil
	}
	if len(raw) < len(magicHeader) || string(raw[:len(magicHeader)]) != magicHeader {
		return nil, nil, errors.New("invalid .rfbin magic header")
	}

	// Fast zero-alloc pass 1: scan header records to discover `lastTsUs`, total sample count,
	// and deduplicated `PilotDescriptor` records across the entire session file.
	var (
		scanSlotCnt int
		prevTsUs    uint64
		firstTsUs   uint64
		lastTsUs    uint64
		totalCount  int
		allPilots   []PilotDescriptor
		seenPilots  = make(map[string]bool, 16)
	)
	for pos := len(magicHeader); pos < len(raw); {
		recType := raw[pos]
		pos++
		switch recType {
		case recSlotMap:
			if pos >= len(raw) {
				pos = len(raw)
				break
			}
			cnt := int(raw[pos])
			pos++
			if cnt == 0 || cnt > maxActiveSlotsPerRecord {
				return nil, nil, fmt.Errorf("invalid slot count %d in .rfbin", cnt)
			}
			if pos+cnt > len(raw) {
				pos = len(raw)
				break
			}
			scanSlotCnt = cnt
			pos += cnt

		case recPilotMap:
			if pos >= len(raw) {
				pos = len(raw)
				break
			}
			cnt := int(raw[pos])
			pos++
			if cnt == 0 || cnt > maxActiveSlotsPerRecord {
				return nil, nil, fmt.Errorf("invalid pilot map count %d in .rfbin", cnt)
			}
			truncated := false
			for i := 0; i < cnt; i++ {
				if pos+6 > len(raw) {
					truncated = true
					break
				}
				slotIdx := raw[pos]
				band := domain.Band(raw[pos+1])
				ch := raw[pos+2]
				freq := binary.LittleEndian.Uint16(raw[pos+3 : pos+5])
				nameLen := int(raw[pos+5])
				pos += 6
				if nameLen > maxCallsignRecordBytes {
					return nil, nil, fmt.Errorf("invalid pilot callsign length %d in .rfbin", nameLen)
				}
				if pos+nameLen > len(raw) {
					truncated = true
					break
				}
				name := string(raw[pos : pos+nameLen])
				pos += nameLen
				key := fmt.Sprintf("%s|%d|%d|%d|%d", strings.ToLower(strings.TrimSpace(name)), band, ch, freq, slotIdx)
				if !seenPilots[key] {
					seenPilots[key] = true
					allPilots = append(allPilots, PilotDescriptor{
						SlotIndex:    slotIdx,
						Band:         band,
						Channel:      ch,
						FrequencyMHz: freq,
						Callsign:     name,
					})
				}
			}
			if truncated {
				pos = len(raw)
			}

		case recFullTs:
			if scanSlotCnt == 0 {
				return nil, nil, errors.New(".rfbin sample before slot map")
			}
			need := 12 + 2*scanSlotCnt
			if pos+need > len(raw) {
				pos = len(raw)
				break
			}
			tsUs := binary.LittleEndian.Uint64(raw[pos+2 : pos+10])
			prevTsUs = tsUs
			if totalCount == 0 || tsUs < firstTsUs {
				firstTsUs = tsUs
			}
			if tsUs > lastTsUs {
				lastTsUs = tsUs
			}
			totalCount++
			pos += need

		case recDeltaTs:
			if scanSlotCnt == 0 {
				return nil, nil, errors.New(".rfbin delta sample before slot map")
			}
			need := 5 + 2*scanSlotCnt
			if pos+need > len(raw) {
				pos = len(raw)
				break
			}
			dt100 := binary.LittleEndian.Uint16(raw[pos+2 : pos+4])
			tsUs := prevTsUs + uint64(dt100)*100
			prevTsUs = tsUs
			if totalCount == 0 || tsUs < firstTsUs {
				firstTsUs = tsUs
			}
			if tsUs > lastTsUs {
				lastTsUs = tsUs
			}
			totalCount++
			pos += need

		default:
			return nil, nil, fmt.Errorf("unknown .rfbin record type 0x%02x", recType)
		}
	}

	if totalCount == 0 {
		return nil, allPilots, nil
	}

	effMinUs := opts.MinTsUs
	if effMinUs == 0 && opts.TailUs > 0 && lastTsUs > opts.TailUs {
		effMinUs = lastTsUs - opts.TailUs
	}
	decodeMinUs := effMinUs
	if opts.WarmupUs > 0 {
		if decodeMinUs > opts.WarmupUs {
			decodeMinUs -= opts.WarmupUs
		} else {
			decodeMinUs = 0
		}
	}
	effMaxUs := opts.MaxTsUs

	// Fast zero-alloc count of matching samples when windowed so we size arenas accurately
	// and compute peak-preserving bucket width if matching samples still exceed `opts.MaxSamples`.
	matchCount := totalCount
	matchMinUs := firstTsUs
	matchMaxUs := lastTsUs
	if decodeMinUs > firstTsUs || (effMaxUs > 0 && effMaxUs < lastTsUs) {
		matchCount = 0
		matchMinUs = 0
		matchMaxUs = 0
		scanSlotCnt = 0
		prevTsUs = 0
		for pos := len(magicHeader); pos < len(raw); {
			recType := raw[pos]
			pos++
			switch recType {
			case recSlotMap:
				if pos >= len(raw) {
					pos = len(raw)
					break
				}
				cnt := int(raw[pos])
				pos++
				if pos+cnt > len(raw) {
					pos = len(raw)
					break
				}
				scanSlotCnt = cnt
				pos += cnt
			case recPilotMap:
				if pos >= len(raw) {
					pos = len(raw)
					break
				}
				cnt := int(raw[pos])
				pos++
				for i := 0; i < cnt; i++ {
					if pos+6 > len(raw) {
						pos = len(raw)
						break
					}
					nl := int(raw[pos+5])
					pos += 6 + nl
				}
			case recFullTs:
				need := 12 + 2*scanSlotCnt
				if pos+need > len(raw) {
					pos = len(raw)
					break
				}
				tsUs := binary.LittleEndian.Uint64(raw[pos+2 : pos+10])
				prevTsUs = tsUs
				if tsUs >= decodeMinUs && (effMaxUs == 0 || tsUs <= effMaxUs) {
					if matchCount == 0 || tsUs < matchMinUs {
						matchMinUs = tsUs
					}
					if tsUs > matchMaxUs {
						matchMaxUs = tsUs
					}
					matchCount++
				}
				pos += need
			case recDeltaTs:
				need := 5 + 2*scanSlotCnt
				if pos+need > len(raw) {
					pos = len(raw)
					break
				}
				dt100 := binary.LittleEndian.Uint16(raw[pos+2 : pos+4])
				tsUs := prevTsUs + uint64(dt100)*100
				prevTsUs = tsUs
				if tsUs >= decodeMinUs && (effMaxUs == 0 || tsUs <= effMaxUs) {
					if matchCount == 0 || tsUs < matchMinUs {
						matchMinUs = tsUs
					}
					if tsUs > matchMaxUs {
						matchMaxUs = tsUs
					}
					matchCount++
				}
				pos += need
			default:
				pos = len(raw)
			}
		}
	}

	if matchCount == 0 {
		return nil, allPilots, nil
	}

	// When matching samples exceed `opts.MaxSamples` (e.g. a 10-hour unsplit session), keep the
	// trailing `fullResTailUs` at 100% native 50-100 Hz and peak-downsample older history per gate
	// during decoding so memory stays strictly bounded to `O(opts.MaxSamples)`.
	var olderBucketUs uint64
	var fullResStartUs uint64
	allocCap := matchCount
	if opts.MaxSamples > 0 && matchCount > opts.MaxSamples {
		allocCap = opts.MaxSamples + 1024
		const defaultFullResTailUs = uint64(960_000_000) // 16 min (covers 15-min Signals window)
		totalSpanUs := uint64(0)
		if matchMaxUs > matchMinUs {
			totalSpanUs = matchMaxUs - matchMinUs
		}
		tailUs := defaultFullResTailUs
		if totalSpanUs > 0 {
			propTailUs := (totalSpanUs * uint64(opts.MaxSamples/2)) / uint64(matchCount)
			if propTailUs < tailUs {
				tailUs = propTailUs
			}
		}
		if opts.MinTsUs == 0 && tailUs > 0 && matchMaxUs > matchMinUs+tailUs {
			fullResStartUs = matchMaxUs - tailUs
			olderSpanUs := fullResStartUs - matchMinUs
			olderBudget := opts.MaxSamples / 2
			if olderBudget < 512 {
				olderBudget = 512
			}
			// Assume up to ~4 active gate timers sharing the older budget.
			olderBucketUs = (olderSpanUs * 4) / uint64(olderBudget)
			if olderBucketUs < 40_000 {
				olderBucketUs = 40_000
			}
		} else if totalSpanUs > 0 {
			fullResStartUs = matchMaxUs + 1
			olderBucketUs = (totalSpanUs * 4) / uint64(opts.MaxSamples)
			if olderBucketUs < 20_000 {
				olderBucketUs = 20_000
			}
		}
	}

	out := make([]Sample, 0, allocCap)
	rssiArena := make([]float32, 0, allocCap*4+16)

	type pendingGateBucket struct {
		valid    bool
		bucketID uint64
		maxPeak  float32
		sample   Sample
		rssis    [maxActiveSlotsPerRecord]float32
	}
	var gateBuckets [256]pendingGateBucket
	flushGateBucket := func(gid uint8) {
		gb := &gateBuckets[gid]
		if !gb.valid {
			return
		}
		n := len(gb.sample.SlotIndices)
		aStart := len(rssiArena)
		rssiArena = append(rssiArena, gb.rssis[:n]...)
		gb.sample.RSSIDbm = rssiArena[aStart:len(rssiArena):len(rssiArena)]
		out = append(out, gb.sample)
		gb.valid = false
	}

	var (
		curSlots   []uint8
		curPilots  []PilotDescriptor
		seqEpoch   = make(map[uint8]uint32, 8)
		prevSeqLo  = make(map[uint8]uint8, 8)
		seenGate   = make(map[uint8]bool, 8)
		rssiTmp    [maxActiveSlotsPerRecord]float32
	)
	prevTsUs = 0

	emitRecord := func(gateID uint8, seqNum uint32, tsUs uint64, nf float32) {
		n := len(curSlots)
		slotsView := curSlots[:n:n]
		var pilotsView []PilotDescriptor
		if len(curPilots) == n {
			pilotsView = curPilots[:n:n]
		}
		if olderBucketUs > 0 && tsUs < fullResStartUs {
			bid := tsUs / olderBucketUs
			gb := &gateBuckets[gateID]
			peak := float32(-999.0)
			for i := 0; i < n; i++ {
				if rssiTmp[i] > peak {
					peak = rssiTmp[i]
				}
			}
			if !gb.valid || gb.bucketID != bid || len(gb.sample.SlotIndices) != n {
				flushGateBucket(gateID)
				gb.valid = true
				gb.bucketID = bid
				gb.maxPeak = peak
				gb.sample = Sample{
					GateID:        gateID,
					SeqNum:        seqNum,
					TimestampUs:   tsUs,
					NoiseFloorDbm: nf,
					SlotIndices:   slotsView,
					Pilots:        pilotsView,
				}
				copy(gb.rssis[:n], rssiTmp[:n])
			} else {
				for i := 0; i < n; i++ {
					if rssiTmp[i] > gb.rssis[i] {
						gb.rssis[i] = rssiTmp[i]
					}
				}
				if peak > gb.maxPeak {
					gb.maxPeak = peak
					gb.sample.TimestampUs = tsUs
					gb.sample.SeqNum = seqNum
				}
			}
			return
		}
		flushGateBucket(gateID)
		aStart := len(rssiArena)
		rssiArena = append(rssiArena, rssiTmp[:n]...)
		out = append(out, Sample{
			GateID:        gateID,
			SeqNum:        seqNum,
			TimestampUs:   tsUs,
			NoiseFloorDbm: nf,
			SlotIndices:   slotsView,
			Pilots:        pilotsView,
			RSSIDbm:       rssiArena[aStart:len(rssiArena):len(rssiArena)],
		})
	}

	for pos := len(magicHeader); pos < len(raw); {
		recType := raw[pos]
		pos++
		switch recType {
		case recSlotMap:
			if pos >= len(raw) {
				pos = len(raw)
				break
			}
			cnt := int(raw[pos])
			pos++
			if pos+cnt > len(raw) {
				pos = len(raw)
				break
			}
			slots := make([]uint8, cnt)
			copy(slots, raw[pos:pos+cnt])
			pos += cnt
			curSlots = slots
			if len(curPilots) != cnt {
				curPilots = nil
			}

		case recPilotMap:
			if pos >= len(raw) {
				pos = len(raw)
				break
			}
			cnt := int(raw[pos])
			pos++
			pilots := make([]PilotDescriptor, 0, cnt)
			truncated := false
			for i := 0; i < cnt; i++ {
				if pos+6 > len(raw) {
					truncated = true
					break
				}
				slotIdx := raw[pos]
				band := domain.Band(raw[pos+1])
				ch := raw[pos+2]
				freq := binary.LittleEndian.Uint16(raw[pos+3 : pos+5])
				nameLen := int(raw[pos+5])
				pos += 6
				if pos+nameLen > len(raw) {
					truncated = true
					break
				}
				name := string(raw[pos : pos+nameLen])
				pos += nameLen
				pilots = append(pilots, PilotDescriptor{
					SlotIndex:    slotIdx,
					Band:         band,
					Channel:      ch,
					FrequencyMHz: freq,
					Callsign:     name,
				})
			}
			if truncated {
				pos = len(raw)
				break
			}
			curPilots = pilots

		case recFullTs:
			n := len(curSlots)
			need := 12 + 2*n
			if pos+need > len(raw) {
				pos = len(raw)
				break
			}
			gateID := raw[pos]
			seqLo := raw[pos+1]
			tsUs := binary.LittleEndian.Uint64(raw[pos+2 : pos+10])
			prevTsUs = tsUs
			if seenGate[gateID] && seqLo < prevSeqLo[gateID] {
				seqEpoch[gateID] += 256
			}
			seenGate[gateID] = true
			prevSeqLo[gateID] = seqLo
			if tsUs >= decodeMinUs && (effMaxUs == 0 || tsUs <= effMaxUs) {
				nf := dequantizeRssiQ20(int16(binary.LittleEndian.Uint16(raw[pos+10 : pos+12])))
				off := pos + 12
				for i := 0; i < n; i++ {
					rssiTmp[i] = dequantizeRssiQ20(int16(binary.LittleEndian.Uint16(raw[off : off+2])))
					off += 2
				}
				emitRecord(gateID, seqEpoch[gateID]+uint32(seqLo), tsUs, nf)
			}
			pos += need

		case recDeltaTs:
			n := len(curSlots)
			need := 5 + 2*n
			if pos+need > len(raw) {
				pos = len(raw)
				break
			}
			gateID := raw[pos]
			seqLo := raw[pos+1]
			dt100 := binary.LittleEndian.Uint16(raw[pos+2 : pos+4])
			tsUs := prevTsUs + uint64(dt100)*100
			prevTsUs = tsUs
			if seenGate[gateID] && seqLo < prevSeqLo[gateID] {
				seqEpoch[gateID] += 256
			}
			seenGate[gateID] = true
			prevSeqLo[gateID] = seqLo
			if tsUs >= decodeMinUs && (effMaxUs == 0 || tsUs <= effMaxUs) {
				nf := float32(int8(raw[pos+4]))
				off := pos + 5
				for i := 0; i < n; i++ {
					rssiTmp[i] = dequantizeRssiQ20(int16(binary.LittleEndian.Uint16(raw[off : off+2])))
					off += 2
				}
				emitRecord(gateID, seqEpoch[gateID]+uint32(seqLo), tsUs, nf)
			}
			pos += need

		default:
			pos = len(raw)
		}
	}

	for gid := 0; gid < 256; gid++ {
		flushGateBucket(uint8(gid))
	}
	if olderBucketUs > 0 && len(out) > 1 {
		sort.Slice(out, func(i, j int) bool { return out[i].TimestampUs < out[j].TimestampUs })
	}
	return out, allPilots, nil
}

// ExtractTracePilots returns the deduplicated `PilotDescriptor` entries recorded inside `samples`
// in first-seen order.
func ExtractTracePilots(samples []Sample) []PilotDescriptor {
	var out []PilotDescriptor
	seen := make(map[string]bool)
	var lastSlice *PilotDescriptor
	for i := range samples {
		ps := samples[i].Pilots
		if len(ps) == 0 {
			continue
		}
		if &ps[0] == lastSlice {
			continue
		}
		lastSlice = &ps[0]
		for _, p := range ps {
			key := fmt.Sprintf("%s|%d|%d|%d|%d", strings.ToLower(strings.TrimSpace(p.Callsign)), p.Band, p.Channel, p.FrequencyMHz, p.SlotIndex)
			if seen[key] {
				continue
			}
			seen[key] = true
			out = append(out, p)
		}
	}
	return out
}

// ToTelemetryFrames expands compact `Sample` records back into full `domain.TimerTelemetryFrame`
// items using default `slotIdx - 1` array positions.
func ToTelemetryFrames(samples []Sample) []domain.TimerTelemetryFrame {
	return ToTelemetryFramesWithSlotMap(samples, nil)
}

// ToTelemetryFramesWithSlotMap expands compact `Sample` records back into full
// `domain.TimerTelemetryFrame` items, placing each pilot's RSSI at `slotToPos[slotIdx]`.
func ToTelemetryFramesWithSlotMap(samples []Sample, slotToPos map[uint8]int) []domain.TimerTelemetryFrame {
	if slotToPos == nil {
		return ToTelemetryFramesWithResolver(samples, nil)
	}
	return ToTelemetryFramesWithResolver(samples, func(slotIdx uint8, _ *PilotDescriptor) int {
		if pos, ok := slotToPos[slotIdx]; ok {
			return pos
		}
		return -1
	})
}

// ToTelemetryFramesWithResolver expands compact `Sample` records back into full
// `domain.TimerTelemetryFrame` items using `resolve(slotIdx, desc)` to map each recorded pilot
// (by callsign + channel/frequency or slot index) onto a `0 .. MaxPilotPoolSize-1` `RSSI` slot.
func ToTelemetryFramesWithResolver(
	samples []Sample,
	resolve func(slotIdx uint8, desc *PilotDescriptor) int,
) []domain.TimerTelemetryFrame {
	out := make([]domain.TimerTelemetryFrame, len(samples))
	for i, s := range samples {
		var rssi [domain.MaxPilotPoolSize]float32
		var rawRssi [domain.MaxPilotPoolSize]float32
		for j := range rssi {
			rssi[j] = -127.0
			rawRssi[j] = -127.0
		}
		hasRaw := len(s.RawRSSIDbm) > 0
		hasPilots := len(s.Pilots) >= len(s.SlotIndices)
		for k, slotIdx := range s.SlotIndices {
			if k >= len(s.RSSIDbm) || slotIdx < 1 {
				continue
			}
			pos := int(slotIdx) - 1
			if resolve != nil {
				var desc *PilotDescriptor
				if hasPilots {
					desc = &s.Pilots[k]
				}
				pos = resolve(slotIdx, desc)
			}
			if pos >= 0 && pos < domain.MaxPilotPoolSize {
				rssi[pos] = s.RSSIDbm[k]
				if hasRaw && k < len(s.RawRSSIDbm) {
					rawRssi[pos] = s.RawRSSIDbm[k]
				}
			}
		}
		out[i] = domain.TimerTelemetryFrame{
			TimerID:       s.GateID,
			SeqNum:        s.SeqNum,
			TimestampUs:   s.TimestampUs,
			RSSI:          rssi,
			HasRawRSSI:    hasRaw,
			RawRSSI:       rawRssi,
			BatteryMv:     4100,
			NoiseFloorDbm: s.NoiseFloorDbm,
		}
	}
	return out
}

// SummarizeSamples computes sample count and duration in seconds from decoded samples.
func SummarizeSamples(sessionID string, samples []Sample, sizeBytes int64) Summary {
	sum := Summary{
		SessionID:   sessionID,
		SampleCount: len(samples),
		SizeBytes:   sizeBytes,
	}
	if len(samples) >= 2 {
		minTs := samples[0].TimestampUs
		maxTs := samples[0].TimestampUs
		for _, s := range samples[1:] {
			if s.TimestampUs < minTs {
				minTs = s.TimestampUs
			}
			if s.TimestampUs > maxTs {
				maxTs = s.TimestampUs
			}
		}
		if maxTs > minTs {
			sum.DurationSec = float64(maxTs-minTs) / 1e6
		}
	}
	return sum
}

// ---------------------------------------------------------------------------
// FileStore: Non-blocking buffered background `.rfbin` writer on native OSes
// ---------------------------------------------------------------------------

type writeCmdKind uint8

const (
	cmdAppend writeCmdKind = iota + 1
	cmdFlush
	cmdSeal
)

type writeCmd struct {
	kind      writeCmdKind
	sessionID string
	sample    Sample
	reply     chan Summary
}

type openTraceFile struct {
	path string
	file *os.File
	buf  *bufio.Writer
	enc  streamEncoder
}

// FileStore persists `.rfbin` files under `dir` using a dedicated background writer goroutine so
// high-rate BLE/USB telemetry ingestion never touches the filesystem synchronously.
type FileStore struct {
	dir      string
	cmdCh    chan writeCmd
	stopCh   chan struct{}
	doneCh   chan struct{}
	stopOnce sync.Once
	ioMu     sync.Mutex // coordinates Read/Delete with background writer flushes
}

// NewFileStore opens or creates `dir` and launches the background buffered writer goroutine.
func NewFileStore(dir string) (*FileStore, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	fs := &FileStore{
		dir:    dir,
		cmdCh:  make(chan writeCmd, 16384),
		stopCh: make(chan struct{}),
		doneCh: make(chan struct{}),
	}
	go fs.loop()
	return fs, nil
}

func (f *FileStore) pathFor(sessionID string) string {
	id := sanitizeSessionID(sessionID)
	if id == "" {
		return ""
	}
	return filepath.Join(f.dir, id+".rfbin")
}

func (f *FileStore) Append(sessionID string, sample Sample) {
	if sessionID == "" || len(sample.SlotIndices) == 0 {
		return
	}
	select {
	case f.cmdCh <- writeCmd{kind: cmdAppend, sessionID: sessionID, sample: sample}:
	default:
		// Never stall live timing if disk is wedged.
	}
}

func (f *FileStore) FlushSession(sessionID string) {
	if sessionID == "" {
		return
	}
	reply := make(chan Summary, 1)
	select {
	case f.cmdCh <- writeCmd{kind: cmdFlush, sessionID: sessionID, reply: reply}:
		select {
		case <-reply:
		case <-f.doneCh:
		}
	case <-f.doneCh:
	}
}

func (f *FileStore) SealSession(sessionID string) Summary {
	if sessionID == "" {
		return Summary{}
	}
	reply := make(chan Summary, 1)
	select {
	case f.cmdCh <- writeCmd{kind: cmdSeal, sessionID: sessionID, reply: reply}:
		select {
		case sum := <-reply:
			return sum
		case <-f.doneCh:
			return Summary{SessionID: sessionID}
		}
	case <-f.doneCh:
		return Summary{SessionID: sessionID}
	}
}

func (f *FileStore) ReadRawBytes(sessionID string) ([]byte, error) {
	f.FlushSession(sessionID)
	p := f.pathFor(sessionID)
	if p == "" {
		return nil, os.ErrNotExist
	}
	f.ioMu.Lock()
	defer f.ioMu.Unlock()
	b, err := os.ReadFile(p)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	return b, err
}

func (f *FileStore) ReadSession(sessionID string) ([]Sample, error) {
	raw, err := f.ReadRawBytes(sessionID)
	if err != nil || len(raw) == 0 {
		return nil, err
	}
	return DecodeSamples(raw)
}

func (f *FileStore) WriteRawBytes(sessionID string, raw []byte) (Summary, error) {
	_ = f.SealSession(sessionID)
	p := f.pathFor(sessionID)
	if p == "" {
		return Summary{}, errors.New("empty sessionId")
	}
	samples, err := DecodeSamples(raw)
	if err != nil {
		return Summary{}, err
	}
	f.ioMu.Lock()
	err = os.WriteFile(p, raw, 0o644)
	f.ioMu.Unlock()
	if err != nil {
		return Summary{}, err
	}
	return SummarizeSamples(sessionID, samples, int64(len(raw))), nil
}

func (f *FileStore) DeleteSession(sessionID string) error {
	_ = f.SealSession(sessionID)
	p := f.pathFor(sessionID)
	if p == "" {
		return nil
	}
	f.ioMu.Lock()
	defer f.ioMu.Unlock()
	err := os.Remove(p)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}

func (f *FileStore) TotalBytes() int64 {
	f.ioMu.Lock()
	defer f.ioMu.Unlock()
	entries, err := os.ReadDir(f.dir)
	if err != nil {
		return 0
	}
	var total int64
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".rfbin") {
			continue
		}
		if info, err := e.Info(); err == nil {
			total += info.Size()
		}
	}
	return total
}

func (f *FileStore) ListSessionIDs() []string {
	f.ioMu.Lock()
	defer f.ioMu.Unlock()
	entries, err := os.ReadDir(f.dir)
	if err != nil {
		return nil
	}
	out := make([]string, 0, len(entries))
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".rfbin") {
			continue
		}
		out = append(out, strings.TrimSuffix(e.Name(), ".rfbin"))
	}
	sort.Strings(out)
	return out
}

func (f *FileStore) Close() error {
	f.stopOnce.Do(func() {
		close(f.stopCh)
		<-f.doneCh
	})
	return nil
}

func (f *FileStore) loop() {
	defer close(f.doneCh)
	openFiles := make(map[string]*openTraceFile)
	ticker := time.NewTicker(2500 * time.Millisecond)
	defer ticker.Stop()

	summaryFor := func(sessionID string, of *openTraceFile) Summary {
		var size int64
		p := f.pathFor(sessionID)
		if p != "" {
			if st, err := os.Stat(p); err == nil {
				size = st.Size()
			}
		}
		if of != nil {
			var dur float64
			if of.enc.lastTsUs > of.enc.firstTsUs {
				dur = float64(of.enc.lastTsUs-of.enc.firstTsUs) / 1e6
			}
			return Summary{
				SessionID:   sessionID,
				SampleCount: of.enc.sampleCount,
				DurationSec: dur,
				SizeBytes:   size,
			}
		}
		if p != "" && size > 0 {
			if raw, err := os.ReadFile(p); err == nil {
				if samples, err := DecodeSamples(raw); err == nil {
					return SummarizeSamples(sessionID, samples, size)
				}
			}
		}
		return Summary{SessionID: sessionID, SizeBytes: size}
	}

	closeOne := func(sessionID string) Summary {
		clean := sanitizeSessionID(sessionID)
		of := openFiles[clean]
		f.ioMu.Lock()
		if of != nil {
			_ = of.buf.Flush()
			_ = of.file.Close()
			delete(openFiles, clean)
		}
		sum := summaryFor(sessionID, of)
		f.ioMu.Unlock()
		return sum
	}

	handleCmd := func(cmd writeCmd) {
		switch cmd.kind {
		case cmdAppend:
			clean := sanitizeSessionID(cmd.sessionID)
			if clean == "" {
				return
			}
			f.ioMu.Lock()
			of := openFiles[clean]
			if of == nil {
				p := f.pathFor(cmd.sessionID)
				var existing []Sample
				if raw, err := os.ReadFile(p); err == nil && len(raw) > 0 {
					existing, _ = DecodeSamples(raw)
				}
				fl, err := os.OpenFile(p, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
				if err != nil {
					f.ioMu.Unlock()
					return
				}
				bw := bufio.NewWriterSize(fl, 64*1024)
				of = &openTraceFile{path: p, file: fl, buf: bw}
				for _, prev := range existing {
					_ = of.enc.encodeSample(of.buf, prev)
				}
				openFiles[clean] = of
			}
			_ = of.enc.encodeSample(of.buf, cmd.sample)
			f.ioMu.Unlock()

		case cmdFlush:
			clean := sanitizeSessionID(cmd.sessionID)
			f.ioMu.Lock()
			of := openFiles[clean]
			if of != nil {
				_ = of.buf.Flush()
			}
			sum := summaryFor(cmd.sessionID, of)
			f.ioMu.Unlock()
			if cmd.reply != nil {
				cmd.reply <- sum
			}

		case cmdSeal:
			sum := closeOne(cmd.sessionID)
			if cmd.reply != nil {
				cmd.reply <- sum
			}
		}
	}

	for {
		select {
		case <-f.stopCh:
			for {
				select {
				case cmd := <-f.cmdCh:
					handleCmd(cmd)
				default:
					f.ioMu.Lock()
					for k, of := range openFiles {
						_ = of.buf.Flush()
						_ = of.file.Close()
						delete(openFiles, k)
					}
					f.ioMu.Unlock()
					return
				}
			}
		case cmd := <-f.cmdCh:
			handleCmd(cmd)
		case <-ticker.C:
			f.ioMu.Lock()
			for _, of := range openFiles {
				_ = of.buf.Flush()
			}
			f.ioMu.Unlock()
		}
	}
}

// ---------------------------------------------------------------------------
// MemoryStore: In-memory `.rfbin` store for Browser WASM & unit tests
// ---------------------------------------------------------------------------

type memEntry struct {
	buf bytes.Buffer
	enc streamEncoder
}

// MemoryStore stores `.rfbin`-encoded traces in RAM using the exact same binary wire format.
type MemoryStore struct {
	mu      sync.RWMutex
	entries map[string]*memEntry
}

func NewMemoryStore() *MemoryStore {
	return &MemoryStore{
		entries: make(map[string]*memEntry),
	}
}

func (m *MemoryStore) Append(sessionID string, sample Sample) {
	clean := sanitizeSessionID(sessionID)
	if clean == "" || len(sample.SlotIndices) == 0 {
		return
	}
	m.mu.Lock()
	e := m.entries[clean]
	if e == nil {
		e = &memEntry{}
		m.entries[clean] = e
	}
	_ = e.enc.encodeSample(&e.buf, sample)
	m.mu.Unlock()
}

func (m *MemoryStore) FlushSession(string) {}

func (m *MemoryStore) SealSession(sessionID string) Summary {
	clean := sanitizeSessionID(sessionID)
	m.mu.RLock()
	e := m.entries[clean]
	if e == nil {
		m.mu.RUnlock()
		return Summary{SessionID: sessionID}
	}
	var dur float64
	if e.enc.lastTsUs > e.enc.firstTsUs {
		dur = float64(e.enc.lastTsUs-e.enc.firstTsUs) / 1e6
	}
	sum := Summary{
		SessionID:   sessionID,
		SampleCount: e.enc.sampleCount,
		DurationSec: dur,
		SizeBytes:   int64(e.buf.Len()),
	}
	m.mu.RUnlock()
	return sum
}

func (m *MemoryStore) ReadRawBytes(sessionID string) ([]byte, error) {
	clean := sanitizeSessionID(sessionID)
	m.mu.RLock()
	e := m.entries[clean]
	if e == nil {
		m.mu.RUnlock()
		return nil, nil
	}
	cp := append([]byte(nil), e.buf.Bytes()...)
	m.mu.RUnlock()
	return cp, nil
}

func (m *MemoryStore) ReadSession(sessionID string) ([]Sample, error) {
	raw, err := m.ReadRawBytes(sessionID)
	if err != nil || len(raw) == 0 {
		return nil, err
	}
	return DecodeSamples(raw)
}

func (m *MemoryStore) WriteRawBytes(sessionID string, raw []byte) (Summary, error) {
	clean := sanitizeSessionID(sessionID)
	if clean == "" {
		return Summary{}, errors.New("empty sessionId")
	}
	samples, err := DecodeSamples(raw)
	if err != nil {
		return Summary{}, err
	}
	m.mu.Lock()
	e := &memEntry{}
	for _, s := range samples {
		_ = e.enc.encodeSample(&e.buf, s)
	}
	m.entries[clean] = e
	m.mu.Unlock()
	return SummarizeSamples(sessionID, samples, int64(len(raw))), nil
}

func (m *MemoryStore) DeleteSession(sessionID string) error {
	clean := sanitizeSessionID(sessionID)
	m.mu.Lock()
	delete(m.entries, clean)
	m.mu.Unlock()
	return nil
}

func (m *MemoryStore) TotalBytes() int64 {
	m.mu.RLock()
	var total int64
	for _, e := range m.entries {
		total += int64(e.buf.Len())
	}
	m.mu.RUnlock()
	return total
}

func (m *MemoryStore) ListSessionIDs() []string {
	m.mu.RLock()
	out := make([]string, 0, len(m.entries))
	for k := range m.entries {
		out = append(out, k)
	}
	m.mu.RUnlock()
	sort.Strings(out)
	return out
}

func (m *MemoryStore) Close() error {
	return nil
}
