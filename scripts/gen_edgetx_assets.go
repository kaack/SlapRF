//go:build ignore

// Command gen_edgetx_assets renders 8x8 super-sampled anti-aliased PNG sprites
// into tools/edgetx/SlapRF/img/ (1x native 480x272) and cmd/edgetx-sim/assets/hires_img/ (@3x Retina)
// for EdgeTX Color LCD (Bitmap.open + lcd.drawBitmap).
// Pill & segmented caps are saved as 100% opaque 24-bit RGB PNGs (PNG_COLOR_TYPE_RGB) so EdgeTX loads them
// into full 16-bit BMP_RGB565 (never 4-bit ARGB4444!), preserving exact SlapRF colors with zero seam.
// All text inside pills and togglers is drawn by EdgeTX's native lcd.drawText so typography stays 100% uniform.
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
	"strings"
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

// hw565Color simulates physical EdgeTX RGB565 quantization (5/6/5 bits) so 1x PNGs match lcd.RGB(r,g,b) bit-for-bit.
// sim565Color matches cmd/edgetx-sim's RGB565 -> 8-bit CSS expansion bit-for-bit.
func sim565Color(c color.NRGBA) color.NRGBA {
	r5 := c.R >> 3
	g6 := c.G >> 2
	b5 := c.B >> 3
	return color.NRGBA{
		R: (r5 << 3) | (r5 >> 2),
		G: (g6 << 2) | (g6 >> 4),
		B: (b5 << 3) | (b5 >> 2),
		A: c.A,
	}
}

type spriteSpec struct {
	w, h        int
	opaque      bool
	sampleFn    func(x, y float64) rgbaF
	sampleSimFn func(x, y float64) rgbaF
}

func rasterizeSupersampled(w, h, ss int, forceOpaque bool, sampleFn func(x, y float64) rgbaF) image.Image {
	invN := 1.0 / float64(ss*ss)
	step := 1.0 / float64(ss)
	if forceOpaque {
		// image.RGBA with A=255 everywhere triggers Go's image/png to write 3-channel PNG_COLOR_TYPE_RGB
		// (no alpha channel), which EdgeTX loads as full 16-bit BMP_RGB565!
		img := image.NewRGBA(image.Rect(0, 0, w, h))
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
					}
				}
				r := math.Max(0, math.Min(1.0, acc.r*invN))
				g := math.Max(0, math.Min(1.0, acc.g*invN))
				b := math.Max(0, math.Min(1.0, acc.b*invN))
				img.SetRGBA(px, py, color.RGBA{
					R: uint8(math.Round(r * 255.0)),
					G: uint8(math.Round(g * 255.0)),
					B: uint8(math.Round(b * 255.0)),
					A: 255,
				})
			}
		}
		return img
	}

	img := image.NewNRGBA(image.Rect(0, 0, w, h))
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

func renderOpaqueThemed(w, h int, fn func(x, y float64, sim3x bool) rgbaF) spriteSpec {
	return spriteSpec{
		w:           w,
		h:           h,
		opaque:      true,
		sampleFn:    func(x, y float64) rgbaF { return fn(x, y, false) },
		sampleSimFn: func(x, y float64) rgbaF { return fn(x, y, true) },
	}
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

func cleanPNGDir(dir string) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	for _, e := range entries {
		if !e.IsDir() && strings.HasSuffix(strings.ToLower(e.Name()), ".png") {
			_ = os.Remove(filepath.Join(dir, e.Name()))
		}
	}
}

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

func sdRoundRect(px, py, x0, y0, x1, y1, r float64) float64 {
	cx := 0.5 * (x0 + x1)
	cy := 0.5 * (y0 + y1)
	hx := 0.5*(x1-x0) - r
	hy := 0.5*(y1-y0) - r
	dx := math.Abs(px-cx) - hx
	dy := math.Abs(py-cy) - hy
	ox := math.Max(dx, 0)
	oy := math.Max(dy, 0)
	outside := math.Hypot(ox, oy)
	inside := math.Min(math.Max(dx, dy), 0)
	return outside + inside - r
}

func sdPolygon(px, py float64, pts [][2]float64) float64 {
	n := len(pts)
	if n < 3 {
		return 1e9
	}
	d := math.Hypot(px-pts[0][0], py-pts[0][1])
	s := 1.0
	for i, j := 0, n-1; i < n; j, i = i, i+1 {
		ex, ey := pts[j][0]-pts[i][0], pts[j][1]-pts[i][1]
		wx, wy := px-pts[i][0], py-pts[i][1]
		l2 := ex*ex + ey*ey
		t := 0.0
		if l2 > 1e-9 {
			t = math.Max(0, math.Min(1, (wx*ex+wy*ey)/l2))
		}
		bx, by := wx-ex*t, wy-ey*t
		dist := math.Hypot(bx, by)
		if dist < d {
			d = dist
		}
		c1 := py >= pts[i][1]
		c2 := py < pts[j][1]
		c3 := ex*wy > ey*wx
		if (c1 && c2 && c3) || (!c1 && !c2 && !c3) {
			s = -s
		}
	}
	return s * d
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
	cleanPNGDir(outDir)
	cleanPNGDir(hiresDir)

	// Exact SlapRF tokens verbatim from initColors() & web/styles/tokens.css
	cVolt := color.NRGBA{212, 255, 58, 255}
	cInk := color.NRGBA{11, 12, 15, 255}
	cSurf := color.NRGBA{21, 24, 31, 255}
	cSurf2 := color.NRGBA{31, 36, 46, 255}
	cSurf3 := color.NRGBA{42, 49, 63, 255}
	cBorder := color.NRGBA{45, 53, 66, 255}
	cBordHi := color.NRGBA{88, 102, 124, 255}
	cText := color.NRGBA{243, 246, 250, 255}
	cText2 := color.NRGBA{182, 192, 206, 255}
	cMuted := color.NRGBA{116, 127, 145, 255}
	cGood := color.NRGBA{52, 211, 153, 255}
	cSkyIcon := color.NRGBA{56, 189, 248, 255}
	cBad := color.NRGBA{248, 113, 113, 255}
	cHotOuter := color.NRGBA{245, 158, 11, 255}
	cHotCore := color.NRGBA{253, 224, 71, 255}

	type boxTheme struct {
		fill color.NRGBA
		rim  color.NRGBA
	}

	// Exact vibrant SlapRF pill & active-segment themes (matches Confirmed | Review & Active | All verbatim!)
	themes := map[string]boxTheme{
		"neu":   {fill: cSurf2, rim: cBordHi},                                                  // (31,36,46) + (88,102,124)
		"hi":    {fill: cSurf3, rim: cBordHi},                                                  // (42,49,63) + (88,102,124)
		"good":  {fill: color.NRGBA{18, 42, 34, 255}, rim: color.NRGBA{32, 118, 86, 255}},      // Confirmed / Live / Online emerald
		"sky":   {fill: color.NRGBA{18, 36, 48, 255}, rim: color.NRGBA{42, 92, 128, 255}},      // Review / VTX channel sky blue
		"pause": {fill: color.NRGBA{28, 30, 52, 255}, rim: color.NRGBA{78, 84, 148, 255}},      // Paused / DNC indigo
		"warn":  {fill: color.NRGBA{46, 35, 16, 255}, rim: color.NRGBA{156, 108, 24, 255}},     // AWY / DNF / Connecting amber
		"acc":   {fill: color.NRGBA{38, 48, 22, 255}, rim: color.NRGBA{120, 150, 34, 255}},     // Volt badge
		"bad":   {fill: color.NRGBA{48, 22, 26, 255}, rim: color.NRGBA{138, 52, 60, 255}},      // DQ / Emergency / Error red
	}
	trkTheme := boxTheme{fill: cInk, rim: cBorder} // (11,12,15) + (45,53,66)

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
		img1x := rasterizeSupersampled(spec.w, spec.h, 8, spec.opaque, spec.sampleFn)
		n, err := savePNG(outDir, name, img1x)
		if err != nil {
			panic(err)
		}
		simFn := spec.sampleSimFn
		if simFn == nil {
			simFn = spec.sampleFn
		}
		img3x := rasterizeSupersampled(spec.w*3, spec.h*3, 4, spec.opaque, func(x, y float64) rgbaF {
			return simFn(x/3.0, y/3.0)
		})
		n3, err := savePNG(hiresDir, name, img3x)
		if err != nil {
			panic(err)
		}
		totalBytes += n
		hiresBytes += n3
		totalFiles++
	}

	// 1) Official SlapRF Gauge + RF Wave Brand Mark (52x52)
	{
		const sz = 52
		scale := float64(sz) / 24.0
		hw := (2.15 * 0.5) * scale
		cx := 11.1 * scale
		cy := 12.4 * scale
		rInner := 8.2 * scale
		rOuter := 11.6 * scale
		rDot := 1.85 * scale
		nx1, ny1 := cx, cy
		nx2, ny2 := (15.2+0.6)*scale, (9.8-1.1)*scale

		logo := renderSupersampled(sz, sz, 8, func(x, y float64) rgbaF {
			var out rgbaF
			if distToArcCW(x, y, cx, cy, rOuter, 308.0, 54.0) <= hw {
				out = over(out, premul(cVolt, 0.65))
			}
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
					q = palette8[0]
				} else {
					q = palette8[1]
				}
			} else {
				if dx < 0 {
					q = palette8[2]
				} else {
					q = palette8[3]
				}
			}
			return premul(q, 1.0)
		})
		mustSave("led_all.png", ledAll)
	}

	// 4) Start/Finish Checkered Flag Badges (14x11)
	{
		makeFlag := func(fg color.NRGBA) spriteSpec {
			return renderSupersampled(14, 11, 8, func(x, y float64) rgbaF {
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

	// 5) Two-Tone Hotlap Flame Badge (10x12)
	{
		flame := renderSupersampled(10, 12, 8, func(x, y float64) rgbaF {
			ny := (y - 1.0) / 9.8
			if ny < 0 || ny > 1.05 {
				return rgbaF{}
			}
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
			cx := 5.0 + 0.55*math.Sin((1.0-ny)*math.Pi)
			dx := math.Abs(x - cx)
			if dx > halfW {
				return rgbaF{}
			}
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

	// 6) Anti-aliased Navigation Chevrons (11x11)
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

	// 7) Compact Track & Chart Action Glyphs + Keyboard Action Icons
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

		makeReset := func(col color.NRGBA) spriteSpec {
			return renderSupersampled(13, 13, 8, func(x, y float64) rgbaF {
				if distToArcCW(x, y, 6.5, 6.5, 4.3, 212.0, 298.0) <= 0.85 ||
					distToSeg(x, y, 2.7, 1.8, 2.7, 4.8) <= 0.85 ||
					distToSeg(x, y, 2.7, 4.8, 5.7, 4.8) <= 0.85 {
					return premul(col, 1.0)
				}
				return rgbaF{}
			})
		}
		mustSave("reset_blu.png", makeReset(cSkyIcon))
		mustSave("reset_acc.png", makeReset(cVolt))

		mustSave("pencil_blu.png", renderSupersampled(9, 9, 8, func(x, y float64) rgbaF {
			if distToSeg(x, y, 2.2, 6.8, 6.8, 2.2) <= 0.95 ||
				distToSeg(x, y, 1.4, 7.6, 2.5, 7.2) <= 0.65 {
				return premul(cSkyIcon, 1.0)
			}
			return rgbaF{}
		}))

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

		makeEye := func(col color.NRGBA, slash bool) spriteSpec {
			return renderSupersampled(22, 16, 8, func(x, y float64) rgbaF {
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

	// 8) Compact Pure-Grayscale 6-State On/Off Check-In Toggle Switches (28x16, matches web .bkt-checkin-switch!)
	{
		const w, h = 28, 16
		cSwOnTrack := color.NRGBA{43, 48, 58, 255}      // #2b303a (.bkt-checkin-switch.is-on)
		cSwOnRim := color.NRGBA{88, 102, 124, 255}      // --border-strong
		cSwOffTrack := color.NRGBA{21, 24, 31, 255}     // --surface
		cSwOffRim := color.NRGBA{56, 66, 82, 255}       // subtle slate rim
		cSwDisOnTrack := color.NRGBA{28, 32, 39, 255}   // 0.45 opacity disabled on
		cSwDisOnRim := color.NRGBA{48, 55, 68, 255}
		cSwDisOnThumb := color.NRGBA{114, 124, 138, 255}
		cSwDisOffTrack := color.NRGBA{16, 18, 23, 255}  // 0.45 opacity disabled off
		cSwDisOffRim := color.NRGBA{34, 40, 50, 255}
		cSwDisOffThumb := color.NRGBA{64, 72, 84, 255}

		makeSwitch := func(trackFill, rimCol, thumbCol color.NRGBA, isOn bool) spriteSpec {
			knobX := 8.0
			if isOn {
				knobX = float64(w) - 8.0
			}
			return renderSupersampled(w, h, 8, func(x, y float64) rgbaF {
				sd := sdRoundRect(x, y, 0.3, 0.3, float64(w)-0.3, float64(h)-0.3, float64(h)*0.5-0.3)
				if sd > 0 {
					return rgbaF{}
				}
				var px rgbaF
				if sd >= -1.10 {
					px = premul(rimCol, 1.0)
				} else {
					px = premul(trackFill, 1.0)
				}
				// 10px diameter circular thumb (.bkt-checkin-thumb width:10px height:10px)
				if math.Hypot(x-knobX, y-float64(h)*0.5) <= 4.9 {
					px = premul(thumbCol, 1.0)
				}
				return px
			})
		}

		mustSave("sw_off.png", makeSwitch(cSwOffTrack, cSwOffRim, cMuted, false))
		mustSave("sw_on.png", makeSwitch(cSwOnTrack, cSwOnRim, cText, true))
		mustSave("sw_dis_off.png", makeSwitch(cSwDisOffTrack, cSwDisOffRim, cSwDisOffThumb, false))
		mustSave("sw_dis_on.png", makeSwitch(cSwDisOnTrack, cSwDisOnRim, cSwDisOnThumb, true))
		mustSave("sw_foc_off.png", makeSwitch(cSwOffTrack, cVolt, cText2, false))
		mustSave("sw_foc_on.png", makeSwitch(cSwOnTrack, cVolt, cText, true))
	}

	// 9) Opaque BMP_RGB565 Zero-Seam 3-Slice Rounded Caps (gentle r=5.5 / r=4.5 corners, exact SlapRF colors!)
	{
		// makeOpaqueCap composites the anti-aliased rounded corner over outerBg and saves a 100% opaque
		// 3-channel RGB PNG so EdgeTX loads it as BMP_RGB565 with zero 4-bit ARGB4444 color loss!
		makeOpaqueCap := func(capW, h int, r float64, th boxTheme, outerBg color.NRGBA, isRight bool) spriteSpec {
			fw := float64(capW)
			fh := float64(h)
			return renderOpaqueThemed(capW, h, func(x, y float64, sim3x bool) rgbaF {
				fc, rc, ob := th.fill, th.rim, outerBg
				if sim3x {
					fc = sim565Color(th.fill)
					rc = sim565Color(th.rim)
					ob = sim565Color(outerBg)
				}
				var x0, x1 float64
				if isRight {
					x0 = -fw - 8.0
					x1 = fw - 0.15
				} else {
					x0 = 0.15
					x1 = fw*2.0 + 8.0
				}
				sd := sdRoundRect(x, y, x0, 0.15, x1, fh-0.15, r)
				if sd > 0 {
					return premul(ob, 1.0)
				}
				if sd >= -1.05 {
					return premul(rc, 1.0)
				}
				return premul(fc, 1.0)
			})
		}

		// Sleek r=5.2 rounded-rect status pills (capW=6 — subtle rounded corners, not exaggerated bubble ends!)
		makeOpaqueFullBox := func(w, h int, r float64, th boxTheme, outerBg color.NRGBA) spriteSpec {
			fw, fh := float64(w), float64(h)
			return renderOpaqueThemed(w, h, func(x, y float64, sim3x bool) rgbaF {
				fc, rc, ob := th.fill, th.rim, outerBg
				if sim3x {
					fc = sim565Color(th.fill)
					rc = sim565Color(th.rim)
					ob = sim565Color(outerBg)
				}
				sd := sdRoundRect(x, y, 0.15, 0.15, fw-0.15, fh-0.15, r)
				if sd > 0 {
					return premul(ob, 1.0)
				}
				if sd >= -1.05 {
					return premul(rc, 1.0)
				}
				return premul(fc, 1.0)
			})
		}
		// Blank single-blit pill backgrounds for dense 4..8-row tables (text is drawn by native lcd.drawText!)
		mustSave("p18_good_36.png", makeOpaqueFullBox(36, 18, 4.2, themes["good"], cSurf))
		mustSave("p18_neu_36.png", makeOpaqueFullBox(36, 18, 4.2, themes["neu"], cSurf))
		mustSave("p16_good_26.png", makeOpaqueFullBox(26, 16, 4.2, themes["good"], cSurf))

		for pName, th := range themes {
			focTh := boxTheme{fill: th.fill, rim: cVolt}
			for _, ph := range []int{16, 18, 22, 24} {
				rad := 5.2
				if ph <= 18 {
					rad = 4.2
				}
				tag := fmt.Sprintf("p%d_%s", ph, pName)
				ftag := fmt.Sprintf("p%df_%s", ph, pName)
				mustSave(tag+"_l.png", makeOpaqueCap(6, ph, rad, th, cSurf, false))
				mustSave(tag+"_r.png", makeOpaqueCap(6, ph, rad, th, cSurf, true))
				if ph >= 22 {
					mustSave(ftag+"_l.png", makeOpaqueCap(6, ph, rad, focTh, cSurf, false))
					mustSave(ftag+"_r.png", makeOpaqueCap(6, ph, rad, focTh, cSurf, true))
				}
			}
		}

		// Segmented Toggler Recessed Outer Tracks (sits on cSurf): h=28, h=26, h=24, h=22 (capW=6, r=5.6)
		trkFocTh := boxTheme{fill: cInk, rim: cVolt}
		for _, thH := range []int{22, 24, 26, 28} {
			mustSave(fmt.Sprintf("seg%d_trk_l.png", thH), makeOpaqueCap(6, thH, 5.6, trkTheme, cSurf, false))
			mustSave(fmt.Sprintf("seg%d_trk_r.png", thH), makeOpaqueCap(6, thH, 5.6, trkTheme, cSurf, true))
			mustSave(fmt.Sprintf("seg%d_trkf_l.png", thH), makeOpaqueCap(6, thH, 5.6, trkFocTh, cSurf, false))
			mustSave(fmt.Sprintf("seg%d_trkf_r.png", thH), makeOpaqueCap(6, thH, 5.6, trkFocTh, cSurf, true))
		}

		// Segmented Toggler Inner Active Buttons (sits inside cInk track!):
		// Supports ALL per-option semantic colors (hi, good, sky, pause, warn, bad, acc) across h=22, h=20, h=18 (capW=5, r=4.5)!
		ifocTh := boxTheme{fill: cInk, rim: cVolt}
		for _, inH := range []int{18, 20, 22} {
			mustSave(fmt.Sprintf("seg%d_ifoc_l.png", inH), makeOpaqueCap(5, inH, 4.5, ifocTh, cInk, false))
			mustSave(fmt.Sprintf("seg%d_ifoc_r.png", inH), makeOpaqueCap(5, inH, 4.5, ifocTh, cInk, true))
			for _, pName := range []string{"hi", "good", "sky", "pause", "warn", "bad", "acc"} {
				th := themes[pName]
				focTh := boxTheme{fill: th.fill, rim: cVolt}
				mustSave(fmt.Sprintf("seg%d_%s_l.png", inH, pName), makeOpaqueCap(5, inH, 4.5, th, cInk, false))
				mustSave(fmt.Sprintf("seg%d_%s_r.png", inH, pName), makeOpaqueCap(5, inH, 4.5, th, cInk, true))
				mustSave(fmt.Sprintf("seg%df_%s_l.png", inH, pName), makeOpaqueCap(5, inH, 4.5, focTh, cInk, false))
				mustSave(fmt.Sprintf("seg%df_%s_r.png", inH, pName), makeOpaqueCap(5, inH, 4.5, focTh, cInk, true))
			}
		}

		// Subtle vertical segment dividers
		for _, dh := range []int{12, 16} {
			hVal := dh
			mustSave(fmt.Sprintf("seg_div%d.png", hVal), renderSupersampled(1, hVal, 8, func(x, y float64) rgbaF {
				return premul(cBorder, 1.0)
			}))
		}
	}

	// 10) All 20 High-Craft Anti-Aliased Action Icons (16x16 large + 12x12 compact)
	{
		makeLucideIcon := func(sz int, kind string, col color.NRGBA) spriteSpec {
			sc := float64(sz) / 24.0
			hw := 0.90
			if sz <= 12 {
				hw = 0.80
			}
			return renderSupersampled(sz, sz, 8, func(px, py float64) rgbaF {
				x, y := px/sc, py/sc
				h := hw / sc
				hit := false
				switch kind {
				case "play":
					hit = sdPolygon(x, y, [][2]float64{{6.5, 4.2}, {19.5, 12.0}, {6.5, 19.8}}) <= 0
				case "pause":
					hit = sdRoundRect(x, y, 6.2, 4.5, 10.2, 19.5, 1.1) <= 0 ||
						sdRoundRect(x, y, 13.8, 4.5, 17.8, 19.5, 1.1) <= 0
				case "stop":
					hit = sdRoundRect(x, y, 5.5, 5.5, 18.5, 18.5, 2.0) <= 0
				case "plus":
					hit = distToSeg(x, y, 12, 4.5, 12, 19.5) <= h*1.08 ||
						distToSeg(x, y, 4.5, 12, 19.5, 12) <= h*1.08
				case "check":
					hit = distToSeg(x, y, 4.2, 12.5, 9.5, 17.8) <= h*1.12 ||
						distToSeg(x, y, 9.5, 17.8, 19.8, 6.2) <= h*1.12
				case "close":
					hit = distToSeg(x, y, 5.5, 5.5, 18.5, 18.5) <= h*1.05 ||
						distToSeg(x, y, 18.5, 5.5, 5.5, 18.5) <= h*1.05
				case "zap":
					hit = sdPolygon(x, y, [][2]float64{{13.2, 2.2}, {4.5, 13.6}, {11.2, 13.6}, {10.2, 21.8}, {19.5, 10.4}, {12.8, 10.4}}) <= 0
				case "pulse":
					hit = math.Hypot(x-6.5, y-12.0) <= 2.3 ||
						distToArcCW(x, y, 6.5, 12.0, 6.2, 312, 96) <= h ||
						distToArcCW(x, y, 6.5, 12.0, 10.6, 315, 90) <= h
				case "signal":
					hit = distToSeg(x, y, 2.5, 12, 6.8, 12) <= h ||
						distToSeg(x, y, 6.8, 12, 9.8, 4.2) <= h ||
						distToSeg(x, y, 9.8, 4.2, 14.2, 19.8) <= h ||
						distToSeg(x, y, 14.2, 19.8, 17.2, 12) <= h ||
						distToSeg(x, y, 17.2, 12, 21.5, 12) <= h
				case "gear":
					d := math.Hypot(x-12, y-12)
					ring := d >= 4.2 && d <= 7.8
					teeth := false
					for k := 0; k < 8; k++ {
						ang := float64(k) * (math.Pi / 4.0)
						tx1, ty1 := 12+6.8*math.Cos(ang), 12+6.8*math.Sin(ang)
						tx2, ty2 := 12+9.8*math.Cos(ang), 12+9.8*math.Sin(ang)
						if distToSeg(x, y, tx1, ty1, tx2, ty2) <= 1.75 {
							teeth = true
							break
						}
					}
					hit = (ring || teeth) && d >= 3.6
				case "refresh":
					hit = distToArcCW(x, y, 12, 12, 8.2, 208, 302) <= h*1.05 ||
						distToSeg(x, y, 4.8, 3.2, 4.8, 8.5) <= h*1.05 ||
						distToSeg(x, y, 4.8, 8.5, 10.1, 8.5) <= h*1.05
				case "arrow":
					hit = distToSeg(x, y, 4.2, 12, 19.5, 12) <= h*1.05 ||
						distToSeg(x, y, 13.5, 6.0, 19.5, 12) <= h*1.05 ||
						distToSeg(x, y, 13.5, 18.0, 19.5, 12) <= h*1.05
				case "up":
					hit = distToSeg(x, y, 12, 19.5, 12, 4.8) <= h*1.08 ||
						distToSeg(x, y, 6.0, 10.8, 12, 4.8) <= h*1.08 ||
						distToSeg(x, y, 18.0, 10.8, 12, 4.8) <= h*1.08
				case "swap":
					hit = distToSeg(x, y, 4.5, 8.2, 19.5, 8.2) <= h ||
						distToSeg(x, y, 15.5, 4.4, 19.5, 8.2) <= h ||
						distToSeg(x, y, 15.5, 12.0, 19.5, 8.2) <= h ||
						distToSeg(x, y, 4.5, 15.8, 19.5, 15.8) <= h ||
						distToSeg(x, y, 8.5, 12.0, 4.5, 15.8) <= h ||
						distToSeg(x, y, 8.5, 19.6, 4.5, 15.8) <= h
				case "steps":
					for _, ry := range []float64{6.2, 12.0, 17.8} {
						if math.Hypot(x-5.0, y-ry) <= 1.55 || distToSeg(x, y, 9.2, ry, 19.8, ry) <= h*1.05 {
							hit = true
							break
						}
					}
				case "strike":
					hit = math.Abs(math.Hypot(x-12, y-12)-8.4) <= h ||
						distToSeg(x, y, 6.1, 6.1, 17.9, 17.9) <= h
				case "trash":
					body := math.Abs(sdRoundRect(x, y, 6.0, 6.5, 18.0, 20.5, 1.8)) <= h*0.95 && y >= 6.0
					lid := distToSeg(x, y, 3.8, 6.5, 20.2, 6.5) <= h ||
						(math.Abs(sdRoundRect(x, y, 9.0, 3.2, 15.0, 6.8, 1.2)) <= h*0.9 && y <= 6.6)
					ribs := distToSeg(x, y, 10.0, 10.5, 10.0, 16.8) <= h*0.88 ||
						distToSeg(x, y, 14.0, 10.5, 14.0, 16.8) <= h*0.88
					hit = body || lid || ribs
				case "signout":
					door := distToSeg(x, y, 9.5, 4.0, 5.2, 4.0) <= h ||
						distToSeg(x, y, 5.2, 4.0, 5.2, 20.0) <= h ||
						distToSeg(x, y, 5.2, 20.0, 9.5, 20.0) <= h
					arr := distToSeg(x, y, 10.0, 12.0, 20.0, 12.0) <= h ||
						distToSeg(x, y, 15.8, 7.8, 20.0, 12.0) <= h ||
						distToSeg(x, y, 15.8, 16.2, 20.0, 12.0) <= h
					hit = door || arr
				case "unlink":
					slashD := distToSeg(x, y, 4.2, 4.2, 19.8, 19.8)
					if slashD <= h {
						hit = true
					} else if slashD > h*2.1 {
						leftCap := distToArcCW(x, y, 7.8, 12.0, 3.8, 90, 180) <= h ||
							distToSeg(x, y, 7.8, 8.2, 10.5, 8.2) <= h ||
							distToSeg(x, y, 7.8, 15.8, 10.5, 15.8) <= h
						rightCap := distToArcCW(x, y, 16.2, 12.0, 3.8, 270, 180) <= h ||
							distToSeg(x, y, 13.5, 8.2, 16.2, 8.2) <= h ||
							distToSeg(x, y, 13.5, 15.8, 16.2, 15.8) <= h
						hit = leftCap || rightCap
					}
				case "lock":
					body := sdRoundRect(x, y, 5.0, 10.8, 19.0, 20.5, 2.0) <= 0
					shackle := distToArcCW(x, y, 12.0, 7.6, 4.0, 180, 180) <= h*1.05 ||
						distToSeg(x, y, 8.0, 7.6, 8.0, 11.2) <= h*1.05 ||
						distToSeg(x, y, 16.0, 7.6, 16.0, 11.2) <= h*1.05
					keyhole := math.Hypot(x-12.0, y-15.5) <= 1.35
					hit = (body && !keyhole) || shackle
				}
				if hit {
					return premul(col, 1.0)
				}
				return rgbaF{}
			})
		}

		iconTones := map[string]color.NRGBA{
			"acc":  cVolt,
			"txt":  cText,
			"sub":  cText2,
			"ink":  cInk,
			"good": cGood,
			"bad":  cBad,
		}
		kinds16 := []string{
			"play", "pause", "stop", "plus", "check", "close", "zap", "pulse",
			"signal", "gear", "refresh", "arrow", "swap", "steps", "strike",
			"trash", "signout", "unlink",
		}
		for _, k := range kinds16 {
			for _, tName := range []string{"acc", "txt", "sub", "ink", "good", "bad"} {
				if (tName == "good" && k != "check" && k != "signal" && k != "play" && k != "pulse") ||
					(tName == "bad" && k != "unlink" && k != "trash" && k != "strike" && k != "close" && k != "stop") {
					continue
				}
				mustSave(fmt.Sprintf("ic16_%s_%s.png", k, tName), makeLucideIcon(16, k, iconTones[tName]))
			}
		}

		kinds12 := []string{
			"play", "pause", "stop", "plus", "check", "close", "zap", "pulse",
			"gear", "lock", "trash", "up",
		}
		for _, k := range kinds12 {
			for _, tName := range []string{"acc", "txt", "sub", "ink", "good"} {
				if tName == "good" && k != "check" && k != "play" {
					continue
				}
				mustSave(fmt.Sprintf("ic12_%s_%s.png", k, tName), makeLucideIcon(12, k, iconTones[tName]))
			}
		}
	}

	fmt.Printf("Generated %d PNG sprites (1x=%d B in %s, 3x=%d B in %s)\n", totalFiles, totalBytes, outDir, hiresBytes, hiresDir)
}
