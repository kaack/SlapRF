//go:build ignore

// Command gen_edgetx_assets renders 8x8 super-sampled anti-aliased RGBA PNG sprites
// into tools/edgetx/SlapRF/img/ (1x native 480x272) and cmd/edgetx-sim/assets/hires_img/ (@3x Retina)
// for EdgeTX Color LCD (Bitmap.open + lcd.drawBitmap).
// All colors match web/styles/tokens.css, web/styles/components.css, and internal/domain/pilot.go.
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

// sim565Color converts an 8-bit color into the exact 8-bit sRGB CSS expansion produced by
// cmd/edgetx-sim's RGB565 fillRect decoder so @3x PNG caps and Canvas2D middle spans join with 0/255 seam.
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
	sampleFn    func(x, y float64) rgbaF
	sampleSimFn func(x, y float64) rgbaF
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

func renderThemed(w, h int, fn func(x, y float64, sim3x bool) rgbaF) spriteSpec {
	return spriteSpec{
		w:           w,
		h:           h,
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

// Signed distance to a rounded rectangle [x0, x1] x [y0, y1] with corner radius r (< 0 inside).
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

// Signed distance to a convex/concave polygon (< 0 inside).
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

// ===================== Pixel-Grid-Hinted Geometric Bold Micro-Typeface =====================
// Cap height sits on exact 1x pixel rows y = 1.0 .. 10.0 (height 11px) with 1.72px bold stroke weight:
// - Horizontal bars sit on exact half-integer centers (y=1.85, y=5.50, y=9.15) so 1x stems never blur vertically
// - Curves and diagonals use continuous SDF arcs/segments so 8x super-sampling produces silky anti-aliased edges.

type glyphDrawFn func(px, py float64) float64 // returns distance to stroke centerline

type microGlyph struct {
	adv  float64 // horizontal advance (excluding inter-glyph tracking)
	dist glyphDrawFn
}

func minD(ds ...float64) float64 {
	m := 1e9
	for _, d := range ds {
		if d < m {
			m = d
		}
	}
	return m
}

func buildBoldMicroFont() map[rune]microGlyph {
	// Centerlines: yTop=1.85, yMid=5.50, yBot=9.15 (with half-stroke hw=0.86 -> spans y=1.0..10.0!)
	const yT, yM, yB = 1.85, 5.50, 9.15
	g := map[rune]microGlyph{}

	g[' '] = microGlyph{adv: 3.0, dist: func(px, py float64) float64 { return 1e9 }}
	g['-'] = microGlyph{adv: 4.4, dist: func(px, py float64) float64 { return distToSeg(px, py, 0.8, yM, 3.6, yM) }}
	g['.'] = microGlyph{adv: 2.4, dist: func(px, py float64) float64 { return math.Max(0, math.Hypot(px-1.2, py-9.0)-0.25) }}
	g[':'] = microGlyph{adv: 2.6, dist: func(px, py float64) float64 {
		return minD(math.Max(0, math.Hypot(px-1.3, py-3.6)-0.22), math.Max(0, math.Hypot(px-1.3, py-8.4)-0.22))
	}}
	g['|'] = microGlyph{adv: 2.6, dist: func(px, py float64) float64 { return distToSeg(px, py, 1.3, 1.2, 1.3, 9.8) }}
	g['/'] = microGlyph{adv: 4.6, dist: func(px, py float64) float64 { return distToSeg(px, py, 0.9, yB, 3.7, yT) }}
	g['+'] = microGlyph{adv: 5.6, dist: func(px, py float64) float64 {
		return minD(distToSeg(px, py, 1.0, yM, 4.6, yM), distToSeg(px, py, 2.8, 3.7, 2.8, 7.3))
	}}
	g['#'] = microGlyph{adv: 6.4, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 2.2, yT, 1.6, yB),
			distToSeg(px, py, 4.6, yT, 4.0, yB),
			distToSeg(px, py, 0.8, 4.1, 5.5, 4.1),
			distToSeg(px, py, 0.7, 6.9, 5.4, 6.9),
		)
	}}
	g['&'] = microGlyph{adv: 6.4, dist: func(px, py float64) float64 {
		return minD(
			distToArcCW(px, py, 2.8, 3.4, 1.55, 120, 310),
			distToArcCW(px, py, 2.7, 7.3, 1.85, 65, 255),
			distToSeg(px, py, 1.6, 4.4, 5.3, yB),
			distToSeg(px, py, 5.3, 6.5, 3.9, 8.6),
		)
	}}

	// Uppercase A-Z
	g['A'] = microGlyph{adv: 6.4, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 0.9, yB, 3.2, yT),
			distToSeg(px, py, 3.2, yT, 5.5, yB),
			distToSeg(px, py, 1.7, 6.9, 4.7, 6.9),
		)
	}}
	g['B'] = microGlyph{adv: 6.0, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 1.1, yT, 1.1, yB),
			distToSeg(px, py, 1.1, yT, 3.4, yT),
			distToSeg(px, py, 1.1, yM, 3.5, yM),
			distToSeg(px, py, 1.1, yB, 3.5, yB),
			distToArcCW(px, py, 3.4, 3.68, 1.82, 270, 180),
			distToArcCW(px, py, 3.5, 7.32, 1.82, 270, 180),
		)
	}}
	g['C'] = microGlyph{adv: 6.0, dist: func(px, py float64) float64 {
		return minD(
			distToArcCW(px, py, 3.3, 4.05, 2.2, 180, 142),
			distToArcCW(px, py, 3.3, 6.95, 2.2, 38, 142),
			distToSeg(px, py, 1.1, 4.05, 1.1, 6.95),
		)
	}}
	g['D'] = microGlyph{adv: 6.2, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 1.1, yT, 1.1, yB),
			distToSeg(px, py, 1.1, yT, 3.0, yT),
			distToSeg(px, py, 1.1, yB, 3.0, yB),
			distToArcCW(px, py, 3.0, 4.05, 2.2, 270, 90),
			distToArcCW(px, py, 3.0, 6.95, 2.2, 0, 90),
			distToSeg(px, py, 5.2, 4.05, 5.2, 6.95),
		)
	}}
	g['E'] = microGlyph{adv: 5.4, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 1.1, yT, 1.1, yB),
			distToSeg(px, py, 1.1, yT, 4.6, yT),
			distToSeg(px, py, 1.1, yM, 4.1, yM),
			distToSeg(px, py, 1.1, yB, 4.6, yB),
		)
	}}
	g['F'] = microGlyph{adv: 5.2, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 1.1, yT, 1.1, yB),
			distToSeg(px, py, 1.1, yT, 4.5, yT),
			distToSeg(px, py, 1.1, yM, 4.0, yM),
		)
	}}
	g['G'] = microGlyph{adv: 6.3, dist: func(px, py float64) float64 {
		return minD(
			distToArcCW(px, py, 3.3, 4.05, 2.2, 180, 138),
			distToArcCW(px, py, 3.3, 6.95, 2.2, 0, 180),
			distToSeg(px, py, 1.1, 4.05, 1.1, 6.95),
			distToSeg(px, py, 5.5, 5.6, 5.5, 6.95),
			distToSeg(px, py, 3.5, 5.6, 5.5, 5.6),
		)
	}}
	g['H'] = microGlyph{adv: 6.2, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 1.1, yT, 1.1, yB),
			distToSeg(px, py, 5.1, yT, 5.1, yB),
			distToSeg(px, py, 1.1, yM, 5.1, yM),
		)
	}}
	g['I'] = microGlyph{adv: 2.6, dist: func(px, py float64) float64 {
		return distToSeg(px, py, 1.3, yT, 1.3, yB)
	}}
	g['J'] = microGlyph{adv: 5.0, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 4.0, yT, 4.0, 7.2),
			distToArcCW(px, py, 2.4, 7.2, 1.6, 0, 175),
		)
	}}
	g['K'] = microGlyph{adv: 6.0, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 1.1, yT, 1.1, yB),
			distToSeg(px, py, 1.3, 5.9, 4.9, yT),
			distToSeg(px, py, 2.5, 4.8, 5.1, yB),
		)
	}}
	g['L'] = microGlyph{adv: 5.1, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 1.1, yT, 1.1, yB),
			distToSeg(px, py, 1.1, yB, 4.4, yB),
		)
	}}
	g['M'] = microGlyph{adv: 7.4, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 1.1, yB, 1.1, yT),
			distToSeg(px, py, 1.1, yT, 3.7, 7.5),
			distToSeg(px, py, 3.7, 7.5, 6.3, yT),
			distToSeg(px, py, 6.3, yT, 6.3, yB),
		)
	}}
	g['N'] = microGlyph{adv: 6.3, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 1.1, yB, 1.1, yT),
			distToSeg(px, py, 1.1, yT, 5.2, yB),
			distToSeg(px, py, 5.2, yB, 5.2, yT),
		)
	}}
	g['O'] = microGlyph{adv: 6.4, dist: func(px, py float64) float64 {
		return minD(
			distToArcCW(px, py, 3.2, 4.05, 2.15, 180, 180),
			distToArcCW(px, py, 3.2, 6.95, 2.15, 0, 180),
			distToSeg(px, py, 1.05, 4.05, 1.05, 6.95),
			distToSeg(px, py, 5.35, 4.05, 5.35, 6.95),
		)
	}}
	g['P'] = microGlyph{adv: 5.9, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 1.1, yT, 1.1, yB),
			distToSeg(px, py, 1.1, yT, 3.3, yT),
			distToSeg(px, py, 1.1, 5.7, 3.3, 5.7),
			distToArcCW(px, py, 3.3, 3.78, 1.92, 270, 180),
		)
	}}
	g['Q'] = microGlyph{adv: 6.5, dist: func(px, py float64) float64 {
		return minD(
			g['O'].dist(px, py),
			distToSeg(px, py, 3.6, 7.2, 5.6, 9.6),
		)
	}}
	g['R'] = microGlyph{adv: 6.1, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 1.1, yT, 1.1, yB),
			distToSeg(px, py, 1.1, yT, 3.3, yT),
			distToSeg(px, py, 1.1, 5.6, 3.3, 5.6),
			distToArcCW(px, py, 3.3, 3.72, 1.88, 270, 180),
			distToSeg(px, py, 3.3, 5.6, 5.1, yB),
		)
	}}
	g['S'] = microGlyph{adv: 5.8, dist: func(px, py float64) float64 {
		return minD(
			distToArcCW(px, py, 3.0, 3.68, 1.82, 155, 190),
			distToArcCW(px, py, 2.8, 7.32, 1.82, 335, 195),
			distToSeg(px, py, 2.1, 5.25, 3.6, 5.75),
		)
	}}
	g['T'] = microGlyph{adv: 5.6, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 0.7, yT, 4.9, yT),
			distToSeg(px, py, 2.8, yT, 2.8, yB),
		)
	}}
	g['U'] = microGlyph{adv: 6.2, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 1.1, yT, 1.1, 7.05),
			distToSeg(px, py, 5.1, yT, 5.1, 7.05),
			distToArcCW(px, py, 3.1, 7.05, 2.0, 0, 180),
		)
	}}
	g['V'] = microGlyph{adv: 6.2, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 0.9, yT, 3.1, yB),
			distToSeg(px, py, 3.1, yB, 5.3, yT),
		)
	}}
	g['W'] = microGlyph{adv: 8.2, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 0.9, yT, 2.3, yB),
			distToSeg(px, py, 2.3, yB, 4.1, 3.6),
			distToSeg(px, py, 4.1, 3.6, 5.9, yB),
			distToSeg(px, py, 5.9, yB, 7.3, yT),
		)
	}}
	g['X'] = microGlyph{adv: 6.0, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 1.0, yT, 5.0, yB),
			distToSeg(px, py, 5.0, yT, 1.0, yB),
		)
	}}
	g['Y'] = microGlyph{adv: 5.8, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 0.8, yT, 2.9, 5.6),
			distToSeg(px, py, 5.0, yT, 2.9, 5.6),
			distToSeg(px, py, 2.9, 5.6, 2.9, yB),
		)
	}}
	g['Z'] = microGlyph{adv: 5.6, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 0.9, yT, 4.7, yT),
			distToSeg(px, py, 4.7, yT, 0.9, yB),
			distToSeg(px, py, 0.9, yB, 4.7, yB),
		)
	}}

	// Digits 0-9
	g['0'] = g['O']
	g['1'] = microGlyph{adv: 4.2, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 2.5, yT, 2.5, yB),
			distToSeg(px, py, 1.1, 3.1, 2.5, yT),
		)
	}}
	g['2'] = microGlyph{adv: 5.6, dist: func(px, py float64) float64 {
		return minD(
			distToArcCW(px, py, 2.8, 3.7, 1.85, 195, 215),
			distToSeg(px, py, 4.2, 4.9, 1.0, yB),
			distToSeg(px, py, 1.0, yB, 4.7, yB),
		)
	}}
	g['3'] = microGlyph{adv: 5.6, dist: func(px, py float64) float64 {
		return minD(
			distToArcCW(px, py, 2.7, 3.68, 1.82, 200, 250),
			distToArcCW(px, py, 2.7, 7.32, 1.82, 270, 250),
			distToSeg(px, py, 2.1, yM, 2.9, yM),
		)
	}}
	g['4'] = microGlyph{adv: 5.8, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 3.9, yT, 0.9, 6.8),
			distToSeg(px, py, 0.9, 6.8, 5.0, 6.8),
			distToSeg(px, py, 3.9, yT, 3.9, yB),
		)
	}}
	g['5'] = microGlyph{adv: 5.6, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 4.4, yT, 1.3, yT),
			distToSeg(px, py, 1.3, yT, 1.1, 5.3),
			distToArcCW(px, py, 2.7, 7.15, 1.98, 235, 265),
		)
	}}
	g['6'] = microGlyph{adv: 5.8, dist: func(px, py float64) float64 {
		return minD(
			distToArcCW(px, py, 2.9, 7.2, 1.95, 0, 360),
			distToSeg(px, py, 1.1, 6.8, 3.4, yT),
		)
	}}
	g['7'] = microGlyph{adv: 5.4, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 0.8, yT, 4.6, yT),
			distToSeg(px, py, 4.6, yT, 2.0, yB),
		)
	}}
	g['8'] = microGlyph{adv: 5.8, dist: func(px, py float64) float64 {
		return minD(
			distToArcCW(px, py, 2.9, 3.62, 1.75, 0, 360),
			distToArcCW(px, py, 2.9, 7.28, 1.90, 0, 360),
		)
	}}
	g['9'] = microGlyph{adv: 5.8, dist: func(px, py float64) float64 {
		return minD(
			distToArcCW(px, py, 2.9, 3.8, 1.95, 0, 360),
			distToSeg(px, py, 4.7, 4.2, 2.4, yB),
		)
	}}

	// Crisp geometric lowercase for sentence-case segmented tabs ("Gates", "Rules", "Thresh", "Heats", "Standings", "Scanned", "Saved")
	const yX = 4.2 // x-height top centerline
	g['a'] = microGlyph{adv: 5.5, dist: func(px, py float64) float64 {
		return minD(
			distToArcCW(px, py, 2.55, 6.95, 1.85, 0, 360),
			distToSeg(px, py, 4.4, 4.8, 4.4, yB),
		)
	}}
	g['c'] = microGlyph{adv: 4.9, dist: func(px, py float64) float64 {
		return distToArcCW(px, py, 2.8, 6.8, 2.2, 48, 264)
	}}
	g['d'] = microGlyph{adv: 5.5, dist: func(px, py float64) float64 {
		return minD(
			distToArcCW(px, py, 2.55, 6.95, 1.85, 0, 360),
			distToSeg(px, py, 4.4, yT, 4.4, yB),
		)
	}}
	g['e'] = microGlyph{adv: 5.3, dist: func(px, py float64) float64 {
		return minD(
			distToArcCW(px, py, 2.7, 6.8, 2.15, 34, 326),
			distToSeg(px, py, 0.9, 6.6, 4.7, 6.6),
		)
	}}
	g['g'] = microGlyph{adv: 5.5, dist: func(px, py float64) float64 {
		return minD(
			distToArcCW(px, py, 2.55, 6.75, 1.85, 0, 360),
			distToSeg(px, py, 4.4, 4.8, 4.4, 10.1),
			distToArcCW(px, py, 2.65, 10.1, 1.75, 0, 155),
		)
	}}
	g['h'] = microGlyph{adv: 5.3, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 1.0, yT, 1.0, yB),
			distToArcCW(px, py, 2.75, 6.1, 1.75, 180, 180),
			distToSeg(px, py, 4.5, 6.1, 4.5, yB),
		)
	}}
	g['i'] = microGlyph{adv: 2.6, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 1.3, 4.7, 1.3, yB),
			math.Max(0, math.Hypot(px-1.3, py-2.1)-0.20),
		)
	}}
	g['l'] = microGlyph{adv: 2.6, dist: func(px, py float64) float64 {
		return distToSeg(px, py, 1.3, yT, 1.3, yB)
	}}
	g['n'] = microGlyph{adv: 5.3, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 1.0, 4.7, 1.0, yB),
			distToArcCW(px, py, 2.75, 6.1, 1.75, 180, 180),
			distToSeg(px, py, 4.5, 6.1, 4.5, yB),
		)
	}}
	g['o'] = microGlyph{adv: 5.4, dist: func(px, py float64) float64 {
		return distToArcCW(px, py, 2.7, 6.8, 2.15, 0, 360)
	}}
	g['r'] = microGlyph{adv: 3.9, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 1.0, 4.7, 1.0, yB),
			distToArcCW(px, py, 2.65, 6.0, 1.65, 185, 130),
		)
	}}
	g['s'] = microGlyph{adv: 4.8, dist: func(px, py float64) float64 {
		return minD(
			distToArcCW(px, py, 2.5, 5.75, 1.22, 148, 196),
			distToArcCW(px, py, 2.35, 7.95, 1.22, 328, 196),
			distToSeg(px, py, 1.85, 6.7, 2.95, 7.05),
		)
	}}
	g['t'] = microGlyph{adv: 4.1, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 2.0, 2.3, 2.0, 8.0),
			distToArcCW(px, py, 3.0, 8.0, 1.0, 90, 90),
			distToSeg(px, py, 0.7, 4.7, 3.4, 4.7),
		)
	}}
	g['u'] = microGlyph{adv: 5.3, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 1.0, 4.7, 1.0, 7.45),
			distToArcCW(px, py, 2.75, 7.45, 1.75, 0, 180),
			distToSeg(px, py, 4.5, 4.7, 4.5, yB),
		)
	}}
	g['v'] = microGlyph{adv: 5.0, dist: func(px, py float64) float64 {
		return minD(
			distToSeg(px, py, 0.9, 4.7, 2.5, yB),
			distToSeg(px, py, 2.5, yB, 4.1, 4.7),
		)
	}}

	return g
}

func wordSlug(s string) string {
	var b strings.Builder
	for _, r := range s {
		switch {
		case r >= 'A' && r <= 'Z':
			b.WriteRune(r + ('a' - 'A'))
		case r >= 'a' && r <= 'z':
			b.WriteRune(r)
		case r >= '0' && r <= '9':
			b.WriteRune(r)
		default:
			b.WriteByte('_')
		}
	}
	res := strings.Trim(b.String(), "_")
	for strings.Contains(res, "__") {
		res = strings.ReplaceAll(res, "__", "_")
	}
	if s != strings.ToUpper(s) {
		res = "tc_" + res
	}
	return res
}

func renderWordBadge(font map[rune]microGlyph, text string, col color.NRGBA) spriteSpec {
	isMixed := text != strings.ToUpper(text)
	tracking := 0.85
	hw := 0.82
	if isMixed {
		tracking = 1.05
		hw = 0.76
	}
	runes := []rune(text)
	type placed struct {
		x0 float64
		g  microGlyph
	}
	var items []placed
	curX := 0.8
	for i, r := range runes {
		gl, ok := font[r]
		if !ok {
			gl, ok = font[rune(strings.ToUpper(string(r))[0])]
			if !ok {
				gl = font[' ']
			}
		}
		items = append(items, placed{x0: curX, g: gl})
		curX += gl.adv
		if i < len(runes)-1 {
			curX += tracking
		}
	}
	w := int(math.Ceil(curX + 0.8))
	if w < 4 {
		w = 4
	}
	h := 11
	if strings.ContainsRune(text, 'g') {
		h = 13
	}
	return renderSupersampled(w, h, 8, func(x, y float64) rgbaF {
		for i := range items {
			it := &items[i]
			if x < it.x0-1.4 || x > it.x0+it.g.adv+1.4 {
				continue
			}
			if it.g.dist(x-it.x0, y) <= hw {
				return premul(col, 1.0)
			}
		}
		return rgbaF{}
	})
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
	cSurf3 := color.NRGBA{42, 49, 63, 255}
	cBorder := color.NRGBA{45, 53, 66, 255}
	cBordHi := color.NRGBA{88, 102, 124, 255}
	cText := color.NRGBA{243, 246, 250, 255}
	cText2 := color.NRGBA{182, 192, 206, 255}
	cMuted := color.NRGBA{116, 127, 145, 255}
	cMutedHi := color.NRGBA{138, 150, 170, 255} // Crisp readable muted micro-label ink on 480x272
	cDisBg := color.NRGBA{16, 18, 23, 255}
	cDisText := color.NRGBA{72, 80, 94, 255}
	cGood := color.NRGBA{52, 211, 153, 255}
	cPause := color.NRGBA{165, 180, 252, 255}
	cWarn := color.NRGBA{251, 191, 36, 255}
	cSky := color.NRGBA{125, 211, 252, 255}
	cSkyIcon := color.NRGBA{56, 189, 248, 255}
	cBad := color.NRGBA{248, 113, 113, 255}
	cHotOuter := color.NRGBA{245, 158, 11, 255}
	cHotCore := color.NRGBA{253, 224, 71, 255}

	// 0x11-aligned RGB colors for 3-slice caps + lcd.drawFilledRectangle middle spans:
	// Every channel is a multiple of 17 (0x11 * n), guaranteeing bit-for-bit identical 16-bit RGB565
	// values through BOTH EdgeTX's ARGB4444 PNG loader AND lcd.RGB(r,g,b) drawFilledRectangle!
	c3Trk := color.NRGBA{17, 17, 17, 255}       // Recessed dark carbon track (#111111)
	c3Neu := color.NRGBA{34, 34, 51, 255}       // Neutral status pill (#222233)
	c3Hi := color.NRGBA{51, 51, 68, 255}        // Elevated active tab / button pill (#333344)
	c3Good := color.NRGBA{17, 51, 34, 255}      // Emerald live/synced tint (#113322)
	c3Pause := color.NRGBA{34, 34, 68, 255}     // Indigo paused tint (#222244)
	c3Sky := color.NRGBA{17, 34, 51, 255}       // Sky/channel tint (#112233)
	c3Acc := color.NRGBA{34, 51, 17, 255}       // Volt tint (#223311)
	c3Bad := color.NRGBA{51, 17, 17, 255}       // Error data tint (#331111)
	c3VoltRim := color.NRGBA{204, 255, 51, 255} // Volt focus ring (#ccff33)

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
		simFn := spec.sampleSimFn
		if simFn == nil {
			simFn = spec.sampleFn
		}
		img3x := rasterizeSupersampled(spec.w*3, spec.h*3, 4, func(x, y float64) rgbaF {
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

	// 1) Official SlapRF Gauge + RF Wave Brand Mark (52x52, from web/src/core/icons.ts icons.slaprf)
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

	// 4) Start/Finish Checkered Flag Badges (14x11): flag_on, flag_off, flag_foc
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

	// 5) Two-Tone Hotlap Flame Badge (10x12): flame.png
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

	// 6) Anti-aliased Navigation Chevrons (left, right, up, down — 11x11)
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

	// 8) 6-State On/Off Check-In Toggle Switches (36x20, matches web/styles/components.css .switch)
	{
		const w, h = 36, 20
		cDisOnBg := color.NRGBA{82, 98, 34, 255}
		cDisOnThumb := color.NRGBA{20, 23, 16, 255}

		makeSwitch := func(trackFill, rimCol, thumbCol color.NRGBA, hasRim, isOn, outerHalo bool) spriteSpec {
			knobX := 10.0
			if isOn {
				knobX = 26.0
			}
			return renderSupersampled(w, h, 8, func(x, y float64) rgbaF {
				sd := sdRoundRect(x, y, 0.4, 0.4, 35.6, 19.6, 9.6)
				if sd > 0 {
					return rgbaF{}
				}
				var px rgbaF
				if outerHalo {
					// Focused-ON switch: crisp white outer focus ring + dark separation moat + Volt interior
					if sd >= -1.25 {
						px = premul(cText, 1.0)
					} else if sd >= -2.25 {
						px = premul(cInk, 1.0)
					} else {
						px = premul(trackFill, 1.0)
					}
				} else if hasRim && sd >= -1.15 {
					px = premul(rimCol, 1.0)
				} else {
					px = premul(trackFill, 1.0)
				}
				// Smooth circular thumb
				kd := math.Hypot(x-knobX, y-10.0)
				if kd <= 6.5 {
					px = premul(thumbCol, 1.0)
				}
				return px
			})
		}

		mustSave("sw_off.png", makeSwitch(cSurf3, cBordHi, cText2, true, false, false))
		mustSave("sw_on.png", makeSwitch(cVolt, cVolt, cInk, false, true, false))
		mustSave("sw_dis_off.png", makeSwitch(cDisBg, cBorder, cDisText, true, false, false))
		mustSave("sw_dis_on.png", makeSwitch(cDisOnBg, cDisOnBg, cDisOnThumb, false, true, false))
		mustSave("sw_foc_off.png", makeSwitch(cSurf3, cVolt, cText, true, false, false))
		mustSave("sw_foc_on.png", makeSwitch(cVolt, cText, cInk, false, true, true))
	}

	// 9) Zero-Seam 3-Slice Rounded Caps for Dynamic-Width Stadium Pills & Segmented Togglers
	{
		// makeCap renders the left (isRight=false) or right (isRight=true) cap of width capW and height h
		// with corner radius r. Extending the virtual rectangle past the seam edge guarantees exact flat
		// horizontal tangent joining with lcd.drawFilledRectangle in the middle!
		makeCap := func(capW, h int, r float64, fillCol, rimCol color.NRGBA, hasRim, isRight bool) spriteSpec {
			fw := float64(capW)
			fh := float64(h)
			return renderThemed(capW, h, func(x, y float64, sim3x bool) rgbaF {
				fc := fillCol
				rc := rimCol
				if sim3x {
					fc = sim565Color(fillCol)
					rc = sim565Color(rimCol)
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
					return rgbaF{}
				}
				if hasRim && sd >= -1.05 {
					return premul(rc, 1.0)
				}
				return premul(fc, 1.0)
			})
		}

		pillPalettes := map[string]color.NRGBA{
			"neu":   c3Neu,
			"hi":    c3Hi,
			"good":  c3Good,
			"pause": c3Pause,
			"sky":   c3Sky,
			"acc":   c3Acc,
			"bad":   c3Bad,
		}
		for pName, pFill := range pillPalettes {
			// h=22 stadium caps (capW=11, r=10.85)
			mustSave("p22_"+pName+"_l.png", makeCap(11, 22, 10.85, pFill, c3VoltRim, false, false))
			mustSave("p22_"+pName+"_r.png", makeCap(11, 22, 10.85, pFill, c3VoltRim, false, true))
			mustSave("p22f_"+pName+"_l.png", makeCap(11, 22, 10.85, pFill, c3VoltRim, true, false))
			mustSave("p22f_"+pName+"_r.png", makeCap(11, 22, 10.85, pFill, c3VoltRim, true, true))
			// h=24 stadium caps (capW=12, r=11.85)
			mustSave("p24_"+pName+"_l.png", makeCap(12, 24, 11.85, pFill, c3VoltRim, false, false))
			mustSave("p24_"+pName+"_r.png", makeCap(12, 24, 11.85, pFill, pFill, false, true))
			mustSave("p24f_"+pName+"_l.png", makeCap(12, 24, 11.85, pFill, c3VoltRim, true, false))
			mustSave("p24f_"+pName+"_r.png", makeCap(12, 24, 11.85, pFill, c3VoltRim, true, true))
		}

		// Segmented Toggler Recessed Tracks & Active Inner Pillows:
		// Big header segmented tabs: outer h=28 (r=7, capW=7), inner h=22 (r=5.2, capW=6)
		mustSave("seg28_trk_l.png", makeCap(7, 28, 6.85, c3Trk, c3VoltRim, false, false))
		mustSave("seg28_trk_r.png", makeCap(7, 28, 6.85, c3Trk, c3VoltRim, false, true))
		mustSave("seg22_act_l.png", makeCap(6, 22, 5.2, c3Hi, c3VoltRim, false, false))
		mustSave("seg22_act_r.png", makeCap(6, 22, 5.2, c3Hi, c3VoltRim, false, true))
		mustSave("seg22_foc_l.png", makeCap(6, 22, 5.2, c3Hi, c3VoltRim, true, false))
		mustSave("seg22_foc_r.png", makeCap(6, 22, 5.2, c3Hi, c3VoltRim, true, true))
		mustSave("seg22_ifoc_l.png", makeCap(6, 22, 5.2, c3Trk, c3VoltRim, true, false))
		mustSave("seg22_ifoc_r.png", makeCap(6, 22, 5.2, c3Trk, c3VoltRim, true, true))

		// Medium header Role Switcher (DIR | PILOT): outer h=24 (r=6, capW=6), inner h=20 (r=4.8, capW=5)
		mustSave("seg24_trk_l.png", makeCap(6, 24, 5.85, c3Trk, c3VoltRim, false, false))
		mustSave("seg24_trk_r.png", makeCap(6, 24, 5.85, c3Trk, c3VoltRim, false, true))
		mustSave("seg24_trkf_l.png", makeCap(6, 24, 5.85, c3Trk, c3VoltRim, true, false))
		mustSave("seg24_trkf_r.png", makeCap(6, 24, 5.85, c3Trk, c3VoltRim, true, true))
		mustSave("seg20_act_l.png", makeCap(5, 20, 4.8, c3Hi, c3VoltRim, false, false))
		mustSave("seg20_act_r.png", makeCap(5, 20, 4.8, c3Hi, c3VoltRim, false, true))

		// Small inline row segmented togglers (AWY|DQ|DNC, AWY|RDY, OK|DNF|DQ|DNS, Beep Mode):
		// outer h=22 (r=5.6, capW=6), inner h=18 (r=4.4, capW=5)
		mustSave("seg22_trk_l.png", makeCap(6, 22, 5.6, c3Trk, c3VoltRim, false, false))
		mustSave("seg22_trk_r.png", makeCap(6, 22, 5.6, c3Trk, c3VoltRim, false, true))
		mustSave("seg22_trkf_l.png", makeCap(6, 22, 5.6, c3Trk, c3VoltRim, true, false))
		mustSave("seg22_trkf_r.png", makeCap(6, 22, 5.6, c3Trk, c3VoltRim, true, true))
		mustSave("seg18_act_l.png", makeCap(5, 18, 4.4, c3Hi, c3VoltRim, false, false))
		mustSave("seg18_act_r.png", makeCap(5, 18, 4.4, c3Hi, c3VoltRim, false, true))
		mustSave("seg18_good_l.png", makeCap(5, 18, 4.4, c3Good, c3VoltRim, false, false))
		mustSave("seg18_good_r.png", makeCap(5, 18, 4.4, c3Good, c3VoltRim, false, true))
		mustSave("seg18_foc_l.png", makeCap(5, 18, 4.4, c3Hi, c3VoltRim, true, false))
		mustSave("seg18_foc_r.png", makeCap(5, 18, 4.4, c3Hi, c3VoltRim, true, true))
		mustSave("seg18_ifoc_l.png", makeCap(5, 18, 4.4, c3Trk, c3VoltRim, true, false))
		mustSave("seg18_ifoc_r.png", makeCap(5, 18, 4.4, c3Trk, c3VoltRim, true, true))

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
		// Unified vector icon renderer mapped from a 24x24 Lucide coordinate space into sz x sz pixels!
		makeLucideIcon := func(sz int, kind string, col color.NRGBA) spriteSpec {
			sc := float64(sz) / 24.0
			hw := 0.90 // crisp ~1.8px anti-aliased stroke at any icon size
			if sz <= 12 {
				hw = 0.80
			}
			return renderSupersampled(sz, sz, 8, func(px, py float64) rgbaF {
				// Map pixel space back to 24x24 Lucide coordinates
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
					// Crisp Lucide ban / scratch circle-slash icon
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
					// Broken chain link with diagonal slash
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
				// Only save tones that can occur for each icon to keep sprite directory lean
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

	// 11) Pre-Rendered Bold Micro-Label Word Badges + PB Badge
	{
		font := buildBoldMicroFont()

		// Dedicated compact single-blit stadium badges ("PB" 26x16, "ON" 36x18, "OFF" 36x18)
		makeFixedBadge := func(w, h int, word string, fgCol, fillCol color.NRGBA) spriteSpec {
			wb := renderWordBadge(font, word, fgCol)
			fw, fh := float64(w), float64(h)
			rad := fh*0.5 - 0.2
			return renderThemed(w, h, func(x, y float64, sim3x bool) rgbaF {
				fc := fillCol
				if sim3x {
					fc = sim565Color(fillCol)
				}
				sd := sdRoundRect(x, y, 0.2, 0.2, fw-0.2, fh-0.2, rad)
				if sd > 0 {
					return rgbaF{}
				}
				bg := premul(fc, 1.0)
				ox := (fw - float64(wb.w)) * 0.5
				oy := (fh - float64(wb.h)) * 0.5
				if x >= ox && x < ox+float64(wb.w) && y >= oy && y < oy+float64(wb.h) {
					fg := wb.sampleFn(x-ox, y-oy)
					if fg.a > 0 {
						return over(bg, fg)
					}
				}
				return bg
			})
		}
		mustSave("pb_badge.png", makeFixedBadge(26, 16, "PB", cGood, c3Good))
		mustSave("on_badge.png", makeFixedBadge(36, 18, "ON", cGood, c3Good))
		mustSave("off_badge.png", makeFixedBadge(36, 18, "OFF", cMutedHi, c3Neu))

		lblTones := map[string]color.NRGBA{
			"txt":   cText,
			"sub":   cText2,
			"mut":   cMutedHi,
			"acc":   cVolt,
			"good":  cGood,
			"pause": cPause,
			"warn":  cWarn,
			"sky":   cSky,
			"bad":   cBad,
		}

		// Exact (word -> allowed tones) table covering fixed status pills & segmented togglers
		wordMap := map[string][]string{
			// Role switcher & header segmented tabs
			"DIR":       {"txt", "mut", "acc"},
			"PILOT":     {"txt", "mut", "acc"},
			"Gates":     {"txt", "sub", "acc"},
			"Rules":     {"txt", "sub", "acc"},
			"Thresh":    {"txt", "sub", "acc"},
			"Heats":     {"txt", "sub", "acc"},
			"Standings": {"txt", "sub", "acc"},
			"Scanned":   {"txt", "sub", "acc"},
			"Saved":     {"txt", "sub", "acc"},
			"All":       {"txt", "sub", "acc"},
			"In":        {"txt", "sub", "acc"},
			"Free":      {"txt", "sub", "acc"},
			"Out":       {"txt", "sub", "acc"},
			"Active":    {"txt", "sub", "acc"},
			"Seated":    {"mut", "sub", "acc"},
			"+ Seat":    {"txt", "sub", "acc"},
			// Inline row micro-togglers
			"AWY": {"txt", "mut", "acc", "warn"},
			"DQ":  {"txt", "mut", "acc", "bad"},
			"DNC": {"txt", "mut", "acc"},
			"RDY": {"txt", "mut", "acc", "good"},
			"OK":  {"txt", "mut", "acc", "good"},
			"DNF": {"txt", "mut", "acc", "warn", "bad"},
			"DNS": {"txt", "mut", "acc"},
			"OFF": {"txt", "mut", "acc"},
			"ON":  {"txt", "mut", "acc", "good"},
			"ENT": {"txt", "mut", "acc"},
			"PK":  {"txt", "mut", "acc"},
			"EXT": {"txt", "mut", "acc"},
			// Fixed status & action pills across Boot, Wi-Fi, Practice, Race, Profile, Laps
			"LIVE":           {"good", "txt"},
			"PAUSED":         {"pause", "warn", "sub", "txt"},
			"READY":          {"good", "sub", "txt"},
			"ONLINE":         {"good"},
			"OFFLINE":        {"sub", "mut", "warn"},
			"PAIRED":         {"good"},
			"UNPAIRED":       {"sub", "mut"},
			"SYNCED":         {"good"},
			"SYNCING":        {"warn", "sub"},
			"ELRS UID":       {"sub"},
			"ELRS MATCH":     {"good"},
			"SIGN IN":        {"sub", "txt"},
			"DIRECTOR":       {"sub", "txt"},
			"LOCKED":         {"warn", "sub", "acc"},
			"UNLOCK":         {"sub", "txt", "acc"},
			"CONFIRM":        {"sub", "txt"},
			"NOTICE":         {"warn", "sub"},
			"ERROR":          {"bad", "sub"},
			"ACTION":         {"sub"},
			"HTTP 401":       {"sub", "warn"},
			"CLEAR ALL":      {"txt", "sub", "acc"},
			"TOP":            {"txt", "sub", "acc"},
			"CONNECTED":      {"good"},
			"CONNECTING":     {"warn", "sub"},
			"SCANNING":       {"warn", "sub"},
			"RESCAN":         {"txt", "sub", "acc"},
			"ACTIVE":         {"good", "acc", "txt"},
			"SAVED":          {"sky", "good", "sub", "txt"},
			"OPEN":           {"mut", "sub"},
			"HOTSPOT ON":     {"sub", "warn"},
			"SERVER FOUND":   {"good"},
			"LOGIN REQUIRED": {"warn", "sub"},
			"WI-FI NEEDED":   {"warn", "sub"},
			"AUTO QUEUE":     {"sub", "good", "txt"},
			"OPEN QUAL":      {"sub", "txt"},
			"CHECKED IN":     {"good", "acc"},
			"NOT IN":         {"mut", "sub"},
			"SLAPRF LINK":    {"acc"},
			"RACEBAND":       {"txt", "sub", "acc"},
			"FATSHARK":       {"txt", "sub", "acc"},
			"BOSCAM A":       {"txt", "sub", "acc"},
			"BOSCAM B":       {"txt", "sub", "acc"},
			"BOSCAM E":       {"txt", "sub", "acc"},
			"IMD6":           {"txt", "sub", "acc"},
		}

		for word, tones := range wordMap {
			slug := wordSlug(word)
			for _, tn := range tones {
				tCol, ok := lblTones[tn]
				if !ok {
					continue
				}
				mustSave(fmt.Sprintf("lbl_%s_%s.png", tn, slug), renderWordBadge(font, word, tCol))
			}
		}
	}

	fmt.Printf("Generated %d PNG sprites (1x=%d B in %s, 3x=%d B in %s)\n", totalFiles, totalBytes, outDir, hiresBytes, hiresDir)
}
