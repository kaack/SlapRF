//go:build ignore

// Command gen_edgetx_assets renders 8x8 super-sampled anti-aliased RGBA PNG sprites
// into tools/edgetx/SlapRF/img/ for EdgeTX Color LCD (Bitmap.open + lcd.drawBitmap).
// All colors match web/styles/tokens.css and internal/domain/pilot.go verbatim.
package main

import (
	"bytes"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"math"
	"os"
	"path/filepath"
)

type rgbaF struct {
	r, g, b, a float64 // premultiplied 0..1
}

func premul(c color.NRGBA, alphaMul float64) rgbaF {
	a := (float64(c.A) / 255.0) * alphaMul
	if a <= 0 {
		return rgbaF{}
	}
	if a > 1 {
		a = 1
	}
	return rgbaF{
		r: (float64(c.R) / 255.0) * a,
		g: (float64(c.G) / 255.0) * a,
		b: (float64(c.B) / 255.0) * a,
		a: a,
	}
}

// Porter-Duff source-over on premultiplied floats.
func over(dst, src rgbaF) rgbaF {
	inv := 1.0 - src.a
	return rgbaF{
		r: src.r + dst.r*inv,
		g: src.g + dst.g*inv,
		b: src.b + dst.b*inv,
		a: src.a + dst.a*inv,
	}
}

type spriteSpec struct {
	w, h     int
	sampleFn func(x, y float64) rgbaF
}

func rasterizeSupersampled(w, h, ss int, sampleFn func(x, y float64) rgbaF) *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	invN := 1.0 / float64(ss*ss)
	step := 1.0 / float64(ss)
	for py := 0; py < h; py++ {
		for px := 0; px < w; px++ {
			var acc rgbaF
			for sy := 0; sy < ss; sy++ {
				fy := float64(py) + (float64(sy)+0.5)*step
				for sx := 0; sx < ss; sx++ {
					fx := float64(px) + (float64(sx)+0.5)*step
					c := sampleFn(fx, fy)
					acc.r += c.r
					acc.g += c.g
					acc.b += c.b
					acc.a += c.a
				}
			}
			acc.r *= invN
			acc.g *= invN
			acc.b *= invN
			acc.a *= invN
			// Quantize cleanly with 4-bit ARGB4444 friendliness (no sub-4% ghost fringe)
			if acc.a < 0.035 {
				img.SetNRGBA(px, py, color.NRGBA{0, 0, 0, 0})
				continue
			}
			r := math.Min(1.0, acc.r/acc.a)
			g := math.Min(1.0, acc.g/acc.a)
			b := math.Min(1.0, acc.b/acc.a)
			a := math.Min(1.0, acc.a)
			img.SetNRGBA(px, py, color.NRGBA{
				R: uint8(math.Round(r * 255.0)),
				G: uint8(math.Round(g * 255.0)),
				B: uint8(math.Round(b * 255.0)),
				A: uint8(math.Round(a * 255.0)),
			})
		}
	}
	return img
}

func renderSupersampled(w, h, _ int, sampleFn func(x, y float64) rgbaF) spriteSpec {
	return spriteSpec{w: w, h: h, sampleFn: sampleFn}
}

func savePNG(dir, name string, img image.Image) (int, error) {
	var buf bytes.Buffer
	enc := png.Encoder{CompressionLevel: png.BestCompression}
	if err := enc.Encode(&buf, img); err != nil {
		return 0, err
	}
	outPath := filepath.Join(dir, name)
	if err := os.WriteFile(outPath, buf.Bytes(), 0o644); err != nil {
		return 0, err
	}
	return buf.Len(), nil
}

// Distance from point (px, py) to segment (x1, y1)-(x2, y2).
func distToSeg(px, py, x1, y1, x2, y2 float64) float64 {
	vx, vy := x2-x1, y2-y1
	wx, wy := px-x1, py-y1
	l2 := vx*vx + vy*vy
	if l2 <= 1e-9 {
		return math.Hypot(px-x1, py-y1)
	}
	t := (wx*vx + wy*vy) / l2
	if t < 0 {
		t = 0
	} else if t > 1 {
		t = 1
	}
	cx, cy := x1+t*vx, y1+t*vy
	return math.Hypot(px-cx, py-cy)
}

// Distance from point (px, py) to circular arc centered at (cx, cy), radius r,
// sweeping clockwise in screen coords (+Y down) from startDeg to startDeg+sweepDeg (sweepDeg > 0).
func distToArcCW(px, py, cx, cy, r, startDeg, sweepDeg float64) float64 {
	dx, dy := px-cx, py-cy
	ang := math.Atan2(dy, dx) * 180.0 / math.Pi
	rel := math.Mod(ang-startDeg, 360.0)
	if rel < 0 {
		rel += 360.0
	}
	if rel <= sweepDeg {
		return math.Abs(math.Hypot(dx, dy) - r)
	}
	a0 := startDeg * math.Pi / 180.0
	a1 := (startDeg + sweepDeg) * math.Pi / 180.0
	d0 := math.Hypot(px-(cx+r*math.Cos(a0)), py-(cy+r*math.Sin(a0)))
	d1 := math.Hypot(px-(cx+r*math.Cos(a1)), py-(cy+r*math.Sin(a1)))
	if d0 < d1 {
		return d0
	}
	return d1
}

func main() {
	outDir := filepath.Join("tools", "edgetx", "SlapRF", "img")
	if err := os.MkdirAll(outDir, 0o755); err != nil {
		panic(err)
	}
	hiresDir := filepath.Join("cmd", "edgetx-sim", "assets", "hires_img")
	if err := os.MkdirAll(hiresDir, 0o755); err != nil {
		panic(err)
	}

	// Exact SlapRF tokens (web/styles/tokens.css & internal/domain/pilot.go)
	cVolt := color.NRGBA{212, 255, 58, 255}
	cInk := color.NRGBA{11, 12, 15, 255}
	cSurf := color.NRGBA{21, 24, 31, 255}
	cSurf2 := color.NRGBA{31, 36, 46, 255}
	cBordHi := color.NRGBA{88, 102, 124, 255}
	cText := color.NRGBA{243, 246, 250, 255}
	cText2 := color.NRGBA{182, 192, 206, 255}
	cMuted := color.NRGBA{116, 127, 145, 255}
	cGood := color.NRGBA{52, 211, 153, 255}
	cSky := color.NRGBA{56, 189, 248, 255}
	cHotOuter := color.NRGBA{245, 158, 11, 255}
	cHotCore := color.NRGBA{253, 224, 71, 255}

	palette8 := []color.NRGBA{
		{239, 68, 68, 255},  // 1: Red
		{59, 130, 246, 255}, // 2: Blue
		{16, 185, 129, 255}, // 3: Emerald
		{245, 158, 11, 255}, // 4: Amber
		{168, 85, 247, 255}, // 5: Purple
		{6, 182, 212, 255},  // 6: Cyan
		{236, 72, 153, 255}, // 7: Pink
		{132, 204, 22, 255}, // 8: Lime
	}

	totalBytes := 0
	hiresBytes := 0
	totalFiles := 0
	mustSave := func(name string, spec spriteSpec) {
		img1x := rasterizeSupersampled(spec.w, spec.h, 8, spec.sampleFn)
		n, err := savePNG(outDir, name, img1x)
		if err != nil {
			panic(err)
		}
		img3x := rasterizeSupersampled(spec.w*3, spec.h*3, 4, func(x, y float64) rgbaF {
			return spec.sampleFn(x/3.0, y/3.0)
		})
		n3, err := savePNG(hiresDir, name, img3x)
		if err != nil {
			panic(err)
		}
		totalBytes += n
		hiresBytes += n3
		totalFiles++
	}

	// 1) Official SlapRF Gauge + RF Wave Brand Mark (52x52, from web/src/core/icons.ts icons.slaprf)
	{
		const sz = 52
		scale := float64(sz) / 24.0
		hw := (2.15 * 0.5) * scale
		// Center (10.5, 13.5) translated by (+0.6, -1.1) -> (11.1, 12.4) in 24x24 viewBox
		cx := 11.1 * scale
		cy := 12.4 * scale
		rInner := 8.2 * scale
		rOuter := 11.6 * scale
		rDot := 1.85 * scale
		nx1, ny1 := cx, cy
		nx2, ny2 := (15.2+0.6)*scale, (9.8-1.1)*scale

		logo := renderSupersampled(sz, sz, 8, func(x, y float64) rgbaF {
			var out rgbaF
			// Outer RF wave (65% opacity)
			if distToArcCW(x, y, cx, cy, rOuter, 308.0, 54.0) <= hw {
				out = over(out, premul(cVolt, 0.65))
			}
			// Main 270° gauge arc + upper-right inner arc + needle + pivot circle (100% volt)
			inPrimary := distToArcCW(x, y, cx, cy, rInner, 19.96, 270.0) <= hw ||
				distToArcCW(x, y, cx, cy, rInner, 310.0, 50.0) <= hw ||
				distToSeg(x, y, nx1, ny1, nx2, ny2) <= hw ||
				math.Hypot(x-cx, y-cy) <= rDot
			if inPrimary {
				out = premul(cVolt, 1.0)
			}
			return out
		})
		mustSave("logo.png", logo)
	}

	// 2) Track Strip Timer Nodes (36x36): tm_empty, tm_off, tm_1..8, tm_sf_1..8
	{
		const sz = 36
		const cx, cy = 18.0, 18.0

		// Empty dashed circle placeholder
		emptyImg := renderSupersampled(sz, sz, 8, func(x, y float64) rgbaF {
			dx, dy := x-cx, y-cy
			d := math.Hypot(dx, dy)
			if d > 13.8 {
				return rgbaF{}
			}
			if d >= 11.8 {
				ang := math.Atan2(dy, dx)
				if ang < 0 {
					ang += 2 * math.Pi
				}
				slot := int(math.Floor(ang / (2 * math.Pi) * 24.0))
				if slot%2 == 0 {
					return premul(cBordHi, 1.0)
				}
			}
			return premul(cSurf, 1.0)
		})
		mustSave("tm_empty.png", emptyImg)

		makeTimerNode := func(ringCol color.NRGBA, isOnline, isSF bool) spriteSpec {
			return renderSupersampled(sz, sz, 8, func(x, y float64) rgbaF {
				d := math.Hypot(x-cx, y-cy)
				if isSF && isOnline {
					if d > 17.6 {
						return rgbaF{}
					}
					if d >= 15.6 {
						return premul(cGood, 1.0)
					}
					if d > 13.8 {
						// Clean card-surface separation moat between inner ring and S/F halo
						return premul(cSurf, 1.0)
					}
				} else {
					if d > 14.0 {
						return rgbaF{}
					}
				}
				if d >= 11.7 {
					return premul(ringCol, 1.0)
				}
				return premul(cSurf2, 1.0)
			})
		}

		mustSave("tm_off.png", makeTimerNode(cMuted, false, false))
		for i, pCol := range palette8 {
			mustSave(fmt.Sprintf("tm_%d.png", i+1), makeTimerNode(pCol, true, false))
			mustSave(fmt.Sprintf("tm_sf_%d.png", i+1), makeTimerNode(pCol, true, true))
		}
	}

	// 3) Glowing Pilot & Status LEDs (11x11): led_1..8, led_off, led_all
	{
		const sz = 11
		const cx, cy = 5.5, 5.5

		for i, pCol := range palette8 {
			c := pCol
			led := renderSupersampled(sz, sz, 8, func(x, y float64) rgbaF {
				d := math.Hypot(x-cx, y-cy)
				if d <= 3.3 {
					return premul(c, 1.0)
				}
				if d <= 5.2 {
					// Subtle .dot.is-live radial halo (only status dots get glow per slaprf-ui-design 1.3)
					t := 1.0 - (d-3.3)/1.9
					return premul(c, 0.28*t*t)
				}
				return rgbaF{}
			})
			mustSave(fmt.Sprintf("led_%d.png", i+1), led)
		}

		ledOff := renderSupersampled(sz, sz, 8, func(x, y float64) rgbaF {
			d := math.Hypot(x-cx, y-cy)
			if d > 3.5 {
				return rgbaF{}
			}
			if d >= 2.1 {
				return premul(cMuted, 1.0)
			}
			return premul(cSurf, 1.0)
		})
		mustSave("led_off.png", ledOff)

		ledAll := renderSupersampled(sz, sz, 8, func(x, y float64) rgbaF {
			dx, dy := x-cx, y-cy
			d := math.Hypot(dx, dy)
			if d > 3.7 {
				return rgbaF{}
			}
			if math.Abs(dx) < 0.30 || math.Abs(dy) < 0.30 {
				return rgbaF{}
			}
			var q color.NRGBA
			if dy < 0 {
				if dx < 0 {
					q = palette8[0] // Red
				} else {
					q = palette8[1] // Blue
				}
			} else {
				if dx < 0 {
					q = palette8[2] // Emerald
				} else {
					q = palette8[3] // Amber
				}
			}
			return premul(q, 1.0)
		})
		mustSave("led_all.png", ledAll)
	}

	// 4) Start/Finish Checkered Flag Badges (14x11): flag_on, flag_off, flag_foc
	{
		makeFlag := func(fg color.NRGBA) spriteSpec {
			return renderSupersampled(14, 11, 8, func(x, y float64) rgbaF {
				// Crisp pixel-aligned 1px flagpole (x=1..2, y=1..10) + 11x8 3x2 checker banner (x=2..13, y=1..9)
				if x >= 1.0 && x < 2.0 && y >= 1.0 && y < 10.5 {
					return premul(fg, 1.0)
				}
				if x >= 2.0 && x < 13.0 && y >= 1.0 && y < 9.0 {
					if y < 2.0 || y >= 8.0 || x >= 12.0 {
						return premul(fg, 1.0)
					}
					col := int(math.Floor((x - 2.0) / 3.34))
					row := int(math.Floor((y - 2.0) / 3.0))
					if (col+row)%2 == 0 {
						return premul(fg, 1.0)
					}
				}
				return rgbaF{}
			})
		}
		mustSave("flag_on.png", makeFlag(cGood))
		mustSave("flag_off.png", makeFlag(cMuted))
		mustSave("flag_foc.png", makeFlag(cVolt))
	}

	// 5) Two-Tone Hotlap Flame Badge (10x12): flame.png
	{
		flame := renderSupersampled(10, 12, 8, func(x, y float64) rgbaF {
			// Normalized teardrop flame silhouette centered around x=5.0, base y=10.5, tip y=1.0
			ny := (y - 1.0) / 9.8 // 0 at tip, 1 at base
			if ny < 0 || ny > 1.05 {
				return rgbaF{}
			}
			// Smooth width envelope: widens smoothly toward lower belly (ny~0.68), rounds at bottom
			var halfW float64
			if ny < 0.70 {
				t := ny / 0.70
				halfW = 4.1 * math.Pow(t, 0.72)
			} else {
				t := (ny - 0.70) / 0.35
				if t > 1 {
					return rgbaF{}
				}
				halfW = 4.1 * math.Sqrt(math.Max(0, 1.0-t*t))
			}
			// Gentle S-curve lean toward tip
			cx := 5.0 + 0.55*math.Sin((1.0-ny)*math.Pi)
			dx := math.Abs(x - cx)
			if dx > halfW {
				return rgbaF{}
			}
			// Inner bright gold core (ny in 0.36..0.95)
			if ny >= 0.36 && ny <= 0.96 {
				iny := (ny - 0.36) / 0.60
				var inHalf float64
				if iny < 0.62 {
					inHalf = 2.15 * math.Pow(iny/0.62, 0.75)
				} else {
					t := (iny - 0.62) / 0.38
					inHalf = 2.15 * math.Sqrt(math.Max(0, 1.0-t*t))
				}
				if math.Abs(x-5.0) <= inHalf {
					return premul(cHotCore, 1.0)
				}
			}
			return premul(cHotOuter, 1.0)
		})
		mustSave("flame.png", flame)
	}

	// 6) Anti-aliased Navigation Chevrons (left, right, up, down — 11x11, round-capped 1.9px stroke)
	{
		tones := map[string]color.NRGBA{
			"txt": cText,
			"sub": cText2,
			"mut": cMuted,
			"acc": cVolt,
		}
		makeChev := func(dir string, col color.NRGBA) spriteSpec {
			const sz = 11
			const hw = 0.92
			var ax, ay, tx, ty, bx, by float64
			switch dir {
			case "l":
				ax, ay, tx, ty, bx, by = 7.3, 1.8, 3.5, 5.5, 7.3, 9.2
			case "r":
				ax, ay, tx, ty, bx, by = 3.7, 1.8, 7.5, 5.5, 3.7, 9.2
			case "u":
				ax, ay, tx, ty, bx, by = 1.8, 7.3, 5.5, 3.5, 9.2, 7.3
			case "d":
				ax, ay, tx, ty, bx, by = 1.8, 3.7, 5.5, 7.5, 9.2, 3.7
			}
			return renderSupersampled(sz, sz, 8, func(x, y float64) rgbaF {
				if distToSeg(x, y, ax, ay, tx, ty) <= hw || distToSeg(x, y, tx, ty, bx, by) <= hw {
					return premul(col, 1.0)
				}
				return rgbaF{}
			})
		}
		for _, d := range []string{"l", "r", "u", "d"} {
			for tName, tCol := range tones {
				mustSave(fmt.Sprintf("chev_%s_%s.png", d, tName), makeChev(d, tCol))
			}
		}
	}

	// 7) Compact Track & Chart Action Glyphs (plus, minus, reset, pencil) + Keyboard Action Icons
	{
		makePlusMinus := func(isPlus bool, col color.NRGBA) spriteSpec {
			return renderSupersampled(11, 11, 8, func(x, y float64) rgbaF {
				if distToSeg(x, y, 2.0, 5.5, 9.0, 5.5) <= 0.92 ||
					(isPlus && distToSeg(x, y, 5.5, 2.0, 5.5, 9.0) <= 0.92) {
					return premul(col, 1.0)
				}
				return rgbaF{}
			})
		}
		for tName, tCol := range map[string]color.NRGBA{"txt": cText, "acc": cVolt} {
			mustSave("plus_"+tName+".png", makePlusMinus(true, tCol))
			mustSave("minus_"+tName+".png", makePlusMinus(false, tCol))
		}

		// Reset circular arrow (13x13, Lucide icons.reset)
		makeReset := func(col color.NRGBA) spriteSpec {
			return renderSupersampled(13, 13, 8, func(x, y float64) rgbaF {
				if distToArcCW(x, y, 6.5, 6.5, 4.3, 240.0, 295.0) <= 0.85 ||
					distToSeg(x, y, 2.3, 2.3, 2.3, 5.4) <= 0.85 ||
					distToSeg(x, y, 2.3, 5.4, 5.4, 5.4) <= 0.85 {
					return premul(col, 1.0)
				}
				return rgbaF{}
			})
		}
		mustSave("reset_blu.png", makeReset(cSky))
		mustSave("reset_acc.png", makeReset(cVolt))

		// Diagonal pencil override indicator (9x9)
		mustSave("pencil_blu.png", renderSupersampled(9, 9, 8, func(x, y float64) rgbaF {
			if distToSeg(x, y, 2.2, 6.8, 6.8, 2.2) <= 0.95 ||
				distToSeg(x, y, 1.4, 7.6, 2.5, 7.2) <= 0.65 {
				return premul(cSky, 1.0)
			}
			return rgbaF{}
		}))

		// Smooth Checkmark (15x13) for QWERTY Submit & confirmation buttons
		makeCheck := func(col color.NRGBA) spriteSpec {
			return renderSupersampled(15, 13, 8, func(x, y float64) rgbaF {
				if distToSeg(x, y, 2.2, 6.8, 5.8, 10.3) <= 1.05 ||
					distToSeg(x, y, 5.8, 10.3, 12.8, 2.6) <= 1.05 {
					return premul(col, 1.0)
				}
				return rgbaF{}
			})
		}
		mustSave("check_acc.png", makeCheck(cVolt))
		mustSave("check_ink.png", makeCheck(cInk))
		mustSave("check_good.png", makeCheck(cGood))

		// Smooth QWERTY Backspace key icon (26x16)
		makeBksp := func(col color.NRGBA) spriteSpec {
			return renderSupersampled(26, 16, 8, func(x, y float64) rgbaF {
				hw := 0.88
				outline := distToSeg(x, y, 2.0, 8.0, 8.2, 2.0) <= hw ||
					distToSeg(x, y, 2.0, 8.0, 8.2, 14.0) <= hw ||
					distToSeg(x, y, 8.2, 2.0, 23.5, 2.0) <= hw ||
					distToSeg(x, y, 8.2, 14.0, 23.5, 14.0) <= hw ||
					distToSeg(x, y, 23.5, 2.0, 23.5, 14.0) <= hw
				cross := distToSeg(x, y, 12.2, 5.2, 18.2, 10.8) <= hw ||
					distToSeg(x, y, 12.2, 10.8, 18.2, 5.2) <= hw
				if outline || cross {
					return premul(col, 1.0)
				}
				return rgbaF{}
			})
		}
		mustSave("bksp_sub.png", makeBksp(cText2))
		mustSave("bksp_acc.png", makeBksp(cVolt))
		mustSave("bksp_ink.png", makeBksp(cInk))

		// Smooth QWERTY Return ↵ key icon (20x14)
		makeReturn := func(col color.NRGBA) spriteSpec {
			return renderSupersampled(20, 14, 8, func(x, y float64) rgbaF {
				hw := 0.92
				if distToSeg(x, y, 17.2, 2.2, 17.2, 8.8) <= hw ||
					distToSeg(x, y, 3.0, 8.8, 17.2, 8.8) <= hw ||
					distToSeg(x, y, 3.0, 8.8, 7.2, 5.0) <= hw ||
					distToSeg(x, y, 3.0, 8.8, 7.2, 12.5) <= hw {
					return premul(col, 1.0)
				}
				return rgbaF{}
			})
		}
		mustSave("ret_sub.png", makeReturn(cText2))
		mustSave("ret_acc.png", makeReturn(cVolt))
		mustSave("ret_ink.png", makeReturn(cInk))

		// Smooth Password Eye / Eye-Off icon (22x16)
		makeEye := func(col color.NRGBA, slash bool) spriteSpec {
			return renderSupersampled(22, 16, 8, func(x, y float64) rgbaF {
				// Upper & lower almond arcs centered at (11, 13.5) and (11, 2.5) with radius 9.8
				hw := 0.86
				upper := distToArcCW(x, y, 11.0, 13.2, 9.6, 214.0, 112.0) <= hw
				lower := distToArcCW(x, y, 11.0, 2.8, 9.6, 34.0, 112.0) <= hw
				pupil := math.Abs(math.Hypot(x-11.0, y-8.0)-2.4) <= 0.85
				 strike := slash && distToSeg(x, y, 4.0, 13.5, 18.0, 2.5) <= 0.88
				if upper || lower || pupil || strike {
					return premul(col, 1.0)
				}
				return rgbaF{}
			})
		}
		mustSave("eye_off_sub.png", makeEye(cText2, true))
		mustSave("eye_off_acc.png", makeEye(cVolt, true))
		mustSave("eye_off_ink.png", makeEye(cInk, true))
		mustSave("eye_on_acc.png", makeEye(cVolt, false))
		mustSave("eye_on_ink.png", makeEye(cInk, false))
	}

	fmt.Printf("Generated %d PNG sprites (1x=%d B in %s, 3x=%d B in %s)\n", totalFiles, totalBytes, outDir, hiresBytes, hiresDir)
}
