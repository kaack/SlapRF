// Waveshare ESP32-C5-WIFI6-KIT slim sliding case (two variants: "slim" and "sma")
// Same design language as Pico, XIAO, Zero & MINI-KIT cases (device-case-design "case contract").
// Rebuild 3MF + previews: cases/build.sh waveshare_esp32_c5_wifi6_kit
//
//  variant = "slim": compact enclosure for either the PCB-antenna version (WROOM-1) OR the -U version
//                    with an under-board U.FL FPC sticker antenna on the flat floor.
//  variant = "sma":  rear bay with a reinforced internal 8 mm hex bulkhead tunnel (100% inside the
//                    base below the sliding lid!) for the -U model's U.FL -> RP-SMA/SMA pigtail + whip
//                    antenna. Install the pigtail + outer nut with the lid completely open, then slide
//                    the lid closed/open anytime without touching the SMA nut or antenna.
//
// XY: Waveshare dimension drawing (docs.waveshare.com/ESP32-C5-WIFI6-KIT, 25.40 x 61.40 mm).
// Heights & SMA bulkhead: caliper-measured on real hardware (2026-12).
// Units: mm. Board coords: looking down at component side with the dual USB-C ports toward you;
// X from the left edge (native USB / RST / PWR side), Y from the front PCB/USB edge.

/* [Render] */
part = "both";     // ["both","base","lid","assembled","assembled_open"]
variant = "sma";   // ["slim","sma"]

/* [Board] */
pcb_len = 61.40;        // Waveshare drawing: USB-C front faces are flush with the front PCB ears
pcb_wid = 25.40;        // Waveshare drawing
pcb_thick = 1.55;       // measured
pcb_clr = 0.2;
usb_overhang = 0.0;     // flush with front PCB ears
usb_shell_w = 8.95;
usb_shell_h = 3.35;     // measured: 4.90 from PCB bottom - 1.55 PCB
usb_l_x = 6.325;        // native USB port center (12.70 - 12.75/2)
usb_r_x = 19.075;       // UART port center       (12.70 + 12.75/2)

btn_l = [6.20, 11.73];  // RST  (left, behind native USB)
btn_r = [19.20, 11.73]; // BOOT (right, behind UART)
btn_cap_h = 2.08;       // measured: 3.63 from PCB bottom - 1.55 PCB
btn_gap = 0.62;         // 0.62 mm slide-safe gap so FDM Z-droop never catches button edges

led_rgb = [12.70, 3.55];// WS2812 RGB (IO27) centered between the two USB-C ports
led_pwr = [8.10, 8.38]; // PWR LED
led_chg = [17.30, 8.38];// CHG LED
led_d = 1.0;
led_d_top = 1.4;

gh_box = [9.45, 8.77, 6.50, 3.94, 4.65]; // GH1.25 battery header [x,y,w,l,h]; h = 6.20 - 1.55 (tallest)
shield = [3.97, 34.69, 17.46, 19.52, 3.45]; // WROOM-1/1U shield; h = 5.00 - 1.55
ufl = [19.25, 52.45];   // U.FL socket inside WROOM-1U rear-right rectangular shield corner notch
ufl_h = 3.45;           // measured: 5.00 from PCB bottom - 1.55 PCB

/* [Castellated half-moon side pegs (16 pins/side, 2.54 mm pitch starting at y = 14.54 mm)] */
pad_y0 = 14.54;         // exact Waveshare dimension drawing callout
pad_pitch = 2.54;
peg_pads = [1, 7, 13];  // 3 pegs per side wall -> y = 17.08, 32.32, 47.56 mm
peg_d = 0.80;
peg_protrude = 0.50;

/* [SMA / RP-SMA Bulkhead Tunnel ("sma" variant, measured on included pigtail)] */
sma_hex_af = 8.18;      // measured 7.95-8.00 across flats + ~0.20 FDM 0.4-nozzle snug-fit allowance
sma_hex_depth = 2.50;   // internal hex tunnel depth (measured flange = 1.85 mm + 0.65 mm lead-in/guide)
sma_web = 1.20;         // front panel wall (3 perimeters): leaves 4.8 mm of a 6.0 mm barrel outside
                        // so a 1.95 mm nut still leaves ~2.85 mm of thread for the whip antenna!
sma_hole_d = 6.45;      // measured 6.15 mm barrel + 0.30 mm clearance

/* [Enclosure] */
is_sma = (variant == "sma" || variant == "SMA");
is_pcb = (variant == "pcb" || variant == "PCB");
wall = 1.6;
wall_f = 1.5;           // slim front bezel (USB-C shells sit flush with front PCB edge)
wall_r = is_sma ? (sma_hex_depth + sma_web) : 1.8; // 3.70 mm reinforced rear bulkhead wall on sma!
floor_h = 1.0;
ant_bay_h = is_sma ? 2.55 : (is_pcb ? 0.40 : 2.00); // pcb uses 0.40 mm relief (9.2 mm total height, zero wasted under-board bay!)
rear_gap = is_sma ? 12.0 : (is_pcb ? 0.0 : 2.5);   // pcb has zero extra rear gap (mounting ears sit flush against rear wall!)
ledge_w = 1.5;
comp_h = gh_box[4];     // 4.65 mm: lid underside grazes GH1.25 battery header (zero gap)
lid_h = 1.6;
flex_t = 0.9;
det_h = 0.8;
det_tip = 0.4;
det_pre = 0.2;          // closed: ridge overlaps rear wall inner corner (zero fore/aft play)
front_gap = 0.1;

/* [Vent grille (Jeep style) aligned directly over the ESP32-C5 metal RF/heat shield] */
vent_n = 5;
vent_w = 1.6;
vent_l = 7.5;
vent_pitch = 3.2;

/* [Lid slide] */
slide_s = 2.4;
tab_len = 1.8;
tab_offs = is_pcb ? [6, 22, 38, 54] : [6, 23, 40, 56];
gd = 0.7;
gv = 0.3;
tc = 0.18;
gap_clr = 0.25;

$fn = 44;

// ---------- derived ----------
in_w = pcb_wid + 2*pcb_clr;
in_l_pcb = pcb_len + 2*pcb_clr;
cav_l = in_l_pcb + rear_gap;
out_w = in_w + 2*wall;
out_l = wall_f + cav_l + wall_r;
pcb_x0 = wall + pcb_clr;
pcb_y0 = wall_f + pcb_clr;
pcb_z = floor_h + ant_bay_h;
pcb_top = pcb_z + pcb_thick;
rb = pcb_top + comp_h;          // 9.75 mm on sma, 9.20 mm on slim
total_h = rb + lid_h;
lid_y0 = wall_f + front_gap;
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

// Flat-top / flat-bottom 2D hexagon (width across flats = af): horizontal top/bottom flats + 60 deg
// sides print cleanly without supports!
module hex_flat_top(af) { circle(r = af / sqrt(3), $fn = 6); }

// ---------- BASE ----------
module base() {
    difference() {
        rounded_box(out_w, out_l, total_h, 1.2);

        // cavity above PCB ledges + under-board bay + full-width open rear bay
        translate([wall, wall_f, pcb_z]) cube([in_w, cav_l, 20]);
        translate([wall+ledge_w, wall_f, floor_h]) cube([in_w-2*ledge_w, cav_l, ant_bay_h+0.01]);
        translate([wall, wall_f+in_l_pcb, floor_h]) cube([in_w, rear_gap, 20]);

        // lid space above rb (rear bulkhead wall top sits cleanly at z = rb)
        translate([wall, wall_f, rb]) cube([in_w, out_l, 10]);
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

        // Dual front USB-C openings (native USB on left, UART on right) + outer counterbores
        usb_cz = pcb_top + usb_shell_h/2;
        for (ux = [usb_l_x, usb_r_x]) {
            translate([bx([ux, 0]), -0.1, usb_cz]) rotate([-90, 0, 0])
                linear_extrude(wall_f+0.3) rrect2d(usb_shell_w+0.85, usb_shell_h+0.85, 0.8);
            translate([bx([ux, 0]), -0.1, usb_cz]) rotate([-90, 0, 0])
                linear_extrude(0.65) slot2d(10.8, 5.1);
        }

        // Reinforced SMA / RP-SMA bulkhead tunnel ("sma" variant, 100% inside the base below rb!):
        //  1) 6.45 mm barrel hole through the 1.20 mm outer panel wall
        //  2) 2.50 mm deep snug 8.18 mm hex socket from the inside face up to the 1.20 mm panel stop
        //  3) 0.35 mm 45 deg lead-in chamfer around the inner hex mouth for easy alignment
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

    // Side corner gussets reinforcing the 3.70 mm SMA bulkhead wall into both side walls ("sma")
    if (is_sma) both_sides()
        extrude_x(wall-0.01, wall+3.0)
            polygon([[out_l-wall_r+0.02, floor_h], [out_l-wall_r-2.5, floor_h],
                     [out_l-wall_r+0.02, rb-1.2]]);

    // 3 half-round vertical pegs per side wall indexing into the 2.54 mm castellated half-moon notches
    both_sides() for (k = peg_pads) {
        py = pcb_y0 + pad_y0 + k*pad_pitch;
        intersection() {
            hull() {
                translate([wall + peg_protrude - peg_d/2, py, pcb_z]) cylinder(d=peg_d, h=pcb_thick-0.25);
                translate([wall, py, pcb_z]) cylinder(d=peg_d, h=pcb_thick);
            }
            translate([wall-0.5, py-peg_d, pcb_z]) cube([peg_protrude+1, 2*peg_d, pcb_thick+0.1]);
        }
    }
    // rear corner stops behind the PCB's outer 2.8 mm mounting ears (on pcb variant, rear wall itself stops the ears!)
    if (!is_pcb) both_sides()
        translate([wall-0.01, wall_f+in_l_pcb-0.05, floor_h])
            cube([2.8, 1.2, pcb_top+0.8-floor_h]);
    // PCB snap clips on side walls (clear of pegs and lid clamp ribs' 2.4 mm slide sweep)
    both_sides() for (y = [21.0, 52.0])
        extrude_y(pcb_y0+y, pcb_y0+y+3.2)
            polygon([[wall-0.01, pcb_top+0.05], [wall+0.45, pcb_top+0.05], [wall-0.01, pcb_top+1.0]]);
}

// ---------- LID ----------
lw = 3.4; ll = 8.2; ls = 0.6;
module lever_outline(p) { translate([bx(p)-lw/2-ls, by(p)-1.35-ls, 0]) square([lw+2*ls, ll+ls]); }
module lever_slots(p) {
    difference() { lever_outline(p); translate([bx(p)-lw/2, by(p)-1.35, 0]) square([lw, ll+1]); }
}
module led_hole(p) { translate([bx(p), by(p), -0.1]) cylinder(d1=led_d, d2=led_d_top, h=lid_h+0.2); }

tongue_w = 12.6;                // wide tongue & wedge grab solid rear wall on both sides of SMA hex!
tongue_l = is_sma ? 16 : 14;    // keeps constant ~11.4 mm bending beam from hinge to ridge on both variants
tongue_t = 1.0;
lid_det_h = 1.35;               // taller positive-catch wedge (base() keeps det_h = 0.8 untouched!)
det_rear_run = 0.70;            // ~62.6 deg steep locking face so lid cannot cam open without lifting
det_front_run = 1.45;           // gentle closing ramp
lid_det_pre = 0.25;
lid_tc = 0.12;
rib_pre = 0.18;                 // outward wall preload per side (0.36 mm total -> zero lid rattle)
det_y = out_l - wall_r + lid_det_pre - det_tip/2 - det_rear_run;
lever_end_y = by(btn_l) - 1.35 + ll;
tongue_y0 = out_l - tongue_l;
shield_cy = by(shield) + shield[3]/2;
vent_cy = min(max(shield_cy, lever_end_y + 1.4 + vent_l/2), tongue_y0 - 1.4 - vent_l/2);

module spring_clamp_rib(y0, y1, spring = true) {
    z_bot = pcb_top - rb;
    z_apex = z_bot + 0.85;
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
        led_hole(led_rgb); led_hole(led_pwr); led_hole(led_chg);
        // detent tongue
        for (s = [-1, 1])
            translate([out_w/2 + s*(tongue_w/2+0.3) - 0.3, tongue_y0, -0.1]) cube([0.6, tongue_l+0.2, lid_h+0.2]);
        translate([out_w/2-tongue_w/2, tongue_y0, -0.1]) cube([tongue_w, tongue_l+0.2, lid_h-tongue_t+0.1]);
        for (dy = [-1.2, 0, 1.2])
            translate([out_w/2-4.8, det_y+dy-0.35, lid_h-0.3]) cube([9.6, 0.7, 0.45]);
        // vent grille centered equidistantly between levers and rear push tab
        for (i = [0:vent_n-1])
            translate([out_w/2 + (i-(vent_n-1)/2)*vent_pitch, vent_cy, -0.1])
                linear_extrude(lid_h+0.2) rotate(90) slot2d(vent_l, vent_w);
    }
    for (p = [btn_l, btn_r])
        translate([bx(p), by(p), boss_bot]) cylinder(d1=2.2, d2=3.1, h=lid_h-flex_t-boss_bot+0.01);
    rt = lid_h - tongue_t + 0.01;
    r_scale = 1 + rt / lid_det_h;
    if (detent) extrude_x(out_w/2-tongue_w/2+0.2, out_w/2+tongue_w/2-0.2)
        polygon([[det_y-det_tip/2-det_front_run*r_scale, rt], [det_y+det_tip/2+det_rear_run*r_scale, rt],
                 [det_y+det_tip/2, -lid_det_h], [det_y-det_tip/2, -lid_det_h]]);
    // outward-angled spring-clamp ribs: press outward on inside walls (anti-rattle) + down on PCB edge pads
    both_sides() for (seg = [[13.5, 18.0], [26.0, 32.0], [41.0, 47.0]])
        spring_clamp_rib(pcb_y0+seg[0], pcb_y0+seg[1], spring);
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
ant_y0 = pcb_y0 + 6;
ant_ym = ant_y0 + 24.0; // middle of 48 mm FPC sticker antenna

// Straight 10 mm stiff heatshrink strain-relief sleeve from base of SMA hex flange
hs_p0 = [out_w/2, out_l - sma_web - 1.80, sma_cz];
hs_p1 = [out_w/2, out_l - sma_web - 6.80, sma_cz + 0.45];
hs_p2 = [out_w/2, out_l - sma_web - 8.40, sma_cz + 0.60];
hs_p3 = [out_w/2, out_l - sma_web - 11.80, sma_cz + 0.90]; // 10.0 mm total stiff sleeve

module board_pcb() {
    difference() {
        translate([pcb_x0, pcb_y0, pcb_z]) cube([pcb_wid, pcb_len, pcb_thick]);
        for (k = [0:15], sx = [0, pcb_wid])
            translate([pcb_x0+sx, pcb_y0+pad_y0+k*pad_pitch, pcb_z-0.1]) cylinder(d=1.05, h=pcb_thick+0.2);
        // Rear U-cutout between the two mounting-hole ears (open on -U; occupied by WROOM-1 PCB antenna on pcb)
        translate([bx(shield)-0.2, pcb_y0+54.4, pcb_z-0.1]) cube([shield[2]+0.4, 8.0, pcb_thick+0.2]);
        for (ex = [2.2, pcb_wid-2.2])
            translate([pcb_x0+ex, pcb_y0+pcb_len-2.2, pcb_z-0.1]) cylinder(d=2.1, h=pcb_thick+0.2, $fn=20);
    }
    if (is_pcb)
        translate([bx(shield), pcb_y0+54.0, pcb_top-0.02]) cube([shield[2], 6.7, 0.8]);
}

module board_metal() {
    for (ux = [usb_l_x, usb_r_x])
        translate([bx([ux, 0]), pcb_y0-usb_overhang, pcb_top+usb_shell_h/2]) rotate([-90, 0, 0])
            linear_extrude(7.35) slot2d(usb_shell_w, usb_shell_h);
    for (p = [btn_l, btn_r])
        translate([bx(p)-1.6, by(p)-1.6, pcb_top]) cube([3.2, 3.2, 1.2]);
    translate([bx(gh_box), by(gh_box), pcb_top]) cube([gh_box[2], gh_box[3], gh_box[4]-0.001]);
    if (is_pcb) {
        // ESP32-C5-WROOM-1 full rectangular shield
        translate([bx(shield), by(shield), pcb_top]) cube([shield[2], shield[3], shield[4]]);
    } else {
        // ESP32-C5-WROOM-1U shield with rear-right rectangular corner cutout for U.FL (matches real photo)
        translate([bx(shield), by(shield), pcb_top]) linear_extrude(shield[4])
            polygon([[0, 0], [shield[2], 0], [shield[2], shield[3]-3.8],
                     [shield[2]-4.6, shield[3]-3.8], [shield[2]-4.6, shield[3]], [0, shield[3]]]);
    }
    // Rounded solder blob at the middle feed point of the FPC sticker antenna ("slim" / FPC-ANT variant)
    if (!is_sma && !is_pcb) intersection() {
        hull() {
            translate([out_w/2+0.4, ant_ym-0.9, floor_h+0.21]) scale([1, 1, 0.58]) sphere(d=2.3, $fn=16);
            translate([out_w/2+1.1, ant_ym+0.9, floor_h+0.21]) scale([1, 1, 0.50]) sphere(d=1.7, $fn=16);
        }
        translate([out_w/2-3, ant_ym-3, floor_h+0.21]) cube([6, 6, 2]);
    }
}

module board_led() {
    for (p = [led_rgb, led_pwr, led_chg])
        translate([bx(p)-0.5, by(p)-0.5, pcb_top]) cube([1.0, 1.0, 0.5]);
}

module board_brass() {
    if (is_pcb) {
        // Gold meander PCB trace antenna on ESP32-C5-WROOM-1 between the two rear mounting ears
        ay = pcb_y0 + 55.1;
        az = pcb_top + 0.79;
        translate([out_w/2-6.4, ay+4.1, az]) cube([12.8, 0.80, 0.06]);
        for (dx = [-6.4, -3.4, -0.4, 2.6, 5.6])
            translate([out_w/2+dx, ay, az]) cube([0.80, 4.90, 0.06]);
        for (dx = [-3.4, 2.6])
            translate([out_w/2+dx, ay, az]) cube([3.80, 0.80, 0.06]);
    } else {
        translate([bx(ufl), by(ufl), pcb_top]) cylinder(d=2.1, h=min(ufl_h, 1.8), $fn=24);
        if (show_pigtail) {
            translate([bx(ufl), by(ufl), pcb_top+1.15]) sphere(d=1.62, $fn=20);
            hull() {
                translate([bx(ufl), by(ufl)+0.2, pcb_top+1.15]) rotate([-90, 0, 0]) cylinder(d=1.55, h=0.1, $fn=20);
                translate([bx(ufl), by(ufl)+1.75, pcb_top+1.15]) rotate([-90, 0, 0]) cylinder(d=1.38, h=0.1, $fn=20);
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
        translate([bx(p), by(p), pcb_top]) cylinder(d=1.8, h=btn_cap_h);
    if (is_sma && show_pigtail) {
        rod_seg(hs_p0, hs_p1, 3.15, 3.15);
        rod_seg(hs_p1, hs_p2, 3.15, 2.25);
        rod_seg(hs_p2, hs_p3, 2.25, 2.20);
    }
}

module board_fpc() {
    if (!is_sma && !is_pcb) translate([out_w/2-5, ant_y0, floor_h+0.02]) cube([10, 48, 0.2]);
}

module board_coax() {
    y_pr = pcb_y0 + pcb_len;
    yp = by(ufl) + 1.50;
    zp = pcb_top + 1.15;
    if (is_sma) {
        if (show_pigtail) {
            coax_curve(hs_p3, hs_p3 + (hs_p3 - hs_p2) * 1.15,
                       [pcb_x0+4.2, y_pr-1.0, pcb_top+1.65], [pcb_x0+5.0, y_pr+4.2, pcb_top+1.55]);
            coax_curve([pcb_x0+5.0, y_pr+4.2, pcb_top+1.55], [pcb_x0+5.8, y_pr+9.4, pcb_top+1.45],
                       [bx(ufl), y_pr+6.2, zp], [bx(ufl), yp, zp]);
        }
    } else if (!is_pcb && show_pigtail) {
        zb = floor_h + 0.68;
        coax_curve([bx(ufl), yp, zp], [bx(ufl), y_pr+1.9, zp],
                   [out_w/2+2.2, y_pr+1.9, zb], [out_w/2+2.2, y_pr-2.2, zb]);
        coax_curve([out_w/2+2.2, y_pr-2.2, zb], [out_w/2+2.2, y_pr-10.0, zb],
                   [out_w/2+1.1, ant_ym+8.0, zb], [out_w/2+1.1, ant_ym+0.9, floor_h+0.55]);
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
