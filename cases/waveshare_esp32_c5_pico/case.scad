// Waveshare ESP32-C5-Pico / ESP32-C5-Pico-U slim sliding case
// Reference case for .agents/skills/device-case-design (follows its "case contract").
// Rebuild 3MF + previews: cases/build.sh waveshare_esp32_c5_pico
//  - PCB drop-in cradle: side ledges + snap nubs + front USB bezel + rear stop posts + lid clamp ribs
//  - Pico-U: FPC sticker antenna sticks onto flat floor ~2 mm under the PCB, rear coax wrap gap
//  - Drop-and-slide lid (2.4 mm travel) with clicking rear detent tongue
//  - Print-in-place button levers + LED windows (XY from Waveshare orthographic size drawing,
//    heights caliper-measured from the PCB bottom surface on a real board, 2026-12)
// Units: mm.  Board coords: X from the VBUS/GP28 pin edge, Y from the USB-C edge, top side up.

/* [Render] */
part = "both"; // ["both","base","lid","assembled","assembled_open"]
variant = "U";  // "U"   = ESP32-C5-Pico-U (IPEX + FPC sticker antenna under PCB)
                // "PCB" = ESP32-C5-Pico (module PCB antenna overhangs board end by 5.85 mm)
                // "SMA" = ESP32-C5-Pico-U (IPEX -> SMA/RP-SMA bulkhead pigtail via rear hex tunnel)

/* [Board] */
pcb_len = 51.0;
pcb_wid = 21.0;
pcb_thick = 1.5;        // measured
pcb_clr = 0.2;          // XY gap around PCB
usb_overhang = 1.3;     // measured: USB-C shell past PCB front edge
usb_shell_w = 8.95;
usb_shell_h = 3.0;      // measured: 4.5 from PCB bottom - 1.5 PCB

// Measured from Waveshare's orthographic size drawing (docs.waveshare.com/ESP32-C5-Pico),
// calibrated on the 51.00 x 21.00 extension lines (~10.1 px/mm, +/-0.2 mm).
btn_l = [6.5, 20.7];    // RESET (VBUS/GP28 edge side)
btn_r = [14.4, 20.7];   // BOOT  (GP0 edge side)
btn_cap_h = 2.5;        // measured: 4.0 from PCB bottom - 1.5 PCB
led_rgb = [10.5, 10.5]; // WS2812 "IO27"
led_pwr = [16.6, 5.6];
led_chg = [4.0, 5.3];
led_warn = [10.4, 20.3];
led_d = 1.0;            // LED window at lid underside (0603/0402 LEDs are ~1 mm)
led_d_top = 1.4;        // small top chamfer
show_warn_led = true;   // battery reverse-polarity LED (between the buttons)
gh_box = [6.2, 24.85, 8.8, 4.25, 4.8];   // GH1.25 header [x, y, w, l, h]
shield = [3.9, 35.6, 13.2, 15.4, 2.2];   // ESP32-C5-WROOM-1/1U metal RF/heat shield [x, y, w, l, h]

/* [SMA / RP-SMA Bulkhead Tunnel ("SMA" variant, caliper-measured)] */
sma_hex_af = 8.18;      // 7.95-8.00 mm across flats + ~0.20 mm 0.4-nozzle snug-fit allowance
sma_hex_depth = 2.50;   // internal hex tunnel depth (1.85 mm flange + 0.65 mm lead-in/guide)
sma_web = 1.20;         // 3-perimeter outer panel wall: leaves ~2.85 mm thread past 1.95 mm nut on 6 mm barrel
sma_hole_d = 6.45;      // 6.15 mm barrel + 0.30 mm clearance

/* [Enclosure] */
is_u = (variant == "U");
is_sma = (variant == "SMA" || variant == "sma");
wall = 1.6;             // side + front walls
wall_r = is_sma ? (sma_hex_depth + sma_web) : 1.8; // 3.70 mm reinforced rear bulkhead wall on SMA
det_h = 0.8;            // ridge height below the lid: must exceed lid vertical play (~0.3) + print tolerance
det_tip = 0.4;          // flat ridge tip width (no knife edges: printable)
front_gap = 0.1;        // lid front edge to front wall (was 0.2: part of the ~0.5 mm play)
det_pre = 0.2;          // closed: ridge flank OVERLAPS the rear wall inner top corner (45 deg wedge preload):
                        // the flexed tongue pushes the lid forward against its front stop -> no fore/aft play

/* [Vent grille (Jeep style) aligned directly over the ESP32-C5 metal RF/heat shield] */
vent_n = 5;
vent_w = 1.6;           // >= 3 x 0.4 mm nozzle
vent_l = 7.5;
vent_pitch = 2.7;
floor_h = 1.0;
ant_bay_h_u = 2.0;      // U: PCB bottom -> floor. FPC sits ~2 mm under the PCB copper (vendor guides: >= 1-3 mm spacer)
ant_bay_h_sma = 2.45;   // SMA: adds +0.45 mm under PCB (coax storage bay) so rb = 9.75 mm clears outer 8 mm nut!
under_gap_pcb = 0.6;    // PCB variant: small air gap under board (bottom side is flat)
ant_l = 47.5;           // measured FPC antenna length (for board mockup)
ant_w = 10.0;
cable_gap = 3.5;        // U: rear gap for the IPEX coax to bend from the board top down to the antenna
sma_rear_gap = 15.0;    // SMA: rear bay sized for unbent 10 mm heatshrink sleeve + gentle coax dive under PCB
pcb_ant_overhang = 5.85;// PCB variant: module antenna sticks out past board end
pcb_ant_w = 15.4;       // PCB variant: module/antenna width (centered)
comp_h = 4.8;           // PCB top -> lid underside = tallest part (GH1.25 header, measured 4.8): lid grazes it, zero gap
ledge_w = 1.5;          // PCB support ledge (from wall face)
lid_h = 1.6;
flex_t = 0.9;           // lever flexure thickness

/* [Lid slide] */
slide_s = 2.4;          // drop-and-slide travel (keeps plungers clear of GH1.25 header)
tab_len = 1.8;
tab_offs = is_sma ? [5, 21, 38, 55] : [5, 18, 31, 44];
gd = 0.7;               // groove depth into wall
gv = 0.3;               // groove vertical outer face
tc = 0.18;              // tab clearance
gap_clr = 0.25;

$fn = 40;

// ---------- derived ----------
in_w = pcb_wid + 2*pcb_clr;
in_l_pcb = pcb_len + 2*pcb_clr;
ant_bay_h = is_sma ? ant_bay_h_sma : (is_u ? ant_bay_h_u : under_gap_pcb);
rear_gap = is_sma ? sma_rear_gap : (is_u ? cable_gap : pcb_ant_overhang + 0.5);
cav_l = in_l_pcb + rear_gap;
out_w = in_w + 2*wall;
out_l = wall + cav_l + wall_r;
pcb_x0 = wall + pcb_clr;
pcb_y0 = wall + pcb_clr;
pcb_z = floor_h + ant_bay_h;
pcb_top = pcb_z + pcb_thick;
rb = pcb_top + comp_h;          // lid underside (9.75 mm on SMA)
total_h = rb + lid_h;
lid_y0 = wall + front_gap;
sma_cz = 4.85;                  // on SMA: outer 8 mm nut corners (r=4.62 -> z=0.23..9.47) clear bed & lid!
echo(str("OUTER (", variant, "): ", out_w, " x ", out_l, " x ", total_h, " mm"));

function bx(p) = pcb_x0 + p[0];
function by(p) = pcb_y0 + p[1];

module rounded_box(w, l, h, r) {
    hull() for (x = [r, w-r], y = [r, l-r]) translate([x, y, 0]) cylinder(r=r, h=h);
}
// extrude a 2D (x,z) profile along +Y from y0 to y1
module extrude_y(y0, y1) {
    translate([0, y1, 0]) rotate([90, 0, 0]) linear_extrude(y1 - y0) children();
}
// extrude a 2D (y,z) profile along +X from x0 to x1
module extrude_x(x0, x1) {
    translate([x0, 0, 0]) rotate([90, 0, 90]) linear_extrude(x1 - x0) children();
}
module both_sides() { children(); translate([out_w, 0, 0]) mirror([1, 0, 0]) children(); }
module slot2d(w, h) { hull() for (s = [-1, 1]) translate([s*(w-h)/2, 0]) circle(d=h); }
module rrect2d(w, h, r) { offset(r=r) square([w-2*r, h-2*r], center=true); }
module hex_flat_top(af) { circle(r = af / sqrt(3), $fn = 6); }

// ---------- BASE ----------
module base() {
    difference() {
        rounded_box(out_w, out_l, total_h, 1.2);

        // cavity above PCB ledges
        translate([wall, wall, pcb_z]) cube([in_w, cav_l, 20]);
        // antenna / coax bay between ledges
        translate([wall+ledge_w, wall, floor_h]) cube([in_w-2*ledge_w, cav_l, ant_bay_h+0.01]);
        // rear coax gap, full width, down to floor
        translate([wall, wall+in_l_pcb, floor_h]) cube([in_w, rear_gap, 20]);

        // lid space (rear wall top is lowered to rb so lid can overhang it)
        translate([wall, wall, rb]) cube([in_w, out_l, 10]);
        // Per-tab blind rail pockets + drop-in openings: hard-stops rear travel at +slide_s + gap_clr
        // so the lid cannot slide past the lift-out alignment point and knock off board components!
        both_sides() for (o = tab_offs) {
            extrude_y(lid_y0+o-0.15, lid_y0+o+slide_s+tab_len+gap_clr)
                polygon([[wall+0.01, rb], [wall-gd, rb], [wall-gd, rb+gv], [wall+0.01, rb+gv+gd+0.01]]);
            translate([wall-gd-0.01, lid_y0+o+slide_s-gap_clr, rb])
                cube([gd+0.02, tab_len+2*gap_clr, 10]);
        }

        // Over-the-wall detent (no groove, no thin edges): the lid ridge climbs this 45 deg outer
        // ramp, crosses the flat wall top and drops off the inner face, hooking behind the wall.
        extrude_x(wall, out_w-wall)
            polygon([[out_l-det_h, rb+0.01], [out_l+0.1, rb+0.01], [out_l+0.1, rb-det_h-0.1]]);

        // USB-C: through slot + outer counterbore so the receptacle face is flush
        usb_cz = pcb_top + usb_shell_h/2;
        translate([out_w/2, -0.1, usb_cz]) rotate([-90, 0, 0])
            linear_extrude(wall+0.2) rrect2d(usb_shell_w+0.9, usb_shell_h+0.9, 0.8);
        translate([out_w/2, -0.1, usb_cz]) rotate([-90, 0, 0])
            linear_extrude(0.7) slot2d(12.0, 5.6);

        // Reinforced SMA / RP-SMA bulkhead tunnel ("SMA" variant, 100% inside the base below rb!)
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

    // PCB snap nubs (wedge: flat underside holds PCB, sloped top for drop-in)
    both_sides() for (y = [18, 33])
        extrude_y(pcb_y0+y, pcb_y0+y+4)
            polygon([[wall-0.01, pcb_top+0.05], [wall+0.45, pcb_top+0.05], [wall-0.01, pcb_top+1.0]]);
    if (is_sma) {
        // compact rear corner stops behind PCB + side gussets reinforcing the 3.70 mm SMA bulkhead wall
        both_sides() {
            translate([wall-0.01, wall+in_l_pcb-0.05, floor_h])
                cube([2.2, 1.4, pcb_top+0.8-floor_h]);
            extrude_x(wall-0.01, wall+3.0)
                polygon([[out_l-wall_r+0.02, floor_h], [out_l-wall_r-2.5, floor_h],
                         [out_l-wall_r+0.02, rb-1.2]]);
        }
    } else {
        // rear PCB stops: solid blocks bonded to floor + side wall + rear wall (unchanged on U & PCB)
        both_sides()
            translate([wall-0.01, wall+in_l_pcb-0.05, floor_h])
                cube([ledge_w, rear_gap+0.06, pcb_top+0.8-floor_h]);
    }
}

// ---------- LID (local z=0 is lid underside; assembled at z=rb) ----------
module lever_outline(p, grow=0) {
    lw = 3.4; ll = 8.0; s = 0.6;
    translate([bx(p)-lw/2-s-grow, by(p)-1.6-s-grow, 0]) square([lw+2*s+2*grow, ll+s+grow]);
}
module lever_slots(p) {
    lw = 3.4; ll = 8.0; s = 0.6;
    difference() {
        lever_outline(p);
        translate([bx(p)-lw/2, by(p)-1.6, 0]) square([lw, ll+1]);
    }
}
module led_hole(p) {
    translate([bx(p), by(p), -0.1]) cylinder(d1=led_d, d2=led_d_top, h=lid_h+0.2);
}

tongue_w = 12.6;
tongue_l = is_sma ? 16 : 14;
tongue_t = 1.0;
lid_det_h = 1.35;               // consistent tall positive-catch wedge across all variants (same as WIFI6-KIT)
det_rear_run = 0.70;            // ~62.6 deg steep locking face
det_front_run = 1.45;
lid_det_pre = 0.25;
lid_tc = 0.12;
rib_pre = 0.18;                 // outward wall preload per side (0.36 mm total -> zero lid rattle)
det_y = out_l - wall_r + lid_det_pre - det_tip/2 - det_rear_run;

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
    boss_bot = pcb_top + btn_cap_h + 0.65 - rb; // 0.65 mm slide-safe gap so FDM Z-droop never catches button edges
    difference() {
        union() {
            translate([wall+0.12, lid_y0, 0]) cube([in_w-0.24, out_l-lid_y0, lid_h]);
            // side tabs
            both_sides() for (o = tab_offs)
                extrude_y(lid_y0+o, lid_y0+o+tab_len)
                    polygon([[wall-(gd-lid_tc), 0], [wall+0.5, 0], [wall+0.5, 0.5+gd+gv-lid_tc-0.04],
                             [wall-(gd-lid_tc), gv-0.04]]);
        }
        // button levers: U slots + underside thinning
        for (p = [btn_l, btn_r]) {
            translate([0, 0, -0.1]) linear_extrude(lid_h+0.2) lever_slots(p);
            translate([0, 0, -0.1]) linear_extrude(lid_h-flex_t+0.1) lever_outline(p);
        }
        // LED windows
        led_hole(led_rgb); led_hole(led_pwr); led_hole(led_chg);
        if (show_warn_led) led_hole(led_warn);
        // detent tongue: side slots + underside thinning
        for (s = [-1, 1])
            translate([out_w/2 + s*(tongue_w/2+0.3) - 0.3, out_l-tongue_l, -0.1]) cube([0.6, tongue_l+0.2, lid_h+0.2]);
        translate([out_w/2-tongue_w/2, out_l-tongue_l, -0.1]) cube([tongue_w, tongue_l+0.2, lid_h-tongue_t+0.1]);
        // thumb grip grooves on the rear push/snap tab (over the thick ridge zone)
        grip_w = 9.6;
        for (dy = [-1.2, 0, 1.2])
            translate([out_w/2-grip_w/2, det_y+dy-0.35, lid_h-0.3]) cube([grip_w, 0.7, 0.45]);
        // vent grille: vertical stadium slots aligned over the ESP32-C5 metal RF/heat shield
        lever_end_y = by(btn_l) - 1.6 + 8.0;
        tongue_start_y = out_l - tongue_l;
        shield_cy = by(shield) + shield[3]/2;
        vent_l_eff = min(vent_l, tongue_start_y - by(shield) - 1.2);
        vent_cy = min(max(shield_cy, lever_end_y + 1.4 + vent_l_eff/2), tongue_start_y - 1.2 - vent_l_eff/2);
        for (i = [0:vent_n-1])
            translate([out_w/2 + (i-(vent_n-1)/2)*vent_pitch, vent_cy, -0.1])
                linear_extrude(lid_h+0.2) rotate(90) slot2d(vent_l_eff, vent_w);
    }
    // plunger bosses under levers
    for (p = [btn_l, btn_r])
        translate([bx(p), by(p), boss_bot]) cylinder(d1=2.2, d2=3.2, h=lid_h-flex_t-boss_bot+0.01); // wide root
    // detent ridge under tongue
    rt = lid_h - tongue_t + 0.01;
    r_scale = 1 + rt / lid_det_h;
    if (detent) extrude_x(out_w/2-tongue_w/2+0.2, out_w/2+tongue_w/2-0.2)
        polygon([[det_y-det_tip/2-det_front_run*r_scale, rt], [det_y+det_tip/2+det_rear_run*r_scale, rt],
                 [det_y+det_tip/2, -lid_det_h], [det_y-det_tip/2, -lid_det_h]]);
    // outward-angled spring-clamp ribs (clear of snap nubs at y = 18..22 and 33..37)
    both_sides() for (seg = [[9.0, 15.0], [24.5, 30.0], [39.5, 46.5]])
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
ipex_p = [16.35, 49.05];        // IPEX-4 inside the ESP32-C5-MINI-1U rear-right corner shield cutout
ant_y0_u = wall + (cav_l - ant_l)/2;
ant_ym_u = ant_y0_u + ant_l * 0.50;

// Straight 10.0 mm stiff heatshrink strain-relief sleeve from base of SMA hex flange
hs_p0 = [out_w/2, out_l - sma_web - 1.80, sma_cz];
hs_p1 = [out_w/2, out_l - sma_web - 6.80, sma_cz - 0.65];
hs_p2 = [out_w/2, out_l - sma_web - 8.40, sma_cz - 0.85];
hs_p3 = [out_w/2, out_l - sma_web - 11.80, sma_cz - 1.30];

module board_pcb() {
    translate([pcb_x0, pcb_y0, pcb_z]) cube([pcb_wid, pcb_len, pcb_thick]);
    if (!is_u && !is_sma)
        translate([out_w/2-pcb_ant_w/2, pcb_y0+pcb_len, pcb_top]) cube([pcb_ant_w, pcb_ant_overhang, 0.8]);
}

module board_metal() {
    translate([out_w/2, pcb_y0-usb_overhang, pcb_top+usb_shell_h/2]) rotate([-90, 0, 0])
        linear_extrude(7.35) slot2d(usb_shell_w, usb_shell_h);
    for (p = [btn_l, btn_r])
        translate([bx(p)-1.5, by(p)-2, pcb_top]) cube([3, 4, 1.5]);
    translate([pcb_x0+gh_box[0], pcb_y0+gh_box[1], pcb_top]) cube([gh_box[2], gh_box[3], gh_box[4]-0.001]);
    if (is_u || is_sma) {
        // ESP32-C5-MINI-1U shield with stepped-chamfer rear-right corner cutout (matches board photo)
        sw = 13.8; sl = 14.8;
        translate([pcb_x0+3.6, pcb_y0+35.4, pcb_top]) linear_extrude(2.2)
            polygon([[0, 0], [sw, 0], [sw, sl-3.0], [sw-1.6, sl-3.0], [sw-4.4, sl], [0, sl]]);
    } else
        translate([out_w/2-pcb_ant_w/2, pcb_y0+35.6, pcb_top]) cube([pcb_ant_w, 15.4, 2.2]);
    // Rounded solder blob at the middle feed point of the FPC sticker antenna ("U" variant)
    if (is_u) intersection() {
        hull() {
            translate([out_w/2+0.4, ant_ym_u-0.9, floor_h+0.21]) scale([1, 1, 0.58]) sphere(d=2.3, $fn=16);
            translate([out_w/2+1.1, ant_ym_u+0.9, floor_h+0.21]) scale([1, 1, 0.50]) sphere(d=1.7, $fn=16);
        }
        translate([out_w/2-3, ant_ym_u-3, floor_h+0.21]) cube([6, 6, 2]);
    }
}

module board_led() {
    for (p = [led_rgb, led_pwr, led_chg, led_warn])
        translate([bx(p)-0.5, by(p)-0.4, pcb_top]) cube([1, 0.8, 0.5]);
}

module board_brass() {
    if (is_u || is_sma) {
        translate([bx(ipex_p), by(ipex_p), pcb_top]) cylinder(d=2.0, h=1.8, $fn=24);
        if (show_pigtail) {
            translate([bx(ipex_p), by(ipex_p), pcb_top+1.15]) sphere(d=1.62, $fn=20);
            hull() {
                translate([bx(ipex_p), by(ipex_p)+0.2, pcb_top+1.15]) rotate([-90, 0, 0]) cylinder(d=1.55, h=0.1, $fn=20);
                translate([bx(ipex_p), by(ipex_p)+1.75, pcb_top+1.15]) rotate([-90, 0, 0]) cylinder(d=1.38, h=0.1, $fn=20);
            }
        }
    } else {
        // Gold meander PCB trace antenna on the overhanging ESP32-C5-Pico PCB-antenna strip
        ay = pcb_y0 + pcb_len + 0.7;
        az = pcb_top + 0.79;
        translate([out_w/2-5.8, ay+3.7, az]) cube([11.6, 0.75, 0.06]);
        for (dx = [-5.8, -3.1, -0.4, 2.3, 5.05])
            translate([out_w/2+dx, ay, az]) cube([0.75, 4.45, 0.06]);
        for (dx = [-3.1, 2.3])
            translate([out_w/2+dx, ay, az]) cube([3.45, 0.75, 0.06]);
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
        translate([bx(p), by(p), pcb_top]) cylinder(d=2.4, h=btn_cap_h);
    if (is_sma && show_pigtail) {
        rod_seg(hs_p0, hs_p1, 3.15, 3.15);
        rod_seg(hs_p1, hs_p2, 3.15, 2.25);
        rod_seg(hs_p2, hs_p3, 2.25, 2.20);
    }
}

module board_fpc() {
    if (is_u) translate([out_w/2-ant_w/2, ant_y0_u, floor_h+0.02]) cube([ant_w, ant_l, 0.2]);
}

module board_coax() {
    y_pr = pcb_y0 + pcb_len;
    xr = bx(ipex_p);
    yp = by(ipex_p) + 1.50;
    zp = pcb_top + 1.15;
    if (is_sma) {
        if (show_pigtail) {
            zu = floor_h + 0.90;
            // C1-continuous 3-segment curve: tangent exit from stiff 10 mm heatshrink -> smooth U-coil
            // under PCB -> planar 180 deg vertical C-loop around rear PCB edge tangent into IPEX-4 boot
            coax_curve(hs_p3, hs_p3 + (hs_p3 - hs_p2) * 1.15,
                       [out_w/2-3.6, y_pr+0.5, zu], [out_w/2-3.6, y_pr-9.5, zu]);
            coax_curve([out_w/2-3.6, y_pr-9.5, zu], [out_w/2-3.6, y_pr-15.5, zu],
                       [xr, y_pr-15.5, zu], [xr, y_pr-0.4, zu]);
            coax_curve([xr, y_pr-0.4, zu], [xr, y_pr+4.6, zu],
                       [xr, y_pr+4.5, zp], [xr, yp, zp]);
        }
    } else if (is_u && show_pigtail) {
        zb = floor_h + 0.68;
        // C1-continuous 180 deg C-loop from IPEX-4 boot around rear PCB edge -> smooth under-board run to FPC middle solder blob
        coax_curve([xr, yp, zp], [xr, y_pr+3.5, zp],
                   [out_w/2+2.0, y_pr+3.5, zb], [out_w/2+2.0, y_pr-1.5, zb]);
        coax_curve([out_w/2+2.0, y_pr-1.5, zb], [out_w/2+2.0, y_pr-8.5, zb],
                   [out_w/2+1.1, ant_ym_u+7.5, zb], [out_w/2+1.1, ant_ym_u+0.9, floor_h+0.55]);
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
