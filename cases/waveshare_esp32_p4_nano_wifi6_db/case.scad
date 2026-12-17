// Waveshare ESP32-P4-NANO-WIFI6-DB Symmetric Dual-Pocket FPC Case
// Pure 2-part print ("base" + "lid", 100% supportless, 100% left-right symmetric outer box,
// dual FPC antenna side pockets, and compliant leaf-spring PCB retention fingers) following the
// device-case-design contract.
//
// Coordinate frame (top side of PCB facing +Z up, viewed from above — matches Waveshare's
// orthographic drawing ESP32-P4-NANO-WIFI6-DB-details-size.webp without mirroring):
//  - X = 0 .. 52.00 mm from left GPIO header edge (-X) to right GPIO header edge (+X)
//  - Y = 0 .. 50.00 mm from RJ45 / Vertical USB-A front edge (-Y) to USB-C / BOOT / RESET rear edge (+Y)
//
// Caliper measurements (user-measured on physical Waveshare ESP32-P4-NANO-WIFI6-DB):
//  - PCB outline & thickness: 52.00 x 50.00 x 1.64 mm
//  - Underside tallest protrusion: ~1.50 mm below PCB bottom (slim SMD microSD slot under LCD/CAM, 4R7 inductor,
//    and ~0.60 mm soldered header pin tips barely poking through)
//  - RJ45 Ethernet jack: 16.00 mm wide, 15.05 mm from PCB bottom (13.41 mm above PCB top), 0.80 mm overhang
//  - Vertical USB-A host port: 7.15 mm wide, 15.64 mm from PCB bottom (14.00 mm above PCB top), 2.00 mm overhang
//  - 2x13 GPIO & 4-pin PoE male pin headers: 10.00 mm from PCB bottom (8.36 mm above PCB top)
//  - USB-C receptacle: 8.95 mm wide, 4.80 mm from PCB bottom (3.16 mm above PCB top), 1.70 mm overhang
//  - BOOT & RESET right-angle edge buttons: 2.00 mm round grey stems actuating horizontally inward,
//    stem top 4.19 mm from PCB bottom (2.55 mm above PCB top -> stem center 1.55 mm above PCB top),
//    unpressed tip ~0.44 mm past PCB edge (~1.8 mm out of switch housing, recessed behind USB-C face)
//  - Included dual-band FPC antenna: 47.00 x 10.00 mm paddle, 1.13 mm coax

/* [Render] */
part = "both";   // ["both","base","lid","assembled","assembled_open","board"]
variant = "fpc"; // "fpc" = symmetric dual side-wall pockets for 47 x 10 mm dual-band FPC antenna
                 // "sma" = IPEX-4 -> SMA/RP-SMA bulkhead pigtail via rear 8.18 mm hex tunnel above BOOT & RESET

/* [ESP32-P4-NANO-WIFI6-DB Board] */
pcb_wid = 52.00;            // measured / Waveshare orthographic drawing (52.00 mm)
pcb_len = 50.00;            // measured / Waveshare orthographic drawing (50.00 mm)
pcb_thick = 1.64;           // measured: 1.64 mm
pcb_clr = 0.24;             // +0.24 mm/side nominal clearance (corner/mid leaf springs preload by 0.16 mm/side)
under_h = 2.10;             // clears ~1.50 mm underside SMD microSD slot / 4R7 inductor / solder tips by 0.60 mm

// Front (-Y) connectors: 100 Mbps RJ45 Ethernet + Vertical USB-A Host
rj45_xc = 14.02;            // orthographic center X from left PCB edge
rj45_w = 16.00;             // measured: 16.00 mm
rj45_len = 21.10;           // depth on PCB
rj45_h = 13.41;             // measured: 15.05 from PCB bottom - 1.64 PCB
rj45_over = 0.80;           // measured: ~0.80 mm overhang past front PCB edge

usba_xc = 26.88;            // orthographic center X from left PCB edge
usba_w = 7.15;              // measured: 7.15 mm across outer flange tabs (5.40 mm main shroud)
usba_len = 18.00;           // depth on PCB
usba_h = 14.00;             // measured: 15.64 from PCB bottom - 1.64 PCB (tallest component!)
usba_over = 2.00;           // measured: ~2.00 mm overhang past front PCB edge

// Rear (+Y) connectors, LED & horizontal buttons: USB-C + USER Red Power LED + BOOT & RESET
usbc_xc = 26.00;            // Waveshare drawing: centered (21.52 mm from both left & right edges)
usbc_w = 8.96;              // 52.00 - 2 * 21.52
usbc_h = 3.16;              // measured: 4.80 from PCB bottom - 1.64 PCB
usbc_over = 1.70;           // measured: ~1.70 mm overhang past rear PCB edge

led_pwr_loc = [33.23, 48.31]; // orthographic center of red USER power LED (0603)
led_d = 1.00;
led_d_top = 1.40;

btn_boot_x = 38.20;         // orthographic center X of BOOT stem
btn_reset_x = 44.26;        // orthographic center X of RESET stem
btn_d = 2.00;               // measured: 2.00 mm round button stem diameter
btn_top_h = 2.55;           // measured: 4.19 from PCB bottom - 1.64 PCB
btn_cz_off = btn_top_h - btn_d/2; // 1.55 mm above PCB top
btn_over = 0.44;            // orthographic overhang past rear PCB edge (recessed behind USB-C)

// Internal headers, shields & underside keepouts (for 3D interference verification & mockup)
pin_hdr_h = 8.36;           // measured: 10.00 from PCB bottom - 1.64 PCB
pin_tail_under = 0.60;      // soldered header pin tips barely poking below PCB bottom
sd_under_h = 1.45;          // slim SMD microSD card cage (~1.45 mm) on rear-left (-X, +Y) under LCD/CAM
c5_mod_loc = [31.00, 0.40, 15.50, 15.50, 0.78];     // ESP32-C5-MINI-1U module substrate PCB
c5_shield_h = 2.40;                                 // total shield top above carrier PCB
ipex_loc = [32.65, 2.05];                           // IPEX-4 (MHF4) center inside notched front-left corner
ipex_h = 1.60;
p4_qfn_loc = [24.84, 23.79, 10.20, 10.20, 1.10];

/* [FPC Antenna & Symmetric Side Pockets] */
ant_l = 47.00;              // measured: 47.00 mm long
ant_w = 10.00;              // measured: 10.00 mm wide
coax_d = 1.13;
div_w = 1.20;               // compliant inner divider walls between PCB bay and left/right pockets
fpc_slot_w = 2.30;          // symmetric left & right side pocket width on "fpc"
fpc_slot_l = ant_l + 1.60;  // 48.60 mm symmetric side pocket length

/* [SMA / RP-SMA Bulkhead Tunnel ("sma" variant, centered above BOOT & RESET)] */
sma_hex_af = 8.18;
sma_hex_depth = 2.50;
sma_web = 1.20;
sma_hole_d = 6.45;
sma_bx = (btn_boot_x + btn_reset_x) / 2; // 41.23 mm (centered directly above BOOT & RESET!)

/* [Enclosure] */
is_sma = (variant == "sma" || variant == "SMA");
side_slot_w = is_sma ? 0.85 : fpc_slot_w; // "sma" slims unused FPC side pockets down to 0.85 mm spring flex gaps!
wall = 1.60;                // left & right outer side walls
wall_f = 2.20;              // front wall (protects 2.00 mm USB-A overhang flush inside y = 0)
wall_r = is_sma ? (sma_hex_depth + sma_web) : 2.40; // 3.70 mm reinforced rear bulkhead wall on "sma"
floor_h = 1.20;
top_clr = 0.30;             // clearance above tallest component (14.00 mm USB-A)
lid_over = 0.90;
lid_h = 1.60;
front_gap = 0.10;
det_h = 0.85;
det_tip = 0.40;

/* [Vent Grille] */
vent_n = 7;
vent_w = 1.60;
vent_l = 8.40;
vent_pitch = 3.20;

/* [Lid slide] */
slide_s = 2.40;
tab_len = 1.80;
tab_offs = [5, 22, 39];
gd = 0.70;
gv = 0.30;
tc = 0.18;
gap_clr = 0.25;

$fn = 40;

// ---------- DERIVED COORDINATES (100% Symmetric Outer Box) ----------
pcb_in_w = pcb_wid + 2*pcb_clr;                 // 52.48 mm center PCB bay
in_w = pcb_in_w + 2*(div_w + side_slot_w);      // 59.48 mm ("fpc") / 56.58 mm ("sma") interior width under lid
out_w = in_w + 2*wall;                          // 62.68 mm ("fpc") / 59.78 mm ("sma") symmetric outer width
cx = out_w / 2;                                 // box, PCB & USB-C centerline

bay_x0 = wall + side_slot_w + div_w;            // inner face of left divider wall
pcb_x0 = bay_x0 + pcb_clr;                      // left edge of PCB
pcb_x1 = pcb_x0 + pcb_wid;                      // right edge of PCB

pcb_y0 = wall_f + pcb_clr;                      // 2.44 mm front edge of PCB
pcb_y1 = pcb_y0 + pcb_len;                      // 52.44 mm rear edge of PCB
cavity_y1 = pcb_y1 + pcb_clr;                   // 52.68 mm inner face of rear wall
out_l = cavity_y1 + wall_r;                     // 55.08 mm ("fpc") / 56.38 mm ("sma") total outer length

pcb_z = floor_h + under_h;                      // 3.30 mm PCB bottom Z
pcb_top = pcb_z + pcb_thick;                    // 4.94 mm PCB top Z
comp_h = usba_h + top_clr;                      // 14.30 mm interior height above PCB top
rb = pcb_top + comp_h;                          // 19.24 mm lid underside Z
total_h = rb + lid_h;                           // 20.84 mm total outer height
sma_cz = 13.35;                                 // centered between BOOT/RESET tabs (7.84) & lid seam (19.24)!

fpc_y0 = (out_l - fpc_slot_l) / 2;              // 3.24 mm
fpc_y1 = fpc_y0 + fpc_slot_l;                   // 51.84 mm

front_cut = wall_f - lid_over;                  // 1.30 mm
lid_y0 = front_cut + front_gap;                 // 1.40 mm

function bx(x) = pcb_x0 + x;
function by(y) = pcb_y0 + y;

led_pwr = [bx(led_pwr_loc[0]), by(led_pwr_loc[1])];
ipex_pt = [bx(ipex_loc[0]), by(ipex_loc[1])];
sma_wx  = bx(sma_bx);

echo(str("OUTER (", variant, "): ", out_w, " x ", out_l, " x ", total_h, " mm"));

module rounded_box(w, l, h, r) {
    hull() for (x = [r, w-r], y = [r, l-r]) translate([x, y, 0]) cylinder(r=r, h=h);
}
module extrude_y(y0, y1) { translate([0, y1, 0]) rotate([90, 0, 0]) linear_extrude(y1 - y0, convexity = 10) children(); }
module extrude_x(x0, x1) { translate([x0, 0, 0]) rotate([90, 0, 90]) linear_extrude(x1 - x0, convexity = 10) children(); }
module both_sides() { children(); translate([out_w, 0, 0]) mirror([1, 0, 0]) children(); }
module slot2d(w, h) { hull() for (s = [-1, 1]) translate([s*(w-h)/2, 0]) circle(d=h); }
module rrect2d(w, h, r) { offset(r=r) square([w-2*r, h-2*r], center=true); }
module hex_flat_top(af) { circle(r = af / sqrt(3), $fn = 6); }

// Spring finger Y ranges along BOTH left and right inner divider walls:
//  - Front corner spring finger: y = pcb_y0 + 1.00 .. pcb_y0 + 4.80 (bare corner mounting pad, snaps over top + preloads edge)
//  - Mid-span tension spring finger: y = pcb_y0 + 22.20 .. pcb_y0 + 27.80 (lateral edge-tension spring + bottom ledge)
//  - Rear corner spring finger: y = pcb_y0 + 45.45 .. pcb_y0 + 49.05 (bare corner mounting pad, snaps over top + preloads edge)
spring_f_y = [pcb_y0 + 1.00, pcb_y0 + 4.80];
spring_m_y = [pcb_y0 + 22.20, pcb_y0 + 27.80];
spring_r_y = [pcb_y0 + 45.45, pcb_y0 + 49.05];

// Rear-wall horizontal XY-perimeter cantilever levers for BOOT (hinged left) & RESET (hinged right):
btn_boot_wx  = bx(btn_boot_x);
btn_reset_wx = bx(btn_reset_x);
btn_cz       = pcb_top + btn_cz_off;            // 1.55 mm above PCB top
btn_lev_t    = 0.90;                            // outer flex beam thickness (2+ perimeters in XY)
btn_lev_h    = is_sma ? (btn_cz + 1.35) : (btn_cz + 1.85); // rises straight from z = 0 bed (zero mid-air bridging!)
btn_slot_w   = 0.60;
// BOOT lever: hinged at bx(32.41) (clear of USB-C counterbore at bx(32.00)), free tip at bx(39.91)
boot_x_hinge = bx(32.41);
boot_x_tip   = bx(39.91);
// RESET lever: hinged at bx(51.81), free tip at bx(42.61) (leaves 1.50 mm solid rear-wall pillar between tips!)
reset_x_tip   = bx(42.61);
reset_x_hinge = bx(51.81);

// ---------- BASE ----------
module base() {
    difference() {
        rounded_box(out_w, out_l, total_h, 1.4);

        // 1. Center PCB & components cavity (x = bay_x0 .. out_w - bay_x0, y = wall_f .. cavity_y1)
        translate([bay_x0, wall_f, floor_h])
            cube([pcb_in_w, cavity_y1 - wall_f, total_h]);

        // 2. Symmetric Left & Right side pockets ("fpc") or compact spring-flex pockets ("sma")
        both_sides() {
            if (!is_sma) {
                // 48.60 x 2.30 mm vertical side pocket for 47 x 10 mm dual-band FPC antenna
                translate([wall, fpc_y0, floor_h])
                    cube([side_slot_w, fpc_slot_l, total_h]);
            }

            // Relief slits + 45-deg supportless gothic-arch bridges around all 3 leaf-spring fingers per side
            for (rng = [spring_f_y, spring_m_y, spring_r_y]) {
                y_a = rng[0]; y_b = rng[1]; cw = y_b - y_a; cs = 0.60;
                cz_top = pcb_top + 2.15;
                if (is_sma) {
                    // Localized 0.85 mm flex-relief pocket behind each leaf-spring finger (+ 45-deg arch roof)
                    translate([wall, y_a - cs, floor_h])
                        cube([side_slot_w, cw + 2*cs, cz_top - floor_h + 0.40]);
                    extrude_x(wall - 0.02, bay_x0 - div_w + 0.02)
                        polygon([[y_a - cs, cz_top], [y_b + cs, cz_top],
                                 [y_b + cs, cz_top + 0.40], [y_a + cw/2, cz_top + 0.40 + (cw/2 + cs)],
                                 [y_a - cs, cz_top + 0.40]]);
                }
                translate([bay_x0 - div_w - 0.15, y_a - cs, floor_h])
                    cube([div_w + 0.30, cs, cz_top - floor_h + 0.40]);
                translate([bay_x0 - div_w - 0.15, y_b, floor_h])
                    cube([div_w + 0.30, cs, cz_top - floor_h + 0.40]);
                extrude_x(bay_x0 - div_w - 0.15, bay_x0 + 0.15)
                    polygon([[y_a - cs, cz_top], [y_b + cs, cz_top],
                             [y_b + cs, cz_top + 0.40], [y_a + cw/2, cz_top + 0.40 + (cw/2 + cs)],
                             [y_a - cs, cz_top + 0.40]]);
            }

            if (!is_sma) {
                // Lower inner divider wall top to rb - 3.60 mm across the pocket length, plus a smooth low
                // coax saddle (z = pcb_top + 2.15 mm) between the front and mid spring fingers so the 1.13 mm
                // coax arcs naturally from the front-right corner into either FPC pocket clear of GPIO pins.
                translate([bay_x0 - div_w - 0.10, fpc_y0, rb - 3.60])
                    cube([div_w + 0.20, fpc_slot_l, total_h]);
                saddle_y0 = spring_f_y[1] + 0.85;
                saddle_y1 = spring_m_y[0] - 0.85;
                translate([bay_x0 - div_w - 0.10, saddle_y0, pcb_top + 2.15])
                    cube([div_w + 0.20, saddle_y1 - saddle_y0, total_h]);
            }

            // Shallow top clearance near the lid underside for the anti-rattle lid spring ribs
            rib_slot_w = max(side_slot_w, 1.55);
            translate([wall - 0.05, wall_f, rb - 2.30])
                cube([rib_slot_w + 0.10, cavity_y1 - wall_f, total_h]);
        }

        // 3. Lid space above rb across full symmetric interior width
        translate([wall, front_cut, rb]) cube([in_w, out_l, 10]);

        // 4. Per-tab blind rail pockets + vertical drop-in slots on outer left & right walls
        both_sides() for (o = tab_offs) {
            extrude_y(lid_y0+o-0.15, lid_y0+o+slide_s+tab_len+gap_clr)
                polygon([[wall+0.01, rb], [wall-gd, rb], [wall-gd, rb+gv], [wall+0.01, rb+gv+gd+0.01]]);
            translate([wall-gd-0.01, lid_y0+o+slide_s-gap_clr, rb])
                cube([gd+0.02, tab_len+2*gap_clr, 10]);
        }

        // 5. Over-the-wall rear detent outer closing ramp
        extrude_x(wall, out_w-wall)
            polygon([[out_l-det_h, rb+0.01], [out_l+0.1, rb+0.01], [out_l+0.1, rb-det_h-0.1]]);

        // 6. Front (-Y) 100 Mbps RJ45 Ethernet opening + top latch-clip release notch
        rj_wx = bx(rj45_xc);
        rj_open_w = rj45_w + 0.60;              // 16.60 mm (preserves beefy 1.45 mm divider pillar next to USB-A!)
        rj_open_h = rj45_h + 0.65;              // 14.06 mm
        rj_cz = pcb_top + rj45_h/2 + 0.08;
        translate([rj_wx, -0.10, rj_cz]) rotate([-90, 0, 0])
            linear_extrude(wall_f + 0.35) rrect2d(rj_open_w, rj_open_h, 0.50);
        translate([rj_wx - 3.60, -0.10, pcb_top + rj45_h - 0.30])
            cube([7.20, 1.05, 1.35]);

        // 7. Front (-Y) Vertical USB-A Host port opening (stepped: 6.10 mm inner shroud + 7.55 mm front flange pocket)
        ua_wx = bx(usba_xc);
        ua_body_w = 5.40 + 0.70;                // 6.10 mm inner shroud clearance
        ua_mouth_w = usba_w + 0.45;             // 7.60 mm front mouth pocket (y = 0 .. 1.55 mm)
        ua_open_h = usba_h + 0.46;              // 14.46 mm (keeps unbroken top front rim!)
        ua_cz = pcb_top + usba_h/2 - 0.05;
        translate([ua_wx, -0.10, ua_cz]) rotate([-90, 0, 0])
            linear_extrude(wall_f + 0.35) rrect2d(ua_body_w, ua_open_h, 0.45);
        translate([ua_wx, -0.10, ua_cz]) rotate([-90, 0, 0])
            linear_extrude(1.65) rrect2d(ua_mouth_w, ua_open_h, 0.45);

        // 8. Rear (+Y) USB-C stadium opening + outer plug counterbore (clean flat inner wall!)
        uc_wx = bx(usbc_xc);                    // (= cx!)
        uc_cz = pcb_top + usbc_h/2;
        usbc_cbore = wall_r - 1.75;             // 0.65 mm on "fpc", 1.95 mm on "sma" (keeps identical 1.75 mm bezel!)
        translate([uc_wx, cavity_y1 - 0.25, uc_cz]) rotate([-90, 0, 0])
            linear_extrude(wall_r + 0.50) slot2d(usbc_w + 0.70, usbc_h + 0.70);
        // Outer stadium counterbore (12.0 x 5.5 mm) so the 1.70 mm overhanging USB-C face sits flush
        translate([uc_wx, out_l - usbc_cbore, uc_cz]) rotate([-90, 0, 0])
            linear_extrude(usbc_cbore + 0.10) slot2d(12.00, 5.50);

        // 8b. Reinforced SMA / RP-SMA bulkhead tunnel ("sma" variant, centered directly above BOOT & RESET!)
        if (is_sma) {
            translate([sma_wx, out_l - sma_web - 0.10, sma_cz]) rotate([-90, 0, 0])
                cylinder(d = sma_hole_d, h = sma_web + 0.30);
            translate([sma_wx, out_l - sma_web, sma_cz]) rotate([90, 0, 0])
                linear_extrude(sma_hex_depth + 0.10) hex_flat_top(sma_hex_af);
            hull() {
                translate([sma_wx, out_l - wall_r + 0.35, sma_cz]) rotate([90, 0, 0])
                    linear_extrude(0.02) hex_flat_top(sma_hex_af);
                translate([sma_wx, out_l - wall_r - 0.05, sma_cz]) rotate([90, 0, 0])
                    linear_extrude(0.02) hex_flat_top(sma_hex_af + 0.60);
            }
        }

        // 9. Rear (+Y) horizontal XY-perimeter cantilever button cutouts for BOOT & RESET
        //    (print upright from z = 0 with a 0.75 mm floor U-slot around the moving lever & T-peg and a
        //    45-deg self-supporting roof, leaving a thick solid rear-wall beam above them!)
        peg_cut_h = btn_cz + 1.15;              // clears 2.00 mm button stem top (btn_cz + 1.00) by 0.15 mm
        for (rng_x = [[boot_x_hinge, boot_x_tip + btn_slot_w],
                      [reset_x_tip - btn_slot_w, reset_x_hinge]]) {
            cx0 = rng_x[0]; cx1 = rng_x[1];
            if (is_sma) {
                // Stepped clearance on 3.70 mm rear bulkhead wall so roof stays compact below SMA hex pocket:
                y_split = out_l - btn_lev_t - 0.50;
                translate([cx0, cavity_y1 - 0.35, -0.10])
                    cube([cx1 - cx0, y_split - (cavity_y1 - 0.35) + 0.10, peg_cut_h + 0.10]);
                extrude_x(cx0, cx1)
                    polygon([[cavity_y1 - 0.05, peg_cut_h - 0.02],
                             [y_split + 0.10, peg_cut_h - 0.02],
                             [(cavity_y1 + y_split)/2, peg_cut_h + (y_split - cavity_y1)/2 + 0.05]]);
                translate([cx0, y_split, -0.10])
                    cube([cx1 - cx0, (out_l + 0.15) - y_split, btn_lev_h + 0.10]);
                extrude_x(cx0, cx1)
                    polygon([[y_split - 0.05, btn_lev_h - 0.02],
                             [out_l + 0.05, btn_lev_h - 0.02],
                             [(y_split + out_l)/2, btn_lev_h + (out_l - y_split)/2 + 0.05]]);
            } else {
                translate([cx0, cavity_y1 - 0.35, -0.10])
                    cube([cx1 - cx0, (out_l + 0.15) - (cavity_y1 - 0.35), btn_lev_h + 0.10]);
                extrude_x(cx0, cx1)
                    polygon([[cavity_y1 - 0.05, btn_lev_h - 0.02],
                             [out_l + 0.05, btn_lev_h - 0.02],
                             [(cavity_y1 + out_l)/2, btn_lev_h + wall_r/2 + 0.05]]);
            }
        }
    }

    // --- SYMMETRIC CRADLE LEDGES + 6 COMPLIANT LEAF-SPRING TENSION & SNAP FINGERS ---
    corner_lp = pcb_clr + 1.10;                 // 1.34 mm ledge at bare corners (supports 1.10 mm of PCB)
    mid_lp    = pcb_clr + 0.72;                 // 0.96 mm ledge at mid-span (clears 1.31 mm header solder tails by 0.59 mm!)
    spring_pre = 0.16;                          // 0.16 mm/side active inward spring squeeze on PCB edge (0.32 mm total!)

    both_sides() {
        // Fixed front & rear corner support ledges + bonded Y-stop blocks (lock PCB fore-and-aft!)
        extrude_y(wall_f, spring_f_y[0] - 0.65)
            polygon([[bay_x0-0.01, pcb_z-corner_lp], [bay_x0+corner_lp, pcb_z], [bay_x0-0.01, pcb_z]]);
        extrude_y(wall_f, pcb_y0 - 0.02)
            polygon([[bay_x0-0.01, floor_h], [bay_x0+corner_lp, floor_h],
                     [bay_x0+corner_lp, pcb_top+0.90], [bay_x0-0.01, pcb_top+0.90]]);

        extrude_y(spring_r_y[1] + 0.65, cavity_y1)
            polygon([[bay_x0-0.01, pcb_z-corner_lp], [bay_x0+corner_lp, pcb_z], [bay_x0-0.01, pcb_z]]);
        extrude_y(pcb_y1 + 0.02, cavity_y1)
            polygon([[bay_x0-0.01, floor_h], [bay_x0+corner_lp, floor_h],
                     [bay_x0+corner_lp, pcb_top+0.90], [bay_x0-0.01, pcb_top+0.90]]);

        // Front & Rear compliant corner leaf-spring fingers (bottom ledge + inward tension pad + top snap hook):
        for (rng = [spring_f_y, spring_r_y]) {
            extrude_y(rng[0] + 0.06, rng[1] - 0.06) {
                // 45-deg bottom cradle ledge on spring finger
                polygon([[bay_x0-0.01, pcb_z-corner_lp], [bay_x0+corner_lp, pcb_z], [bay_x0-0.01, pcb_z]]);
                // Active lateral spring-tension pad squeezing PCB edge (z = pcb_z+0.12 .. pcb_top-0.08)
                polygon([[bay_x0-0.01, pcb_z+0.05],
                         [bay_x0+pcb_clr+spring_pre, pcb_z+0.25],
                         [bay_x0+pcb_clr+spring_pre, pcb_top-0.12],
                         [bay_x0-0.01, pcb_top+0.04]]);
                // 45-deg top snap hook over bare corner PCB pad (0.38 mm overlap over PCB edge)
                polygon([[bay_x0-0.01, pcb_top+0.06],
                         [bay_x0+pcb_clr+0.38, pcb_top+0.06],
                         [bay_x0+pcb_clr+0.46, pcb_top+0.24],
                         [bay_x0-0.01, pcb_top+1.75]]);
            }
        }

        // Mid-span compliant lateral tension spring finger (bottom ledge + inward PCB-edge spring pad, no top hook
        // so it clears the pre-soldered 2x13 GPIO header plastic housing above pcb_top!)
        extrude_y(spring_m_y[0] + 0.06, spring_m_y[1] - 0.06) {
            polygon([[bay_x0-0.01, pcb_z-mid_lp], [bay_x0+mid_lp, pcb_z], [bay_x0-0.01, pcb_z]]);
            polygon([[bay_x0-0.01, pcb_z+0.05],
                     [bay_x0+pcb_clr+spring_pre, pcb_z+0.25],
                     [bay_x0+pcb_clr+spring_pre, pcb_top-0.12],
                     [bay_x0-0.01, pcb_top-0.02]]);
        }
    }

    // --- REAR (+Y) PRINT-IN-PLACE HORIZONTAL CANTILEVER BUTTON LEVERS & T-PEGS (BOOT & RESET) ---
    // Unpressed button stem tips sit at y = pcb_y1 + btn_over = 52.88 mm; peg nose sits at y = 53.10 mm
    // (0.22 mm rest air gap so the PCB drops in cleanly with zero rubbing!).
    peg_nose_y = pcb_y1 + btn_over + 0.22;      // 53.10 mm
    peg_z0 = btn_cz - 0.72;                     // 7.53 mm
    peg_z1 = btn_cz + 0.72;                     // 8.97 mm
    lev_y_outer = out_l;
    lev_y_inner = out_l - btn_lev_t;            // 54.18 mm

    // BOOT horizontal cantilever (hinged at boot_x_hinge = 37.75, tip at boot_x_tip = 45.25, peg at btn_boot_wx = 43.54)
    translate([boot_x_hinge - 0.05, lev_y_inner, 0])
        cube([boot_x_tip - boot_x_hinge + 0.05, btn_lev_t, btn_lev_h]);
    translate([btn_boot_wx, lev_y_outer - 0.02, btn_cz]) rotate([-90, 0, 0])
        cylinder(d1 = 2.6, d2 = 1.6, h = 0.45, $fn = 24);
    hull() {
        translate([btn_boot_wx - 1.30, lev_y_inner, 0]) cube([2.60, 0.05, peg_z1]);
        translate([btn_boot_wx - 0.75, peg_nose_y + 0.22, 0]) cube([1.50, 0.05, peg_z1]);
    }
    extrude_x(btn_boot_wx - 0.75, btn_boot_wx + 0.75)
        polygon([[peg_nose_y, peg_z0], [peg_nose_y + 0.26, peg_z0 - 0.24],
                 [peg_nose_y + 0.26, peg_z1], [peg_nose_y, peg_z1]]);

    // RESET horizontal cantilever (hinged at reset_x_hinge = 57.15, tip at reset_x_tip = 47.95, peg at btn_reset_wx = 49.60)
    translate([reset_x_tip, lev_y_inner, 0])
        cube([reset_x_hinge - reset_x_tip + 0.05, btn_lev_t, btn_lev_h]);
    translate([btn_reset_wx, lev_y_outer - 0.02, btn_cz]) rotate([-90, 0, 0])
        cylinder(d1 = 2.6, d2 = 1.6, h = 0.45, $fn = 24);
    hull() {
        translate([btn_reset_wx - 1.30, lev_y_inner, 0]) cube([2.60, 0.05, peg_z1]);
        translate([btn_reset_wx - 0.75, peg_nose_y + 0.22, 0]) cube([1.50, 0.05, peg_z1]);
    }
    extrude_x(btn_reset_wx - 0.75, btn_reset_wx + 0.75)
        polygon([[peg_nose_y, peg_z0], [peg_nose_y + 0.26, peg_z0 - 0.24],
                 [peg_nose_y + 0.26, peg_z1], [peg_nose_y, peg_z1]]);
}

// ---------- DROP-AND-SLIDE LID ----------
module led_hole(p) {
    translate([p[0], p[1], -0.1]) cylinder(d1=led_d, d2=led_d_top, h=lid_h+0.2);
}

lid_tongue_w = 10.00;           // centered on cx = 31.34 (leaves 1.13 mm solid web to USER power LED at x = 38.57!)
lid_tongue_l = 14.00;
tongue_t = 1.00;
lid_det_h = 1.35;               // proven tall detent catch across SlapRF cases
det_rear_run = 0.70;            // steep ~62.6-deg locking flank
det_front_run = 1.35;           // 45-deg closing ramp
lid_det_pre = 0.25;
lid_tc = 0.12;
rib_pre = 0.18;

det_y = out_l - wall_r + lid_det_pre - det_tip/2 - det_rear_run;
tongue_y0 = out_l - lid_tongue_l;
vent_cy = by(p4_qfn_loc[1] + p4_qfn_loc[3]/2); // aligned directly over ESP32-P4 SoC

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
    difference() {
        union() {
            translate([wall+0.12, lid_y0, 0]) cube([in_w-0.24, out_l-lid_y0, lid_h]);
            both_sides() for (o = tab_offs)
                extrude_y(lid_y0+o, lid_y0+o+tab_len)
                    polygon([[wall-(gd-lid_tc), 0], [wall+0.5, 0],
                             [wall+0.5, 0.5+gd+gv-lid_tc-0.04], [wall-(gd-lid_tc), gv-0.04]]);
        }

        // Red USER power LED window
        led_hole(led_pwr);

        // Centered over-the-wall rear snap detent tongue + thumb grip grooves
        for (s = [-1, 1])
            translate([cx + s*(lid_tongue_w/2+0.3) - 0.3, tongue_y0, -0.1])
                cube([0.6, lid_tongue_l+0.2, lid_h+0.2]);
        translate([cx - lid_tongue_w/2, tongue_y0, -0.1])
            cube([lid_tongue_w, lid_tongue_l+0.2, lid_h-tongue_t+0.1]);
        grip_w = 6.4;
        for (dy = [-1.2, 0, 1.2])
            translate([cx - grip_w/2, det_y+dy-0.35, lid_h-0.3]) cube([grip_w, 0.7, 0.45]);

        // Jeep-style vertical stadium vent grille directly over ESP32-P4
        for (i = [0:vent_n-1])
            translate([cx + (i-(vent_n-1)/2)*vent_pitch, vent_cy, -0.1])
                linear_extrude(lid_h+0.2) rotate(90) slot2d(vent_l, vent_w);
    }

    // Over-the-wall positive snap detent wedge
    rt = lid_h - tongue_t + 0.01;
    r_scale = 1 + rt / lid_det_h;
    if (detent) extrude_x(cx - lid_tongue_w/2 + 0.2, cx + lid_tongue_w/2 - 0.2)
        polygon([[det_y-det_tip/2-det_front_run*r_scale, rt], [det_y+det_tip/2+det_rear_run*r_scale, rt],
                 [det_y+det_tip/2, -lid_det_h], [det_y-det_tip/2, -lid_det_h]]);

    // Symmetric outward-angled anti-rattle side leaf-spring ribs (shallow -1.65 mm drop clears the 10 mm FPC
    // antenna standing on floor_h = 1.20 .. 11.20 mm inside either side pocket by > 8 mm!)
    both_sides() {
        wall_spring_rib(lid_y0 + 10.5, lid_y0 + 20.5, -1.65, spring);
        wall_spring_rib(lid_y0 + 29.0, lid_y0 + 39.0, -1.65, spring);
    }
}

// ---------- BOARD + FPC ANTENNA MOCKUP ----------
function bez3(p0, p1, p2, p3, t) =
    pow(1-t,3)*p0 + 3*pow(1-t,2)*t*p1 + 3*(1-t)*pow(t,2)*p2 + pow(t,3)*p3;

module coax_curve(p0, p1, p2, p3, d = coax_d, n = 26) {
    for (i = [0:n-1]) hull() {
        translate(bez3(p0, p1, p2, p3, i/n)) sphere(d = d, $fn = 18);
        translate(bez3(p0, p1, p2, p3, (i+1)/n)) sphere(d = d, $fn = 18);
    }
}

module rod_seg(a, b, d1, d2) {
    v = b - a; L = norm(v);
    if (L > 0.001)
        translate(a) rotate([0, acos(v[2]/L), atan2(v[1], v[0])]) cylinder(d1 = d1, d2 = d2, h = L, $fn = 22);
}

// Derived FPC / SMA & IPEX-4 coax spline geometry:
fpc_rx0     = out_w - wall - side_slot_w;           // inner face of right side pocket
fpc_thick   = 0.26;
fpc_inner_x = out_w - wall - 0.44;                  // inner (-X) copper-pad face of FPC paddle
fpc_ay0     = fpc_y0 + (fpc_slot_l - ant_l)/2;
fpc_ym      = fpc_ay0 + ant_l/2;                    // longitudinal center feed of FPC paddle
fpc_az0     = floor_h + 4.80;                       // 6.00 mm (lifts 10 mm FPC dipole above PCB ground plane!)
fpc_zm      = fpc_az0 + ant_w/2;                    // 11.00 mm vertical center of 10 mm FPC paddle

c5_mod_top  = pcb_top + 0.02 + c5_mod_loc[4];       // top of ESP32-C5-MINI-1U substrate PCB
ipex_plug_z = c5_mod_top + 0.90;                    // center of snapped-on right-angle IPEX-4 plug
ipex_plug_c = [ipex_pt[0], ipex_pt[1], ipex_plug_z];
ipex_dir    = [0.866, -0.500, 0.160];               // exits front-left shield notch cleanly into front margin
ipex_boot_p = ipex_plug_c + 1.45 * ipex_dir;        // tip of tapered gold IPEX-4 crimp ferrule

// Shared first waypoint in front of C5 RF shield, plus variant-specific C1 Bezier waypoints:
coax_w1_p   = [bx(41.50), by(0.64), pcb_top + 2.95];
coax_w1_t   = [1.00, 0.04, 0.18];
// "fpc" variant: crosses lowered divider-wall saddle into right FPC pocket center feed
coax_w2_p   = [fpc_rx0 + 0.85, by(11.60), pcb_top + 4.10];
coax_w2_t   = [0.16, 1.00, 0.24];
coax_end_p  = [fpc_inner_x - 0.58, fpc_ym - 2.15, fpc_zm + 0.20];
// "sma" variant: sweeps up into open corridor between RTC JST and right 2x13 GPIO into SMA heatshrink sleeve
hs_p0       = [sma_wx, out_l - sma_web - 1.80, sma_cz];
hs_p1       = [sma_wx, out_l - sma_web - 6.60, sma_cz - 0.50];
hs_p2       = [sma_wx, out_l - sma_web - 8.20, sma_cz - 0.68];
hs_p3       = [sma_wx, out_l - sma_web - 11.40, sma_cz - 1.02];
sma_w2_p    = [bx(45.20), by(13.50), pcb_top + 5.40];
sma_w2_t    = [-0.14, 0.98, 0.14];

module board_pcb() {
    translate([pcb_x0, pcb_y0, pcb_z]) cube([pcb_wid, pcb_len, pcb_thick]);
    // Onboard ESP32-C5-MINI-1U module substrate PCB (exposes notched front-left corner under IPEX-4)
    translate([bx(c5_mod_loc[0]), by(c5_mod_loc[1]), pcb_top + 0.02])
        cube([c5_mod_loc[2], c5_mod_loc[3], c5_mod_loc[4]]);
}

module board_metal() {
    // Front (-Y) 100 Mbps RJ45 Ethernet jack
    translate([bx(rj45_xc) - rj45_w/2, pcb_y0 - rj45_over, pcb_top + 0.02])
        cube([rj45_w, rj45_len + rj45_over, rj45_h - 0.02]);

    // Front (-Y) Vertical USB-A host port (5.40 mm main shroud + 7.15 mm front mouth flange)
    translate([bx(usba_xc) - 5.40/2, pcb_y0 - usba_over + 0.90, pcb_top + 0.02])
        cube([5.40, usba_len + usba_over - 0.90, usba_h - 0.02]);
    translate([bx(usba_xc) - usba_w/2, pcb_y0 - usba_over, pcb_top + 0.02])
        cube([usba_w, 0.95, usba_h - 0.02]);

    // Rear (+Y) USB-C receptacle
    translate([bx(usbc_xc), pcb_y1 + usbc_over - 7.35, pcb_top + usbc_h/2]) rotate([-90, 0, 0])
        linear_extrude(7.35) slot2d(usbc_w, usbc_h - 0.02);

    // ESP32-C5-MINI-1U RF shield can with stepped L-chamfer front-left (-X, -Y) corner notch exposing IPEX-4
    translate([0, 0, c5_mod_top])
        linear_extrude(c5_shield_h - c5_mod_loc[4] - 0.02)
            polygon([[bx(35.15), by(1.55)],
                     [bx(45.85), by(1.55)],
                     [bx(45.85), by(15.35)],
                     [bx(31.65), by(15.35)],
                     [bx(31.65), by(4.15)],
                     [bx(34.45), by(4.15)],
                     [bx(35.15), by(3.45)]]);

    // BOOT & RESET right-angle switch housings + 2.00 mm round grey stems
    for (sx = [btn_boot_x, btn_reset_x]) {
        translate([bx(sx) - 2.25, pcb_y1 - 3.20, pcb_top + 0.02])
            cube([4.50, 3.00, 2.55]);
        translate([bx(sx), pcb_y1 - 0.40, btn_cz]) rotate([-90, 0, 0])
            cylinder(d = btn_d, h = 0.40 + btn_over, $fn = 24);
    }

    // Flush silver solder fillets on the FPC antenna center feed pads ("fpc" variant only)
    if (!is_sma) intersection() {
        union() {
            translate([fpc_inner_x - 0.04, fpc_ym - 1.15, fpc_zm + 0.20])
                scale([0.58, 1.18, 0.84]) sphere(d = 2.25, $fn = 24);
            translate([fpc_inner_x - 0.04, fpc_ym + 1.08, fpc_zm + 0.20])
                scale([0.50, 0.95, 0.76]) sphere(d = 1.64, $fn = 24);
        }
        translate([fpc_inner_x - 2.00, fpc_ym - 4.00, fpc_zm - 3.00])
            cube([2.12, 8.00, 6.00]);
    }

    // Underside slim SMD microSD card cage (~1.45 mm, on rear-left -X/+Y under LCD/CAM MIPI connectors!)
    translate([bx(6.95), pcb_y1 - 12.00, pcb_z - sd_under_h])
        cube([11.50, 11.80, sd_under_h - 0.02]);

    // Underside silver solder fillets (~0.60 mm) under the 2x13 left & right GPIO headers + 4-pin PoE header
    for (side_x = [1.47, 4.01, 52.00 - 4.01, 52.00 - 1.47])
        for (i = [0:12]) {
            py = 13.20 + i * 2.54;
            translate([bx(side_x), by(py), pcb_z - pin_tail_under])
                cylinder(d1 = 0.50, d2 = 1.15, h = pin_tail_under - 0.01, $fn = 14);
        }
    for (i = [0:3])
        translate([bx(26.25 + i * 2.54), by(20.38), pcb_z - pin_tail_under])
            cylinder(d1 = 0.50, d2 = 1.15, h = pin_tail_under - 0.01, $fn = 14);
}

module board_brass() {
    // IPEX-4 (MHF4) gold SMD receptacle inside notched ESP32-C5-MINI-1U corner + snapped-on right-angle plug
    for (dy = [-0.95, 0.55])
        translate([ipex_pt[0] - 1.05, ipex_pt[1] + dy, c5_mod_top])
            cube([2.10, 0.40, 0.10]);
    translate([ipex_pt[0], ipex_pt[1], c5_mod_top]) cylinder(d = 1.65, h = 0.62, $fn = 24);
    // Mated gold right-angle IPEX-4 plug cap + tapered crimp ferrule
    translate([ipex_pt[0], ipex_pt[1], c5_mod_top + 0.48]) cylinder(d = 1.82, h = 0.68, $fn = 24);
    translate(ipex_plug_c) sphere(d = 1.66, $fn = 22);
    rod_seg(ipex_plug_c, ipex_boot_p, 1.54, 1.32);

    if (is_sma) {
        // SMA / RP-SMA brass bulkhead jack, internal anti-spin hex flange, threaded barrel, center pin & outer nut
        translate([sma_wx, out_l - sma_web, sma_cz]) rotate([90, 0, 0])
            linear_extrude(1.85) hex_flat_top(7.98);
        difference() {
            translate([sma_wx, out_l - sma_web, sma_cz]) rotate([-90, 0, 0]) cylinder(d = 6.15, h = 6.00);
            translate([sma_wx, out_l - sma_web + 3.80, sma_cz]) rotate([-90, 0, 0]) cylinder(d = 4.30, h = 2.50);
        }
        translate([sma_wx, out_l - sma_web + 3.60, sma_cz]) rotate([-90, 0, 0]) cylinder(d = 1.00, h = 2.10);
        translate([sma_wx, out_l + 0.05, sma_cz]) rotate([-90, 0, 0])
            linear_extrude(1.95) difference() { hex_flat_top(8.00); circle(d = 6.15); }
    } else {
        // Copper feed pads, dual-band dipole radiator traces & center conductor wire on FPC antenna inner (-X) face
        translate([fpc_inner_x - 0.08, fpc_ym - 2.40, fpc_zm - 1.30]) cube([0.10, 2.35, 2.60]);
        translate([fpc_inner_x - 0.08, fpc_ym + 0.40, fpc_zm - 1.10]) cube([0.10, 1.85, 2.20]);
        translate([fpc_inner_x - 0.07, fpc_ym - 19.50, fpc_zm - 2.60]) cube([0.09, 17.10, 1.35]);
        translate([fpc_inner_x - 0.07, fpc_ym + 2.25,  fpc_zm + 0.90]) cube([0.09, 17.25, 1.45]);
        translate([fpc_inner_x - 0.07, fpc_ym + 2.25,  fpc_zm - 2.40]) cube([0.09, 9.80, 1.10]);
        rod_seg([fpc_inner_x - 0.34, fpc_ym - 0.40, fpc_zm + 0.20],
                [fpc_inner_x - 0.16, fpc_ym + 1.02, fpc_zm + 0.20], 0.36, 0.32);
    }

    // Pre-soldered 2x13 left & right GPIO pins + 4-pin PoE header pins (top-side gold pins)
    for (side_x = [1.47, 4.01, 52.00 - 4.01, 52.00 - 1.47])
        for (i = [0:12]) {
            py = 13.20 + i * 2.54;
            translate([bx(side_x) - 0.32, by(py) - 0.32, pcb_top + 2.50])
                cube([0.64, 0.64, pin_hdr_h - 2.50]);
        }
    for (i = [0:3])
        translate([bx(26.25 + i * 2.54) - 0.32, by(20.38) - 0.32, pcb_top + 2.50])
            cube([0.64, 0.64, pin_hdr_h - 2.50]);
}

module board_heatshrink() {
    // Underside 4R7 shielded SMD power inductor (~1.45 mm tall, rear-right +X/+Y)
    translate([bx(38.30), pcb_y1 - 7.20, pcb_z - 1.45])
        cube([4.40, 4.40, 1.43]);
    // IPEX-4 square LCP insulator housing inside notched C5 module corner
    translate([ipex_pt[0] - 1.00, ipex_pt[1] - 1.00, c5_mod_top])
        cube([2.00, 2.00, 0.34]);
    if (is_sma) {
        // Stiff 10 mm black heatshrink strain-relief sleeve extending forward from SMA bulkhead flange
        rod_seg(hs_p0, hs_p1, 3.15, 3.15);
        rod_seg(hs_p1, hs_p2, 3.15, 2.25);
        rod_seg(hs_p2, hs_p3, 2.25, 2.15);
    } else {
        // Coax strain-relief collar entering the FPC ground-braid solder pad
        rod_seg(coax_end_p, [fpc_inner_x - 0.44, fpc_ym - 1.35, fpc_zm + 0.20], 1.38, 1.28);
    }

    // ESP32-P4 QFN package
    translate([bx(p4_qfn_loc[0]), by(p4_qfn_loc[1]), pcb_top + 0.02])
        cube([p4_qfn_loc[2], p4_qfn_loc[3], p4_qfn_loc[4]]);
    // Left & right 2x13 black plastic header insulators + 4-pin PoE insulator + MIPI connectors + JST headers
    for (hx = [0.22, 52.00 - 5.26])
        translate([bx(hx), by(11.95), pcb_top + 0.02]) cube([5.04, 33.21, 2.50]);
    translate([bx(24.98), by(19.11), pcb_top + 0.02]) cube([10.22, 2.54, 2.50]);
    // LCD & CAM MIPI connectors
    translate([bx(6.80), by(24.50), pcb_top + 0.02]) cube([4.20, 22.00, 2.60]);
    translate([bx(13.60), by(24.50), pcb_top + 0.02]) cube([4.20, 22.00, 2.60]);
    // Speaker & RTC JST headers
    translate([bx(0.22), by(6.60), pcb_top + 0.02]) cube([3.60, 4.40, 4.50]);
    translate([bx(39.80), by(19.20), pcb_top + 0.02]) cube([3.60, 4.40, 4.50]);
}

module board_led() {
    translate([led_pwr[0] - 0.4, led_pwr[1] - 0.5, pcb_top + 0.02]) cube([0.8, 1.0, 0.45]);
}

module board_fpc() {
    // 47.00 x 10.00 mm FPC antenna standing in the right side pocket (fits identically in left pocket!)
    if (!is_sma)
        translate([fpc_inner_x, fpc_ay0, fpc_az0])
            cube([fpc_thick, ant_l, ant_w]);
}

module board_coax() {
    coax_curve(ipex_boot_p,
               ipex_boot_p + 1.50 * ipex_dir,
               coax_w1_p - 3.60 * coax_w1_t,
               coax_w1_p);
    if (is_sma) {
        coax_curve(coax_w1_p,
                   coax_w1_p + 5.80 * coax_w1_t,
                   sma_w2_p - 6.40 * sma_w2_t,
                   sma_w2_p);
        coax_curve(sma_w2_p,
                   sma_w2_p + 9.00 * sma_w2_t,
                   hs_p3 + [0.00, -10.00, -1.06],
                   hs_p3);
    } else {
        coax_curve(coax_w1_p,
                   coax_w1_p + 5.80 * coax_w1_t,
                   coax_w2_p - 6.20 * coax_w2_t,
                   coax_w2_p);
        coax_curve(coax_w2_p,
                   coax_w2_p + 5.20 * coax_w2_t,
                   coax_end_p - [0.00, 5.40, 0.35],
                   coax_end_p);
    }
}

module board() {
    color([0.12, 0.13, 0.15]) board_pcb();
    color([0.14, 0.15, 0.17]) board_fpc();
    color("silver") board_metal();
    color("red") board_led();
    color("gold") board_brass();
    color([0.18, 0.19, 0.22]) board_heatshrink();
    color([0.22, 0.24, 0.28]) board_coax();
}

module lid_print() { translate([out_w, 0, lid_h]) rotate([0, 180, 0]) lid(); }

if (part == "base") base();
else if (part == "lid") lid_print();
else if (part == "both") { base(); translate([out_w + 5, 0, 0]) lid_print(); }
else if (part == "board") board();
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
