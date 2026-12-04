// Seeed Studio XIAO ESP32-C5 slim sliding case
// Same design language as cases/waveshare_esp32_c5_pico (device-case-design "case contract").
// Rebuild 3MF + previews: cases/build.sh seeed_xiao_esp32c5
//  - Board cradle: 45 deg cantilever ledges from the side walls (the antenna slides under them),
//    pocket walls with snap nubs, USB-C front bezel, rear stop blocks, lid clamp ribs
//  - 40 x 20 mm FPC antenna on the flat floor, running under the board and into the open rear bay
//  - Drop-and-slide lid with over-the-wall rear detent tongue
//  - Print-in-place levers (hinged toward the front: buttons sit at the rear edge), LED windows,
//    Jeep-style vent grille centred between the levers and the push tab
// XY: Seeed top-view product photo scaled to the 21.0 x 17.8 mm outline (+/-0.2 mm).
// Heights: caliper-measured from the PCB bottom surface on a real board (2026-12).
// Units: mm. Board coords: looking down with USB-C toward you; X from the left edge
// (L/status LED side), Y from the USB-C edge.

/* [Render] */
part = "both";   // ["both","base","lid","assembled","assembled_open"]
variant = "std"; // "std" = included 40 x 20 mm U.FL FPC antenna on flat floor
                 // "sma" = U.FL -> SMA/RP-SMA bulkhead pigtail via rear 8.18 mm hex tunnel

/* [Board] */
pcb_len = 21.0;
pcb_wid = 17.8;
pcb_thick = 1.1;        // measured
pcb_clr = 0.2;
usb_overhang = 2.5;     // measured: USB-C shell past the PCB front edge
usb_shell_w = 8.94;
usb_shell_h = 3.4;      // measured: 4.5 from PCB bottom - 1.1 (tallest part)
btn_l = [4.4, 19.65];   // BOOT (B)
btn_r = [13.1, 19.65];  // RESET (R)
btn_cap_h = 1.65;       // measured: 2.75 from PCB bottom - 1.1
led_l = [3.0, 1.0];     // L: status LED (yellow)
led_c = [14.7, 1.0];    // C: charge LED
led_d = 1.0;
led_d_top = 1.4;
ufl = [8.8, 19.4];
ufl_h = 2.5;            // measured: plug top 3.6 from PCB bottom - 1.1
shield = [1.9, 5.4, 13.8, 11.6, 1.9];   // [x, y, w, l, h]; h measured 3.0 from bottom - 1.1

/* [Antenna (included FPC sticker)] */
ant_l = 40.0;           // measured
ant_w = 20.0;           // measured
ant_feed_h = 1.35;      // measured: raised coax solder joint (keep it in the open rear bay)
coax_d = 1.1;           // measured

/* [SMA / RP-SMA Bulkhead Tunnel ("sma" variant, caliper-measured)] */
sma_hex_af = 8.18;
sma_hex_depth = 2.50;
sma_web = 1.20;
sma_hole_d = 6.45;

/* [Enclosure] */
is_sma = (variant == "sma" || variant == "SMA");
wall = 1.6;             // side walls
wall_f = 2.4;           // front wall: thick enough that the 2.5 mm USB overhang ends ~flush
wall_r = is_sma ? (sma_hex_depth + sma_web) : 1.8; // 3.70 mm reinforced rear bulkhead wall on sma
floor_h = 1.0;
ant_bay_h = is_sma ? 4.25 : 2.6; // sma adds +1.65 mm coax bay under PCB so rb = 9.75 mm clears 8 mm nut!
min_rear_gap = 3.5;     // coax room behind the board (only binding if the antenna is short)
ant_clr = 0.3;          // antenna to wall, each side
ledge_sup = 0.8;        // ledge width under each PCB edge
lid_over = 1.2;         // lid overhangs the inner part of the front wall (keeps front LED windows off the lid edge)
comp_h = max(usb_shell_h, ufl_h, shield[4], btn_cap_h);   // lid underside grazes the tallest part
lid_h = 1.6;
flex_t = 0.9;
det_h = 0.8;
det_tip = 0.4;
det_pre = 0.2;          // closed: ridge flank OVERLAPS the rear wall inner top corner (45 deg wedge preload)
front_gap = 0.1;        // lid front edge to front-wall stop

/* [Vent grille (Jeep style) aligned directly over the ESP32-C5 metal RF/heat shield] */
vent_n = 5;
vent_w = 1.6;
vent_l = 6.2;
vent_pitch = 2.7;
vent_margin = 1.2;      // min plastic between the grille and the front LEDs / lever hinge

/* [Lid slide] */
slide_s = 2.4;
tab_len = 1.8;
tab_offs = [5, 18, 31];
gd = 0.7;
gv = 0.3;
tc = 0.18;
gap_clr = 0.25;

$fn = 40;

// ---------- derived ----------
in_w = max(pcb_wid + 2*pcb_clr, ant_w + 2*ant_clr);
in_l_pcb = pcb_len + 2*pcb_clr;
cav_l = max(in_l_pcb + min_rear_gap, ant_l + 2*ant_clr);
out_w = in_w + 2*wall;
out_l = wall_f + cav_l + wall_r;
pocket = (in_w - pcb_wid)/2 - pcb_clr;        // pocket wall offset from the side wall face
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
        // full-width cavity: antenna / coax bay on the floor, board pocket built back in below
        translate([wall, wall_f, floor_h]) cube([in_w, cav_l, 20]);
        // lid space (front and rear wall tops lowered to rb where the lid rests on them)
        translate([wall, front_cut, rb]) cube([in_w, out_l, 10]);
        // Per-tab blind rail pockets + drop-in openings: hard-stops rear travel at +slide_s + gap_clr
        // so the lid cannot slide past the lift-out alignment point and knock off board components!
        both_sides() for (o = tab_offs) {
            extrude_y(lid_y0+o-0.15, lid_y0+o+slide_s+tab_len+gap_clr)
                polygon([[wall+0.01, rb], [wall-gd, rb], [wall-gd, rb+gv], [wall+0.01, rb+gv+gd+0.01]]);
            translate([wall-gd-0.01, lid_y0+o+slide_s-gap_clr, rb]) cube([gd+0.02, tab_len+2*gap_clr, 10]);
        }
        // over-the-wall detent: outer ramp on the rear wall
        extrude_x(wall, out_w-wall)
            polygon([[out_l-det_h, rb+0.01], [out_l+0.1, rb+0.01], [out_l+0.1, rb-det_h-0.1]]);
        // USB-C: through opening + shallow outer recess
        usb_cz = pcb_top + usb_shell_h/2;
        translate([out_w/2, -0.1, usb_cz]) rotate([-90, 0, 0])
            linear_extrude(wall_f+0.2) rrect2d(usb_shell_w+0.9, usb_shell_h+0.9, 0.8);
        translate([out_w/2, -0.1, usb_cz]) rotate([-90, 0, 0]) linear_extrude(0.4) slot2d(11.0, 5.0);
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
    // board cradle: cantilever ledge + pocket wall along the board length, 45 deg underside
    // (prints without support and leaves the antenna edges free underneath)
    lp = pocket + pcb_clr + ledge_sup;
    both_sides() extrude_y(wall_f-0.01, pcb_y0+pcb_len+pcb_clr)
        polygon([[wall-0.01, pcb_z-lp], [wall+lp, pcb_z], [wall+pocket, pcb_z],
                 [wall+pocket, pcb_top+1.0], [wall-0.01, pcb_top+1.0]]);
    // rear stops: same 45 deg cantilever, overlapping the board corners by 1 mm
    sp = pocket + pcb_clr + 1.0;
    both_sides() extrude_y(pcb_y0+pcb_len+pcb_clr-0.01, pcb_y0+pcb_len+pcb_clr+1.2)
        polygon([[wall-0.01, pcb_z-sp], [wall+sp, pcb_z], [wall+sp, pcb_top+0.8], [wall-0.01, pcb_top+0.8]]);
    // PCB snap nubs on the pocket walls
    both_sides() for (y = [12.5, 16.5])   // clear of the clamp ribs' swept range
        extrude_y(pcb_y0+y, pcb_y0+y+3)
            polygon([[wall+pocket-0.01, pcb_top+0.05], [wall+pocket+0.45, pcb_top+0.05], [wall+pocket-0.01, pcb_top+1.0]]);
}

// ---------- LID ----------
lw = 3.4; ll = 8.0; ls = 0.6;
// levers hinge toward the FRONT (buttons sit at the rear board edge); free end just behind the button
module lever_outline(p) { translate([bx(p)-lw/2-ls, by(p)+1.6-ll, 0]) square([lw+2*ls, ll+ls]); }
module lever_slots(p) {
    difference() { lever_outline(p); translate([bx(p)-lw/2, by(p)+1.6-ll-1, 0]) square([lw, ll+1]); }
}
module led_hole(p) { translate([bx(p), by(p), -0.1]) cylinder(d1=led_d, d2=led_d_top, h=lid_h+0.2); }

tongue_w = 12.6;
tongue_l = is_sma ? 16 : 14;
tongue_t = 1.0;
lid_det_h = 1.35;               // consistent tall positive-catch wedge across all variants (same as WIFI6-KIT)
det_rear_run = 0.70;            // ~62.6 deg steep locking face
det_front_run = 1.45;
lid_det_pre = 0.25;
lid_tc = 0.12;
rib_pre = 0.18;
det_y = out_l - wall_r + lid_det_pre - det_tip/2 - det_rear_run;
lever_front_y = by(btn_l) + 1.6 - ll;
tongue_y0 = out_l - tongue_l;
shield_cy = by(shield) + shield[3]/2;
// Align vent grille directly over the ESP32-C5 front RF/heat shield (ahead of the rear-edge button levers!)
vent_cy = min(max(shield_cy, by(led_l) + led_d_top/2 + vent_margin + vent_l/2),
              lever_front_y - vent_margin - vent_l/2);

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
    boss_bot = pcb_top + btn_cap_h + 0.65 - rb; // 0.65 mm slide-safe gap so FDM Z-droop never catches button edges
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
        led_hole(led_l); led_hole(led_c);
        // detent tongue
        for (s = [-1, 1])
            translate([out_w/2 + s*(tongue_w/2+0.3) - 0.3, tongue_y0, -0.1]) cube([0.6, tongue_l+0.2, lid_h+0.2]);
        translate([out_w/2-tongue_w/2, tongue_y0, -0.1]) cube([tongue_w, tongue_l+0.2, lid_h-tongue_t+0.1]);
        grip_w = 9.6;
        for (dy = [-1.2, 0, 1.2])
            translate([out_w/2-grip_w/2, det_y+dy-0.35, lid_h-0.3]) cube([grip_w, 0.7, 0.45]);
        // vent grille
        for (i = [0:vent_n-1])
            translate([out_w/2 + (i-(vent_n-1)/2)*vent_pitch, vent_cy, -0.1])
                linear_extrude(lid_h+0.2) rotate(90) slot2d(vent_l, vent_w);
    }
    for (p = [btn_l, btn_r])
        translate([bx(p), by(p), boss_bot]) cylinder(d1=2.2, d2=3.2, h=lid_h-flex_t-boss_bot+0.01);
    rt = lid_h - tongue_t + 0.01;
    r_scale = 1 + rt / lid_det_h;
    if (detent) extrude_x(out_w/2-tongue_w/2+0.2, out_w/2+tongue_w/2-0.2)
        polygon([[det_y-det_tip/2-det_front_run*r_scale, rt], [det_y+det_tip/2+det_rear_run*r_scale, rt],
                 [det_y+det_tip/2, -lid_det_h], [det_y-det_tip/2, -lid_det_h]]);
    // outward-angled wall-spring ribs (front & rear bay; pocket-wall clips hold PCB vertically)
    both_sides() {
        wall_spring_rib(pcb_y0+3.0, pcb_y0+9.0, (pcb_top+1.15)-rb, spring);
        wall_spring_rib(pcb_y0+24.5, pcb_y0+30.0, -2.80, spring);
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
hs_p1 = [out_w/2, out_l - sma_web - 6.80, sma_cz - 0.60];
hs_p2 = [out_w/2, out_l - sma_web - 8.40, sma_cz - 0.80];
hs_p3 = [out_w/2, out_l - sma_web - 11.80, sma_cz - 1.20];

module board_pcb() {
    translate([pcb_x0, pcb_y0, pcb_z]) cube([pcb_wid, pcb_len, pcb_thick]);
}

module board_metal() {
    translate([out_w/2, pcb_y0-usb_overhang, pcb_top+usb_shell_h/2]) rotate([-90, 0, 0])
        linear_extrude(7.35) slot2d(usb_shell_w, usb_shell_h-0.002);
    translate([bx(shield), by(shield), pcb_top]) cube([shield[2], shield[3], shield[4]]);
    for (p = [btn_l, btn_r])
        translate([bx(p)-2.0, by(p)-1.2, pcb_top]) cube([4.0, 2.4, 1.0]);
    // Rounded solder blob at the middle feed point of the FPC sticker antenna ("std" variant)
    if (!is_sma) intersection() {
        hull() {
            translate([out_w/2+0.4, ant_ym-0.9, floor_h+0.21]) scale([1, 1, 0.58]) sphere(d=2.3, $fn=16);
            translate([out_w/2+1.1, ant_ym+0.9, floor_h+0.21]) scale([1, 1, 0.50]) sphere(d=1.7, $fn=16);
        }
        translate([out_w/2-3, ant_ym-3, floor_h+0.21]) cube([6, 6, 2]);
    }
}

module board_led() {
    for (p = [led_l, led_c]) translate([bx(p)-0.4, by(p)-0.5, pcb_top]) cube([0.8, 1.0, 0.4]);
}

module board_brass() {
    translate([bx(ufl), by(ufl), pcb_top]) cylinder(d=2.0, h=min(ufl_h, 1.8), $fn=24);
    if (show_pigtail) {
        translate([bx(ufl), by(ufl), pcb_top+1.15]) sphere(d=1.62, $fn=20);
        hull() {
            translate([bx(ufl), by(ufl)+0.2, pcb_top+1.15]) rotate([-90, 0, 0]) cylinder(d=1.55, h=0.1, $fn=20);
            translate([bx(ufl), by(ufl)+1.75, pcb_top+1.15]) rotate([-90, 0, 0]) cylinder(d=1.38, h=0.1, $fn=20);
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
        translate([bx(p), by(p), pcb_top]) cylinder(d=1.5, h=btn_cap_h);
    if (is_sma && show_pigtail) {
        rod_seg(hs_p0, hs_p1, 3.15, 3.15);
        rod_seg(hs_p1, hs_p2, 3.15, 2.25);
        rod_seg(hs_p2, hs_p3, 2.25, 2.20);
    }
}

module board_fpc() {
    if (!is_sma) translate([out_w/2-ant_w/2, ant_y0, floor_h+0.02]) cube([ant_w, ant_l, 0.2]);
}

module board_coax() {
    y_pr = pcb_y0 + pcb_len;
    xr = out_w/2 + 3.6;
    yp = by(ufl) + 1.50;
    zp = pcb_top + 1.15;
    if (is_sma) {
        if (show_pigtail) {
            zu = floor_h + 0.95;
            coax_curve(hs_p3, hs_p3 + (hs_p3 - hs_p2) * 1.15,
                       [out_w/2-3.6, y_pr+1.0, zu], [out_w/2-3.6, y_pr-7.5, zu]);
            coax_curve([out_w/2-3.6, y_pr-7.5, zu], [out_w/2-3.6, y_pr-13.0, zu],
                       [xr, y_pr-13.0, zu], [xr, y_pr-0.4, zu]);
            coax_curve([xr, y_pr-0.4, zu], [xr, y_pr+4.8, zu],
                       [bx(ufl), y_pr+4.8, zp], [bx(ufl), yp, zp]);
        }
    } else if (show_pigtail) {
        zb = floor_h + 0.72;
        coax_curve([bx(ufl), yp, zp], [bx(ufl), y_pr+3.8, zp],
                   [out_w/2+1.8, y_pr+3.8, zb], [out_w/2+1.8, y_pr+0.2, zb]);
        coax_curve([out_w/2+1.8, y_pr+0.2, zb], [out_w/2+1.8, y_pr-2.2, zb],
                   [out_w/2+1.1, ant_ym+2.8, zb], [out_w/2+1.1, ant_ym+0.9, floor_h+0.55]);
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
