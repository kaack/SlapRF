//go:build ignore

// Command render_link_navigation_media generates matched Light and Dark documentation
// visuals for SlapRF Link's Controls & Navigation guide:
//   - docs-site/static/images/slaprf-link-navigation{,-dark}.gif
//     (Animated TX16S 480x272 walkthrough: Roll jog wheel across top-level controls ->
//      Press ENTER to step inside Wi-Fi list & scroll 4 networks -> Press RTN to step out)
//   - docs-site/static/images/slaprf-link-mono-navigation{,-dark}.png
//     (Stacked 2x Retina RadioMaster Boxer 128x64 comparison: List Box Focused vs Inside List,
//      with 1:1 integer-mapped 1-bit FSTN pixels and zero sub-pixel grid or JPEG fringing)
//
// Self-contained pure-Go 2x-supersampled Median-Cut animated GIF encoder (no external ffmpeg needed).
//
// Usage (from repository root):
//
//	go run .agents/skills/doc-screenshots/scripts/render_link_navigation_media.go
package main

import (
	"bytes"
	"flag"
	"fmt"
	"html"
	"image"
	"image/color"
	"image/gif"
	"image/png"
	"log"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/mxschmitt/playwright-go"

	"slaprf/internal/edgetxsim"
	"slaprf/internal/portable"
)

func inlineSVG(svgPath, origSizeAttr string) string {
	raw, err := os.ReadFile(svgPath)
	if err != nil {
		log.Fatalf("read %s: %v", svgPath, err)
	}
	s := string(raw)
	s = strings.Replace(s, origSizeAttr, `width="100%" height="100%" preserveAspectRatio="none"`, 1)
	return s
}

// downsample2x box-filters a 2W x 2H image down to W x H for crisp anti-aliased edges.
func downsample2x(src image.Image) *image.NRGBA {
	b := src.Bounds()
	w := b.Dx() / 2
	h := b.Dy() / 2
	dst := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		sy := b.Min.Y + y*2
		for x := 0; x < w; x++ {
			sx := b.Min.X + x*2
			r0, g0, b0, _ := src.At(sx, sy).RGBA()
			r1, g1, b1, _ := src.At(sx+1, sy).RGBA()
			r2, g2, b2, _ := src.At(sx, sy+1).RGBA()
			r3, g3, b3, _ := src.At(sx+1, sy+1).RGBA()
			off := dst.PixOffset(x, y)
			dst.Pix[off+0] = uint8(((r0 + r1 + r2 + r3) >> 10) & 0xff)
			dst.Pix[off+1] = uint8(((g0 + g1 + g2 + g3) >> 10) & 0xff)
			dst.Pix[off+2] = uint8(((b0 + b1 + b2 + b3) >> 10) & 0xff)
			dst.Pix[off+3] = 0xff
		}
	}
	return dst
}

type rgbSample struct {
	r, g, b uint8
	weight  int
}

type colorBox struct {
	samples                []rgbSample
	rMin, rMax, gMin, gMax uint8
	bMin, bMax             uint8
	totalWeight            int
}

func newColorBox(samples []rgbSample) colorBox {
	cb := colorBox{
		samples: samples,
		rMin:    255, gMin: 255, bMin: 255,
	}
	for _, s := range samples {
		if s.r < cb.rMin {
			cb.rMin = s.r
		}
		if s.r > cb.rMax {
			cb.rMax = s.r
		}
		if s.g < cb.gMin {
			cb.gMin = s.g
		}
		if s.g > cb.gMax {
			cb.gMax = s.g
		}
		if s.b < cb.bMin {
			cb.bMin = s.b
		}
		if s.b > cb.bMax {
			cb.bMax = s.b
		}
		cb.totalWeight += s.weight
	}
	return cb
}

func (cb colorBox) score() int {
	dr := int(cb.rMax - cb.rMin)
	dg := int(cb.gMax - cb.gMin)
	db := int(cb.bMax - cb.bMin)
	span := dr
	if dg > span {
		span = dg
	}
	if db > span {
		span = db
	}
	if len(cb.samples) <= 1 || span == 0 {
		return 0
	}
	return span * (dr + dg + db + 1)
}

func buildMedianCutPalette(frames []*image.NRGBA, maxColors int) color.Palette {
	// Histogram in 6-6-6 RGB space (262,144 buckets), boosting vibrant UI/LCD accents
	// so neon Volt borders, green badges, and crisp LCD text get exact palette slots.
	counts := make(map[uint32]int, 16384)
	sums := make(map[uint32][3]int64, 16384)
	hits := make(map[uint32]int64, 16384)

	for fi, fr := range frames {
		step := 2
		if fi == 0 || fi == 8 || fi == 13 {
			step = 1
		}
		w, h := fr.Bounds().Dx(), fr.Bounds().Dy()
		for y := 0; y < h; y += step {
			rowOff := y * fr.Stride
			for x := 0; x < w; x += step {
				p := rowOff + x*4
				r, g, b := fr.Pix[p], fr.Pix[p+1], fr.Pix[p+2]
				key := (uint32(r>>2) << 12) | (uint32(g>>2) << 6) | uint32(b>>2)
				maxC := r
				if g > maxC {
					maxC = g
				}
				if b > maxC {
					maxC = b
				}
				minC := r
				if g < minC {
					minC = g
				}
				if b < minC {
					minC = b
				}
				sat := int(maxC - minC)
				wgt := 1
				if sat > 45 {
					wgt = 12 // Boost neon Volt / status colors
				} else if x >= 320 && x <= 800 && y >= 150 && y <= 500 {
					wgt = 3 // Boost LCD region
				}
				counts[key] += wgt
				cur := sums[key]
				cur[0] += int64(r)
				cur[1] += int64(g)
				cur[2] += int64(b)
				sums[key] = cur
				hits[key]++
			}
		}
	}

	samples := make([]rgbSample, 0, len(counts))
	for k, wgt := range counts {
		n := hits[k]
		sm := sums[k]
		samples = append(samples, rgbSample{
			r:      uint8(sm[0] / n),
			g:      uint8(sm[1] / n),
			b:      uint8(sm[2] / n),
			weight: wgt,
		})
	}

	boxes := []colorBox{newColorBox(samples)}
	for len(boxes) < maxColors {
		bestIdx := -1
		bestScore := 0
		for i, bx := range boxes {
			sc := bx.score()
			if sc > bestScore {
				bestScore = sc
				bestIdx = i
			}
		}
		if bestIdx < 0 {
			break
		}
		bx := boxes[bestIdx]
		dr := int(bx.rMax - bx.rMin)
		dg := int(bx.gMax - bx.gMin)
		db := int(bx.bMax - bx.bMin)
		if dg >= dr && dg >= db {
			sort.Slice(bx.samples, func(i, j int) bool { return bx.samples[i].g < bx.samples[j].g })
		} else if dr >= dg && dr >= db {
			sort.Slice(bx.samples, func(i, j int) bool { return bx.samples[i].r < bx.samples[j].r })
		} else {
			sort.Slice(bx.samples, func(i, j int) bool { return bx.samples[i].b < bx.samples[j].b })
		}

		half := bx.totalWeight / 2
		acc := 0
		mid := len(bx.samples) / 2
		for i, s := range bx.samples {
			acc += s.weight
			if acc >= half && i > 0 && i < len(bx.samples) {
				mid = i
				break
			}
		}
		left := newColorBox(append([]rgbSample(nil), bx.samples[:mid]...))
		right := newColorBox(append([]rgbSample(nil), bx.samples[mid:]...))
		boxes[bestIdx] = left
		boxes = append(boxes, right)
	}

	pal := make(color.Palette, 0, maxColors+1)
	for _, bx := range boxes {
		var sr, sg, sb, sw int64
		for _, s := range bx.samples {
			w := int64(s.weight)
			sr += int64(s.r) * w
			sg += int64(s.g) * w
			sb += int64(s.b) * w
			sw += w
		}
		if sw == 0 {
			continue
		}
		pal = append(pal, color.RGBA{
			R: uint8(sr / sw),
			G: uint8(sg / sw),
			B: uint8(sb / sw),
			A: 255,
		})
	}
	for len(pal) < maxColors {
		pal = append(pal, color.RGBA{0, 0, 0, 255})
	}
	// Index 255 reserved for transparent unchanged delta pixels
	pal = append(pal, color.RGBA{0, 0, 0, 0})
	return pal
}

func encodeAnimatedGIF(frames []*image.NRGBA, delaysCs []int, outPath string) error {
	pal := buildMedianCutPalette(frames, 255)
	const transIdx = 255

	palRGB := make([][3]int, 255)
	for i := 0; i < 255; i++ {
		c := pal[i].(color.RGBA)
		palRGB[i] = [3]int{int(c.R), int(c.G), int(c.B)}
	}

	cache := make(map[uint32]uint8, 32768)
	nearestIdx := func(r, g, b uint8) uint8 {
		k := (uint32(r) << 16) | (uint32(g) << 8) | uint32(b)
		if idx, ok := cache[k]; ok {
			return idx
		}
		bestI := 0
		bestD := 1 << 30
		ri, gi, bi := int(r), int(g), int(b)
		for i := 0; i < 255; i++ {
			pr := palRGB[i]
			dr := ri - pr[0]
			dg := gi - pr[1]
			db := bi - pr[2]
			// Perceptual RGB weights (2, 4, 3)
			d := 2*dr*dr + 4*dg*dg + 3*db*db
			if d < bestD {
				bestD = d
				bestI = i
				if d == 0 {
					break
				}
			}
		}
		res := uint8(bestI)
		cache[k] = res
		return res
	}

	w, h := frames[0].Bounds().Dx(), frames[0].Bounds().Dy()
	canvasState := make([]uint8, w*h)

	out := &gif.GIF{
		LoopCount: 0,
		Config: image.Config{
			ColorModel: pal,
			Width:      w,
			Height:     h,
		},
	}

	for fi, fr := range frames {
		quant := make([]uint8, w*h)
		for y := 0; y < h; y++ {
			rowOff := y * fr.Stride
			qOff := y * w
			for x := 0; x < w; x++ {
				p := rowOff + x*4
				quant[qOff+x] = nearestIdx(fr.Pix[p], fr.Pix[p+1], fr.Pix[p+2])
			}
		}

		if fi == 0 {
			copy(canvasState, quant)
			pm := image.NewPaletted(image.Rect(0, 0, w, h), pal)
			copy(pm.Pix, quant)
			out.Image = append(out.Image, pm)
			out.Delay = append(out.Delay, delaysCs[fi])
			out.Disposal = append(out.Disposal, gif.DisposalNone)
			continue
		}

		minX, minY := w, h
		maxX, maxY := -1, -1
		for y := 0; y < h; y++ {
			qOff := y * w
			for x := 0; x < w; x++ {
				if quant[qOff+x] != canvasState[qOff+x] {
					if x < minX {
						minX = x
					}
					if x > maxX {
						maxX = x
					}
					if y < minY {
						minY = y
					}
					if y > maxY {
						maxY = y
					}
				}
			}
		}

		if maxX < minX {
			// Identical to previous beat: fold delay into previous frame!
			out.Delay[len(out.Delay)-1] += delaysCs[fi]
			continue
		}

		rect := image.Rect(minX, minY, maxX+1, maxY+1)
		pm := image.NewPaletted(rect, pal)
		for y := minY; y <= maxY; y++ {
			qOff := y * w
			pRow := (y - minY) * pm.Stride
			for x := minX; x <= maxX; x++ {
				ni := quant[qOff+x]
				if ni == canvasState[qOff+x] {
					pm.Pix[pRow+(x-minX)] = transIdx
				} else {
					canvasState[qOff+x] = ni
					pm.Pix[pRow+(x-minX)] = ni
				}
			}
		}
		out.Image = append(out.Image, pm)
		out.Delay = append(out.Delay, delaysCs[fi])
		out.Disposal = append(out.Disposal, gif.DisposalNone)
	}

	if err := os.MkdirAll(filepath.Dir(outPath), 0o755); err != nil {
		return err
	}
	f, err := os.Create(outPath)
	if err != nil {
		return err
	}
	if err := gif.EncodeAll(f, out); err != nil {
		f.Close()
		return err
	}
	return f.Close()
}

type navBeat struct {
	banner      string
	lcdURL      string
	calloutKind string // "", "wheel-roll", "wheel-press", "rtn-press"
	calloutText string
	delayCs     int // 1/100s units
}

// Stage CSS coordinates are scaled cleanly to 1120x644 (exact 0.7x of 1600x920),
// captured at DeviceScaleFactor 2.0 (2240x1288) and 2x2 box-filtered to 1120x644.
func buildTx16sNavStageHTML(beat navBeat, svgMarkup string, dark bool) string {
	bgColor := "#f1f4f9"
	dotColor := "rgba(100, 116, 139, 0.14)"
	pillBg := "#e3e8f0"
	pillBorder := "#cbd5e1"
	pillText := "#0f172a"
	pillShadow := "0 2px 8px rgba(15, 23, 42, 0.06)"
	rigShadow := "drop-shadow(0 14px 26px rgba(15, 23, 42, 0.16)) drop-shadow(0 4px 10px rgba(15, 23, 42, 0.09))"
	badgeBg := "#0f172a"
	badgeText := "#d9f99d"
	badgeBorder := "#84cc16"
	ringBorder := "#65a30d"
	ringFill := "rgba(132, 204, 22, 0.22)"
	if dark {
		bgColor = "#141921"
		dotColor = "rgba(148, 163, 184, 0.09)"
		pillBg = "#19202b"
		pillBorder = "#2c3647"
		pillText = "#f1f5f9"
		pillShadow = "0 4px 14px rgba(0, 0, 0, 0.42)"
		rigShadow = "drop-shadow(0 18px 36px rgba(0, 0, 0, 0.62)) drop-shadow(0 4px 12px rgba(0, 0, 0, 0.45))"
		badgeBg = "#0b0f17"
		badgeText = "#d9ff3f"
		badgeBorder = "#c8f526"
		ringBorder = "#d4ff2a"
		ringFill = "rgba(212, 255, 42, 0.20)"
	}

	calloutHTML := ""
	switch beat.calloutKind {
	case "wheel-roll", "wheel-press":
		isPress := beat.calloutKind == "wheel-press"
		ringStyle := "left: 83.2%; top: 25.4%; width: 10.2%; height: 38.3%; border-radius: 18px;"
		if isPress {
			ringStyle += " transform: scale(0.95);"
		}
		calloutHTML = fmt.Sprintf(`
      <div class="hw-ring" style="%s"></div>
      <div class="hw-badge is-right">%s</div>`,
			ringStyle, html.EscapeString(beat.calloutText))
	case "rtn-press":
		calloutHTML = fmt.Sprintf(`
      <div class="hw-ring" style="left: 5.7%%; top: 20.6%%; width: 11.3%%; height: 11.6%%; border-radius: 13px;"></div>
      <div class="hw-badge is-left">%s</div>`,
			html.EscapeString(beat.calloutText))
	}

	return fmt.Sprintf(`<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 1120px;
    height: 644px;
    overflow: hidden;
    background-color: %s;
    background-image: radial-gradient(%s 1px, transparent 1px);
    background-size: 16px 16px;
    font-family: "Plus Jakarta Sans", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .banner-wrap {
    position: absolute;
    top: 48px;
    left: 0;
    right: 0;
    display: flex;
    justify-content: center;
  }
  .banner-pill {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 38px;
    padding: 0 24px;
    border-radius: 8px;
    background: %s;
    border: 1.25px solid %s;
    box-shadow: %s;
    color: %s;
    font-size: 14.5px;
    font-weight: 800;
    letter-spacing: 0.04em;
    white-space: nowrap;
  }
  .radio-rig {
    position: absolute;
    left: 97px;
    top: 114px;
    width: 926px;
    height: 468px;
    filter: %s;
  }
  .radio-lcd {
    position: absolute;
    left: 22.24%%;
    top: 12.70%%;
    width: 55.72%%;
    height: 61.29%%;
    z-index: 1;
    background: #07090d;
    overflow: hidden;
    border-radius: 2px;
  }
  .radio-lcd img {
    display: block;
    width: 100%%;
    height: 100%%;
    filter: url(#etx-ips-lcd);
  }
  .radio-svg {
    position: absolute;
    inset: 0;
    width: 100%%;
    height: 100%%;
    z-index: 2;
    pointer-events: none;
  }
  .radio-sheen {
    position: absolute;
    left: 22.347%%;
    top: 12.903%%;
    width: 55.510%%;
    height: 60.887%%;
    z-index: 3;
    pointer-events: none;
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.6), inset 0 0 0 1px rgba(255, 255, 255, 0.05);
    background: linear-gradient(165deg, rgba(255, 255, 255, 0.03) 0%%, rgba(255, 255, 255, 0) 38%%);
  }
  .hw-ring {
    position: absolute;
    z-index: 5;
    border: 2.75px solid %s;
    background: %s;
    box-shadow: 0 0 0 4px rgba(132, 204, 22, 0.16), 0 4px 12px rgba(0, 0, 0, 0.35);
    pointer-events: none;
  }
  .hw-badge {
    position: absolute;
    z-index: 6;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 29px;
    padding: 0 13px;
    border-radius: 999px;
    background: %s;
    color: %s;
    border: 1.5px solid %s;
    box-shadow: 0 6px 16px rgba(0, 0, 0, 0.42);
    font-size: 11.5px;
    font-weight: 800;
    letter-spacing: 0.05em;
    white-space: nowrap;
  }
  .hw-badge.is-right {
    left: 88.3%%;
    top: 66.4%%;
    transform: translateX(-50%%);
  }
  .hw-badge.is-left {
    right: 95.2%%;
    top: 26.4%%;
    transform: translateY(-50%%);
  }
</style>
</head>
<body>
  <svg width="0" height="0" style="position:absolute;pointer-events:none" aria-hidden="true">
    <defs>
      <filter id="etx-ips-lcd" color-interpolation-filters="sRGB">
        <feComponentTransfer>
          <feFuncR type="gamma" amplitude="0.96" exponent="0.86" offset="0.018"/>
          <feFuncG type="gamma" amplitude="0.98" exponent="0.86" offset="0.020"/>
          <feFuncB type="gamma" amplitude="1.03" exponent="0.85" offset="0.024"/>
        </feComponentTransfer>
      </filter>
    </defs>
  </svg>
  <div class="banner-wrap">
    <div class="banner-pill">%s</div>
  </div>
  <div class="radio-rig">
    <div class="radio-lcd">
      <img src="%s" alt="" />
    </div>
    <div class="radio-svg">%s</div>
    <div class="radio-sheen"></div>
    %s
  </div>
</body>
</html>`,
		bgColor, dotColor, pillBg, pillBorder, pillShadow, pillText, rigShadow,
		ringBorder, ringFill, badgeBg, badgeText, badgeBorder,
		html.EscapeString(beat.banner), beat.lcdURL, svgMarkup, calloutHTML,
	)
}

func buildBoxerComparisonStageHTML(topLCD, bottomLCD, boxerSVG string, dark bool) string {
	bgColor := "#f1f4f9"
	dotColor := "rgba(100, 116, 139, 0.14)"
	cardBg := "rgba(255, 255, 255, 0.76)"
	cardBorder := "#cbd5e1"
	pillBg := "#e3e8f0"
	pillBorder := "#cbd5e1"
	pillText := "#0f172a"
	subText := "#334155"
	rigShadow := "drop-shadow(0 14px 26px rgba(15, 23, 42, 0.15)) drop-shadow(0 4px 10px rgba(15, 23, 42, 0.08))"
	if dark {
		bgColor = "#141921"
		dotColor = "rgba(148, 163, 184, 0.09)"
		cardBg = "rgba(23, 30, 41, 0.80)"
		cardBorder = "#2c3647"
		pillBg = "#19202b"
		pillBorder = "#2c3647"
		pillText = "#f1f5f9"
		subText = "#cbd5e1"
		rigShadow = "drop-shadow(0 18px 36px rgba(0, 0, 0, 0.58)) drop-shadow(0 4px 12px rgba(0, 0, 0, 0.42))"
	}

	return fmt.Sprintf(`<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 1120px;
    height: 1080px;
    overflow: hidden;
    background-color: %s;
    background-image: radial-gradient(%s 1px, transparent 1px);
    background-size: 16px 16px;
    font-family: "Plus Jakarta Sans", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .stack {
    display: flex;
    flex-direction: column;
    gap: 24px;
    padding: 28px 34px;
    width: 100%%;
    height: 100%%;
  }
  .panel {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    padding: 18px 20px 20px;
    border-radius: 18px;
    background: %s;
    border: 1.5px solid %s;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 36px;
    padding: 0 20px;
    border-radius: 8px;
    background: %s;
    border: 1.25px solid %s;
    color: %s;
    font-size: 14.5px;
    font-weight: 800;
    letter-spacing: 0.04em;
    white-space: nowrap;
  }
  /* 984x371 maps the SVG LCD aperture (328x164 in 976x368) to 330.7x165.3 CSS px,
     framing an exact 320x160 CSS px (640x320 @ 2x DPR = exact 5x5 px per 128x64 dot) matrix */
  .boxer-rig {
    position: relative;
    width: 984px;
    height: 371px;
    filter: %s;
  }
  .boxer-lcd {
    position: absolute;
    left: 326px;
    top: 127px;
    width: 334px;
    height: 168px;
    z-index: 1;
    background: #dce3da;
    overflow: hidden;
  }
  .boxer-lcd img {
    position: absolute;
    left: 7px;
    top: 4px;
    display: block;
    width: 320px;
    height: 160px;
    image-rendering: pixelated;
  }
  .boxer-svg {
    position: absolute;
    inset: 0;
    width: 100%%;
    height: 100%%;
    z-index: 2;
    pointer-events: none;
  }
  .boxer-sheen {
    position: absolute;
    left: 327.66px;
    top: 128.04px;
    width: 330.69px;
    height: 165.34px;
    z-index: 3;
    pointer-events: none;
    box-shadow: inset 0 1.5px 4px rgba(0, 0, 0, 0.38), inset 0 0 0 1px rgba(0, 0, 0, 0.12);
  }
  .caption {
    color: %s;
    font-size: 14.5px;
    font-weight: 600;
    text-align: center;
    line-height: 1.4;
  }
</style>
</head>
<body>
  <div class="stack">
    <div class="panel">
      <div class="pill">1. LIST BOX FOCUSED (SOLID OUTLINE)</div>
      <div class="boxer-rig">
        <div class="boxer-lcd"><img src="%s" alt="" /></div>
        <div class="boxer-svg">%s</div>
        <div class="boxer-sheen"></div>
      </div>
      <div class="caption">Roll wheel to move between the list frame and bottom buttons (<b>SCAN</b> · <b>SAVED</b> · <b>MORE</b>). Press <b>ENTER</b> to step inside.</div>
    </div>
    <div class="panel">
      <div class="pill">2. INSIDE LIST (INVERTED ROW)</div>
      <div class="boxer-rig">
        <div class="boxer-lcd"><img src="%s" alt="" /></div>
        <div class="boxer-svg">%s</div>
        <div class="boxer-sheen"></div>
      </div>
      <div class="caption">Roll wheel to scroll rows inside the list. Press <b>ENTER</b> to pick the highlighted row, or press <b>RTN</b> to step back out.</div>
    </div>
  </div>
</body>
</html>`,
		bgColor, dotColor, cardBg, cardBorder, pillBg, pillBorder, pillText, rigShadow, subText,
		topLCD, boxerSVG, bottomLCD, boxerSVG,
	)
}

func grabCanvasURL(page playwright.Page) string {
	rawURL, err := page.Evaluate(`() => {
		const c = document.querySelector('canvas[data-canvas="A"]');
		if (!c) throw new Error("missing canvas A");
		return c.toDataURL("image/png");
	}`)
	if err != nil {
		log.Fatalf("canvas.toDataURL: %v", err)
	}
	s, _ := rawURL.(string)
	if !strings.HasPrefix(s, "data:image/png;base64,") {
		log.Fatalf("unexpected canvas dataURL prefix")
	}
	return s
}

func sendKeyAndSettle(page playwright.Page, ev string, advanceMs int) string {
	_, err := page.Evaluate(`({ ev, advanceMs }) => {
		const e2e = window.__etxE2E;
		if (ev) {
			e2e.pushEvent("A", ev, null);
		}
		let rem = advanceMs;
		while (rem > 0) {
			const step = Math.min(180, rem);
			e2e.advanceClockMs("A", step);
			e2e.pushEvent("A", 0, null);
			rem -= step;
		}
	}`, map[string]any{"ev": ev, "advanceMs": advanceMs})
	if err != nil {
		log.Fatalf("sendKeyAndSettle(%s): %v", ev, err)
	}
	time.Sleep(80 * time.Millisecond)
	return grabCanvasURL(page)
}

func captureColorNavSequence(browser playwright.Browser, simURL string) []navBeat {
	simCtx, err := browser.NewContext(playwright.BrowserNewContextOptions{
		Viewport:          &playwright.Size{Width: 1280, Height: 840},
		DeviceScaleFactor: playwright.Float(2.0),
	})
	if err != nil {
		log.Fatalf("simCtx: %v", err)
	}
	defer simCtx.Close()
	page, err := simCtx.NewPage()
	if err != nil {
		log.Fatalf("simPage: %v", err)
	}

	u := fmt.Sprintf("%s/?dual=0&aForm=tx16s_color&aOffline=1", simURL)
	if _, err := page.Goto(u); err != nil {
		log.Fatalf("goto %s: %v", u, err)
	}

	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		ready, _ := page.Evaluate(`() => Boolean(window.__etxE2E && window.__etxE2E.isReady("A"))`)
		if b, _ := ready.(bool); b {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}

	deadline = time.Now().Add(8 * time.Second)
	listReady := false
	for time.Now().Before(deadline) {
		ok, _ := page.Evaluate(`() => {
			const e2e = window.__etxE2E;
			e2e.advanceClockMs("A", 260);
			e2e.pushEvent("A", 0, null);
			const hbs = e2e.hitboxes("A") || [];
			const snap = e2e.screenText("A");
			const txt = (snap?.lines || []).join(" ");
			return hbs.some(h => h.target === "WIFI_LIST") && txt.includes("ENTER list to scroll") && !txt.includes("SCANNING");
		}`)
		if b, _ := ok.(bool); b {
			listReady = true
			break
		}
		time.Sleep(60 * time.Millisecond)
	}
	if !listReady {
		snap, _ := page.Evaluate(`() => JSON.stringify(window.__etxE2E ? { lines: window.__etxE2E.screenText("A")?.lines, hbs: window.__etxE2E.hitboxes("A") } : {})`)
		log.Fatalf("timed out waiting for pre-focused WIFI_LIST on TX16S: %v", snap)
	}

	lcdListPre := sendKeyAndSettle(page, "", 1600)
	lcdScan := sendKeyAndSettle(page, "NEXT", 180)
	lcdSaved := sendKeyAndSettle(page, "NEXT", 180)
	lcdMore := sendKeyAndSettle(page, "NEXT", 180)
	_ = sendKeyAndSettle(page, "PREV", 120)
	lcdBackSaved := sendKeyAndSettle(page, "", 60)
	_ = sendKeyAndSettle(page, "PREV", 120)
	lcdBackScan := sendKeyAndSettle(page, "", 60)
	lcdBackList := sendKeyAndSettle(page, "PREV", 180)

	// Step 2: Press ENTER to step inside the Wi-Fi list, then scroll down rows 1 -> 2 -> 3 -> 4
	lcdRow1 := sendKeyAndSettle(page, "ENTER", 220)
	lcdRow2 := sendKeyAndSettle(page, "NEXT", 220)
	lcdRow3 := sendKeyAndSettle(page, "NEXT", 540)
	lcdRow4 := sendKeyAndSettle(page, "NEXT", 540)

	// Step 3: Press RTN to step back out to the WIFI_LIST container border
	lcdExited := sendKeyAndSettle(page, "EXIT", 240)

	const (
		b1 = "1. ROLL JOG WHEEL · MOVE NEON FOCUS ACROSS CONTROLS"
		b2 = "2. PRESS ENTER · STEP INSIDE LIST & SCROLL NETWORKS"
		b3 = "3. PRESS RTN · STEP OUT OF LIST TO PAGE CONTROLS"
	)

	return []navBeat{
		{banner: b1, lcdURL: lcdListPre, calloutKind: "", calloutText: "", delayCs: 95},
		{banner: b1, lcdURL: lcdScan, calloutKind: "wheel-roll", calloutText: "ROLL WHEEL", delayCs: 45},
		{banner: b1, lcdURL: lcdSaved, calloutKind: "wheel-roll", calloutText: "ROLL WHEEL", delayCs: 45},
		{banner: b1, lcdURL: lcdMore, calloutKind: "wheel-roll", calloutText: "ROLL WHEEL", delayCs: 55},
		{banner: b1, lcdURL: lcdBackSaved, calloutKind: "wheel-roll", calloutText: "ROLL WHEEL", delayCs: 28},
		{banner: b1, lcdURL: lcdBackScan, calloutKind: "wheel-roll", calloutText: "ROLL WHEEL", delayCs: 28},
		{banner: b1, lcdURL: lcdBackList, calloutKind: "", calloutText: "", delayCs: 60},

		{banner: b2, lcdURL: lcdBackList, calloutKind: "wheel-press", calloutText: "PRESS ENTER", delayCs: 55},
		{banner: b2, lcdURL: lcdRow1, calloutKind: "wheel-press", calloutText: "INSIDE LIST", delayCs: 75},
		{banner: b2, lcdURL: lcdRow2, calloutKind: "wheel-roll", calloutText: "SCROLL LIST", delayCs: 55},
		{banner: b2, lcdURL: lcdRow3, calloutKind: "wheel-roll", calloutText: "SCROLL LIST", delayCs: 55},
		{banner: b2, lcdURL: lcdRow4, calloutKind: "wheel-roll", calloutText: "SCROLL LIST", delayCs: 75},

		{banner: b3, lcdURL: lcdRow4, calloutKind: "rtn-press", calloutText: "PRESS RTN", delayCs: 55},
		{banner: b3, lcdURL: lcdExited, calloutKind: "rtn-press", calloutText: "EXITED LIST", delayCs: 70},
		{banner: b3, lcdURL: lcdExited, calloutKind: "", calloutText: "", delayCs: 65},
	}
}

// grabCleanMonoMatrixURL samples the exact 128x64 1-bit framebuffer from canvas A
// (bypassing the simulator's sub-pixel FSTN grid lines that cause Moire fringing when
// scaled in docs) and renders an exact 5x integer-scaled 640x320 crisp PNG.
func grabCleanMonoMatrixURL(page playwright.Page) string {
	rawURL, err := page.Evaluate(`() => {
		const src = document.querySelector('canvas[data-canvas="A"]');
		if (!src) throw new Error("missing canvas A");
		const sctx = src.getContext("2d");
		const img = sctx.getImageData(0, 0, src.width, src.height).data;
		const cellX = src.width / 128;
		const cellY = src.height / 64;
		const scale = 5;
		const out = document.createElement("canvas");
		out.width = 128 * scale;
		out.height = 64 * scale;
		const octx = out.getContext("2d");
		octx.fillStyle = "#dce3da";
		octx.fillRect(0, 0, out.width, out.height);
		octx.fillStyle = "#142246";
		for (let py = 0; py < 64; py++) {
			const sy = Math.min(src.height - 1, Math.floor((py + 0.35) * cellY));
			for (let px = 0; px < 128; px++) {
				const sx = Math.min(src.width - 1, Math.floor((px + 0.35) * cellX));
				const off = (sy * src.width + sx) * 4;
				if ((img[off] + img[off + 1] + img[off + 2]) < 380) {
					octx.fillRect(px * scale, py * scale, scale, scale);
				}
			}
		}
		return out.toDataURL("image/png");
	}`)
	if err != nil {
		log.Fatalf("grabCleanMonoMatrixURL: %v", err)
	}
	s, _ := rawURL.(string)
	if !strings.HasPrefix(s, "data:image/png;base64,") {
		log.Fatalf("unexpected clean mono matrix dataURL prefix")
	}
	return s
}

func captureBoxerNavPair(browser playwright.Browser, simURL string) (outsideLCD string, insideLCD string) {
	simCtx, err := browser.NewContext(playwright.BrowserNewContextOptions{
		Viewport:          &playwright.Size{Width: 1280, Height: 840},
		DeviceScaleFactor: playwright.Float(2.0),
	})
	if err != nil {
		log.Fatalf("boxer simCtx: %v", err)
	}
	defer simCtx.Close()
	page, err := simCtx.NewPage()
	if err != nil {
		log.Fatalf("boxer simPage: %v", err)
	}

	u := fmt.Sprintf("%s/?dual=0&aForm=boxer_mono&aBl=boxer_lcd&aOffline=1", simURL)
	if _, err := page.Goto(u); err != nil {
		log.Fatalf("goto %s: %v", u, err)
	}

	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		ready, _ := page.Evaluate(`() => Boolean(window.__etxE2E && window.__etxE2E.isReady("A"))`)
		if b, _ := ready.(bool); b {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}

	deadline = time.Now().Add(12 * time.Second)
	loaded := false
	for time.Now().Before(deadline) {
		ok, _ := page.Evaluate(`() => {
			const e2e = window.__etxE2E;
			e2e.advanceClockMs("A", 380);
			e2e.pushEvent("A", 0, null);
			const snap = e2e.screenText("A");
			const txt = (snap?.lines || []).join(" ");
			return txt.includes("JOIN WI-FI") && txt.includes("WhoopNight") && txt.includes("HomeBench") && !txt.includes("Loading");
		}`)
		if b, _ := ok.(bool); b {
			loaded = true
			break
		}
		time.Sleep(60 * time.Millisecond)
	}
	if !loaded {
		snap, _ := page.Evaluate(`() => JSON.stringify(window.__etxE2E ? window.__etxE2E.screenText("A") : {})`)
		log.Fatalf("timed out waiting for Boxer JOIN WI-FI 4-row scan: %v", snap)
	}

	_ = sendKeyAndSettle(page, "", 1600)
	outsideLCD = grabCleanMonoMatrixURL(page)

	_ = sendKeyAndSettle(page, "ENTER", 220)
	_ = sendKeyAndSettle(page, "NEXT", 220)
	insideLCD = grabCleanMonoMatrixURL(page)
	return outsideLCD, insideLCD
}

func savePNG(path string, img image.Image) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	f, err := os.Create(path)
	if err != nil {
		return err
	}
	if err := png.Encode(f, img); err != nil {
		f.Close()
		return err
	}
	return f.Close()
}

func main() {
	previewDir := flag.String("preview-dir", "", "Optional directory to dump key beat PNG frames for visual inspection")
	flag.Parse()

	log.SetFlags(log.LstdFlags)

	tx16sDarkSVG := inlineSVG(filepath.Join("cmd", "edgetx-sim", "assets", "tx16s-console.svg"), `width="980" height="496"`)
	tx16sLightSVG := inlineSVG(filepath.Join("cmd", "edgetx-sim", "assets", "tx16s-console-light.svg"), `width="980" height="496"`)
	boxerDarkSVG := inlineSVG(filepath.Join("cmd", "edgetx-sim", "assets", "boxer-console.svg"), `width="976" height="368"`)
	boxerLightSVG := inlineSVG(filepath.Join("cmd", "edgetx-sim", "assets", "boxer-console-light.svg"), `width="976" height="368"`)

	tmpDir, err := os.MkdirTemp("", "slaprf-link-nav-media-*")
	if err != nil {
		log.Fatalf("MkdirTemp: %v", err)
	}
	defer os.RemoveAll(tmpDir)

	pSrv := portable.NewServer(portable.Config{
		Version:         "showcase",
		StaticFS:        os.DirFS("./web"),
		DBPath:          filepath.Join(tmpDir, "showcase.db"),
		AllowLANOrigins: true,
	})
	defer pSrv.Close()
	appSrv := httptest.NewServer(pSrv.Handler())
	defer appSrv.Close()

	simHandler, err := edgetxsim.NewHandler(edgetxsim.Config{
		TargetURL:      appSrv.URL,
		ScriptsDir:     filepath.Join("tools", "edgetx"),
		AssetsDir:      filepath.Join("cmd", "edgetx-sim", "assets"),
		WebStylesDir:   filepath.Join("web", "styles"),
		BackpackWebDir: filepath.Join("firmware", "slaprf_radio_link_backpack", "data"),
	})
	if err != nil {
		log.Fatalf("edgetxsim.NewHandler: %v", err)
	}
	simSrv := httptest.NewServer(simHandler)
	defer simSrv.Close()

	pw, err := playwright.Run()
	if err != nil {
		log.Fatalf("playwright.Run: %v", err)
	}
	defer pw.Stop()

	browser, err := pw.Chromium.Launch(playwright.BrowserTypeLaunchOptions{
		Headless: playwright.Bool(true),
	})
	if err != nil {
		log.Fatalf("Chromium.Launch: %v", err)
	}
	defer browser.Close()

	log.Printf("[link-nav] Capturing TX16S Color navigation sequence...")
	beats := captureColorNavSequence(browser, simSrv.URL)
	log.Printf("[link-nav] Captured %d distinct TX16S choreography beats", len(beats))

	log.Printf("[link-nav] Capturing Boxer 128x64 Monochrome outside/inside list states...")
	boxerOutsideLCD, boxerInsideLCD := captureBoxerNavPair(browser, simSrv.URL)

	outDir := filepath.Join("docs-site", "static", "images")

	// 1. Render TX16S Light & Dark GIFs (2x supersampled 2240x1288 -> 1120x644)
	gifStageCtx, err := browser.NewContext(playwright.BrowserNewContextOptions{
		Viewport:          &playwright.Size{Width: 1120, Height: 644},
		DeviceScaleFactor: playwright.Float(2.0),
	})
	if err != nil {
		log.Fatalf("gifStageCtx: %v", err)
	}
	defer gifStageCtx.Close()
	gifStagePage, err := gifStageCtx.NewPage()
	if err != nil {
		log.Fatalf("gifStagePage: %v", err)
	}

	for _, theme := range []struct {
		tag      string
		filename string
		svg      string
		dark     bool
	}{
		{tag: "light", filename: "slaprf-link-navigation.gif", svg: tx16sLightSVG, dark: false},
		{tag: "dark", filename: "slaprf-link-navigation-dark.gif", svg: tx16sDarkSVG, dark: true},
	} {
		frames := make([]*image.NRGBA, 0, len(beats))
		delays := make([]int, 0, len(beats))
		for bi, beat := range beats {
			docHTML := buildTx16sNavStageHTML(beat, theme.svg, theme.dark)
			if err := gifStagePage.SetContent(docHTML, playwright.PageSetContentOptions{
				WaitUntil: playwright.WaitUntilStateLoad,
			}); err != nil {
				log.Fatalf("SetContent(%s beat %d): %v", theme.filename, bi, err)
			}
			if bi == 0 {
				_, _ = gifStagePage.Evaluate(`() => document.fonts ? document.fonts.ready : Promise.resolve()`)
			}
			time.Sleep(40 * time.Millisecond)

			rawPNG, err := gifStagePage.Screenshot(playwright.PageScreenshotOptions{
				Type: playwright.ScreenshotTypePng,
			})
			if err != nil {
				log.Fatalf("Screenshot(%s beat %d): %v", theme.filename, bi, err)
			}
			hiImg, err := png.Decode(bytes.NewReader(rawPNG))
			if err != nil {
				log.Fatalf("png.Decode(%s beat %d): %v", theme.filename, bi, err)
			}
			dsImg := downsample2x(hiImg)
			frames = append(frames, dsImg)
			delays = append(delays, beat.delayCs)

			if *previewDir != "" && (bi == 0 || bi == 2 || bi == 8 || bi == 11 || bi == 13) {
				pPath := filepath.Join(*previewDir, fmt.Sprintf("%s_beat_%02d.png", theme.tag, bi))
				_ = savePNG(pPath, dsImg)
			}
		}
		outGIF := filepath.Join(outDir, theme.filename)
		if err := encodeAnimatedGIF(frames, delays, outGIF); err != nil {
			log.Fatalf("encodeAnimatedGIF(%s): %v", outGIF, err)
		}
		if *previewDir != "" {
			gf, err := os.Open(outGIF)
			if err != nil {
				log.Fatalf("open %s: %v", outGIF, err)
			}
			gAll, err := gif.DecodeAll(gf)
			gf.Close()
			if err != nil {
				log.Fatalf("gif.DecodeAll(%s): %v", outGIF, err)
			}
			comp := image.NewNRGBA(image.Rect(0, 0, gAll.Config.Width, gAll.Config.Height))
			for gi, pm := range gAll.Image {
				r := pm.Bounds()
				for y := r.Min.Y; y < r.Max.Y; y++ {
					for x := r.Min.X; x < r.Max.X; x++ {
						c := pm.At(x, y)
						_, _, _, a := c.RGBA()
						if a > 0 {
							comp.Set(x, y, c)
						}
					}
				}
				if gi == 12 || gi == 13 {
					_ = savePNG(filepath.Join(*previewDir, fmt.Sprintf("%s_gif_composited_%02d.png", theme.tag, gi)), comp)
				}
			}
		}
		fi, _ := os.Stat(outGIF)
		log.Printf("[link-nav] Wrote %s (%d beats, %.1f KB)", outGIF, len(beats), float64(fi.Size())/1024.0)
	}

	// 2. Render Boxer 128x64 Light & Dark 2x Retina Lossless PNGs (2240x2160, exact 5x5 integer LCD pixels)
	boxerStageCtx, err := browser.NewContext(playwright.BrowserNewContextOptions{
		Viewport:          &playwright.Size{Width: 1120, Height: 1080},
		DeviceScaleFactor: playwright.Float(2.0),
	})
	if err != nil {
		log.Fatalf("boxerStageCtx: %v", err)
	}
	defer boxerStageCtx.Close()
	boxerStagePage, err := boxerStageCtx.NewPage()
	if err != nil {
		log.Fatalf("boxerStagePage: %v", err)
	}

	for _, theme := range []struct {
		filename string
		svg      string
		dark     bool
	}{
		{filename: "slaprf-link-mono-navigation.png", svg: boxerLightSVG, dark: false},
		{filename: "slaprf-link-mono-navigation-dark.png", svg: boxerDarkSVG, dark: true},
	} {
		docHTML := buildBoxerComparisonStageHTML(boxerOutsideLCD, boxerInsideLCD, theme.svg, theme.dark)
		if err := boxerStagePage.SetContent(docHTML, playwright.PageSetContentOptions{
			WaitUntil: playwright.WaitUntilStateLoad,
		}); err != nil {
			log.Fatalf("SetContent(%s): %v", theme.filename, err)
		}
		_, _ = boxerStagePage.Evaluate(`() => document.fonts ? document.fonts.ready : Promise.resolve()`)
		time.Sleep(100 * time.Millisecond)

		outPath := filepath.Join(outDir, theme.filename)
		if _, err := boxerStagePage.Screenshot(playwright.PageScreenshotOptions{
			Path: playwright.String(outPath),
			Type: playwright.ScreenshotTypePng,
		}); err != nil {
			log.Fatalf("Screenshot(%s): %v", outPath, err)
		}
		fi, _ := os.Stat(outPath)
		log.Printf("[link-nav] Wrote %s (%.1f KB)", outPath, float64(fi.Size())/1024.0)
	}
}
