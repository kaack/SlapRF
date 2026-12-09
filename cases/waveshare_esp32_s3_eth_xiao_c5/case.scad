// Waveshare ESP32-S3-ETH (+ PoE Module B) + Seeed Studio XIAO ESP32-C5 Symmetric Two-Piece Case
// Pure 2-part print ("base" + "lid", 100% supportless, 100% left-right symmetric) following the
// device-case-design contract.
//
// Symmetric two-tier molded-in snap architecture (2 parts total: box + sliding lid):
//  - Centerline symmetry (cx = out_w / 2): Identical FPC antenna pockets (41.4 x 2.2 x 22.95 mm)
//    on BOTH the left (-X) and right (+X) side walls so the 40 x 20 mm U.FL FPC antenna can be
//    installed on either side, and the box + lid are completely symmetric from front, rear, and top.
//  - Tier 1 (lower cradle in base): Waveshare ESP32-S3-ETH (72.80 x 21.00 x 1.50 mm) with RJ45 +
//    PoE Module (B) facing UP (+Z) and USB-C / BOOT / RESET / microSD facing DOWN (-Z) above a
//    3.80 mm bottom clearance bay. Both left and right inner divider walls feature free-standing
//    compliant leaf-spring snap fingers flexing symmetrically into 2.20 mm internal air pockets,
//    plus symmetric single-wall outer cantilever button levers with long T-pegs for BOOT & RESET.
//  - Tier 2 (upper rear cradle molded directly into base): 100% mirrored left & right cantilever
//    45-deg ledges, pocket walls, front stops, and snap nubs hold the XIAO ESP32-C5 pointing
//    BACKWARD (+Y: USB-C out the upper rear wall below a 2.05 mm structural beam), with 4.65 mm
//    of open headroom above both inner divider walls for the 1.13 mm antenna coax wire.

/* [Render] */
part = "both";   // ["both","base","lid","assembled","assembled_open"]
variant = "std"; // "std" = symmetric dual side-wall pockets for 40 x 20 mm U.FL FPC antenna

/* [S3 PoE Board] */
s3_len = 72.80;             // measured
s3_wid = 21.00;             // measured
s3_thick = 1.50;            // measured
s3_clr = 0.24;              // 21.48 mm center bay (+0.24 mm/side smooth slip fit)
s3_under_h = 3.80;          // clears 3.30 mm BOOT/RESET & microSD cage by 0.50 mm, 3.20 mm USB-C by 0.60 mm

rj45_w = 16.30;             // measured
rj45_h = 13.30;             // measured: 14.80 from S3 bottom - 1.50 PCB
rj45_len = 16.00;
rj45_over = 1.20;

s3_usb_w = 8.94;
s3_usb_h = 3.20;            // measured: 18.00 - 14.80
s3_usb_over = 0.70;         // measured from 4x zoom on Waveshare 10 px/mm orthographic drawing (844 - 838 px)

s3_btn_span = 21.25;        // caliper-measured tip-to-tip span across side BOOT & RESET actuators
s3_btn_under_h = 3.30;      // measured: 4.80 from S3 top - 1.50 PCB
s3_btn_off_y = 11.40;       // measured from Waveshare 10 px/mm orthographic drawing (838 - 724 = 114 px)

s3_sd_cage_w = 11.90;       // centered 11.0 mm microSD card path
s3_sd_cage_l = 14.40;
s3_sd_under_h = 3.30;       // measured: 4.80 from S3 top - 1.50 PCB

poe_len = 36.00;            // measured
poe_wid = 21.00;            // measured
poe_rear_gap = 21.50;       // measured open tail behind PoE Module (B) & MIPI
poe_top_h = 17.40;          // measured: 18.90 from S3 bottom - 1.50 PCB

/* [XIAO C5 Board] */
pcb_len = 21.00;            // contract variable (= XIAO length)
pcb_wid = 17.80;            // contract variable (= XIAO width)
pcb_thick = 1.10;           // measured
xiao_clr = 0.20;
xiao_ledge_sup = 0.85;      // cantilever support width under each XIAO side edge
xiao_usb_over = 2.50;       // measured
xiao_usb_w = 8.94;
xiao_usb_h = 3.40;          // measured
xiao_btn_l_loc = [4.40, 19.65];   // BOOT
xiao_btn_r_loc = [13.10, 19.65];  // RESET
xiao_btn_cap_h = 1.65;            // measured
xiao_led_l_loc = [3.00, 1.00];    // status LED
xiao_led_c_loc = [14.70, 1.00];   // charge LED
led_d = 1.00;
led_d_top = 1.40;
xiao_ufl_loc = [8.80, 19.40];
xiao_ufl_h = 2.50;                // measured
xiao_shield_loc = [1.90, 5.40, 13.80, 11.60, 1.90];

/* [FPC Antenna] */
ant_l = 40.00;              // measured
ant_w = 20.00;              // measured (stands vertically along Z in either side pocket)
coax_d = 1.13;              // measured
div_w = 1.20;               // internal divider walls between center electronics bay and left/right FPC pockets
fpc_slot_w = 2.20;          // clears 0.20 mm FPC + 1.35 mm center coax solder joint
fpc_slot_l = ant_l + 1.40;  // 41.40 mm pocket length

/* [Enclosure] */
wall = 1.60;
wall_f = 1.80;              // slim front wall matching ~0.7-1.2 mm S3 USB-C / RJ45 front overhang
wall_r = 2.20;              // rear wall behind XIAO (lower microSD wall is recessed to 1.30 mm thin!)
floor_h = 1.20;
lid_over = 0.90;
lid_h = 1.60;
flex_t = 0.90;
front_gap = 0.10;
det_h = 0.85;
det_tip = 0.40;

/* [Vent Grille] */
vent_n = 5;
vent_w = 1.60;
vent_l = 7.40;
vent_pitch = 3.00;

/* [Lid slide] */
slide_s = 2.40;
tab_len = 1.80;
tab_offs = [6, 26, 46, 64];
gd = 0.70;
gv = 0.30;
tc = 0.18;
gap_clr = 0.25;

$fn = 40;

// ---------- 100% SYMMETRIC DERIVED COORDINATES ----------
s3_in_w = s3_wid + 2*s3_clr;                    // 21.48 mm center electronics bay
in_w = s3_in_w + 2*(div_w + fpc_slot_w);        // 28.28 mm total interior width under symmetric lid
out_w = in_w + 2*wall;                          // 31.48 mm symmetric outer width

bay_x0 = wall + fpc_slot_w + div_w;             // 5.00 mm inner face of left divider wall
s3_x0 = bay_x0 + s3_clr;                        // 5.24 mm
s3_cx = out_w / 2;                              // 15.74 mm TRUE BOX & LID CENTERLINE!
s3_y0 = wall_f + s3_clr;                        // 2.04 mm
s3_y1 = s3_y0 + s3_len;                         // 74.84 mm
s3_z = floor_h + s3_under_h;                    // 5.00 mm
s3_top = s3_z + s3_thick;                       // 6.50 mm

poe_y1 = s3_y1 - poe_rear_gap;                  // 53.34 mm
poe_y0 = poe_y1 - poe_len;                      // 17.34 mm

// Lid underside grazes PoE Module (B) top + 0.25 mm clearance:
rb = s3_top + poe_top_h + 0.25;                 // 24.15 mm
total_h = rb + lid_h;                           // 25.75 mm

// Molded-in Tier 2 XIAO cradle right behind PoE Module (B), centered on out_w / 2:
xiao_stop_l = 1.10;
pcb_x0 = s3_cx - pcb_wid/2;                     // 6.84 mm (contract variable)
pcb_y0 = poe_y1 + xiao_stop_l + xiao_clr + 0.25; // 54.89 mm
xiao_y1 = pcb_y0 + pcb_len;                     // 75.89 mm
out_l = xiao_y1 + wall_r;                       // 78.09 mm outer length

// XIAO lowered to pcb_z = 17.25 mm so rear wall has a beefy 2.05 mm solid structural beam above
// the XIAO USB-C opening AND 4.65 mm of open headroom above the cradle/dividers for the antenna coax:
pcb_z = rb - xiao_usb_h - 2.40 - pcb_thick;     // 17.25 mm
xiao_top = pcb_z + pcb_thick;                   // 18.35 mm

xiao_pocket = (s3_in_w - pcb_wid)/2 - xiao_clr; // 1.64 mm pocket wall offset from each inner divider
fpc_y1 = xiao_y1 - 0.40;                        // 75.49 mm
fpc_y0 = fpc_y1 - fpc_slot_l;                   // 34.09 mm

front_cut = wall_f - lid_over;                  // 0.90 mm
lid_y0 = front_cut + front_gap;                 // 1.00 mm

echo(str("OUTER (", variant, "): ", out_w, " x ", out_l, " x ", total_h, " mm"));

// 180-deg rotated XIAO world coordinates (USB-C pointing +Y):
function xw(p) = pcb_x0 + (pcb_wid - p[0]);
function yw(p) = pcb_y0 + (pcb_len - p[1]);

xiao_btn_l = [xw(xiao_btn_l_loc), yw(xiao_btn_l_loc)];
xiao_btn_r = [xw(xiao_btn_r_loc), yw(xiao_btn_r_loc)];
xiao_led_l = [xw(xiao_led_l_loc), yw(xiao_led_l_loc)];
xiao_led_c = [xw(xiao_led_c_loc), yw(xiao_led_c_loc)];
xiao_ufl   = [xw(xiao_ufl_loc),   yw(xiao_ufl_loc)];

module rounded_box(w, l, h, r) {
    hull() for (x = [r, w-r], y = [r, l-r]) translate([x, y, 0]) cylinder(r=r, h=h);
}
module extrude_y(y0, y1) { translate([0, y1, 0]) rotate([90, 0, 0]) linear_extrude(y1 - y0, convexity = 10) children(); }
module extrude_x(x0, x1) { translate([x0, 0, 0]) rotate([90, 0, 90]) linear_extrude(x1 - x0, convexity = 10) children(); }
module both_sides() { children(); translate([out_w, 0, 0]) mirror([1, 0, 0]) children(); }
module slot2d(w, h) { hull() for (s = [-1, 1]) translate([s*(w-h)/2, 0]) circle(d=h); }
module rrect2d(w, h, r) { offset(r=r) square([w-2*r, h-2*r], center=true); }

// ---------- BASE (100% Left-Right Symmetric Dual-Antenna-Pocket Box!) ----------
module base() {
    s3_stop_y = s3_y1 + s3_clr;                 // 75.08 mm: solid rear stop right behind S3 PCB
    s3_by = s3_y0 + s3_btn_off_y;               // 13.44 mm: center of S3 BOOT & RESET switches
    sb_cut_y0 = 5.90;                           // front hinge root of side cantilever button levers
    sb_cut_y1 = 15.65;                          // rear 0.60 mm free-tip vertical slot
    sb_cut_z1 = 4.25;                           // 0.60 mm top slot above 3.65 mm lever
    sb_t = 0.85;                                // single-wall outer cantilever flex thickness

    difference() {
        rounded_box(out_w, out_l, total_h, 1.4);

        // 1. Center lower S3 + PoE cavity (exact length wall_f .. s3_stop_y, centered 21.48 mm width)
        translate([bay_x0, wall_f, floor_h]) cube([s3_in_w, s3_stop_y - wall_f, total_h]);

        // 2. Center upper rear XIAO cavity above S3 rear stop step
        translate([bay_x0, s3_stop_y - 0.10, pcb_z - 3.60])
            cube([s3_in_w, (xiao_y1 + xiao_clr) - s3_stop_y + 0.10, total_h]);

        // 3. Symmetric Left & Right FPC antenna pockets + front compliance air pockets + lid-spring channels
        both_sides() {
            // Rear 41.40 mm vertical FPC antenna pocket (x = wall .. wall + fpc_slot_w)
            translate([wall, fpc_y0, floor_h]) cube([fpc_slot_w, fpc_y1 - fpc_y0, total_h]);
            // Front compliance air pocket behind S3 snap fingers (leaves 1.40 mm FPC front stop rib at fpc_y0 - 1.40)
            translate([wall, 17.50, floor_h]) cube([fpc_slot_w, fpc_y0 - 1.40 - 17.50, total_h]);
            // Shallow top clearance channel for front lid wall-spring ribs
            translate([wall, wall_f, rb - 2.20]) cube([fpc_slot_w, fpc_y0 - wall_f + 0.20, total_h]);

            // Compliant leaf-spring relief cutouts around BOTH left & right S3 snap fingers (y = 23.0 & 42.0):
            // 0.60 mm vertical side slits + 45-deg supportless gothic-arch top slots let BOTH sides flex smoothly!
            for (yc = [23.00, 42.00]) {
                cw = 3.60; cs = 0.60; cz_top = s3_top + 1.85; // 8.35 mm
                translate([bay_x0 - div_w - 0.15, yc - cs, floor_h])
                    cube([div_w + 0.30, cs, cz_top - floor_h + 0.45]);
                translate([bay_x0 - div_w - 0.15, yc + cw, floor_h])
                    cube([div_w + 0.30, cs, cz_top - floor_h + 0.45]);
                extrude_x(bay_x0 - div_w - 0.15, bay_x0 + 0.15)
                    polygon([[yc - cs, cz_top], [yc + cw + cs, cz_top],
                             [yc + cw + cs, cz_top + 0.45], [yc + cw/2, cz_top + 0.45 + (cw/2 + cs)],
                             [yc - cs, cz_top + 0.45]]);
            }

            // Stepped inner divider wall top profile (flush with XIAO cradle top z = 19.50 mm across entire rear
            // 22 mm bay, leaving 4.65 mm of open headroom below the sliding lid for the antenna coax on EITHER side!)
            translate([wall - 0.10, wall_f, rb - 0.25]) cube([fpc_slot_w + div_w + 0.20, xiao_y1 - wall_f, total_h]);
            translate([bay_x0 - div_w - 0.10, fpc_y0, rb - 2.20])
                cube([div_w + 0.20, (poe_y1 + 0.20) - fpc_y0, total_h]);
            translate([bay_x0 - div_w - 0.15, poe_y1 + 0.15, xiao_top + 1.15])
                cube([div_w + 0.30, fpc_y1 - (poe_y1 + 0.15) + 0.15, total_h]);
        }

        // 4. Lid space above rb across full symmetric interior width
        translate([wall, front_cut, rb]) cube([in_w, out_l, 10]);

        // 5. Per-tab blind rail pockets + drop-in slots on outer left & right walls
        both_sides() for (o = tab_offs) {
            extrude_y(lid_y0+o-0.15, lid_y0+o+slide_s+tab_len+gap_clr)
                polygon([[wall+0.01, rb], [wall-gd, rb], [wall-gd, rb+gv], [wall+0.01, rb+gv+gd+0.01]]);
            translate([wall-gd-0.01, lid_y0+o+slide_s-gap_clr, rb]) cube([gd+0.02, tab_len+2*gap_clr, 10]);
        }

        // 6. Over-the-wall rear detent outer ramp
        extrude_x(wall, out_w-wall)
            polygon([[out_l-det_h, rb+0.01], [out_l+0.1, rb+0.01], [out_l+0.1, rb-det_h-0.1]]);

        // 7. Front RJ45 opening + top latch-clip finger relief (centered on out_w / 2!)
        rj_cz = s3_top + rj45_h/2 + 0.15;
        translate([s3_cx, -0.10, rj_cz]) rotate([-90, 0, 0])
            linear_extrude(wall_f + 0.30) rrect2d(rj45_w + 0.80, rj45_h + 0.70, 0.5);
        translate([s3_cx - 3.60, -0.10, s3_top + rj45_h - 0.40]) cube([7.20, 0.90, 2.20]);

        // 8. Front S3 USB-C opening (centered directly below RJ45!)
        s3_usb_cz = s3_z - s3_usb_h/2;
        translate([s3_cx, -0.10, s3_usb_cz]) rotate([-90, 0, 0])
            linear_extrude(wall_f + 0.30) rrect2d(s3_usb_w + 0.90, s3_usb_h + 0.90, 0.8);
        translate([s3_cx, -0.10, s3_usb_cz]) rotate([-90, 0, 0])
            linear_extrude(0.45) rrect2d(11.6, 5.2, 1.2);

        // 9. Symmetric single-wall outer cantilever button cutouts + open inner-wall windows (45-deg roof)
        //    + clean 0.75 mm bottom U-slots around the levers & long T-pegs on BOTH left (BOOT) & right (RESET)!
        both_sides() {
            translate([-0.10, sb_cut_y0, floor_h])
                cube([bay_x0 + 0.15, sb_cut_y1 - sb_cut_y0, sb_cut_z1 - floor_h]);
            extrude_y(sb_cut_y0, sb_cut_y1)
                polygon([[wall - 0.05, sb_cut_z1 - 0.02], [bay_x0 + 0.05, sb_cut_z1 - 0.02],
                         [(wall + bay_x0)/2, sb_cut_z1 + (bay_x0 - wall)/2 + 0.05]]);
            translate([-0.10, sb_cut_y1 - 0.60, -0.10]) cube([sb_t + 0.90, 0.60, floor_h + 0.20]);
            translate([sb_t, sb_cut_y0, -0.10]) cube([0.80, sb_cut_y1 - sb_cut_y0, floor_h + 0.20]);
            translate([0, 0, -0.10]) linear_extrude(floor_h + 0.20)
                polygon([[sb_t - 0.02, s3_by - 2.20], [sb_t - 0.02, sb_cut_y1],
                         [bay_x0 + 0.85, s3_by + 1.50], [bay_x0 + 0.85, s3_by - 1.50]]);
            translate([bay_x0 - 0.35, s3_by - 1.40, sb_cut_z1 - 0.05])
                cube([0.45, 2.80, rb - sb_cut_z1 + 0.20]);
        }

        // 10. Flush-reach lower rear microSD slot + wide recessed finger pocket (centered on out_w / 2!)
        sd_slot_w = 12.60;
        sd_slot_h = 2.60;
        sd_cz = s3_z - 1.75;
        translate([s3_cx - sd_slot_w/2, s3_stop_y - 0.40, sd_cz - sd_slot_h/2])
            cube([sd_slot_w, out_l - s3_stop_y + 0.80, sd_slot_h]);
        sd_rec_y0 = s3_stop_y + 1.30;
        hull() {
            translate([s3_cx - 7.20, sd_rec_y0, floor_h])
                cube([14.40, 0.05, s3_z - floor_h + 0.20]);
            translate([s3_cx - 8.40, out_l + 0.05, floor_h])
                cube([16.80, 0.05, s3_z - floor_h + 1.80]);
        }

        // 11. Upper rear XIAO USB-C opening (centered on out_w / 2 below solid 2.05 mm rear-wall beam!)
        xiao_usb_cz = xiao_top + xiao_usb_h/2;
        translate([s3_cx, xiao_y1 - 0.30, xiao_usb_cz]) rotate([-90, 0, 0])
            linear_extrude(wall_r + 0.60) rrect2d(xiao_usb_w + 0.90, xiao_usb_h + 0.70, 0.8);
        translate([s3_cx, out_l - 0.45, xiao_usb_cz]) rotate([-90, 0, 0])
            linear_extrude(0.55) rrect2d(11.4, 5.0, 1.1);
    }

    // --- TIER 1 (BOTTOM): Symmetric S3 Cradle Ledges + Dual Compliant Leaf-Spring Snap Fingers! ---
    // Both left and right inner walls flex symmetrically into 2.20 mm air pockets with < 0.20 mm/side travel!
    s3_lp = s3_clr + 1.05;
    both_sides() {
        for (seg = [[wall_f, s3_y0 + 3.8], [17.50, 22.30], [27.30, 41.30], [46.30, 59.50], [s3_y1 - 2.4, s3_stop_y]])
            extrude_y(seg[0], seg[1])
                polygon([[bay_x0-0.01, s3_z-s3_lp], [bay_x0+s3_lp, s3_z], [bay_x0-0.01, s3_z]]);

        for (yc = [23.00, 42.00])
            extrude_y(yc + 0.05, yc + 3.55)
                polygon([[bay_x0 - 0.01, s3_top + 0.05], [bay_x0 + 0.28, s3_top + 0.05],
                         [bay_x0 + 0.42, s3_top + 0.22], [bay_x0 - 0.01, s3_top + 1.60]]);
    }

    // --- TIER 1 SYMMETRIC SINGLE-WALL CANTILEVER SIDE LEVERS + LONG T-PEGS (BOOT on -X, RESET on +X) ---
    sb_lev_y0  = 5.85;
    sb_lev_y1  = 15.05;
    sb_lev_h   = 3.65;
    sb_nose_z0 = 2.18;
    sb_nose_z1 = 3.52;
    sb_cz      = (sb_nose_z0 + sb_nose_z1) / 2; // 2.85 mm vertical center of round white button plungers
    peg_nose_x = (s3_cx - s3_btn_span/2) - 0.11; // 5.005 mm (0.11 mm rest clearance from button tip)

    both_sides() {
        translate([0, sb_lev_y0, 0]) cube([sb_t, sb_lev_y1 - sb_lev_y0, sb_lev_h]);
        translate([0.02, s3_by, sb_cz]) rotate([0, -90, 0]) cylinder(d1 = 2.6, d2 = 1.6, h = 0.48, $fn = 24);
        hull() {
            translate([sb_t - 0.05, s3_by - 1.45, 0]) cube([0.05, 2.90, sb_nose_z1]);
            translate([peg_nose_x - 0.22 - 0.05, s3_by - 0.75, 0]) cube([0.05, 1.50, sb_nose_z1]);
        }
        extrude_y(s3_by - 0.75, s3_by + 0.75)
            polygon([[peg_nose_x - 0.24, sb_nose_z0 - 0.24], [peg_nose_x, sb_nose_z0],
                     [peg_nose_x, sb_nose_z1], [peg_nose_x - 0.24, sb_nose_z1]]);
    }

    // --- TIER 2 (UPPER REAR): 100% Symmetric Molded-In XIAO ESP32-C5 Snap Cradle! ---
    xiao_lp = xiao_pocket + xiao_clr + xiao_ledge_sup;
    xiao_sp = xiao_pocket + xiao_clr + 1.05;
    both_sides() {
        extrude_y(pcb_y0 - xiao_clr, xiao_y1 + xiao_clr + 0.02)
            polygon([[bay_x0-0.01, pcb_z-xiao_lp], [bay_x0+xiao_lp, pcb_z],
                     [bay_x0+xiao_pocket, pcb_z], [bay_x0+xiao_pocket, xiao_top+1.15],
                     [bay_x0-0.01, xiao_top+1.15]]);
        extrude_y(pcb_y0 - xiao_clr - xiao_stop_l, pcb_y0 - xiao_clr + 0.02)
            polygon([[bay_x0-0.01, pcb_z-xiao_sp], [bay_x0+xiao_sp, pcb_z],
                     [bay_x0+xiao_sp, xiao_top+0.85], [bay_x0-0.01, xiao_top+0.85]]);
        for (yn = [pcb_y0 + 4.5, pcb_y0 + 13.5])
            extrude_y(yn, yn + 3.2)
                polygon([[bay_x0+xiao_pocket-0.01, xiao_top+0.05],
                         [bay_x0+xiao_pocket+0.45, xiao_top+0.05],
                         [bay_x0+xiao_pocket-0.01, xiao_top+1.05]]);
    }
}

// ---------- SYMMETRIC LID (Fits Full 31.48 mm Symmetric Box Width!) ----------
lw = 3.40; ll = 8.20; ls = 0.60;
// Free tip at -Y (p[1] - 1.60) gets the 0.60 mm cross-slot; rear +Y end is the hinge!
module lever_outline(p) { translate([p[0] - lw/2 - ls, p[1] - 1.60 - ls, 0]) square([lw + 2*ls, ll + ls]); }
module lever_slots(p) {
    difference() { lever_outline(p); translate([p[0] - lw/2, p[1] - 1.60, 0]) square([lw, ll + 1.0]); }
}
module led_hole(p) { translate([p[0], p[1], -0.1]) cylinder(d1=led_d, d2=led_d_top, h=lid_h+0.2); }

lid_tongue_w = 8.60;            // centered on out_w / 2 between the two XIAO LED windows
lid_tongue_l = 14.00;
tongue_t = 1.00;
lid_det_h = 1.15;
det_rear_run = 0.60;
det_front_run = 1.25;
lid_det_pre = 0.25;
lid_tc = 0.12;
rib_pre = 0.18;

det_y = out_l - wall_r + lid_det_pre - det_tip/2 - det_rear_run;
tongue_y0 = out_l - lid_tongue_l;
vent_cy = (poe_y0 + poe_y1) / 2;

module wall_spring_rib(y0, y1, z_bot, spring = true) {
    z_apex = z_bot + 0.65;
    x_out = spring ? (wall - rib_pre) : (wall + 0.04);
    hull() {
        extrude_y(y0 + 0.8, y1 - 0.8)
            polygon([[wall+0.28, 0.01], [x_out, z_apex], [wall+0.26, z_bot],
                     [wall+0.95, z_bot], [wall+1.35, 0.01]]);
        extrude_y(y0, y1)
            polygon([[wall+0.28, 0.01], [wall+0.08, z_apex], [wall+0.26, z_bot],
                     [wall+0.95, z_bot], [wall+1.35, 0.01]]);
    }
}

module lid(detent = true, spring = true) {
    boss_bot = xiao_top + xiao_btn_cap_h + 0.60 - rb;
    difference() {
        union() {
            translate([wall+0.12, lid_y0, 0]) cube([in_w-0.24, out_l-lid_y0, lid_h]);
            both_sides() for (o = tab_offs)
                extrude_y(lid_y0+o, lid_y0+o+tab_len)
                    polygon([[wall-(gd-lid_tc), 0], [wall+0.5, 0], [wall+0.5, 0.5+gd+gv-lid_tc-0.04], [wall-(gd-lid_tc), gv-0.04]]);
        }
        for (p = [xiao_btn_l, xiao_btn_r]) {
            translate([0, 0, -0.1]) linear_extrude(lid_h+0.2) lever_slots(p);
            translate([0, 0, -0.1]) linear_extrude(lid_h-flex_t+0.1) lever_outline(p);
        }
        led_hole(xiao_led_l);
        led_hole(xiao_led_c);

        for (s = [-1, 1])
            translate([s3_cx + s*(lid_tongue_w/2+0.3) - 0.3, tongue_y0, -0.1])
                cube([0.6, lid_tongue_l+0.2, lid_h+0.2]);
        translate([s3_cx - lid_tongue_w/2, tongue_y0, -0.1])
            cube([lid_tongue_w, lid_tongue_l+0.2, lid_h-tongue_t+0.1]);
        grip_w = 6.4;
        for (dy = [-1.2, 0, 1.2])
            translate([s3_cx - grip_w/2, det_y+dy-0.35, lid_h-0.3]) cube([grip_w, 0.7, 0.45]);

        for (i = [0:vent_n-1])
            translate([s3_cx + (i-(vent_n-1)/2)*vent_pitch, vent_cy, -0.1])
                linear_extrude(lid_h+0.2) rotate(90) slot2d(vent_l, vent_w);
    }

    for (p = [xiao_btn_l, xiao_btn_r])
        translate([p[0], p[1], boss_bot]) cylinder(d1=2.2, d2=3.6, h=lid_h-flex_t-boss_bot+0.01);

    rt = lid_h - tongue_t + 0.01;
    r_scale = 1 + rt / lid_det_h;
    if (detent) extrude_x(s3_cx - lid_tongue_w/2 + 0.2, s3_cx + lid_tongue_w/2 - 0.2)
        polygon([[det_y-det_tip/2-det_front_run*r_scale, rt], [det_y+det_tip/2+det_rear_run*r_scale, rt],
                 [det_y+det_tip/2, -lid_det_h], [det_y-det_tip/2, -lid_det_h]]);

    // Symmetric front outward-angled wall-spring ribs (leaves lid underside 100% flat over BOTH FPC pockets!)
    both_sides()
        wall_spring_rib(s3_y0 + 1.6, s3_y0 + 12.2, -1.80, spring);
}

// ---------- DUAL-BOARD + POE + FPC ANTENNA MOCKUP ----------
module board_pcb() {
    translate([pcb_x0, pcb_y0, pcb_z]) cube([pcb_wid, pcb_len, pcb_thick]);
    translate([s3_x0, s3_y0, s3_z + 0.02]) cube([s3_wid, s3_len, s3_thick - 0.04]);
    translate([s3_x0 + 0.05, poe_y0, s3_top + poe_top_h - 2.60]) cube([poe_wid - 0.10, poe_len, 1.40]);
}

module board_metal() {
    translate([s3_cx - rj45_w/2, s3_y0 - rj45_over, s3_top + 0.02])
        cube([rj45_w, rj45_len + rj45_over, rj45_h - 0.02]);
    translate([s3_cx, s3_y0 - s3_usb_over, s3_z - s3_usb_h/2]) rotate([-90, 0, 0])
        linear_extrude(7.35) slot2d(s3_usb_w, s3_usb_h - 0.02);
    translate([s3_x0 + 0.02, s3_y0 + s3_btn_off_y - 2.1, s3_z - s3_btn_under_h])
        cube([2.4, 4.2, s3_btn_under_h - 0.02]);
    translate([s3_x0 + s3_wid - 2.42, s3_y0 + s3_btn_off_y - 2.1, s3_z - s3_btn_under_h])
        cube([2.4, 4.2, s3_btn_under_h - 0.02]);
    translate([s3_cx - s3_btn_span/2, s3_y0 + s3_btn_off_y, 2.85]) rotate([0, 90, 0])
        cylinder(d = 1.60, h = 0.80, $fn = 20);
    translate([s3_cx + s3_btn_span/2, s3_y0 + s3_btn_off_y, 2.85]) rotate([0, -90, 0])
        cylinder(d = 1.60, h = 0.80, $fn = 20);
    translate([s3_cx - s3_sd_cage_w/2, s3_y1 - s3_sd_cage_l, s3_z - s3_sd_under_h])
        cube([s3_sd_cage_w, s3_sd_cage_l, s3_sd_under_h - 0.02]);
    translate([s3_cx - 7.0, poe_y0 + 10.0, s3_top + 0.05])
        cube([14.0, 16.0, poe_top_h - 2.70]);
    translate([s3_x0 + 0.2, poe_y0 + 1.0, s3_top + poe_top_h - 1.20])
        cube([poe_wid - 0.4, poe_len - 2.0, 1.18]);

    translate([s3_cx, xiao_y1 + xiao_usb_over - 7.35, xiao_top + xiao_usb_h/2]) rotate([-90, 0, 0])
        linear_extrude(7.35) slot2d(xiao_usb_w, xiao_usb_h - 0.02);
    sh_x = pcb_x0 + pcb_wid - (xiao_shield_loc[0] + xiao_shield_loc[2]);
    sh_y = pcb_y0 + pcb_len - (xiao_shield_loc[1] + xiao_shield_loc[3]);
    translate([sh_x, sh_y, xiao_top]) cube([xiao_shield_loc[2], xiao_shield_loc[3], xiao_shield_loc[4]]);
    for (p = [xiao_btn_l, xiao_btn_r])
        translate([p[0] - 2.0, p[1] - 1.2, xiao_top]) cube([4.0, 2.4, 1.0]);
}

module board_heatshrink() {
    for (p = [xiao_btn_l, xiao_btn_r])
        translate([p[0], p[1], xiao_top]) cylinder(d=1.5, h=xiao_btn_cap_h);
    translate([s3_x0 + 1.5, poe_y1 + 2.0, s3_top + 0.02]) cube([6.0, 14.0, 0.50]);
}

module board_led() {
    for (p = [xiao_led_l, xiao_led_c])
        translate([p[0] - 0.4, p[1] - 0.5, xiao_top]) cube([0.8, 1.0, 0.4]);
}

module board_brass() {
    translate([xiao_ufl[0], xiao_ufl[1], xiao_top]) cylinder(d=2.0, h=1.8, $fn=24);
}

module board_fpc() {
    fpc_rx0 = out_w - wall - fpc_slot_w;
    translate([fpc_rx0 + fpc_slot_w - 0.35, fpc_y0 + 0.70, floor_h + 0.20])
        cube([0.25, ant_l, ant_w]);
}

module board_coax() {
    fpc_rx0 = out_w - wall - fpc_slot_w;
    p_fpc = [fpc_rx0 + 1.00, fpc_y0 + 0.70 + ant_l/2, floor_h + 0.20 + ant_w/2];
    p_top = [fpc_rx0 + 0.90, pcb_y0 + 8.50, xiao_top + 1.85];
    p_mid = [out_w - bay_x0 - xiao_pocket - 1.40, pcb_y0 + 8.50, xiao_top + 2.55];
    p_bck = [xiao_ufl[0], pcb_y0 + 7.20, xiao_top + 2.55];
    p_ufl = [xiao_ufl[0], xiao_ufl[1], xiao_top + 1.15];
    for (seg = [[p_fpc, p_top], [p_top, p_mid], [p_mid, p_bck], [p_bck, p_ufl]])
        hull() {
            translate(seg[0]) sphere(d=coax_d, $fn=16);
            translate(seg[1]) sphere(d=coax_d, $fn=16);
        }
}

module board() {
    color([0.10, 0.18, 0.15]) board_pcb();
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
else if (part == "both") { base(); translate([out_w + 5, 0, 0]) lid_print(); }
else if (part == "board_pcb") board_pcb();
else if (part == "board_fpc") board_fpc();
else if (part == "board_metal") board_metal();
else if (part == "board_brass") board_brass();
else if (part == "board_heatshrink") board_heatshrink();
else if (part == "board_coax") board_coax();
else if (part == "board_led") board_led();
else if (part == "assembled") {
    color([0.30, 0.33, 0.38, 0.60]) base();
    board();
    color([0.80, 0.95, 0.30, 0.75]) translate([0, 0, rb]) lid();
}
else if (part == "assembled_open") {
    color([0.30, 0.33, 0.38, 0.60]) base();
    board();
    color([0.80, 0.95, 0.30, 0.75]) translate([0, slide_s, rb + 6]) lid();
}
