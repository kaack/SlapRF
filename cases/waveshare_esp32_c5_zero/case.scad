// Waveshare ESP32-C5-Zero slim sliding case (two variants)
// Same design language as cases/waveshare_esp32_c5_pico and cases/seeed_xiao_esp32c5
// (device-case-design "case contract"). Rebuild 3MF + previews: cases/build.sh waveshare_esp32_c5_zero
//
//  variant = "ceramic": onboard ceramic antenna. Compact case, board on the floor, IPEX-1 socket empty.
//  variant = "fpc":     external IPEX-1 (U.FL) FPC sticker antenna (bought separately, the board does
//                       not include one). The sticker goes on the flat floor under the board and
//                       continues into an open rear bay. Sized for the common Amazon dual-band
//                       2.4 / 5 GHz stickers: up to 48 x 13 mm (most are 41-48 x 10-13 mm).
//
//  - Board cradle: 45 deg cantilever ledges from the side walls, snap nubs, USB-C front bezel,
//    rear stop blocks at the board corners, lid clamp ribs on the edge pads
//  - Drop-and-slide lid with over-the-wall rear detent tongue (no play)
//  - Print-in-place levers over BOOT (B) and RESET (R). Both buttons sit at the USB-C edge, and the
//    RGB LED sits right behind R, so the levers run SIDEWAYS and hinge toward the board centre.
//  - RGB LED window, Jeep-style vent grille between the front features and the rear push tab
//
// XY: Waveshare dimension drawing (docs.waveshare.com/ESP32-C5-Zero, ESP32-C5-Zero-Size.webp),
//     calibrated on the 18.00 / 28.00 extension lines (15.0 / 15.43 px/mm), +/-0.3 mm.
// Z:  ESTIMATES until caliper-measured on a real board (see "// est:" comments). The lid underside
//     grazes the tallest part, so check usb_shell_h, btn_cap_h and pcb_thick before printing.
// Units: mm. Board coords: looking down with the USB-C edge toward you; X from the left edge
// (TX / RX pin side, R button side), Y from the USB-C edge. (The vendor drawing shows the USB-C at
// the top, so drawing X was mirrored: x = 18 - x_drawing.)

/* [Render] */
part = "both"; // ["both","base","lid","assembled","assembled_open"]
variant = "fpc"; // ["ceramic","fpc"]

/* [Board] */
pcb_len = 28.0;
pcb_wid = 18.0;
pcb_thick = 1.2;        // est: measure
pcb_clr = 0.2;
usb_overhang = 1.5;     // drawing: USB-C shell past the PCB front edge (measure)
usb_shell_w = 8.94;
usb_shell_l = 7.25;     // drawing: shell reaches y = 5.75 on the PCB
usb_shell_h = 3.2;      // est: shell top above the PCB top (tallest part, sets the lid height)
btn_r = [3.11, 1.75];   // RESET (R), drawing
btn_b = [15.11, 1.75];  // BOOT (B), drawing
btn_cap_h = 1.5;        // est: button cap top above the PCB top (sets the plunger length)
led_rgb = [3.11, 5.20]; // RGB status LED (WS2812-2020 style, ~2 x 2 mm), drawing
led_d = 1.2;
led_d_top = 1.4;
ipex = [13.33, 25.84];  // IPEX-1 socket, drawing
ipex_sock_h = 1.3;      // est: empty socket
ipex_plug_h = 2.5;      // est: plug top with cable (XIAO U.FL measured 2.5)
shield = [2.55, 7.91, 12.9, 12.53, 2.6];  // [x, y, w, l, h], drawing; h est
ceramic = [3.11, 25.95, 4.0, 1.73, 1.0];  // [x, y, w, l, h] ceramic antenna, drawing; h est

/* [FPC antenna (fpc variant, bought separately)] */
ant_l = 48.0;           // largest supported sticker length (most are 41-48)
ant_w = 13.0;           // largest supported sticker width (most are 10-13)
coax_d = 1.13;          // common IPEX-1 pigtail coax

/* [Enclosure] */
wall = 1.6;             // side walls
wall_f = 1.8;           // front wall: the 1.5 mm USB overhang ends flush in the outer recess
wall_r = 1.8;           // rear wall: detent ramp + flat top + inner hook face
floor_h = 1.0;
ant_bay_h_fpc = 2.0;    // floor -> PCB bottom (skill default: about 2 mm FPC to copper)
rear_gap_fpc = 3.5;     // coax room behind the board (only binding if the antenna is short)
rear_gap_cer = 1.4;     // room for the rear stop blocks
ant_clr = 0.3;          // antenna to wall
ledge_sup = 0.8;        // ledge width under each PCB edge
lid_over = 1.0;         // lid overhangs the inner part of the front wall
lid_h = 1.6;
flex_t = 0.9;
det_h = 0.8;
det_tip = 0.4;
det_pre = 0.2;          // closed: ridge flank OVERLAPS the rear wall inner top corner (45 deg wedge preload)
front_gap = 0.1;        // lid front edge to front-wall stop

/* [Levers (sideways, hinge toward the board centre)] */
lw = 2.6;               // lever width (Y): keeps >= 0.8 mm plastic to the RGB LED window and the lid edge
ll = 6.5;               // lever length (X): the two hinges stay 1.6 mm apart
lfree = 1.3;            // lever free end past the button centre (toward the side wall)
ls = 0.6;               // slot width
plg_d1 = 1.8;           // plunger tip
plg_d2 = 2.4;           // plunger root

/* [Vent grille (Jeep style)] */
vent_n = 5;
vent_w = 1.6;
vent_pitch = 2.8;
vent_margin = 1.2;      // min plastic between the grille and other openings

/* [Lid slide] */
slide_s = 2.4;
tab_len = 1.8;
gd = 0.7;
gv = 0.3;
tc = 0.18;
gap_clr = 0.25;

$fn = 40;

// ---------- derived ----------
fpc = (variant == "fpc");
ant_bay_h = fpc ? ant_bay_h_fpc : 0;
ipex_h = fpc ? ipex_plug_h : ipex_sock_h;
comp_h = max(usb_shell_h, ipex_h, shield[4], btn_cap_h, ceramic[4]);  // lid underside grazes the tallest part
in_w = max(pcb_wid + 2*pcb_clr, fpc ? ant_w + 2*ant_clr : 0);
in_l_pcb = pcb_len + 2*pcb_clr;
cav_l = fpc ? max(in_l_pcb + rear_gap_fpc, ant_l + 2*ant_clr) : in_l_pcb + rear_gap_cer;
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
lid_len = out_l - lid_y0;
tab_offs = [for (o = [5 : 13 : lid_len - 9]) o];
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

// ---------- BASE ----------
module base() {
    difference() {
        rounded_box(out_w, out_l, total_h, 1.2);
        // full-width cavity (antenna bay on the floor in the fpc variant), cradle built back in below
        translate([wall, wall_f, floor_h]) cube([in_w, cav_l, 20]);
        // lid space (front and rear wall tops lowered to rb where the lid rests on them)
        translate([wall, front_cut, rb]) cube([in_w, out_l, 10]);
        // side grooves for lid tabs
        both_sides() extrude_y(front_cut, out_l+1)
            polygon([[wall+0.01, rb], [wall-gd, rb], [wall-gd, rb+gv], [wall+0.01, rb+gv+gd+0.01]]);
        both_sides() for (o = tab_offs)
            translate([wall-gd-0.01, lid_y0+o+slide_s-gap_clr, rb]) cube([gd+0.02, tab_len+2*gap_clr, 10]);
        // over-the-wall detent: outer ramp on the rear wall
        extrude_x(wall, out_w-wall)
            polygon([[out_l-det_h, rb+0.01], [out_l+0.1, rb+0.01], [out_l+0.1, rb-det_h-0.1]]);
        // USB-C: rounded opening + outer recess deep enough that the shell face ends flush
        usb_cz = pcb_top + usb_shell_h/2;
        translate([out_w/2, -0.1, usb_cz]) rotate([-90, 0, 0])
            linear_extrude(wall_f+0.2) rrect2d(usb_shell_w+0.9, usb_shell_h+0.9, 0.8);
        rec_d = max(0.4, wall_f + pcb_clr - usb_overhang);
        translate([out_w/2, -0.1, usb_cz]) rotate([-90, 0, 0]) linear_extrude(rec_d+0.1) rrect2d(12.0, 5.6, 1.2);
    }
    // board cradle: cantilever ledge + pocket wall along the board length, 45 deg underside
    lp = pocket + pcb_clr + ledge_sup;
    both_sides() extrude_y(wall_f-0.01, pcb_y0+pcb_len+pcb_clr)
        polygon([[wall-0.01, max(floor_h-0.01, pcb_z-lp)], [wall+lp, pcb_z], [wall+pocket, pcb_z],
                 [wall+pocket, pcb_top+1.0], [wall-0.01, pcb_top+1.0]]);
    // rear stops: same 45 deg cantilever, overlapping the board corners by 1 mm
    sp = pocket + pcb_clr + 1.0;
    both_sides() extrude_y(pcb_y0+pcb_len+pcb_clr-0.01, pcb_y0+pcb_len+pcb_clr+1.2)
        polygon([[wall-0.01, max(floor_h-0.01, pcb_z-sp)], [wall+sp, pcb_z], [wall+sp, pcb_top+0.8], [wall-0.01, pcb_top+0.8]]);
    // PCB snap nubs, clear of the clamp ribs' swept range (board y 9 .. 17.4)
    both_sides() for (y = [4.5, 18.5])
        extrude_y(pcb_y0+y, pcb_y0+y+2.5)
            polygon([[wall+pocket-0.01, pcb_top+0.05], [wall+pocket+0.45, pcb_top+0.05], [wall+pocket-0.01, pcb_top+1.0]]);
}

// ---------- LID ----------
// side = -1: lever free end toward x = 0 (R button); side = +1: free end toward x = pcb_wid (B button)
function lev_free(p, side) = bx(p) + side*lfree;
module lever_rect(p, side, ext=0) {
    xf = lev_free(p, side); xh = xf - side*(ll + ext);
    translate([min(xf, xh), by(p)-lw/2, 0]) square([abs(xf-xh), lw]);
}
module lever_outline(p, side) {
    xf = lev_free(p, side) + side*ls; xh = lev_free(p, side) - side*ll;
    translate([min(xf, xh), by(p)-lw/2-ls, 0]) square([abs(xf-xh), lw+2*ls]);
}
module lever_slots(p, side) { difference() { lever_outline(p, side); lever_rect(p, side, 1); } }
module led_hole(p) { translate([bx(p), by(p), -0.1]) cylinder(d1=led_d, d2=led_d_top, h=lid_h+0.2); }

tongue_w = 9; tongue_l = 14; tongue_t = 1.0;
det_y = out_l - wall_r + det_pre - det_tip/2 - det_h;
front_feat_y = max(by(btn_r) + lw/2 + ls, by(led_rgb) + led_d_top/2);
tongue_y0 = out_l - tongue_l;
vent_cy = (front_feat_y + tongue_y0) / 2;
vent_l = min(7.5, tongue_y0 - front_feat_y - 2*vent_margin);

module lid(detent = true) {
    boss_bot = pcb_top + btn_cap_h + 0.15 - rb;
    difference() {
        union() {
            translate([wall+0.2, lid_y0, 0]) cube([in_w-0.4, out_l-lid_y0, lid_h]);
            both_sides() for (o = tab_offs)
                extrude_y(lid_y0+o, lid_y0+o+tab_len)
                    polygon([[wall-(gd-tc), 0], [wall+0.5, 0], [wall+0.5, 0.5+gd+gv-tc-0.1], [wall-(gd-tc), gv-0.1]]);
        }
        for (b = [[btn_r, -1], [btn_b, 1]]) {
            translate([0, 0, -0.1]) linear_extrude(lid_h+0.2) lever_slots(b[0], b[1]);
            translate([0, 0, -0.1]) linear_extrude(lid_h-flex_t+0.1) lever_outline(b[0], b[1]);
        }
        led_hole(led_rgb);
        // detent tongue
        for (s = [-1, 1])
            translate([out_w/2 + s*(tongue_w/2+0.3) - 0.3, tongue_y0, -0.1]) cube([0.6, tongue_l+0.2, lid_h+0.2]);
        translate([out_w/2-tongue_w/2, tongue_y0, -0.1]) cube([tongue_w, tongue_l+0.2, lid_h-tongue_t+0.1]);
        for (dy = [-1.2, 0, 1.2])
            translate([out_w/2-3.5, det_y+dy-0.35, lid_h-0.3]) cube([7.0, 0.7, 0.45]);
        // vent grille
        if (vent_l > 3)
            for (i = [0:vent_n-1])
                translate([out_w/2 + (i-(vent_n-1)/2)*vent_pitch, vent_cy, -0.1])
                    linear_extrude(lid_h+0.2) rotate(90) slot2d(vent_l, vent_w);
    }
    for (p = [btn_r, btn_b])
        translate([bx(p), by(p), boss_bot]) cylinder(d1=plg_d1, d2=plg_d2, h=lid_h-flex_t-boss_bot+0.01);
    rt = lid_h - tongue_t + 0.01;
    if (detent) extrude_x(out_w/2-tongue_w/2+0.5, out_w/2+tongue_w/2-0.5)
        polygon([[det_y-det_tip/2-det_h-rt, rt], [det_y+det_tip/2+det_h+rt, rt],
                 [det_y+det_tip/2, -det_h], [det_y-det_tip/2, -det_h]]);
    // PCB clamp ribs over the side edge pads (shield starts 2.55 mm in from each edge)
    both_sides() extrude_y(pcb_y0+9, pcb_y0+15)
        polygon([[pcb_x0+0.25, pcb_top-rb], [pcb_x0+1.05, pcb_top-rb], [pcb_x0+1.9, 0.01], [pcb_x0+0.05, 0.01]]);
}

// ---------- board mockup ----------
module board() {
    color([0.1, 0.15, 0.4]) translate([pcb_x0, pcb_y0, pcb_z]) cube([pcb_wid, pcb_len, pcb_thick]);
    color("silver") translate([bx([pcb_wid/2, 0]), pcb_y0-usb_overhang, pcb_top+usb_shell_h/2]) rotate([-90, 0, 0])
        linear_extrude(usb_shell_l) slot2d(usb_shell_w, usb_shell_h);
    color("lightgray") translate([bx(shield), by(shield), pcb_top]) cube([shield[2], shield[3], shield[4]]);
    for (p = [btn_r, btn_b]) {
        color("white") translate([bx(p)-0.9, by(p)-0.8, pcb_top]) cube([1.8, 1.6, 0.8]);
        color("dimgray") translate([bx(p), by(p), pcb_top]) cylinder(d=1.0, h=btn_cap_h);
    }
    color("white") translate([bx(led_rgb)-1.0, by(led_rgb)-1.0, pcb_top]) cube([2.0, 2.0, 0.9]);
    color("red") translate([bx(ceramic), by(ceramic), pcb_top]) cube([ceramic[2], ceramic[3], ceramic[4]]);
    color("gold") translate([bx(ipex), by(ipex), pcb_top]) cylinder(d=2.0, h=ipex_h);
    if (fpc) {
        // sticker on the flat floor, centred, from the front wall into the open rear bay
        color([0.15, 0.15, 0.15]) translate([out_w/2-ant_w/2, wall_f+ant_clr, floor_h+0.02]) cube([ant_w, ant_l, 0.2]);
        // coax from the IPEX plug down behind the board into the rear bay
        color("black") translate([bx(ipex), pcb_y0+pcb_len+pcb_clr+1.5, floor_h+0.3]) cylinder(d=coax_d, h=pcb_top+ipex_h-floor_h-1.0);
    }
}

module lid_print() { translate([out_w, 0, lid_h]) rotate([0, 180, 0]) lid(); }

if (part == "base") base();
else if (part == "lid") lid_print();
else if (part == "both") { base(); translate([out_w+5, 0, 0]) lid_print(); }
else if (part == "assembled") {
    color([0.3, 0.33, 0.38, 0.6]) base(); board();
    color([0.8, 0.95, 0.3, 0.75]) translate([0, 0, rb]) lid();
}
else if (part == "assembled_open") {
    color([0.3, 0.33, 0.38, 0.6]) base(); board();
    color([0.8, 0.95, 0.3, 0.75]) translate([0, slide_s, rb + 3]) lid();
}
