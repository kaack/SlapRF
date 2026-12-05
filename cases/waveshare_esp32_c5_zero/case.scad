// Waveshare ESP32-C5-Zero slim sliding case (supports both onboard ceramic + external IPEX-1 FPC antenna)
// Same design language as Pico & XIAO cases (device-case-design "case contract").
// Rebuild 3MF + previews: cases/build.sh waveshare_esp32_c5_zero
//  - Board cradle: 45 deg cantilever ledges from the side walls (40 x 20 mm FPC antenna slides under them),
//    pocket walls with snap nubs, USB-C front bezel, rear corner stops, tapered lid clamp ribs
//  - Fragile front-corner buttons (R & B): soft rear-hinged levers (0.05 mm grazing gap) with D-shaped
//    plunger posts (flat on the inner side facing the USB-C shell so they never touch or scrape it)
//  - RGB LED window cut cleanly through the RESET lever arm behind its plunger post
//  - Drop-and-slide lid with preloaded over-the-wall rear detent (zero fore/aft play) and centered
//    5-slot Jeep-style vent grille
// XY: Waveshare orthographic size drawing (docs.waveshare.com/ESP32-C5-Zero) calibrated on 18.00 x 28.00 mm.
// Heights: caliper-measured from the PCB bottom surface on a real board (2026-12).
// Units: mm. Board coords: looking down at component side with USB-C toward you;
// X from the left edge (TX/RX/RESET/RGB side), Y from the USB-C PCB edge.

/* [Render] */
part = "both";   // ["both","base","lid","assembled","assembled_open"]
variant = "std"; // "ceramic" = ultra-slim case for onboard ceramic antenna (PCB rests directly on floor, zero under-board gap)
                 // "std" = external IPEX-1 (U.FL) 40 x 20 mm FPC sticker antenna in under-board bay
                 // "sma" = IPEX-1 (U.FL) -> SMA/RP-SMA bulkhead pigtail via rear 8.18 mm hex tunnel

/* [Board] */
pcb_len = 28.0;
pcb_wid = 18.0;
pcb_thick = 1.65;       // measured
pcb_clr = 0.2;
usb_overhang = 1.95;    // Waveshare size drawing (shell protrudes past front PCB edge)
usb_shell_w = 8.95;     // Waveshare size drawing: 18.00 - 2 * 4.52 = 8.96
usb_shell_h = 3.25;     // measured: 4.9 from PCB bottom - 1.65 PCB (tallest part, sets lid height)
btn_l = [2.80, 1.75];   // RESET (R, left front corner next to USB-C)
btn_r = [15.20, 1.75];  // BOOT  (B, right front corner next to USB-C)
btn_cap_h = 0.80;       // measured: 2.45 from PCB bottom - 1.65 PCB (tiny, fragile switches)
btn_gap = 0.55;         // 0.55 mm slide-safe gap so FDM Z-droop never catches fragile button edges when sliding
btn_usb_flat = 0.75;    // D-post flat cut distance from button center toward USB-C (~1.0 mm clear of shell)
led_rgb = [2.70, 5.28]; // WS2812 RGB LED just behind RESET (window passes through RESET lever arm)
led_d = 1.0;
led_d_top = 1.4;
ipex = [13.60, 25.93];  // IPEX-1 (U.FL) external antenna jack (rear right)
ipex_h = 1.85;          // measured: 3.5 from PCB bottom - 1.65 PCB
ceramic = [3.73, 26.19, 4.0, 1.5, 1.1]; // onboard red ceramic antenna [x, y, w, l, h] (rear left)
shield = [2.80, 7.71, 12.40, 12.84, 1.50]; // [x, y, w, l, h]; h measured 3.15 from bottom - 1.65

/* [Antenna bay (fits standard 40 x 20 mm U.FL/IPEX-1 FPC sticker antenna, or leave empty for ceramic)] */
ant_l = 40.0;
ant_w = 20.0;
ant_feed_h = 1.35;
coax_d = 1.1;

/* [SMA / RP-SMA Bulkhead Tunnel ("sma" variant, caliper-measured)] */
sma_hex_af = 8.18;
sma_hex_depth = 2.50;
sma_web = 1.20;
sma_hole_d = 6.45;
sma_rear_gap = 16.5;    // enlarged rear bay on sma so unbent 10 mm heatshrink sleeve clears PCB + stops

/* [Enclosure] */
is_sma = (variant == "sma" || variant == "SMA");
is_ceramic = (variant == "ceramic" || variant == "CERAMIC");
wall = 1.6;             // side walls
wall_f = 2.4;           // front wall (receives 1.95 mm USB overhang + supports lid front overlap)
wall_r = is_sma ? (sma_hex_depth + sma_web) : 1.8; // 3.70 mm reinforced rear bulkhead wall on sma
floor_h = 1.0;
ant_bay_h = is_sma ? 3.85 : (is_ceramic ? 0.0 : 2.4); // ceramic rests flat castellated PCB directly on floor_h!
ceramic_rear_gap = 2.4; // compact rear stop + breathing gap behind onboard ceramic antenna
min_rear_gap = 3.5;
ant_clr = 0.3;
ledge_sup = 0.9;        // ledge width under each PCB edge
lid_over = 1.4;         // lid overhangs inner part of front wall so front lever slots have solid margin
comp_h = max(usb_shell_h, is_ceramic ? 1.25 : ipex_h, shield[4], btn_cap_h); // lid underside grazes USB-C shell (zero gap)
lid_h = 1.6;
flex_t = 0.9;
det_h = 0.8;
det_tip = 0.4;
det_pre = 0.2;          // closed: ridge flank overlaps rear wall inner corner (45 deg wedge preload, zero play)
front_gap = 0.1;        // lid front edge to front-wall stop

/* [Vent grille (Jeep style) aligned directly over the ESP32-C5 metal RF/heat shield] */
vent_n = 5;
vent_w = 1.6;
vent_l = 7.5;
vent_pitch = 2.7;

/* [Lid slide] */
slide_s = 2.4;
tab_len = 1.8;
tab_offs = is_sma ? [5, 20, 35] : (is_ceramic ? [4.5, 15.0, 25.5] : [5, 18, 31]);
gd = 0.7;
gv = 0.3;
tc = 0.18;
gap_clr = 0.25;

$fn = 40;

// ---------- derived ----------
in_w = is_ceramic ? (pcb_wid + 2*pcb_clr) : max(pcb_wid + 2*pcb_clr, ant_w + 2*ant_clr);
in_l_pcb = pcb_len + 2*pcb_clr;
cav_l = is_sma
    ? (in_l_pcb + sma_rear_gap)
    : (is_ceramic ? (in_l_pcb + ceramic_rear_gap) : max(in_l_pcb + min_rear_gap, ant_l + 2*ant_clr));
out_w = in_w + 2*wall;
out_l = wall_f + cav_l + wall_r;
pocket = (in_w - pcb_wid)/2 - pcb_clr;
pcb_x0 = wall + (in_w - pcb_wid)/2;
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
        // full-width cavity down to flat floor
        translate([wall, wall_f, floor_h]) cube([in_w, cav_l, 20]);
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
        // USB-C: through opening + shallow outer counterbore so plug seats fully
        usb_cz = pcb_top + usb_shell_h/2;
        translate([out_w/2, -0.1, usb_cz]) rotate([-90, 0, 0])
            linear_extrude(wall_f+0.2) rrect2d(usb_shell_w+0.9, usb_shell_h+0.9, 0.8);
        translate([out_w/2, -0.1, usb_cz]) rotate([-90, 0, 0]) linear_extrude(0.45) slot2d(11.4, 5.2);
        // Accessory mount side-wall V-grooves ("ceramic" variant: 0.50 mm deep at z = 1.85 mm, 44 deg supportless)
        if (is_ceramic) both_sides() hull() {
            extrude_y(2.50, out_l - 2.50)
                polygon([[-0.05, 1.85 - 0.57], [0.50, 1.85], [-0.05, 1.85 + 0.57]]);
            extrude_y(2.00, out_l - 2.00)
                polygon([[-0.05, 1.85 - 0.08], [0.02, 1.85], [-0.05, 1.85 + 0.08]]);
        }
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
        extrude_x(wall-0.01, wall+2.6)
            polygon([[out_l-wall_r+0.02, floor_h], [out_l-wall_r-2.5, floor_h],
                     [out_l-wall_r+0.02, rb-1.2]]);
    // board cradle: 45 deg cantilever ledges + pocket walls along PCB length (omitted on ceramic, where
    // the flat single-sided PCB rests directly on floor_h and main walls sit at pcb_clr = 0.2 mm)
    if (!is_ceramic) {
        lp = pocket + pcb_clr + ledge_sup;
        both_sides() extrude_y(wall_f-0.01, pcb_y0+pcb_len+pcb_clr)
            polygon([[wall-0.01, pcb_z-lp], [wall+lp, pcb_z], [wall+pocket, pcb_z],
                     [wall+pocket, pcb_top+1.0], [wall-0.01, pcb_top+1.0]]);
    }
    // rear corner stops (overlap PCB corners by 1.0 mm, well clear of ceramic antenna & IPEX)
    sp = pocket + pcb_clr + 1.0;
    if (is_ceramic) {
        both_sides() extrude_y(pcb_y0+pcb_len+pcb_clr-0.01, out_l-wall_r+0.02)
            polygon([[wall-0.01, floor_h-0.01], [wall+sp, floor_h-0.01],
                     [wall+sp, pcb_top+0.8], [wall-0.01, pcb_top+0.8]]);
    } else {
        both_sides() extrude_y(pcb_y0+pcb_len+pcb_clr-0.01, pcb_y0+pcb_len+pcb_clr+1.2)
            polygon([[wall-0.01, pcb_z-sp], [wall+sp, pcb_z], [wall+sp, pcb_top+0.8], [wall-0.01, pcb_top+0.8]]);
    }
    // PCB snap nubs on pocket/side walls (placed clear of lid clamp ribs' 2.4 mm slide sweep)
    both_sides() for (y = [5.0, 19.5])
        extrude_y(pcb_y0+y, pcb_y0+y+3.0)
            polygon([[wall+pocket-0.01, pcb_top+0.05], [wall+pocket+0.45, pcb_top+0.05], [wall+pocket-0.01, pcb_top+1.0]]);
}

// ---------- LID ----------
lw = 3.2; ll = 8.4; ls = 0.6;
// levers hinge toward the REAR (buttons sit at front corners beside USB-C)
module lever_outline(p) { translate([bx(p)-lw/2-ls, by(p)-1.6-ls, 0]) square([lw+2*ls, ll+ls]); }
module lever_slots(p) {
    difference() { lever_outline(p); translate([bx(p)-lw/2, by(p)-1.6, 0]) square([lw, ll+1]); }
}
module led_hole(p) { translate([bx(p), by(p), -0.1]) cylinder(d1=led_d, d2=led_d_top, h=lid_h+0.2); }

// D-shaped plunger post: tapered cone on outer/front/rear sides for strength, clipped flat from root
// to tip on the side facing USB-C (+X for left button, -X for right button) so it stays ~1.0 mm clear
// of the USB-C metal shell.
module d_plunger(p, usb_dir, z0, h_post) {
    intersection() {
        translate([bx(p), by(p), z0]) cylinder(d1=2.1, d2=3.1, h=h_post);
        if (usb_dir > 0)
            translate([bx(p)-3, by(p)-3, z0-0.1]) cube([3 + btn_usb_flat, 6, h_post+0.2]);
        else
            translate([bx(p)-btn_usb_flat, by(p)-3, z0-0.1]) cube([3 + btn_usb_flat, 6, h_post+0.2]);
    }
}

tongue_w = is_ceramic ? 11.4 : 12.6;
tongue_l = is_sma ? 16 : (is_ceramic ? 12.6 : 14);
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

module wall_spring_rib(y0, y1, z_bot, spring = true) {
    z_apex = z_bot + 0.70;
    x_out = spring ? (wall - rib_pre) : (wall + 0.04);
    hull() {
        extrude_y(y0 + 0.8, y1 - 0.8)
            polygon([[wall+0.30, 0.01], [x_out, z_apex], [wall+0.28, z_bot],
                     [wall+1.05, z_bot], [wall+1.45, 0.01]]);
        extrude_y(y0, y1)
            polygon([[wall+0.30, 0.01], [wall+0.08, z_apex], [wall+0.28, z_bot],
                     [wall+1.05, z_bot], [wall+1.45, 0.01]]);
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
        for (p = [btn_l, btn_r]) {
            translate([0, 0, -0.1]) linear_extrude(lid_h+0.2) lever_slots(p);
            translate([0, 0, -0.1]) linear_extrude(lid_h-flex_t+0.1) lever_outline(p);
        }
        // RGB LED window (passes cleanly through the RESET lever arm behind its D-plunger)
        led_hole(led_rgb);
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
    // D-shaped plungers: flat side toward USB-C (+1 on left RESET, -1 on right BOOT)
    d_plunger(btn_l, +1, boss_bot, h_post);
    d_plunger(btn_r, -1, boss_bot, h_post);
    rt = lid_h - tongue_t + 0.01;
    r_scale = 1 + rt / lid_det_h;
    if (detent) extrude_x(out_w/2-tongue_w/2+0.2, out_w/2+tongue_w/2-0.2)
        polygon([[det_y-det_tip/2-det_front_run*r_scale, rt], [det_y+det_tip/2+det_rear_run*r_scale, rt],
                 [det_y+det_tip/2, -lid_det_h], [det_y-det_tip/2, -lid_det_h]]);
    // outward-angled wall-spring ribs (mid & rear bay; pocket-wall clips hold PCB vertically)
    both_sides() {
        if (is_ceramic) {
            wall_spring_rib(pcb_y0+9.0, pcb_y0+15.8, (pcb_top+0.45)-rb, spring);
            wall_spring_rib(pcb_y0+23.2, pcb_y0+26.8, (pcb_top+1.15)-rb, spring);
        } else {
            wall_spring_rib(pcb_y0+9.0, pcb_y0+13.8, (pcb_top+1.15)-rb, spring);
            wall_spring_rib(pcb_y0+30.0, pcb_y0+35.5, -2.80, spring);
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
ant_ym = ant_y0 + ant_l * 0.50; // middle of 40 mm FPC sticker antenna

// Straight 10.0 mm stiff heatshrink strain-relief sleeve from base of SMA hex flange
hs_p0 = [out_w/2, out_l - sma_web - 1.80, sma_cz];
hs_p1 = [out_w/2, out_l - sma_web - 6.80, sma_cz - 0.65];
hs_p2 = [out_w/2, out_l - sma_web - 8.40, sma_cz - 0.85];
hs_p3 = [out_w/2, out_l - sma_web - 11.80, sma_cz - 1.30];

module board_pcb() {
    translate([pcb_x0, pcb_y0, pcb_z]) cube([pcb_wid, pcb_len, pcb_thick]);
}

module board_metal() {
    translate([out_w/2, pcb_y0-usb_overhang, pcb_top+usb_shell_h/2]) rotate([-90, 0, 0])
        linear_extrude(7.4) slot2d(usb_shell_w, usb_shell_h-0.002);
    translate([bx(shield), by(shield), pcb_top]) cube([shield[2], shield[3], shield[4]]);
    for (p = [btn_l, btn_r])
        translate([bx(p)-0.95, by(p)-1.2, pcb_top]) cube([1.9, 2.4, 0.55]);
    // Rounded solder blob at the middle feed point of the FPC sticker antenna ("std" variant)
    if (!is_sma && !is_ceramic) intersection() {
        hull() {
            translate([out_w/2+0.4, ant_ym-0.9, floor_h+0.21]) scale([1, 1, 0.58]) sphere(d=2.3, $fn=16);
            translate([out_w/2+1.1, ant_ym+0.9, floor_h+0.21]) scale([1, 1, 0.50]) sphere(d=1.7, $fn=16);
        }
        translate([out_w/2-3, ant_ym-3, floor_h+0.21]) cube([6, 6, 2]);
    }
}

module board_led() {
    translate([bx(led_rgb)-0.6, by(led_rgb)-0.6, pcb_top]) cube([1.2, 1.2, 0.5]);
    translate([bx(ceramic), by(ceramic), pcb_top]) cube([ceramic[2], ceramic[3], ceramic[4]]);
}

module board_brass() {
    translate([bx(ipex), by(ipex), pcb_top]) cylinder(d=2.0, h = is_ceramic ? 1.20 : min(ipex_h, 1.8), $fn=24);
    if (!is_ceramic && show_pigtail) {
        translate([bx(ipex), by(ipex), pcb_top+1.15]) sphere(d=1.62, $fn=20);
        hull() {
            translate([bx(ipex), by(ipex)+0.2, pcb_top+1.15]) rotate([-90, 0, 0]) cylinder(d=1.55, h=0.1, $fn=20);
            translate([bx(ipex), by(ipex)+1.75, pcb_top+1.15]) rotate([-90, 0, 0]) cylinder(d=1.38, h=0.1, $fn=20);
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
    if (!is_sma && !is_ceramic) translate([out_w/2-ant_w/2, ant_y0, floor_h+0.02]) cube([ant_w, ant_l, 0.2]);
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
                       [out_w/2-3.6, y_pr+0.8, zu], [out_w/2-3.6, y_pr-8.5, zu]);
            coax_curve([out_w/2-3.6, y_pr-8.5, zu], [out_w/2-3.6, y_pr-14.2, zu],
                       [xr, y_pr-14.2, zu], [xr, y_pr-0.4, zu]);
            coax_curve([xr, y_pr-0.4, zu], [xr, y_pr+4.6, zu],
                       [xr, y_pr+4.5, zp], [xr, yp, zp]);
        }
    } else if (!is_ceramic && show_pigtail) {
        zb = floor_h + 0.72;
        coax_curve([xr, yp, zp], [xr, y_pr+3.6, zp],
                   [out_w/2+2.0, y_pr+3.6, zb], [out_w/2+2.0, y_pr-1.2, zb]);
        coax_curve([out_w/2+2.0, y_pr-1.2, zb], [out_w/2+2.0, y_pr-4.0, zb],
                   [out_w/2+1.1, ant_ym+3.0, zb], [out_w/2+1.1, ant_ym+0.9, floor_h+0.55]);
    }
}

module board() {
    color([0.08, 0.22, 0.38]) board_pcb();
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
