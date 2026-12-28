//go:build ignore

// Command render_link_director_media generates matched Light and Dark documentation
// visuals for SlapRF Link's Running Events as a Director guide:
//   - docs-site/static/images/slaprf-link-director-role-switch{,-dark}.gif
//     (Animated TX16S 480x272 walkthrough: Race Director menu [DIR | PILOT] ->
//      flip to PILOT view & open My Race -> flip back to DIR view & open Run)
//   - docs-site/static/images/slaprf-link-director-mono-switch{,-dark}.png
//     (Stacked 2x Retina RadioMaster Boxer 128x64 comparison: DIR vs PILOT Carousel view
//      with 1:1 integer-mapped 1-bit FSTN pixels and zero fringing)
//
// Self-contained pure-Go 2x-supersampled Median-Cut animated GIF encoder (no external ffmpeg needed).
//
// Usage (from repository root):
//
//	go run .agents/skills/doc-screenshots/scripts/render_link_director_media.go
package main

import (
	"bytes"
	"encoding/json"
	"flag"
	"fmt"
	"html"
	"image"
	"image/color"
	"image/gif"
	"image/png"
	"io"
	"log"
	"net/http"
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

func apiReq(baseURL, method, path string, payload any, out any) {
	var body io.Reader
	if payload != nil {
		b, err := json.Marshal(payload)
		if err != nil {
			log.Fatalf("marshal %s %s: %v", method, path, err)
		}
		body = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, baseURL+path, body)
	if err != nil {
		log.Fatalf("NewRequest %s %s: %v", method, path, err)
	}
	if payload != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		log.Fatalf("HTTP %s %s: %v", method, path, err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 300 {
		log.Fatalf("HTTP %s %s -> %d: %s", method, path, resp.StatusCode, string(raw))
	}
	if out != nil && len(raw) > 0 {
		if err := json.Unmarshal(raw, out); err != nil {
			log.Fatalf("decode %s %s: %v", method, path, err)
		}
	}
}

func inlineSVG(svgPath, origSizeAttr string) string {
	raw, err := os.ReadFile(svgPath)
	if err != nil {
		log.Fatalf("read %s: %v", svgPath, err)
	}
	s := string(raw)
	s = strings.Replace(s, origSizeAttr, `width="100%" height="100%" preserveAspectRatio="none"`, 1)
	return s
}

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
	counts := make(map[uint32]int, 16384)
	sums := make(map[uint32][3]int64, 16384)
	hits := make(map[uint32]int64, 16384)

	for _, fr := range frames {
		w, h := fr.Bounds().Dx(), fr.Bounds().Dy()
		for y := 0; y < h; y += 2 {
			rowOff := y * fr.Stride
			for x := 0; x < w; x += 2 {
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
				if sat > 40 {
					wgt = 14
				} else if x >= 300 && x <= 820 && y >= 150 && y <= 500 {
					wgt = 3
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

type roleBeat struct {
	banner  string
	lcdURL  string
	delayCs int
}

func buildTx16sStageHTML(beat roleBeat, svgMarkup string, dark bool) string {
	bgColor := "#f1f4f9"
	dotColor := "rgba(100, 116, 139, 0.14)"
	pillBg := "#e3e8f0"
	pillBorder := "#cbd5e1"
	pillText := "#0f172a"
	pillShadow := "0 2px 8px rgba(15, 23, 42, 0.06)"
	rigShadow := "drop-shadow(0 14px 26px rgba(15, 23, 42, 0.16)) drop-shadow(0 4px 10px rgba(15, 23, 42, 0.09))"
	if dark {
		bgColor = "#141921"
		dotColor = "rgba(148, 163, 184, 0.09)"
		pillBg = "#19202b"
		pillBorder = "#2c3647"
		pillText = "#f1f5f9"
		pillShadow = "0 4px 14px rgba(0, 0, 0, 0.42)"
		rigShadow = "drop-shadow(0 18px 36px rgba(0, 0, 0, 0.62)) drop-shadow(0 4px 12px rgba(0, 0, 0, 0.45))"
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
  </div>
</body>
</html>`,
		bgColor, dotColor, pillBg, pillBorder, pillShadow, pillText, rigShadow,
		html.EscapeString(beat.banner), beat.lcdURL, svgMarkup,
	)
}

func buildBoxerRoleStageHTML(topLCD, bottomLCD, boxerSVG string, dark bool) string {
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
      <div class="pill">1. DIRECTOR VIEW (TOP-RIGHT DIR BADGE)</div>
      <div class="boxer-rig">
        <div class="boxer-lcd"><img src="%s" alt="" /></div>
        <div class="boxer-svg">%s</div>
        <div class="boxer-sheen"></div>
      </div>
      <div class="caption">Run heats, manage the flight-line queue, and review crossings. Roll up to the <b>DIR</b> badge in the header to switch views.</div>
    </div>
    <div class="panel">
      <div class="pill">2. PILOT VIEW (TOP-RIGHT PILOT BADGE)</div>
      <div class="boxer-rig">
        <div class="boxer-lcd"><img src="%s" alt="" /></div>
        <div class="boxer-svg">%s</div>
        <div class="boxer-sheen"></div>
      </div>
      <div class="caption">Check your own heat assignment, push your video channel, queue for a pack, and read your laps. Toggle <b>PILOT</b> back to <b>DIR</b> anytime.</div>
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

func pumpAndSettle(page playwright.Page, ev string, advanceMs int) {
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
		log.Fatalf("pumpAndSettle(%s): %v", ev, err)
	}
	time.Sleep(70 * time.Millisecond)
}

func tapHitbox(page playwright.Page, target string) {
	_, err := page.Evaluate(`(target) => {
		const e2e = window.__etxE2E;
		const hbs = e2e.hitboxes("A") || [];
		const h = hbs.find(x => x.target === target || x.label === target) ||
			hbs.find(x => (x.target || "").includes(target) || (x.label || "").includes(target));
		if (!h) throw new Error("missing hitbox " + target + " in " + JSON.stringify(hbs));
		const cx = Math.round(h.x + h.w / 2);
		const cy = Math.round(h.y + h.h / 2);
		e2e.pushEvent("A", "TOUCH_FIRST", { x: cx, y: cy });
		e2e.pushEvent("A", "TOUCH_TAP", { x: cx, y: cy });
		e2e.pushEvent("A", 0, null);
	}`, target)
	if err != nil {
		log.Fatalf("tapHitbox(%s): %v", target, err)
	}
}

func waitHitbox(page playwright.Page, target string, timeout time.Duration) bool {
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		found, _ := page.Evaluate(`(target) => {
			const e2e = window.__etxE2E;
			if (!e2e) return false;
			e2e.advanceClockMs("A", 200);
			e2e.pushEvent("A", 0, null);
			const hbs = e2e.hitboxes("A") || [];
			return hbs.some(h => h.target === target || h.label === target || (h.label || "").includes(target));
		}`, target)
		if b, ok := found.(bool); ok && b {
			return true
		}
		time.Sleep(60 * time.Millisecond)
	}
	return false
}

func captureColorRoleSequence(browser playwright.Browser, simURL string) []roleBeat {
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

	u := fmt.Sprintf("%s/?dual=0&aForm=tx16s_color&aUid=44F381E29B0D&aPhrase=oneeyefpv", simURL)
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
	pumpAndSettle(page, "", 1600)

	if waitHitbox(page, "WIFI_ROW_1", 3*time.Second) {
		tapHitbox(page, "WIFI_ROW_1")
	}
	if !waitHitbox(page, "CONTINUE", 6*time.Second) {
		log.Fatalf("timed out waiting for Discovery CONTINUE")
	}
	tapHitbox(page, "CONTINUE")

	if !waitHitbox(page, "CONTINUE", 6*time.Second) {
		log.Fatalf("timed out waiting for Pilot Profile CONTINUE")
	}
	tapHitbox(page, "CONTINUE")

	// Step 3: Director Select Event -> find Open Qualifier (entering EV_LIST if needed to scroll) -> DET_OPEN
	deadline = time.Now().Add(6 * time.Second)
	pickedEv := false
	enteredEvList := false
	for time.Now().Before(deadline) {
		res, _ := page.Evaluate(`(entered) => {
			const e2e = window.__etxE2E;
			e2e.advanceClockMs("A", 220);
			e2e.pushEvent("A", 0, null);
			const hbs = e2e.hitboxes("A") || [];
			const evs = hbs.filter(x => (x.target || "").startsWith("EV_"));
			const match = evs.find(x => (x.label || "").includes("Open Qualifier"));
			if (match) {
				const cx = Math.round(match.x + match.w / 2);
				const cy = Math.round(match.y + match.h / 2);
				e2e.pushEvent("A", "TOUCH_FIRST", { x: cx, y: cy });
				e2e.pushEvent("A", "TOUCH_TAP", { x: cx, y: cy });
				e2e.pushEvent("A", 0, null);
				return "PICKED";
			}
			if (evs.length > 0) {
				if (!entered && hbs.some(x => x.target === "EV_LIST")) {
					e2e.pushEvent("A", "ENTER", null);
					return "ENTERED";
				}
				e2e.pushEvent("A", "NEXT", null);
			}
			return "";
		}`, enteredEvList)
		s, _ := res.(string)
		if s == "ENTERED" {
			enteredEvList = true
		} else if s == "PICKED" {
			pickedEv = true
			break
		}
		time.Sleep(60 * time.Millisecond)
	}
	if !pickedEv {
		log.Fatalf("timed out selecting Open Qualifier on Step 3")
	}
	if !waitHitbox(page, "DET_OPEN", 4*time.Second) {
		log.Fatalf("timed out waiting for DET_OPEN")
	}
	// Capture the Director Event Confirmation screen? Even better: enter RD main menu with DIR | PILOT!
	tapHitbox(page, "DET_OPEN")
	if !waitHitbox(page, "ROLE_SWITCH", 6*time.Second) {
		log.Fatalf("timed out waiting for RD ROLE_SWITCH")
	}
	pumpAndSettle(page, "", 1600)

	// 1. Race Director Carousel Main Menu: start at firstIdx=3 (Track), roll NEXT x3 to center & focus Run (idx=6)
	for i := 0; i < 3; i++ {
		pumpAndSettle(page, "NEXT", 140)
	}
	pumpAndSettle(page, "", 400)
	lcdDirMenu := grabCanvasURL(page)

	// 2. Roll PREV x4 from Run (idx=6) -> Queue (5) -> Pilots (4) -> Track (3) -> ROLE_SWITCH (idx=2, DIR | PILOT!)
	for i := 0; i < 4; i++ {
		pumpAndSettle(page, "PREV", 140)
	}
	lcdDirRoleFoc := grabCanvasURL(page)

	// 3. Press ENTER on ROLE_SWITCH -> hot-swaps to Race Pilot main menu (firstIdx=3, My Race card focused!)
	pumpAndSettle(page, "ENTER", 900)
	if !waitHitbox(page, "MENU_MY_RACE", 5*time.Second) {
		snap, _ := page.Evaluate(`() => JSON.stringify(window.__etxE2E ? { lines: window.__etxE2E.screenText("A")?.lines, hbs: window.__etxE2E.hitboxes("A") } : {})`)
		log.Fatalf("timed out waiting for RP MENU_MY_RACE after toggle: %v", snap)
	}
	pumpAndSettle(page, "", 800)
	lcdPilotMenu := grabCanvasURL(page)

	// 4. Open My Race in Pilot View so reader sees the director's personal pilot heat & channel view!
	tapHitbox(page, "MENU_MY_RACE")
	pumpAndSettle(page, "", 900)
	lcdPilotMyRace := grabCanvasURL(page)

	// 5. Press RTN back to Pilot menu (saved focus = idx 3, My Race), roll PREV x1 -> ROLE_SWITCH (idx=2)!
	pumpAndSettle(page, "EXIT", 360)
	pumpAndSettle(page, "PREV", 180)
	lcdPilotRoleFoc := grabCanvasURL(page)

	// 6. Press ENTER on ROLE_SWITCH -> flips back to Race Director, roll NEXT x3 to Run, and press ENTER!
	pumpAndSettle(page, "ENTER", 900)
	if !waitHitbox(page, "MENU_TRACK", 5*time.Second) {
		snap, _ := page.Evaluate(`() => JSON.stringify(window.__etxE2E ? { lines: window.__etxE2E.screenText("A")?.lines, hbs: window.__etxE2E.hitboxes("A") } : {})`)
		log.Fatalf("timed out waiting for RD MENU_TRACK on return: %v", snap)
	}
	for i := 0; i < 3; i++ {
		pumpAndSettle(page, "NEXT", 140)
	}
	pumpAndSettle(page, "ENTER", 900)
	lcdDirRun := grabCanvasURL(page)

	return []roleBeat{
		{banner: "1. DIRECTOR VIEW · MANAGE TRACK, QUEUE & HEATS", lcdURL: lcdDirMenu, delayCs: 115},
		{banner: "2. SELECT DIR | PILOT TOGGLE IN HEADER BAR", lcdURL: lcdDirRoleFoc, delayCs: 95},
		{banner: "3. PILOT VIEW · PERSONAL RACE MENU", lcdURL: lcdPilotMenu, delayCs: 105},
		{banner: "4. PILOT VIEW · CHECK YOUR HEAT & SYNC VTX CHANNEL", lcdURL: lcdPilotMyRace, delayCs: 135},
		{banner: "5. FLIP PILOT -> DIR TO RESUME RUNNING THE TRACK", lcdURL: lcdPilotRoleFoc, delayCs: 85},
		{banner: "6. DIRECTOR VIEW · START, MARSHAL & CONFIRM HEATS", lcdURL: lcdDirRun, delayCs: 135},
	}
}

func captureBoxerRolePair(browser playwright.Browser, simURL string) (dirLCD string, pilotLCD string) {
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

	u := fmt.Sprintf("%s/?dual=0&aForm=boxer_mono&aBl=boxer_lcd&aUid=44F381E29B0D&aPhrase=oneeyefpv", simURL)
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

	// Advance past precompile splash -> Discovery CONTINUE -> Pilot Profile CONTINUE -> Select Event (Open Qualifier) -> Open
	stepDeadline := time.Now().Add(14 * time.Second)
	inRD := false
	evEntered := false
	for time.Now().Before(stepDeadline) {
		stateTxt, _ := page.Evaluate(`() => {
			const e2e = window.__etxE2E;
			e2e.advanceClockMs("A", 360);
			e2e.pushEvent("A", 0, null);
			const snap = e2e.screenText("A");
			return {
				all: (snap?.lines || []).join(" | "),
				inv: (snap?.invertedTexts || []).join(" | "),
			};
		}`)
		m, _ := stateTxt.(map[string]any)
		txt, _ := m["all"].(string)
		inv, _ := m["inv"].(string)
		if strings.Contains(txt, "RACE DIRECTOR") {
			inRD = true
			break
		}
		if strings.Contains(txt, "JOIN WI-FI") && strings.Contains(txt, "SlapRF-Field") {
			pumpAndSettle(page, "ENTER", 220)
			pumpAndSettle(page, "ENTER", 450)
		} else if strings.Contains(txt, "WI-FI CONNECTED") || strings.Contains(txt, "SERVER") || strings.Contains(txt, "PILOT PROFILE") {
			pumpAndSettle(page, "ENTER", 450)
		} else if strings.Contains(txt, "SELECT EVENT") {
			if !evEntered {
				evEntered = true
				pumpAndSettle(page, "ENTER", 220)
			} else if strings.Contains(inv, "Open") && strings.Contains(inv, "Qual") {
				pumpAndSettle(page, "ENTER", 450)
			} else {
				pumpAndSettle(page, "NEXT", 220)
			}
		} else if strings.Contains(txt, "OPEN") {
			pumpAndSettle(page, "ENTER", 450)
		}
		time.Sleep(50 * time.Millisecond)
	}
	if !inRD {
		snap, _ := page.Evaluate(`() => JSON.stringify(window.__etxE2E ? window.__etxE2E.screenText("A") : {})`)
		log.Fatalf("timed out reaching Boxer RACE DIRECTOR carousel: %v", snap)
	}

	// Scroll Carousel to RUN card so panel 1 shows RACE DIRECTOR · DIR + RUN card
	for i := 0; i < 6; i++ {
		txt, _ := page.Evaluate(`() => ((window.__etxE2E.screenText("A")?.lines) || []).join(" ")`)
		if s, _ := txt.(string); strings.Contains(s, "RUN") && !strings.Contains(s, "PILOTS") {
			break
		}
		pumpAndSettle(page, "NEXT", 180)
	}
	pumpAndSettle(page, "", 1600)
	dirLCD = grabCleanMonoMatrixURL(page)

	// Roll PREV all the way to fI == 1 (the top-right DIR badge), press ENTER, roll NEXT, press ENTER -> PILOT VIEW!
	for i := 0; i < 8; i++ {
		pumpAndSettle(page, "PREV", 120)
	}
	pumpAndSettle(page, "ENTER", 180)
	pumpAndSettle(page, "NEXT", 180)
	pumpAndSettle(page, "ENTER", 900)
	pumpAndSettle(page, "", 1600)
	pilotLCD = grabCleanMonoMatrixURL(page)
	return dirLCD, pilotLCD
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

	tmpDir, err := os.MkdirTemp("", "slaprf-link-dir-media-*")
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

	// Restore demo dataset, assign OneEye (44F381E29B0D) as Director on Wednesday Open Qualifier,
	// and ensure OneEye is checked in & seated on active heat OQ-2 so Pilot View -> My Race is live!
	apiReq(appSrv.URL, http.MethodPost, "/v1/storage:restoreDemo", nil, nil)
	apiReq(appSrv.URL, http.MethodPut, "/v1/sim/slaprf/hub-usb", map[string]any{"connected": true}, nil)

	var racesResp struct {
		Sessions []struct {
			RaceID string `json:"raceId"`
			ID     string `json:"id"`
			Name   string `json:"name"`
		} `json:"sessions"`
	}
	apiReq(appSrv.URL, http.MethodGet, "/v1/race/sessions", nil, &racesResp)
	raceID := "race-999276-4"
	for _, r := range racesResp.Sessions {
		id := r.RaceID
		if id == "" {
			id = r.ID
		}
		if strings.Contains(r.Name, "Open Qualifier") && id != "" {
			raceID = id
			break
		}
	}
	apiReq(appSrv.URL, http.MethodPatch, "/v1/race/sessions/"+raceID, map[string]any{
		"directorRadioUid": "44F381E29B0D",
	}, nil)
	apiReq(appSrv.URL, http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s:resume", raceID), map[string]any{
		"preemptOngoing": true,
	}, nil)
	// Seat OneEye into OQ-3 seat 1 on R1 so when OneEye flips to Pilot View -> My Race, OneEye has a live heat seat!
	apiReq(appSrv.URL, http.MethodPatch, fmt.Sprintf("/v1/race/sessions/%s/heats/OQ-3/seats/1", raceID), map[string]any{
		"callsign":    "OneEye",
		"channelCode": "R1",
	}, nil)
	apiReq(appSrv.URL, http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/heats/OQ-3:select", raceID), map[string]any{}, nil)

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

	log.Printf("[link-dir] Capturing TX16S Color DIR <-> PILOT sequence...")
	beats := captureColorRoleSequence(browser, simSrv.URL)
	log.Printf("[link-dir] Captured %d TX16S role-switch beats", len(beats))

	log.Printf("[link-dir] Capturing Boxer 128x64 DIR <-> PILOT states...")
	boxerDirLCD, boxerPilotLCD := captureBoxerRolePair(browser, simSrv.URL)

	outDir := filepath.Join("docs-site", "static", "images")

	// 1. Render TX16S Light & Dark GIFs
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
		{tag: "light", filename: "slaprf-link-director-role-switch.gif", svg: tx16sLightSVG, dark: false},
		{tag: "dark", filename: "slaprf-link-director-role-switch-dark.gif", svg: tx16sDarkSVG, dark: true},
	} {
		frames := make([]*image.NRGBA, 0, len(beats))
		delays := make([]int, 0, len(beats))
		for bi, beat := range beats {
			docHTML := buildTx16sStageHTML(beat, theme.svg, theme.dark)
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

			if *previewDir != "" {
				_ = savePNG(filepath.Join(*previewDir, fmt.Sprintf("dir_%s_beat_%02d.png", theme.tag, bi)), dsImg)
			}
		}
		outGIF := filepath.Join(outDir, theme.filename)
		if err := encodeAnimatedGIF(frames, delays, outGIF); err != nil {
			log.Fatalf("encodeAnimatedGIF(%s): %v", outGIF, err)
		}
		fi, _ := os.Stat(outGIF)
		log.Printf("[link-dir] Wrote %s (%d beats, %.1f KB)", outGIF, len(beats), float64(fi.Size())/1024.0)
	}

	// 2. Render Boxer 128x64 Light & Dark 2x Retina Lossless PNGs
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
		{filename: "slaprf-link-director-mono-switch.png", svg: boxerLightSVG, dark: false},
		{filename: "slaprf-link-director-mono-switch-dark.png", svg: boxerDarkSVG, dark: true},
	} {
		docHTML := buildBoxerRoleStageHTML(boxerDirLCD, boxerPilotLCD, theme.svg, theme.dark)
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
		log.Printf("[link-dir] Wrote %s (%.1f KB)", outPath, float64(fi.Size())/1024.0)
	}
}
