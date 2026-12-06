package gatecam

import (
	"fmt"
	"math"
	"sort"
)

// DefaultGateLine returns a centered vertical Gate Plane Line with Left -> Right flight direction.
func DefaultGateLine() GateLine {
	return GateLine{
		P1X:               0.50,
		P1Y:               0.14,
		P2X:               0.50,
		P2Y:               0.86,
		DirSign:           1,
		BandHalfWidthNorm: 0.18,
		Locked:            false,
	}
}

// DefaultCameraConfig returns camera capture defaults: Auto shutter, 1.0x lens, and fixed Gate focus
// (~2.8 m hyperfocal) so passing hands/drones never cause focus hunting.
func DefaultCameraConfig() CameraConfig {
	return CameraConfig{
		TargetFPS:          120,
		ShutterUs:          0,
		ZoomRatio:          1.0,
		FocusMode:          "gate",
		FocusLocked:        true,
		MotionModel:        "mog2",
		Sensitivity:        16.0,
		LookbackHalfMs:     450,
		RollingShutterComp: true,
	}
}

// GateNormalPx returns `(p1x, p1y, txUnit, tyUnit, segLenPx, nxUnit, nyUnit)` in pixel coordinates.
// When P1 is top `(x, y1)` and P2 is bottom `(x, y2)` with `DirSign = +1`, `(nx, ny) = (+1, 0)` (Left -> Right).
func GateNormalPx(g GateLine, width, height float64) (p1x, p1y, tx, ty, segLen, nx, ny float64) {
	if width <= 0 {
		width = 640
	}
	if height <= 0 {
		height = 360
	}
	dir := 1.0
	if g.DirSign < 0 {
		dir = -1.0
	}
	p1x = g.P1X * width
	p1y = g.P1Y * height
	dx := g.P2X*width - p1x
	dy := g.P2Y*height - p1y
	segLen = math.Hypot(dx, dy)
	if segLen < 1e-3 {
		return p1x, p1y, 0, 1, 1, dir, 0
	}
	tx = dx / segLen
	ty = dy / segLen
	nx = dir * ty
	ny = -dir * tx
	return p1x, p1y, tx, ty, segLen, nx, ny
}

// FrameTimestampUs converts a frame's hardware sensor readout start + rolling-shutter row skew +
// half exposure duration into SlapRF's `serverTimestampUs` clock domain.
func FrameTimestampUs(obs FrameObservation, rowNorm float64, clockOffsetUs int64, rollingShutterComp bool) uint64 {
	if rowNorm < 0 {
		rowNorm = 0
	} else if rowNorm > 1 {
		rowNorm = 1
	}
	var skewNs int64
	if rollingShutterComp && obs.RollingShutterSkewNs > 0 {
		skewNs = int64(math.Round(rowNorm * float64(obs.RollingShutterSkewNs)))
	}
	midSensorNs := obs.SensorTimestampNs + skewNs + obs.ExposureTimeNs/2
	us := midSensorNs/1000 + clockOffsetUs
	if us < 0 {
		return 0
	}
	return uint64(us)
}

func rowNormForObservation(f FrameObservation, cxNorm, cyNorm, w, h float64) float64 {
	if f.SensorRotDeg == 90 || (f.SensorRotDeg == 0 && h > w) {
		return 1.0 - cxNorm
	}
	if f.SensorRotDeg == 270 {
		return cxNorm
	}
	return cyNorm
}

func candidatesForFrame(f FrameObservation) []BlobCandidate {
	if len(f.Candidates) > 0 {
		return f.Candidates
	}
	if f.HasBlob {
		return []BlobCandidate{{
			CX:     f.BlobCX,
			CY:     f.BlobCY,
			BoxX:   f.BlobBoxX,
			BoxY:   f.BlobBoxY,
			BoxW:   f.BlobBoxW,
			BoxH:   f.BlobBoxH,
			AreaPx: f.BlobAreaPx,
		}}
	}
	return nil
}

func applyBlobCandidate(f *FrameObservation, c BlobCandidate, p1x, p1y, nx, ny, w, h float64, rfTsUs uint64, clockOffsetUs int64, rsComp bool) {
	f.HasBlob = true
	f.BlobCX = c.CX
	f.BlobCY = c.CY
	f.BlobBoxX = c.BoxX
	f.BlobBoxY = c.BoxY
	f.BlobBoxW = c.BoxW
	f.BlobBoxH = c.BoxH
	f.BlobAreaPx = c.AreaPx
	row := rowNormForObservation(*f, c.CX, c.CY, w, h)
	tsUs := FrameTimestampUs(*f, row, clockOffsetUs, rsComp)
	f.FrameTimestampUs = tsUs
	f.RelToRFMs = round3(float64(int64(tsUs)-int64(rfTsUs)) / 1000.0)
	rx := c.CX*w - p1x
	ry := c.CY*h - p1y
	f.SignedDistPx = round2(rx*nx + ry*ny)
}

// SolveLookback analyzes per-frame OpenCV observations in a lookback burst around `rfTimestampUs`,
// populates per-frame timestamps and signed distances `d_k` from the Gate Plane Line, identifies
// the forward-moving drone trajectory crossing `d = 0`, computes sub-frame `CamTimestampUs` + `GateBiasMs`
// from raw un-interpolated sensor observations, and bidirectionally links the full frame entry-to-exit path.
func SolveLookback(rec *PassRecord, frames []FrameObservation, gate GateLine, clockOffsetUs int64, rollingShutterComp bool) {
	rec.GateSnapshot = gate
	rec.FrameCount = len(frames)
	if len(frames) == 0 {
		rec.Status = PassStatusNeedsManual
		rec.AutoStatus = PassStatusNeedsManual
		rec.Frames = []FrameObservation{}
		return
	}

	w := float64(frames[0].FrameWidth)
	h := float64(frames[0].FrameHeight)
	if w <= 0 {
		w = 640
	}
	if h <= 0 {
		h = 360
	}
	p1x, p1y, tx, ty, segLen, nx, ny := GateNormalPx(gate, w, h)
	bandHalfPx := gate.BandHalfWidthNorm * w
	if bandHalfPx < 40 {
		bandHalfPx = 115
	}
	corridorLimitPx := math.Max(bandHalfPx*1.55, 150.0)

	// 1. Stamp every frame's timestamp & signed Gate-Line distance, selecting the best gate-corridor
	// candidate when multiple motion blobs exist so background edge motion never masks the crossing quad.
	nearestRFIdx := 0
	nearestRFAbsUs := uint64(math.MaxUint64)
	var candidateIdxs []int

	for i := range frames {
		f := &frames[i]
		f.Index = i
		f.OnTrack = false
		cands := candidatesForFrame(*f)

		var pickedCorridor *BlobCandidate
		bestCorridorScore := -1e9
		for ci := range cands {
			c := &cands[ci]
			rx := c.CX*w - p1x
			ry := c.CY*h - p1y
			along := rx*tx + ry*ty
			signedD := rx*nx + ry*ny
			if along >= -0.25*segLen && along <= 1.25*segLen && math.Abs(signedD) <= corridorLimitPx {
				sc := 300.0 - math.Abs(signedD) + math.Min(80.0, float64(c.AreaPx)*0.12)
				if sc > bestCorridorScore {
					bestCorridorScore = sc
					pickedCorridor = c
				}
			}
		}

		if pickedCorridor != nil {
			applyBlobCandidate(f, *pickedCorridor, p1x, p1y, nx, ny, w, h, rec.RFTimestampUs, clockOffsetUs, rollingShutterComp)
			candidateIdxs = append(candidateIdxs, i)
		} else if len(cands) > 0 {
			applyBlobCandidate(f, cands[0], p1x, p1y, nx, ny, w, h, rec.RFTimestampUs, clockOffsetUs, rollingShutterComp)
		} else {
			tsUs := FrameTimestampUs(*f, 0.5, clockOffsetUs, rollingShutterComp)
			f.FrameTimestampUs = tsUs
			f.RelToRFMs = round3(float64(int64(tsUs)-int64(rec.RFTimestampUs)) / 1000.0)
		}

		var absDiff uint64
		if f.FrameTimestampUs >= rec.RFTimestampUs {
			absDiff = f.FrameTimestampUs - rec.RFTimestampUs
		} else {
			absDiff = rec.RFTimestampUs - f.FrameTimestampUs
		}
		if absDiff < nearestRFAbsUs {
			nearestRFAbsUs = absDiff
			nearestRFIdx = i
		}
	}
	rec.RFNearestFrameIdx = nearestRFIdx

	// Estimate nominal frame period (ms) for frame-unit bias reporting.
	framePeriodMs := estimateFramePeriodMs(frames)

	// 2. Group gate-corridor detections into contiguous, kinematically consistent forward tracks
	// (allowing up to 3 missed frames, and capping Euclidean step displacement so unrelated sensor
	// grain speckles across the room can never be linked into a fake crossing).
	type trackSeg struct {
		idxs []int
	}
	var tracks []trackSeg
	for _, idx := range candidateIdxs {
		placed := false
		if len(tracks) > 0 {
			cur := &tracks[len(tracks)-1]
			prevIdx := cur.idxs[len(cur.idxs)-1]
			gap := idx - prevIdx
			if gap <= 6 {
				prevF := frames[prevIdx]
				curF := frames[idx]
				dStep := curF.SignedDistPx - prevF.SignedDistPx
				dxPx := (curF.BlobCX - prevF.BlobCX) * w
				dyPx := (curF.BlobCY - prevF.BlobCY) * h
				stepDistPx := math.Hypot(dxPx, dyPx)
				effGap := float64(gap)
				if framePeriodMs > 0.5 && curF.FrameTimestampUs > prevF.FrameTimestampUs {
					dtMs := float64(curF.FrameTimestampUs-prevF.FrameTimestampUs) / 1000.0
					timeGap := math.Min(16.0, dtMs/framePeriodMs)
					if timeGap > effGap {
						effGap = timeGap
					}
				}
				maxStepPx := 48.0 * effGap
				// When the physical gate post sits directly on the Gate Line (d = 0), it occludes the middle
				// of the passing drone so the visible centroid jumps ~55..95 px from the approach side of the
				// post to the departure side while staying at the same gate height (small |dAlong|).
				crossingPost := prevF.SignedDistPx <= 8.0 && curF.SignedDistPx >= -8.0 &&
					math.Abs(prevF.SignedDistPx) <= 68.0 && math.Abs(curF.SignedDistPx) <= 68.0
				if crossingPost {
					dAlong := math.Abs(dxPx*tx + dyPx*ty)
					hasRealDroneArea := (prevF.BlobAreaPx == 0 && curF.BlobAreaPx == 0) ||
						prevF.BlobAreaPx >= 90 || curF.BlobAreaPx >= 90
					if dAlong <= 34.0+10.0*float64(gap) && hasRealDroneArea {
						postBridgeMax := 108.0 + 16.0*float64(gap-1)
						if postBridgeMax > maxStepPx {
							maxStepPx = postBridgeMax
						}
					}
				}
				if dStep >= -4.0 && dStep <= maxStepPx && stepDistPx <= maxStepPx {
					cur.idxs = append(cur.idxs, idx)
					placed = true
				}
			}
		}
		if !placed {
			tracks = append(tracks, trackSeg{idxs: []int{idx}})
		}
	}

	// 3. Score tracks: must advance forward across or right onto d = 0 with physical support.
	minTrackFrames := 3
	if framePeriodMs > 0 && framePeriodMs < 10.0 {
		minTrackFrames = 4
	}
	bestTrackIdx := -1
	bestScore := -1e9
	for ti, tr := range tracks {
		if len(tr.idxs) < minTrackFrames {
			continue
		}
		first := frames[tr.idxs[0]]
		last := frames[tr.idxs[len(tr.idxs)-1]]
		advance := last.SignedDistPx - first.SignedDistPx
		if advance < 12.0 {
			continue
		}
		minD := first.SignedDistPx
		maxD := first.SignedDistPx
		minAbsD := math.Abs(first.SignedDistPx)
		closestFrame := tr.idxs[0]
		flowForwardSum := 0.0
		maxTrackArea := 0
		hasAreaMeta := false
		for _, k := range tr.idxs {
			d := frames[k].SignedDistPx
			if d < minD {
				minD = d
			}
			if d > maxD {
				maxD = d
			}
			if math.Abs(d) < minAbsD {
				minAbsD = math.Abs(d)
				closestFrame = k
			}
			if frames[k].BlobAreaPx > 0 {
				hasAreaMeta = true
				if frames[k].BlobAreaPx > maxTrackArea {
					maxTrackArea = frames[k].BlobAreaPx
				}
			}
			flowForwardSum += frames[k].FlowVX*nx + frames[k].FlowVY*ny
		}
		if hasAreaMeta && maxTrackArea < 42 {
			continue
		}
		straddles := minD <= 2.5 && maxD >= -2.5 && (minD <= 0 && maxD >= 0 || minAbsD <= 5.5)
		if !straddles {
			continue
		}
		if flowForwardSum < -4.0 {
			continue
		}
		timeDistMs := math.Abs(frames[closestFrame].RelToRFMs)
		if timeDistMs > 650.0 {
			continue
		}
		score := 400.0 - timeDistMs*0.35 + math.Min(60.0, float64(len(tr.idxs))*5.0) + math.Min(40.0, advance*0.4)
		if score > bestScore {
			bestScore = score
			bestTrackIdx = ti
		}
	}

	if bestTrackIdx < 0 {
		rec.Status = PassStatusNeedsManual
		rec.AutoStatus = PassStatusNeedsManual
		rec.CrossingFrameIdx = nearestRFIdx
		rec.Confidence = 0
		rec.Frames = frames
		if len(frames[nearestRFIdx].JPEG) > 0 {
			rec.ThumbJPEG = frames[nearestRFIdx].JPEG
		}
		return
	}

	chosen := tracks[bestTrackIdx].idxs

	// 4. Find crossing frame k* (minimal |d_k|) and sub-frame zero-crossing interpolation.
	crossIdx := chosen[0]
	minAbs := math.Abs(frames[crossIdx].SignedDistPx)
	var totalFlow float64
	var maxArea int
	for i, k := range chosen {
		d := math.Abs(frames[k].SignedDistPx)
		if d < minAbs {
			minAbs = d
			crossIdx = k
		}
		if frames[k].BlobAreaPx > maxArea {
			maxArea = frames[k].BlobAreaPx
		}
		if i > 0 {
			prev := frames[chosen[i-1]]
			cur := frames[k]
			span := float64(k - chosen[i-1])
			stepPx := math.Hypot((cur.BlobCX-prev.BlobCX)*w, (cur.BlobCY-prev.BlobCY)*h) / span
			totalFlow += stepPx
		}
	}
	avgSpeedPx := 0.0
	if len(chosen) > 1 {
		avgSpeedPx = round1(totalFlow / float64(len(chosen)-1))
	}

	// Bracket [a, b] where d_a <= 0 and d_b >= 0
	bracketA, bracketB := -1, -1
	for i := 0; i < len(chosen)-1; i++ {
		ka, kb := chosen[i], chosen[i+1]
		if frames[ka].SignedDistPx <= 0 && frames[kb].SignedDistPx >= 0 {
			bracketA, bracketB = ka, kb
			break
		}
	}

	var camTsUs uint64
	fracFrame := float64(crossIdx)
	if bracketA >= 0 && bracketB >= 0 {
		fa := frames[bracketA]
		fb := frames[bracketB]
		denom := fb.SignedDistPx - fa.SignedDistPx
		alpha := 0.5
		if denom > 1e-6 {
			alpha = (-fa.SignedDistPx) / denom
		}
		if alpha < 0 {
			alpha = 0
		} else if alpha > 1 {
			alpha = 1
		}
		ta := float64(fa.FrameTimestampUs)
		tb := float64(fb.FrameTimestampUs)
		// Refine with local weighted linear regression across up to 6 track samples around 0,
		// clamped strictly within the bracketing interval [ta, tb].
		regTs, ok := fitZeroCrossingUs(frames, chosen, crossIdx)
		interpTs := ta + alpha*(tb-ta)
		if ok && regTs >= ta && regTs <= tb {
			camTsUs = uint64(math.Round(0.5*interpTs + 0.5*regTs))
		} else {
			camTsUs = uint64(math.Round(interpTs))
		}
		if tb > ta {
			fracFrame = float64(bracketA) + ((float64(camTsUs)-ta)/(tb-ta))*float64(bracketB-bracketA)
		}
	} else {
		// Closest frame was within 5 px of 0 without straddling
		if regTs, ok := fitZeroCrossingUs(frames, chosen, crossIdx); ok {
			camTsUs = uint64(math.Round(regTs))
		} else {
			camTsUs = frames[crossIdx].FrameTimestampUs
		}
	}

	// 5. Bidirectionally extend the solved crossing track across all full-frame candidates right out to
	// frame entry (x -> 0/1) and frame exit (x -> 0/1), and bridge brief 1..5 frame bar occlusions
	// AFTER `camTsUs` has been locked from raw un-interpolated frames.
	fullTrack := extendFullFrameTrack(frames, chosen, p1x, p1y, nx, ny, w, h, rec.RFTimestampUs, clockOffsetUs, rollingShutterComp)
	for _, k := range fullTrack {
		frames[k].OnTrack = true
		if frames[k].BlobAreaPx > maxArea {
			maxArea = frames[k].BlobAreaPx
		}
	}
	bridgeAndSmoothVisualTrack(frames, fullTrack, p1x, p1y, nx, ny, w, h, crossIdx)

	// Confidence score (0.55 .. 0.99)
	conf := 0.65
	if bracketA >= 0 {
		conf += 0.18
	}
	if len(fullTrack) >= 4 {
		conf += 0.10
	}
	if avgSpeedPx >= 4.0 {
		conf += 0.05
	}
	if conf > 0.99 {
		conf = 0.99
	}

	rec.Status = PassStatusAuto
	rec.AutoStatus = PassStatusAuto
	rec.Confidence = round2(conf)
	rec.AutoCamTimestampUs = camTsUs
	rec.AutoCrossingFrameIdx = crossIdx
	rec.AutoFractionalFrame = round2(fracFrame)
	rec.CamTimestampUs = camTsUs
	rec.CrossingFrameIdx = crossIdx
	rec.FlowSpeedPxPerFr = avgSpeedPx
	rec.BlobAreaPx = maxArea
	rec.Frames = frames
	if len(frames[crossIdx].JPEG) > 0 {
		rec.ThumbJPEG = frames[crossIdx].JPEG
	}
	populatePassBias(rec, framePeriodMs)
}

func extendFullFrameTrack(
	frames []FrameObservation,
	anchor []int,
	p1x, p1y, nx, ny, w, h float64,
	rfTsUs uint64,
	clockOffsetUs int64,
	rsComp bool,
) []int {
	if len(anchor) == 0 {
		return nil
	}
	f0 := frames[anchor[0]]
	fLast := frames[anchor[len(anchor)-1]]
	spanFr := math.Max(1.0, float64(anchor[len(anchor)-1]-anchor[0]))
	vx := (fLast.BlobCX - f0.BlobCX) * w / spanFr
	vy := (fLast.BlobCY - f0.BlobCY) * h / spanFr

	// Walk backward toward frame 0 (entry edge)
	var pre []int
	curIdx := anchor[0]
	curX := f0.BlobCX * w
	curY := f0.BlobCY * h
	curD := f0.SignedDistPx
	curVx, curVy := vx, vy
	for b := curIdx - 1; b >= 0; b-- {
		gap := curIdx - b
		if gap > 6 {
			break
		}
		predX := curX - curVx*float64(gap)
		predY := curY - curVy*float64(gap)
		maxDist := 44.0 + 20.0*float64(gap-1)
		cands := candidatesForFrame(frames[b])
		var best *BlobCandidate
		bestDist := maxDist
		for ci := range cands {
			c := &cands[ci]
			cx := c.CX * w
			cy := c.CY * h
			d := math.Hypot(cx-predX, cy-predY)
			candD := (cx-p1x)*nx + (cy-p1y)*ny
			if d <= bestDist && (curD-candD) >= -8.0 {
				bestDist = d
				best = c
			}
		}
		if best != nil {
			applyBlobCandidate(&frames[b], *best, p1x, p1y, nx, ny, w, h, rfTsUs, clockOffsetUs, rsComp)
			stepVx := (curX - best.CX*w) / float64(gap)
			stepVy := (curY - best.CY*h) / float64(gap)
			curVx = 0.7*curVx + 0.3*stepVx
			curVy = 0.7*curVy + 0.3*stepVy
			curX = best.CX * w
			curY = best.CY * h
			curD = frames[b].SignedDistPx
			curIdx = b
			pre = append(pre, b)
		}
	}
	// Reverse `pre` so indices ascend
	for i, j := 0, len(pre)-1; i < j; i, j = i+1, j-1 {
		pre[i], pre[j] = pre[j], pre[i]
	}

	// Walk forward toward end of clip (exit edge)
	var post []int
	curIdx = anchor[len(anchor)-1]
	curX = fLast.BlobCX * w
	curY = fLast.BlobCY * h
	curD = fLast.SignedDistPx
	curVx, curVy = vx, vy
	for fwd := curIdx + 1; fwd < len(frames); fwd++ {
		gap := fwd - curIdx
		if gap > 6 {
			break
		}
		predX := curX + curVx*float64(gap)
		predY := curY + curVy*float64(gap)
		maxDist := 44.0 + 20.0*float64(gap-1)
		cands := candidatesForFrame(frames[fwd])
		var best *BlobCandidate
		bestDist := maxDist
		for ci := range cands {
			c := &cands[ci]
			cx := c.CX * w
			cy := c.CY * h
			d := math.Hypot(cx-predX, cy-predY)
			candD := (cx-p1x)*nx + (cy-p1y)*ny
			if d <= bestDist && (candD-curD) >= -8.0 {
				bestDist = d
				best = c
			}
		}
		if best != nil {
			applyBlobCandidate(&frames[fwd], *best, p1x, p1y, nx, ny, w, h, rfTsUs, clockOffsetUs, rsComp)
			stepVx := (best.CX*w - curX) / float64(gap)
			stepVy := (best.CY*h - curY) / float64(gap)
			curVx = 0.7*curVx + 0.3*stepVx
			curVy = 0.7*curVy + 0.3*stepVy
			curX = best.CX * w
			curY = best.CY * h
			curD = frames[fwd].SignedDistPx
			curIdx = fwd
			post = append(post, fwd)
		}
	}

	out := make([]int, 0, len(pre)+len(anchor)+len(post))
	out = append(out, pre...)
	out = append(out, anchor...)
	out = append(out, post...)
	return out
}

func bridgeAndSmoothVisualTrack(frames []FrameObservation, fullTrack []int, p1x, p1y, nx, ny, w, h float64, crossIdx int) {
	if len(fullTrack) < 2 {
		return
	}
	// 1. Bridge brief 1..5 frame interior occlusions (e.g. TinyWhoop passing behind a gate arch post)
	for i := 0; i < len(fullTrack)-1; i++ {
		aIdx := fullTrack[i]
		bIdx := fullTrack[i+1]
		gap := bIdx - aIdx
		if gap <= 1 || gap > 6 {
			continue
		}
		fa := frames[aIdx]
		fb := frames[bIdx]
		for k := aIdx + 1; k < bIdx; k++ {
			t := float64(k-aIdx) / float64(gap)
			cx := fa.BlobCX + t*(fb.BlobCX-fa.BlobCX)
			cy := fa.BlobCY + t*(fb.BlobCY-fa.BlobCY)
			bw := fa.BlobBoxW + t*(fb.BlobBoxW-fa.BlobBoxW)
			bh := fa.BlobBoxH + t*(fb.BlobBoxH-fa.BlobBoxH)
			frames[k].HasBlob = true
			frames[k].OnTrack = true
			frames[k].BlobCX = round4(cx)
			frames[k].BlobCY = round4(cy)
			frames[k].BlobBoxW = round4(bw)
			frames[k].BlobBoxH = round4(bh)
			frames[k].BlobBoxX = clamp01(cx - bw*0.5)
			frames[k].BlobBoxY = clamp01(cy - bh*0.5)
			rx := cx*w - p1x
			ry := cy*h - p1y
			frames[k].SignedDistPx = round2(rx*nx + ry*ny)
		}
	}

	// 2. Light 3-tap zero-phase smoothing on contiguous OnTrack centroids away from the crossing frame
	// so 1-px MOG2 mask edge flicker never looks janky in slow-motion playback.
	startK := fullTrack[0]
	endK := fullTrack[len(fullTrack)-1]
	if endK-startK < 4 {
		return
	}
	origCX := make([]float64, len(frames))
	origCY := make([]float64, len(frames))
	origD := make([]float64, len(frames))
	for k := startK; k <= endK; k++ {
		origCX[k] = frames[k].BlobCX
		origCY[k] = frames[k].BlobCY
		origD[k] = frames[k].SignedDistPx
	}
	for k := startK + 1; k < endK; k++ {
		if k == crossIdx || !frames[k-1].OnTrack || !frames[k].OnTrack || !frames[k+1].OnTrack {
			continue
		}
		frames[k].BlobCX = round4(0.2*origCX[k-1] + 0.6*origCX[k] + 0.2*origCX[k+1])
		frames[k].BlobCY = round4(0.2*origCY[k-1] + 0.6*origCY[k] + 0.2*origCY[k+1])
		frames[k].SignedDistPx = round2(0.2*origD[k-1] + 0.6*origD[k] + 0.2*origD[k+1])
		frames[k].BlobBoxX = clamp01(frames[k].BlobCX - frames[k].BlobBoxW*0.5)
		frames[k].BlobBoxY = clamp01(frames[k].BlobCY - frames[k].BlobBoxH*0.5)
	}
}

func fitZeroCrossingUs(frames []FrameObservation, trackIdxs []int, centerFrame int) (float64, bool) {
	// Fit d(t) = a + b*(t - t0) over track points within ±3 positions of centerFrame
	var xs, ys []float64
	t0 := float64(frames[centerFrame].FrameTimestampUs)
	for _, k := range trackIdxs {
		if math.Abs(float64(k-centerFrame)) <= 3 {
			xs = append(xs, float64(frames[k].FrameTimestampUs)-t0)
			ys = append(ys, frames[k].SignedDistPx)
		}
	}
	if len(xs) < 2 {
		return 0, false
	}
	var mx, my float64
	for i := range xs {
		mx += xs[i]
		my += ys[i]
	}
	mx /= float64(len(xs))
	my /= float64(len(ys))
	var num, den float64
	for i := range xs {
		dx := xs[i] - mx
		num += dx * (ys[i] - my)
		den += dx * dx
	}
	if math.Abs(den) < 1e-6 {
		return 0, false
	}
	slope := num / den // px per microsecond
	if slope <= 1e-9 {
		return 0, false
	}
	intercept := my - slope*mx
	tZero := t0 - intercept/slope
	return tZero, true
}

func estimateFramePeriodMs(frames []FrameObservation) float64 {
	if len(frames) < 2 {
		return 1000.0 / 60.0
	}
	spanUs := float64(frames[len(frames)-1].FrameTimestampUs) - float64(frames[0].FrameTimestampUs)
	if spanUs <= 0 {
		return 1000.0 / 60.0
	}
	p := (spanUs / 1000.0) / float64(len(frames)-1)
	if p < 1.0 {
		return 8.333
	}
	return p
}

func populatePassBias(rec *PassRecord, framePeriodMs float64) {
	if rec.CamTimestampUs == 0 || (rec.Status != PassStatusAuto && rec.Status != PassStatusManual) {
		rec.GateBiasMs = nil
		rec.GateBiasFrames = nil
		rec.SpatialBiasCm = nil
		return
	}
	biasMs := round2(float64(int64(rec.RFTimestampUs)-int64(rec.CamTimestampUs)) / 1000.0)
	rec.GateBiasMs = &biasMs
	if framePeriodMs > 0 {
		bf := round2(biasMs / framePeriodMs)
		rec.GateBiasFrames = &bf
	}
	if rec.EstimatedSpeedMph > 0.5 {
		mps := rec.EstimatedSpeedMph * 0.44704
		cm := round1((biasMs / 1000.0) * mps * 100.0)
		rec.SpatialBiasCm = &cm
	}
}

// RecomputeLapsAndStats updates consecutive lap durations (`LapRFSec`, `LapCamSec`, `LapDeltaMs`)
// across `passes` (ordered oldest -> newest) and computes aggregate `SessionStats`.
func RecomputeLapsAndStats(passes []*PassRecord) SessionStats {
	type lastSeen struct {
		rfUs  uint64
		camUs uint64
		lapN  int
	}
	prevByKey := make(map[string]lastSeen)

	var biases []float64
	var biasCms []float64
	var lapDeltas []float64
	var slowBiases, medBiases, fastBiases []float64

	st := SessionStats{
		TotalPasses: len(passes),
	}

	for _, p := range passes {
		p.LapNumber = 0
		p.LapRFSec = nil
		p.LapCamSec = nil
		p.LapDeltaMs = nil

		switch p.Status {
		case PassStatusExcluded:
			st.ExcludedCount++
			continue
		case PassStatusNeedsManual:
			st.NeedsManualCount++
			continue
		case PassStatusManual:
			st.ManualPasses++
			st.ValidPasses++
		case PassStatusAuto:
			st.ValidPasses++
		default:
			continue
		}

		if p.GateBiasMs != nil {
			b := *p.GateBiasMs
			biases = append(biases, b)
			if p.SpatialBiasCm != nil {
				biasCms = append(biasCms, *p.SpatialBiasCm)
			}
			switch {
			case p.HoldMs > 250:
				slowBiases = append(slowBiases, b)
			case p.HoldMs > 0 && p.HoldMs < 130:
				fastBiases = append(fastBiases, b)
			default:
				medBiases = append(medBiases, b)
			}
		}

		if p.RFTimestampUs > 0 && p.CamTimestampUs > 0 {
			key := fmt.Sprintf("%d:%d", p.GateID, p.SlotIndex)
			if prev, ok := prevByKey[key]; ok && p.RFTimestampUs > prev.rfUs && p.CamTimestampUs > prev.camUs {
				dtRFSec := float64(p.RFTimestampUs-prev.rfUs) / 1e6
				dtCamSec := float64(p.CamTimestampUs-prev.camUs) / 1e6
				// Pair consecutive passes between 1.5 s and 180 s as a valid lap
				if dtRFSec >= 1.5 && dtRFSec <= 180.0 && dtCamSec >= 1.5 && dtCamSec <= 180.0 {
					nextLap := prev.lapN + 1
					rfRound := round4(dtRFSec)
					camRound := round4(dtCamSec)
					deltaMs := round2((dtRFSec - dtCamSec) * 1000.0)
					p.LapNumber = nextLap
					p.LapRFSec = &rfRound
					p.LapCamSec = &camRound
					p.LapDeltaMs = &deltaMs
					lapDeltas = append(lapDeltas, deltaMs)
					prevByKey[key] = lastSeen{rfUs: p.RFTimestampUs, camUs: p.CamTimestampUs, lapN: nextLap}
					continue
				}
			}
			prevByKey[key] = lastSeen{rfUs: p.RFTimestampUs, camUs: p.CamTimestampUs, lapN: 0}
		}
	}

	st.MeanBiasMs, st.StdBiasMs, st.P95AbsBiasMs, st.MaxAbsBiasMs = summarizeSeries(biases)
	if len(biasCms) > 0 {
		mCm, _, _, _ := summarizeSeries(biasCms)
		st.MeanBiasCm = mCm
	}
	st.LapCount = len(lapDeltas)
	st.MeanLapDeltaMs, st.StdLapDeltaMs, st.P95AbsLapDeltaMs, st.MaxAbsLapDeltaMs = summarizeSeries(lapDeltas)
	st.Histogram = buildBiasHistogram(biases)
	st.LapHistogram = buildBiasHistogram(lapDeltas)
	st.SpeedBuckets = []SpeedBucketStats{
		buildSpeedBucket("Slow (>250 ms hold)", slowBiases),
		buildSpeedBucket("Medium (130-250 ms)", medBiases),
		buildSpeedBucket("Fast (<130 ms hold)", fastBiases),
	}
	return st
}

func summarizeSeries(vals []float64) (mean, std, p95Abs, maxAbs float64) {
	n := len(vals)
	if n == 0 {
		return 0, 0, 0, 0
	}
	var sum float64
	absVals := make([]float64, n)
	for i, v := range vals {
		sum += v
		av := math.Abs(v)
		absVals[i] = av
		if av > maxAbs {
			maxAbs = av
		}
	}
	mean = sum / float64(n)
	if n > 1 {
		var sq float64
		for _, v := range vals {
			d := v - mean
			sq += d * d
		}
		std = math.Sqrt(sq / float64(n-1))
	}
	sort.Float64s(absVals)
	idx95 := int(math.Ceil(0.95*float64(n))) - 1
	if idx95 < 0 {
		idx95 = 0
	}
	if idx95 >= n {
		idx95 = n - 1
	}
	p95Abs = absVals[idx95]
	return round2(mean), round2(std), round2(p95Abs), round2(maxAbs)
}

func buildBiasHistogram(biases []float64) []HistogramBin {
	edges := []struct {
		label string
		min   float64
		max   float64
	}{
		{"< -12 ms", -1e9, -12},
		{"-12..-8 ms", -12, -8},
		{"-8..-4 ms", -8, -4},
		{"-4..0 ms", -4, 0},
		{"0..+4 ms", 0, 4},
		{"+4..+8 ms", 4, 8},
		{"+8..+12 ms", 8, 12},
		{"> +12 ms", 12, 1e9},
	}
	bins := make([]HistogramBin, len(edges))
	for i, e := range edges {
		bins[i] = HistogramBin{Label: e.label, MinMs: e.min, MaxMs: e.max}
	}
	for _, b := range biases {
		for i, e := range edges {
			if b >= e.min && (b < e.max || i == len(edges)-1) {
				bins[i].Count++
				break
			}
		}
	}
	return bins
}

func buildSpeedBucket(label string, vals []float64) SpeedBucketStats {
	m, s, _, _ := summarizeSeries(vals)
	return SpeedBucketStats{
		Label:      label,
		Count:      len(vals),
		MeanBiasMs: m,
		StdBiasMs:  s,
	}
}

func SummaryOf(p *PassRecord) PassSummary {
	return PassSummary{
		PassID:            p.PassID,
		CreatedAt:         p.CreatedAt,
		GateID:            p.GateID,
		GateName:          p.GateName,
		SlotIndex:         p.SlotIndex,
		Callsign:          p.Callsign,
		FrequencyMHz:      p.FrequencyMHz,
		PeakRSSIDbm:       p.PeakRSSIDbm,
		HoldMs:            p.HoldMs,
		EstimatedSpeedMph: p.EstimatedSpeedMph,
		Status:            p.Status,
		Confidence:        p.Confidence,
		RFTimestampUs:     p.RFTimestampUs,
		CamTimestampUs:    p.CamTimestampUs,
		CrossingFrameIdx:  p.CrossingFrameIdx,
		FrameCount:        p.FrameCount,
		GateBiasMs:        p.GateBiasMs,
		GateBiasFrames:    p.GateBiasFrames,
		SpatialBiasCm:     p.SpatialBiasCm,
		LapNumber:         p.LapNumber,
		LapRFSec:          p.LapRFSec,
		LapCamSec:         p.LapCamSec,
		LapDeltaMs:        p.LapDeltaMs,
	}
}

func round1(v float64) float64 { return math.Round(v*10) / 10 }
func round2(v float64) float64 { return math.Round(v*100) / 100 }
func round3(v float64) float64 { return math.Round(v*1000) / 1000 }
func round4(v float64) float64 { return math.Round(v*10000) / 10000 }
