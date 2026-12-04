// Waveshare ESP32-C5-MINI-KIT unified slim sliding case (-U external OA-FW4810 FPC & PCB antenna)
// Same design language as Pico, XIAO & Zero cases (device-case-design "case contract").
// Rebuild 3MF + previews: cases/build.sh waveshare_esp32_c5_mini_kit
//  - Board cradle: side ledges + snap clips, NO rear backstops (open rear bay fits both the 48 x 10 mm
//    OA-FW4810 FPC sticker on the flat floor AND the 5.75 mm PCB-antenna overhang), plus 3 half-round
//    pegs fused into each side wall that index into the 2.54 mm castellated half-moon notches
//  - Fragile front-corner buttons (RESET & BOOT, 0.50 mm above PCB): rear-hinged levers with D-shaped
//    plunger posts (0.05 mm grazing gap) and RGB / CHG LED windows through the lever arms
//  - Drop-and-slide lid with preloaded over-the-wall rear detent (zero fore/aft play) and centered
//    5-slot Jeep-style vent grille
// XY: Waveshare dimension drawing (21.00 x 28.50 mm) + straight-down -U cutout (~33 px/mm).
// Heights: caliper-measured from the PCB bottom surface on a real board (2026-12).
// Units: mm. Board coords: looking down at component side with USB-C toward you;
// X from the left edge (BAT / RESET / RGB side), Y from the USB-C PCB edge.

/* [Render] */
part = "both";   // ["both","base","lid","assembled","assembled_open"]
variant = "std"; // "std" = unified case for both -U (OA-FW4810 FPC antenna) and PCB-antenna MINI-KIT
                 // "sma" = -U model with U.FL/IPEX -> SMA/RP-SMA bulkhead pigtail via rear hex tunnel

/* [Board] */
pcb_len = 28.5;
pcb_wid = 21.0;
pcb_thick = 1.60;       // measured
pcb_clr = 0.2;
usb_overhang = 1.25;    // Waveshare dimension drawing
usb_shell_w = 8.95;     // Waveshare dimension drawing
usb_shell_h = 3.20;     // measured: 4.80 from PCB bottom - 1.60 PCB (tallest part, sets lid height)
btn_l = [3.40, 1.95];   // RESET (left front corner)
btn_r = [17.60, 1.95];  // BOOT  (right front corner)
btn_cap_h = 0.50;       // measured: 2.10 from PCB bottom - 1.60 PCB (low-profile fragile micro-switches)
btn_gap = 0.55;         // 0.55 mm slide-safe gap so FDM Z-droop never catches fragile button edges when sliding
btn_usb_flat = 1.25;    // D-post flat cut toward USB-C (~1.4 mm clear of USB-C shell)
led_rgb = [4.25, 6.10]; // RGB status LED behind RESET
led_chg = [16.72, 6.00];// CHG LED behind BOOT
led_d = 1.0;
led_d_top = 1.4;
ipex = [16.65, 26.55];  // IPEX-4 (MHF4) socket in rear-right ESP32-C5-MINI-1U shield corner cutout
ipex_h = 2.05;          // measured: 3.65 from PCB bottom - 1.60 PCB
shield = [3.30, 13.61, 14.40, 14.00, 2.40]; // [x, y, w, l, h]; h measured 4.00 from bottom - 1.60
pcb_ant_w = 15.40;      // non-U variant PCB antenna width (centered)
pcb_ant_over = 5.75;    // non-U variant PCB antenna rear overhang (fits inside open rear bay)

/* [Castellated half-moon side pegs (11 pads per side, 2.54 mm pitch starting at y = 1.55 mm)] */
pad_y0 = 1.55;          // (28.50 - 10 * 2.54) / 2
pad_pitch = 2.54;
peg_pads = [2, 5, 8];   // 3 pegs per side wall (pads #3, #6, #9 -> y = 6.63, 14.25, 21.87 mm)
peg_d = 0.80;           // fits smoothly inside ~1.05 mm half-moon cutouts
peg_protrude = 0.50;    // from wall face: 0.20 crosses pcb_clr + 0.30 engages half-moon notch

/* [Included OA-FW4810 FPC sticker antenna] */
ant_l = 48.0;           // measured
ant_w = 10.0;           // measured
ant_bump_h = 1.10;      // measured coax solder bump height

/* [SMA / RP-SMA Bulkhead Tunnel ("sma" variant, caliper-measured)] */
sma_hex_af = 8.18;
sma_hex_depth = 2.50;
sma_web = 1.20;
sma_hole_d = 6.45;

/* [Enclosure] */
is_sma = (variant == "sma" || variant == "SMA");
is_pcb = (variant == "pcb" || variant == "PCB");
wall = 1.6;             // side walls
wall_f = 2.2;           // front wall (receives 1.25 mm USB overhang + lid front overlap)
wall_r = is_sma ? (sma_hex_depth + sma_web) : 1.8; // 3.70 mm reinforced rear bulkhead wall on sma
floor_h = 1.0;
ant_bay_h = is_sma ? 3.95 : (is_pcb ? 0.35 : 2.0); // pcb uses 0.35 mm relief between ledges (ultra-slim 7.75 mm!)
ant_clr = 0.3;
ledge_w = 1.35;         // PCB side support ledge (leaves 18.7 mm flat floor for 10 mm sticker / coax)
lid_over = 1.2;         // lid overhangs inner part of front wall for solid margin ahead of lever slots
comp_h = max(usb_shell_h, shield[4], is_pcb ? 0 : ipex_h, btn_cap_h); // lid underside grazes USB-C shell (zero gap)
lid_h = 1.6;
flex_t = 0.9;
det_h = 0.8;
det_tip = 0.4;
det_pre = 0.2;          // closed: ridge flank overlaps rear wall inner corner (45 deg wedge preload, zero play)
front_gap = 0.1;

/* [Vent grille (Jeep style) aligned directly over the ESP32-C5 metal RF/heat shield] */
vent_n = 5;
vent_w = 1.6;
vent_l = is_pcb ? 7.0 : 7.5;
vent_pitch = 3.0;

/* [Lid slide] */
slide_s = 2.4;
tab_len = 1.8;
tab_offs = is_pcb ? [4.5, 17.5, 30.0] : [5, 20, 35];
gd = 0.7;
gv = 0.3;
tc = 0.18;
gap_clr = 0.25;

$fn = 40;

// ---------- derived ----------
in_w = pcb_wid + 2*pcb_clr;
in_l_pcb = pcb_len + 2*pcb_clr;
cav_l = is_pcb ? (in_l_pcb + pcb_ant_over + 0.45) : max(in_l_pcb + pcb_ant_over + 1.0, ant_l + 2*ant_clr);
out_w = in_w + 2*wall;
out_l = wall_f + cav_l + wall_r;
pcb_x0 = wall + pcb_clr;
pcb_y0 = wall_f + pcb_clr;
pcb_z = floor_h + ant_bay_h;
pcb_top = pcb_z + pcb_thick;
rb = pcb_top + comp_h;
total_h = rb + lid_h;
front_cut = wall_f - lid_over;
lid_y0 = front_cut + front_gap;
sma_cz = 4.85;                  // on sma: outer 8 mm nut corners (r=4.62 -> z=0.23..9.47) clear bed & lid!
echo(str("OUTER (", variant, "): ", out_w, " x ", out_l, " x ", total_h, " mm"));

function bx(p) = pcb_x0 + p[0];
function by(p) = pcb_y0 + p[1];

module rounded_box(w, l, h, r) {
    hull() for (x = [r, w-r], y = [r, l-r]) translate([x, y, 0]) cylinder(r=r, h=h);
}
module extrude_y(y0, y1) { translate([0, y1, 0]) rotate([90, 0, 0]) linear_extrude(y1 - y0) children(); }
module extrude_x(x0, x1) { translate([x0, 0, 0]) rotate([90, 0, 90]) linear_extrude(x1 - x0) children(); }
module both_sides() { children(); translate([out_w, 0, 0]) mirror([1, 0, 0]) children(); }
module slot2d(w, h) { hull() for (s = [-1, 1]) translate([s*(w-h)/2, 0]) circle(d=h); }
module rrect2d(w, h, r) { offset(r=r) square([w-2*r, h-2*r], center=true); }
module hex_flat_top(af) { circle(r = af / sqrt(3), $fn = 6); }

// ---------- BASE ----------
module base() {
    difference() {
        rounded_box(out_w, out_l, total_h, 1.2);
        // cavity above PCB ledges (runs full length: NO rear backstops so PCB antenna clears freely)
        translate([wall, wall_f, pcb_z]) cube([in_w, cav_l, 20]);
        // under-board antenna / coax bay between side ledges, plus full-width open rear bay behind the PCB
        translate([wall+ledge_w, wall_f, floor_h]) cube([in_w-2*ledge_w, cav_l, ant_bay_h+0.01]);
        translate([wall, wall_f+in_l_pcb, floor_h]) cube([in_w, cav_l-in_l_pcb, 20]);
        // lid space
        translate([wall, front_cut, rb]) cube([in_w, out_l, 10]);
        // Per-tab blind rail pockets + drop-in openings: hard-stops rear travel at +slide_s + gap_clr
        // so the lid cannot slide past the lift-out alignment point and knock off board components!
        both_sides() for (o = tab_offs) {
            extrude_y(lid_y0+o-0.15, lid_y0+o+slide_s+tab_len+gap_clr)
                polygon([[wall+0.01, rb], [wall-gd, rb], [wall-gd, rb+gv], [wall+0.01, rb+gv+gd+0.01]]);
            translate([wall-gd-0.01, lid_y0+o+slide_s-gap_clr, rb]) cube([gd+0.02, tab_len+2*gap_clr, 10]);
        }
        // over-the-wall detent ramp on rear wall outer top edge
        extrude_x(wall, out_w-wall)
            polygon([[out_l-det_h, rb+0.01], [out_l+0.1, rb+0.01], [out_l+0.1, rb-det_h-0.1]]);
        // USB-C: through opening + outer counterbore so plug seats fully
        usb_cz = pcb_top + usb_shell_h/2;
        translate([out_w/2, -0.1, usb_cz]) rotate([-90, 0, 0])
            linear_extrude(wall_f+0.2) rrect2d(usb_shell_w+0.9, usb_shell_h+0.9, 0.8);
        translate([out_w/2, -0.1, usb_cz]) rotate([-90, 0, 0]) linear_extrude(0.65) slot2d(12.0, 5.6);
        // Reinforced SMA / RP-SMA bulkhead tunnel ("sma" variant, 100% inside the base below rb!)
        if (is_sma) {
            translate([out_w/2, out_l - sma_web - 0.1, sma_cz]) rotate([-90, 0, 0])
                cylinder(d = sma_hole_d, h = sma_web + 0.3);
            translate([out_w/2, out_l - sma_web, sma_cz]) rotate([90, 0, 0])
                linear_extrude(sma_hex_depth + 0.1) hex_flat_top(sma_hex_af);
            hull() {
                translate([out_w/2, out_l - wall_r + 0.35, sma_cz]) rotate([90, 0, 0])
                    linear_extrude(0.02) hex_flat_top(sma_hex_af);
                translate([out_w/2, out_l - wall_r - 0.05, sma_cz]) rotate([90, 0, 0])
                    linear_extrude(0.02) hex_flat_top(sma_hex_af + 0.70);
            }
        }
    }
    if (is_sma) both_sides()
        extrude_x(wall-0.01, wall+3.0)
            polygon([[out_l-wall_r+0.02, floor_h], [out_l-wall_r-2.5, floor_h],
                     [out_l-wall_r+0.02, rb-1.2]]);
    // 3 half-round vertical pegs per side wall: fused into the wall from ledge to pcb_top (with a
    // gentle top chamfer for easy drop-in), indexing into the castellated half-moon notches.
    both_sides() for (k = peg_pads) {
        py = pcb_y0 + pad_y0 + k*pad_pitch;
        intersection() {
            hull() {
                translate([wall + peg_protrude - peg_d/2, py, pcb_z])
                    cylinder(d=peg_d, h=pcb_thick - 0.25);
                translate([wall, py, pcb_z])
                    cylinder(d=peg_d, h=pcb_thick);
            }
            translate([wall-0.5, py-peg_d, pcb_z]) cube([peg_protrude+1, 2*peg_d, pcb_thick+0.1]);
        }
    }
    // PCB snap clips on side walls (clear of both the 3 half-moon pegs and clamp ribs' 2.4 mm sweep)
    both_sides() for (y = [3.2, 23.0])
        extrude_y(pcb_y0+y, pcb_y0+y+2.8)
            polygon([[wall-0.01, pcb_top+0.05], [wall+0.45, pcb_top+0.05], [wall-0.01, pcb_top+1.0]]);
}

// ---------- LID ----------
// Levers widen slightly inward (lw = 3.9 mm) so both the RESET/BOOT posts AND the offset RGB/CHG
// LED windows behind them stay >=0.8-1.7 mm inside the lever edges.
lever_in_x0 = 1.85;     // lever outer edge from nearest PCB side edge
lw = 3.90; ll = 8.40; ls = 0.6;
function l_x0(is_r) = is_r ? (pcb_x0 + pcb_wid - lever_in_x0 - lw) : (pcb_x0 + lever_in_x0);

module lever_outline(is_r) {
    translate([l_x0(is_r)-ls, by(btn_l)-1.6-ls, 0]) square([lw+2*ls, ll+ls]);
}
module lever_slots(is_r) {
    difference() { lever_outline(is_r); translate([l_x0(is_r), by(btn_l)-1.6, 0]) square([lw, ll+1]); }
}
module led_hole(p) { translate([bx(p), by(p), -0.1]) cylinder(d1=led_d, d2=led_d_top, h=lid_h+0.2); }

module d_plunger(p, usb_dir, z0, h_post) {
    intersection() {
        translate([bx(p), by(p), z0]) cylinder(d1=2.0, d2=3.0, h=h_post);
        if (usb_dir > 0)
            translate([bx(p)-3, by(p)-3, z0-0.1]) cube([3 + btn_usb_flat, 6, h_post+0.2]);
        else
            translate([bx(p)-btn_usb_flat, by(p)-3, z0-0.1]) cube([3 + btn_usb_flat, 6, h_post+0.2]);
    }
}

tongue_w = 12.6;
tongue_l = is_sma ? 16 : (is_pcb ? 12.4 : 14);
tongue_t = 1.0;
lid_det_h = 1.35;               // consistent tall positive-catch wedge across all variants (same as WIFI6-KIT)
det_rear_run = 0.70;            // ~62.6 deg steep locking face
det_front_run = 1.45;
lid_det_pre = 0.25;
lid_tc = 0.12;
rib_pre = 0.18;
det_y = out_l - wall_r + lid_det_pre - det_tip/2 - det_rear_run;
lever_end_y = by(btn_l) - 1.6 + ll;
tongue_y0 = out_l - tongue_l;
shield_cy = by(shield) + shield[3]/2;
vent_cy = min(max(shield_cy, lever_end_y + 1.4 + vent_l/2), tongue_y0 - 1.4 - vent_l/2);

module spring_clamp_rib(y0, y1, z_bot, spring = true) {
    z_apex = z_bot + 0.80;
    x_out = spring ? (wall - rib_pre) : (wall + 0.04);
    hull() {
        extrude_y(y0 + 0.85, y1 - 0.85)
            polygon([[wall+0.30, 0.01], [x_out, z_apex], [pcb_x0+0.15, z_bot],
                     [pcb_x0+1.15, z_bot], [pcb_x0+1.65, 0.01]]);
        extrude_y(y0, y1)
            polygon([[wall+0.30, 0.01], [wall+0.08, z_apex], [pcb_x0+0.20, z_bot],
                     [pcb_x0+1.15, z_bot], [pcb_x0+1.65, 0.01]]);
    }
}

module lid(detent = true, spring = true) {
    boss_bot = pcb_top + btn_cap_h + btn_gap - rb;
    h_post = lid_h - flex_t - boss_bot + 0.01;
    difference() {
        union() {
            translate([wall+0.12, lid_y0, 0]) cube([in_w-0.24, out_l-lid_y0, lid_h]);
            both_sides() for (o = tab_offs)
                extrude_y(lid_y0+o, lid_y0+o+tab_len)
                    polygon([[wall-(gd-lid_tc), 0], [wall+0.5, 0], [wall+0.5, 0.5+gd+gv-lid_tc-0.04], [wall-(gd-lid_tc), gv-0.04]]);
        }
        for (is_r = [false, true]) {
            translate([0, 0, -0.1]) linear_extrude(lid_h+0.2) lever_slots(is_r);
            translate([0, 0, -0.1]) linear_extrude(lid_h-flex_t+0.1) lever_outline(is_r);
        }
        led_hole(led_rgb); led_hole(led_chg);
        // detent tongue
        for (s = [-1, 1])
            translate([out_w/2 + s*(tongue_w/2+0.3) - 0.3, tongue_y0, -0.1]) cube([0.6, tongue_l+0.2, lid_h+0.2]);
        translate([out_w/2-tongue_w/2, tongue_y0, -0.1]) cube([tongue_w, tongue_l+0.2, lid_h-tongue_t+0.1]);
        grip_w = 9.6;
        for (dy = [-1.2, 0, 1.2])
            translate([out_w/2-grip_w/2, det_y+dy-0.35, lid_h-0.3]) cube([grip_w, 0.7, 0.45]);
        // vent grille centered equidistantly between levers and rear push tab
        for (i = [0:vent_n-1])
            translate([out_w/2 + (i-(vent_n-1)/2)*vent_pitch, vent_cy, -0.1])
                linear_extrude(lid_h+0.2) rotate(90) slot2d(vent_l, vent_w);
    }
    d_plunger(btn_l, +1, boss_bot, h_post);
    d_plunger(btn_r, -1, boss_bot, h_post);
    rt = lid_h - tongue_t + 0.01;
    r_scale = 1 + rt / lid_det_h;
    if (detent) extrude_x(out_w/2-tongue_w/2+0.2, out_w/2+tongue_w/2-0.2)
        polygon([[det_y-det_tip/2-det_front_run*r_scale, rt], [det_y+det_tip/2+det_rear_run*r_scale, rt],
                 [det_y+det_tip/2, -lid_det_h], [det_y-det_tip/2, -lid_det_h]]);
    // outward-angled spring ribs over mid-board pads + open rear bay (snug anti-rattle wall fit)
    both_sides() {
        if (is_pcb) {
            spring_clamp_rib(pcb_y0+8.5, pcb_y0+18.5, pcb_top-rb, spring);
            spring_clamp_rib(pcb_y0+26.6, pcb_y0+30.8, (pcb_top+0.90)-rb, spring);
        } else {
            spring_clamp_rib(pcb_y0+10.5, pcb_y0+16.5, pcb_top-rb, spring);
            spring_clamp_rib(pcb_y0+30.0, pcb_y0+35.5, -2.80, spring);
        }
    }
}

// ---------- board & SMA pigtail mockup ----------
function bez3(p0, p1, p2, p3, t) =
    pow(1-t,3)*p0 + 3*pow(1-t,2)*t*p1 + 3*(1-t)*pow(t,2)*p2 + pow(t,3)*p3;
module coax_curve(p0, p1, p2, p3, d=1.13, n=18) {
    for (i = [0:n-1]) hull() {
        translate(bez3(p0, p1, p2, p3, i/n)) sphere(d=d, $fn=16);
        translate(bez3(p0, p1, p2, p3, (i+1)/n)) sphere(d=d, $fn=16);
    }
}
module rod_seg(a, b, d1, d2) {
    v = b - a; L = norm(v);
    translate(a) rotate([0, acos(v[2]/L), atan2(v[1], v[0])]) cylinder(d1=d1, d2=d2, h=L, $fn=20);
}

show_pigtail = (part != "none");
ant_y0 = wall_f + ant_clr;
ant_ym = ant_y0 + ant_l * 0.50; // middle of 48 mm OA-FW4810 FPC sticker antenna

// Straight 10.0 mm stiff heatshrink strain-relief sleeve from base of SMA hex flange
hs_p0 = [out_w/2, out_l - sma_web - 1.80, sma_cz];
hs_p1 = [out_w/2, out_l - sma_web - 6.80, sma_cz - 0.60];
hs_p2 = [out_w/2, out_l - sma_web - 8.40, sma_cz - 0.80];
hs_p3 = [out_w/2, out_l - sma_web - 11.80, sma_cz - 1.20];

module board_pcb() {
    difference() {
        translate([pcb_x0, pcb_y0, pcb_z]) cube([pcb_wid, pcb_len, pcb_thick]);
        for (k = [0:10], sx = [0, pcb_wid])
            translate([pcb_x0+sx, pcb_y0+pad_y0+k*pad_pitch, pcb_z-0.1]) cylinder(d=1.05, h=pcb_thick+0.2);
    }
    if (is_pcb)
        translate([out_w/2-pcb_ant_w/2, pcb_y0+pcb_len-1.0, pcb_top-0.02]) cube([pcb_ant_w, pcb_ant_over+1.0, 0.8]);
}

module board_metal() {
    translate([out_w/2, pcb_y0-usb_overhang, pcb_top+usb_shell_h/2]) rotate([-90, 0, 0])
        linear_extrude(7.35) slot2d(usb_shell_w, usb_shell_h-0.002);
    if (is_pcb) {
        // ESP32-C5-MINI-1 full rectangular shield (PCB-antenna SKU)
        translate([bx(shield), by(shield), pcb_top]) cube([shield[2], shield[3]+0.8, shield[4]]);
    } else {
        // ESP32-C5-MINI-1U shield with stepped-chamfer rear-right corner cutout (matches board photo)
        translate([bx(shield), by(shield), pcb_top]) linear_extrude(shield[4])
            polygon([[0, 0], [shield[2], 0], [shield[2], shield[3]-3.0],
                     [shield[2]-1.6, shield[3]-3.0], [shield[2]-4.4, shield[3]], [0, shield[3]]]);
    }
    for (p = [btn_l, btn_r])
        translate([bx(p)-0.95, by(p)-1.2, pcb_top]) cube([1.9, 2.4, 0.35]);
    // Rounded solder blob at the middle feed point of the FPC sticker antenna ("std" / FPC-ANT variant)
    if (!is_sma && !is_pcb) intersection() {
        hull() {
            translate([out_w/2+0.4, ant_ym-0.9, floor_h+0.21]) scale([1, 1, 0.58]) sphere(d=2.3, $fn=16);
            translate([out_w/2+1.1, ant_ym+0.9, floor_h+0.21]) scale([1, 1, 0.50]) sphere(d=1.7, $fn=16);
        }
        translate([out_w/2-3, ant_ym-3, floor_h+0.21]) cube([6, 6, 2]);
    }
}

module board_led() {
    for (p = [led_rgb, led_chg]) translate([bx(p)-0.5, by(p)-0.5, pcb_top]) cube([1.0, 1.0, 0.5]);
}

module board_brass() {
    if (is_pcb) {
        // Gold meander PCB trace antenna on the overhanging ESP32-C5-MINI-1 strip
        ay = pcb_y0 + pcb_len + 0.7;
        az = pcb_top + 0.79;
        translate([out_w/2-5.8, ay+3.6, az]) cube([11.6, 0.75, 0.06]);
        for (dx = [-5.8, -3.1, -0.4, 2.3, 5.05])
            translate([out_w/2+dx, ay, az]) cube([0.75, 4.35, 0.06]);
        for (dx = [-3.1, 2.3])
            translate([out_w/2+dx, ay, az]) cube([3.45, 0.75, 0.06]);
    } else {
        translate([bx(ipex), by(ipex), pcb_top]) cylinder(d=2.0, h=min(ipex_h, 1.8), $fn=24);
        if (show_pigtail) {
            translate([bx(ipex), by(ipex), pcb_top+1.15]) sphere(d=1.62, $fn=20);
            hull() {
                translate([bx(ipex), by(ipex)+0.2, pcb_top+1.15]) rotate([-90, 0, 0]) cylinder(d=1.55, h=0.1, $fn=20);
                translate([bx(ipex), by(ipex)+1.75, pcb_top+1.15]) rotate([-90, 0, 0]) cylinder(d=1.38, h=0.1, $fn=20);
            }
        }
    }
    if (is_sma && show_pigtail) {
        translate([out_w/2, out_l - sma_web, sma_cz]) rotate([90, 0, 0])
            linear_extrude(1.85) hex_flat_top(7.98);
        difference() {
            translate([out_w/2, out_l - sma_web, sma_cz]) rotate([-90, 0, 0]) cylinder(d=6.15, h=6.0);
            translate([out_w/2, out_l - sma_web + 3.8, sma_cz]) rotate([-90, 0, 0]) cylinder(d=4.3, h=2.5);
        }
        translate([out_w/2, out_l - sma_web + 3.6, sma_cz]) rotate([-90, 0, 0]) cylinder(d=1.0, h=2.1);
        translate([out_w/2, out_l + 0.05, sma_cz]) rotate([-90, 0, 0])
            linear_extrude(1.95) difference() { hex_flat_top(8.0); circle(d=6.15); }
    }
}

module board_heatshrink() {
    for (p = [btn_l, btn_r])
        translate([bx(p), by(p), pcb_top]) cylinder(d=1.1, h=btn_cap_h);
    if (is_sma && show_pigtail) {
        rod_seg(hs_p0, hs_p1, 3.15, 3.15);
        rod_seg(hs_p1, hs_p2, 3.15, 2.25);
        rod_seg(hs_p2, hs_p3, 2.25, 2.20);
    }
}

module board_fpc() {
    if (!is_sma && !is_pcb) translate([out_w/2-ant_w/2, ant_y0, floor_h+0.02]) cube([ant_w, ant_l, 0.2]);
}

module board_coax() {
    y_pr = pcb_y0 + pcb_len;
    xr = bx(ipex);
    yp = by(ipex) + 1.50;
    zp = pcb_top + 1.15;
    if (is_sma) {
        if (show_pigtail) {
            zu = floor_h + 0.95;
            coax_curve(hs_p3, hs_p3 + (hs_p3 - hs_p2) * 1.15,
                       [out_w/2-3.6, y_pr+1.0, zu], [out_w/2-3.6, y_pr-9.0, zu]);
            coax_curve([out_w/2-3.6, y_pr-9.0, zu], [out_w/2-3.6, y_pr-15.0, zu],
                       [xr, y_pr-15.0, zu], [xr, y_pr-0.4, zu]);
            coax_curve([xr, y_pr-0.4, zu], [xr, y_pr+4.8, zu],
                       [xr, y_pr+4.6, zp], [xr, yp, zp]);
        }
    } else if (!is_pcb && show_pigtail) {
        zb = floor_h + 0.68;
        coax_curve([xr, yp, zp], [xr, y_pr+3.8, zp],
                   [out_w/2+2.0, y_pr+3.8, zb], [out_w/2+2.0, y_pr-1.2, zb]);
        coax_curve([out_w/2+2.0, y_pr-1.2, zb], [out_w/2+2.0, y_pr-4.0, zb],
                   [out_w/2+1.1, ant_ym+3.0, zb], [out_w/2+1.1, ant_ym+0.9, floor_h+0.55]);
    }
}

module board() {
    color([0.1, 0.18, 0.15]) board_pcb();
    color([0.14, 0.15, 0.17]) board_fpc();
    color("silver") board_metal();
    color("red") board_led();
    color("gold") board_brass();
    color([0.10, 0.11, 0.14]) board_heatshrink();
    color([0.18, 0.20, 0.24]) board_coax();
}

module lid_print() { translate([out_w, 0, lid_h]) rotate([0, 180, 0]) lid(); }

if (part == "base") base();
else if (part == "lid") lid_print();
else if (part == "both") { base(); translate([out_w+5, 0, 0]) lid_print(); }
else if (part == "board_pcb") board_pcb();
else if (part == "board_fpc") board_fpc();
else if (part == "board_metal") board_metal();
else if (part == "board_brass") board_brass();
else if (part == "board_heatshrink") board_heatshrink();
else if (part == "board_coax") board_coax();
else if (part == "board_led") board_led();
else if (part == "assembled") {
    color([0.3, 0.33, 0.38, 0.6]) base(); board();
    color([0.8, 0.95, 0.3, 0.75]) translate([0, 0, rb]) lid();
}
else if (part == "assembled_open") {
    color([0.3, 0.33, 0.38, 0.6]) base(); board();
    color([0.8, 0.95, 0.3, 0.75]) translate([0, slide_s, rb + 3]) lid();
}
