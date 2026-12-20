// SlapRF Frameless 5-PCB 5.8 GHz FSS Box: Smooth Velcro Base + 8 Friction-Fit Corner Caps (`fss_pcb_shield`)
//
// Five identical `62.0 x 62.0 x 1.55 mm` JLCPCB FR-4 panels (`1` 5-pack = 170 FSS resonators)
// form the structural floor and 4 walls of the box.
//
// Assembly sequence (tool-free, zero screws, zero glue, zero supports):
//   1. Stack the printed `Flat Base` (`USB` notch aligned) directly on top of Floor PCB #1.
//   2. Slide the 4 `B` **Bottom Corner Caps** onto the 4 corners of the `(Floor PCB + Flat Base)` stack.
//   3. Attach your encased SlapRF gate timer to the center of the `Flat Base` with double-sided Velcro.
//   4. Slide all 4 vertical **Wall PCBs** down into the `B` corner cap slots with their notches
//      facing UP at the top rim (the bottom base `USB` opening passes the USB power cable).
//   5. Press the 4 `T` **Top Corner Caps** onto the 4 top corners to lock all 4 Wall PCBs together.

/* [Output Selection] */
part = "plate"; // [plate, base, bot_cap, top_cap, assembled, step_base_caps, preview_frame_base, preview_frame_top, preview_pcb_floor, preview_pcb_wall_s, preview_pcb_wall_e, preview_pcb_wall_n, preview_pcb_wall_w, preview_timer, check_rigid, check_cap_detent]

/* [Universal 62.0 x 62.0 x 1.55 mm FSS PCB Parameters] */
pcb_w       = 62.00;
pcb_h       = 62.00;
pcb_t       = 1.55;
usb_cut_w   = 13.50;
usb_cut_h   = 8.20;
dimp_pos    = 22.50; // Edge dimple center from board midpoint (`8.5 mm` from corner)
dimp_dep    = 0.55;

/* [Flat Plastic Velcro Base & Corner End-Cap Geometry] */
base_t      = 1.55;                      // Smooth plastic Velcro plate (`45 deg` top perimeter chamfer)
slot_clr    = 0.08;                      // Base slot clearance per PCB face (`1.55 + 0.16 = 1.71 mm` slot)
slot_w      = pcb_t + 2.0 * slot_clr;    // 1.71 mm (pinched to 1.45 mm at vertical friction ribs)
rail_grab   = 2.00;                      // Grips only outer 1.80 mm of the 2.00 mm copper-free PCB border
foot_t      = 1.80;                      // Bottom protective floor thickness of each Bottom Corner Cap
cap_arm_len = 11.80;                     // Arm reach along each PCB edge from corner
bot_wall_h  = 11.50;                     // Vertical Wall-PCB socket height above the shelf
top_wall_h  = 10.50;                     // Vertical Wall-PCB socket depth on Top Corner Caps
cap_wall_t  = 1.85;                      // Outer structural wall thickness of corner caps

// Assembled Z coordinates (`mm`)
z_floor_pcb = foot_t;                    // Floor PCB #1: z = 1.80 .. 3.35 mm
z_hook_base = z_floor_pcb + pcb_t + 0.04;// Flat Base: z = 3.39 .. 4.94 mm
z_wall_pcb  = foot_t + 4.52 + 0.55;      // 6.87 mm (`Wall PCBs span z = 6.87 .. 68.87 mm`)
r_wall_in   = pcb_w * 0.5 + 0.16;        // 31.16 mm inner face of each vertical Wall PCB
r_wall_c    = r_wall_in + pcb_t * 0.5;   // 31.935 mm center plane of each vertical Wall PCB
r_cap_out   = r_wall_c + slot_w * 0.5 + cap_wall_t; // 34.64 mm (`69.3 x 69.3 mm` outer corner-cap span)

/* [Reference Encased Timer Clearance Envelope (21.6 x 35.0 x 7.5 mm)] */
timer_w      = 21.60;
timer_l      = 35.00;
timer_h      = 7.50;
timer_cy     = -2.00;
latch_grv_z  = 1.85;
enable_latch = true;

$fn = 44;


// Vertical friction grip rib (0 deg overhang, tapered lead-in at entry end):
// Protrudes `rib_h` from each slot face so pinch gap = `slot_w - 2*rib_h` = 1.71 - 0.26 = 1.45 mm
// against the 1.55 mm PCB (0.10 mm firm press-fit interference -> solid friction hold!).
rib_h = 0.13;
rib_w = 1.10;

module slot_grip_ribs_x(x_center, y_slot_c, z_bot, z_top, entry_at_top = true) {
    // Runs along X wall (North slot), ribs protrude in +/-Y into the slot, anchored 0.15 mm into walls
    z_trim_top = entry_at_top ? 1.60 : 0.30;
    z_trim_bot = entry_at_top ? 0.30 : 1.60;
    rz0 = z_bot + z_trim_bot;
    rz1 = z_top - z_trim_top;
    if (rz1 > rz0 + 1.0) {
        for (sy = [-1, 1]) {
            y_anchor = y_slot_c + sy * (slot_w * 0.5 + 0.15);
            y_tip    = y_slot_c + sy * (slot_w * 0.5 - rib_h);
            hull() {
                translate([x_center + rib_w * 0.5, y_anchor, (rz0 + rz1) * 0.5])
                    cube([rib_w, 0.04, rz1 - rz0], center = true);
                translate([x_center + rib_w * 0.5, y_tip, (rz0 + rz1) * 0.5])
                    cube([rib_w - 0.30, 0.04, max(0.5, (rz1 - rz0) - 1.6)], center = true);
            }
        }
    }
}

module slot_grip_ribs_y(x_slot_c, y_center, z_bot, z_top, entry_at_top = true) {
    // Runs along Y wall (East slot), ribs protrude in +/-X into the slot, anchored 0.15 mm into walls
    z_trim_top = entry_at_top ? 1.60 : 0.30;
    z_trim_bot = entry_at_top ? 0.30 : 1.60;
    rz0 = z_bot + z_trim_bot;
    rz1 = z_top - z_trim_top;
    if (rz1 > rz0 + 1.0) {
        for (sx = [-1, 1]) {
            x_anchor = x_slot_c + sx * (slot_w * 0.5 + 0.15);
            x_tip    = x_slot_c + sx * (slot_w * 0.5 - rib_h);
            hull() {
                translate([x_anchor, y_center + rib_w * 0.5, (rz0 + rz1) * 0.5])
                    cube([0.04, rib_w, rz1 - rz0], center = true);
                translate([x_tip, y_center + rib_w * 0.5, (rz0 + rz1) * 0.5])
                    cube([0.04, rib_w - 0.30, max(0.5, (rz1 - rz0) - 1.6)], center = true);
            }
        }
    }
}

module rrect2d(w, l, r) {
    rc = min(r, min(w, l) * 0.45);
    hull() {
        for (sx = [-1, 1], sy = [-1, 1]) {
            translate([sx * (w * 0.5 - rc), sy * (l * 0.5 - rc)])
                circle(r = rc);
        }
    }
}

// ============================================================================
// 1. Flat Plastic Velcro Base (`62.0 x 62.0 x 1.55 mm` + 45-deg top rim chamfer)
//    Lays flat directly on top of Floor PCB #1 and slides into the 4 `B` Corner Caps.
// ============================================================================

module flat_hook_base_print() {
    bw = pcb_w; // 62.00 mm (matches Floor PCB #1)
    union() {
        difference() {
            // Flat 1.55 mm base plate with 0.85 mm straight vertical wall + 0.70 mm 45-deg top perimeter chamfer
            // so it mates flush against the 45-deg supportless ceiling chamfer inside the B-cap channel!
            union() {
                linear_extrude(height = base_t - 0.70)
                    rrect2d(bw, bw, 1.0);
                hull() {
                    translate([0, 0, base_t - 0.75])
                        linear_extrude(height = 0.05)
                            rrect2d(bw, bw, 1.0);
                    translate([0, 0, base_t - 0.05])
                        linear_extrude(height = 0.05)
                            rrect2d(bw - 2.0 * 0.70, bw - 2.0 * 0.70, 0.8);
                }
            }

            // Matching front `-Y` USB-C plug clearance cutout (`aligns with Floor & Front PCB notches`)
            translate([-usb_cut_w * 0.5, -bw * 0.5 - 0.5, -0.5])
                cube([usb_cut_w, usb_cut_h + 1.0, base_t + 1.0]);



            // Crisp debossed "USB" marker on top face behind the USB-C notch (0.4 mm deep, zero overhang)
            translate([0, -bw * 0.5 + usb_cut_h + 4.8, base_t - 0.40])
                linear_extrude(height = 0.60)
                    text("USB", size = 4.5, halign = "center", valign = "center", font = "DejaVu Sans:style=Bold");

            // 8 Edge detent dimples matching Floor PCB #1
            for (ang = [0, 90, 180, 270]) {
                rotate([0, 0, ang]) {
                    for (sx = [-1, 1]) {
                        translate([sx * dimp_pos, bw * 0.5 + 0.45, -0.2])
                            cylinder(h = base_t + 0.5, r = 1.05, $fn = 24);
                    }
                }
            }
        }


    }
}

module flat_hook_base_assembled() {
    translate([0, 0, z_hook_base])
        flat_hook_base_print();
}

// ============================================================================
// 2. Bottom 3-Way Corner Boot (`4x` identical, prints flat on z = 0 with <= 45 deg overhang!)
//    - Horizontal 45-deg dovetail jaw clamps `(Floor PCB #1 + Flat Plastic Hook Base)`
//    - Two perpendicular vertical slots hold the meeting Side Wall PCBs with click detents!
// ============================================================================

module bottom_corner_boot_ne() {
    // Positioned at the North-East (`+X, +Y`) corner in assembled coordinates (`z >= 0`)!
    x_in_arm = pcb_w * 0.5 - cap_arm_len; // 31.0 - 11.8 = 19.20 mm
    jaw_in   = pcb_w * 0.5 - rail_grab;   // 29.20 mm (`grips outer 1.80 mm copper-free rail only!`)
    z_top    = z_wall_pcb + bot_wall_h;   // 16.89 mm total boot height

    difference() {
        // Outer L-shaped corner block (`z = 0 .. z_top`)
        linear_extrude(height = z_top)
            intersection() {
                rrect2d(2 * r_cap_out, 2 * r_cap_out, 2.4);
                union() {
                    translate([x_in_arm, jaw_in])
                        square([r_cap_out - x_in_arm + 1.0, r_cap_out - jaw_in + 1.0]);
                    translate([jaw_in, x_in_arm])
                        square([r_cap_out - jaw_in + 1.0, r_cap_out - x_in_arm + 1.0]);
                    translate([jaw_in - 2.0, jaw_in - 2.0])
                        square([5.5, 5.5]);
                }
            }

        // A. Supportless horizontal slide-in channel for STACKED (1.55 mm Floor PCB #1 + 1.55 mm Base = 3.10 mm):
        // Vertical wall up to foot_t + 2.44 mm, then a continuous 45.0-deg chamfered ceiling to jaw_in (foot_t + 4.52 mm)
        // so there is ZERO 90-deg hanging roof in mid-air, while engaging the base's 0.70 mm top chamfer with firm friction!
        hull() {
            translate([0, 0, foot_t])
                cube([pcb_w * 0.5 + 0.08, pcb_h * 0.5 + 0.08, pcb_t + base_t - 0.66]);
            translate([0, 0, foot_t + (pcb_t + base_t - 0.66) + (pcb_w * 0.5 + 0.08 - jaw_in)])
                cube([jaw_in, jaw_in, 0.04]);
        }
        // Keep central space `x < jaw_in, y < jaw_in` open all the way to `z_top + 1`:
        translate([0, 0, foot_t])
            cube([jaw_in, jaw_in, z_top + 2.0]);

        // B. Vertical Slot #1 (`North` Wall PCB: starts at `z = z_wall_pcb` so `z = 0 .. z_wall_pcb` is 100% solid!)
        translate([0, r_wall_c - slot_w * 0.5, z_wall_pcb])
            cube([pcb_w * 0.5 + 0.18, slot_w, z_top + 2.0]);
        hull() {
            translate([0, r_wall_c - slot_w * 0.5, z_top - 1.0])
                cube([pcb_w * 0.5 + 0.18, slot_w, 0.1]);
            translate([0, r_wall_c - slot_w * 0.5 - 0.45, z_top + 0.1])
                cube([pcb_w * 0.5 + 0.55, slot_w + 0.90, 0.1]);
        }

        // Crisp debossed "B" (Bottom) on the flat underside (z = 0, mirrored so it reads right-side-up from below!)
        translate([r_cap_out - 4.8, r_cap_out - 4.8, -0.10])
            linear_extrude(height = 0.50)
                rotate([0, 0, -45])
                    mirror([1, 0, 0])
                        text("B", size = 4.8, halign = "center", valign = "center", font = "DejaVu Sans:style=Bold");

        // C. Vertical Slot #2 (`East` Wall PCB: starts at `z = z_wall_pcb` so `z = 0 .. z_wall_pcb` is 100% solid!)
        translate([r_wall_c - slot_w * 0.5, 0, z_wall_pcb])
            cube([slot_w, pcb_h * 0.5 + 0.18, z_top + 2.0]);
        hull() {
            translate([r_wall_c - slot_w * 0.5, 0, z_top - 1.0])
                cube([slot_w, pcb_h * 0.5 + 0.18, 0.1]);
            translate([r_wall_c - slot_w * 0.5 - 0.45, 0, z_top + 0.1])
                cube([slot_w + 0.90, pcb_h * 0.5 + 0.55, 0.1]);
        }
    }


    // E0. Horizontal friction grip ribs on the flat floor (z = foot_t) of the Floor+Base pocket!
    // Protrude 0.14 mm upward from foot_t -> pinches the 3.20 mm (Floor PCB + Flat Base) stack with firm friction!
    if (enable_latch) {
        for (xp = [21.5, 26.8]) {
            hull() {
                translate([xp + 0.6, pcb_h * 0.5 - 0.85, foot_t - 0.10])
                    cube([1.2, 1.50, 0.04], center = true);
                translate([xp + 0.6, pcb_h * 0.5 - 0.85, foot_t + 0.20])
                    cube([0.8, 1.10, 0.04], center = true);
            }
        }
        for (yp = [21.5, 26.8]) {
            hull() {
                translate([pcb_w * 0.5 - 0.85, yp + 0.6, foot_t - 0.10])
                    cube([1.50, 1.2, 0.04], center = true);
                translate([pcb_w * 0.5 - 0.85, yp + 0.6, foot_t + 0.20])
                    cube([1.10, 0.8, 0.04], center = true);
            }
        }
    }

    // E. Vertical friction grip ribs inside both North & East Wall-PCB slots!
    if (enable_latch) {
        for (xp = [21.0, 26.8]) {
            slot_grip_ribs_x(xp, r_wall_c, z_wall_pcb, z_top, true);
        }
        for (yp = [21.0, 26.8]) {
            slot_grip_ribs_y(r_wall_c, yp, z_wall_pcb, z_top, true);
        }
    }


}

module bottom_corner_boot_print() {
    // Center near origin on `z = 0` for clean build-plate layout
    translate([-27.0, -27.0, 0])
        bottom_corner_boot_ne();
}

// ============================================================================
// 3. Top 2-Way Corner End Cap (`4x` identical, prints UPSIDE-DOWN on z = 0 for 0 deg overhang!)
//    Ties the top corners of all 4 vertical Wall PCBs together with a crisp click!
// ============================================================================

module top_corner_cap_ne_assembled() {
    x_in_arm = pcb_w * 0.5 - cap_arm_len; // 19.20 mm
    jaw_in   = pcb_w * 0.5 - rail_grab;   // 29.20 mm
    roof_t   = 1.80;
    z_wall_top = z_wall_pcb + pcb_h;      // 63.80 mm
    z_cap_top  = z_wall_top + roof_t;     // 65.60 mm
    z_cap_bot  = z_wall_top - top_wall_h; // 53.30 mm

    difference() {
        translate([0, 0, z_cap_bot])
            linear_extrude(height = top_wall_h + roof_t)
                intersection() {
                    rrect2d(2 * r_cap_out, 2 * r_cap_out, 2.4);
                    union() {
                        translate([x_in_arm, jaw_in])
                            square([r_cap_out - x_in_arm + 1.0, r_cap_out - jaw_in + 1.0]);
                        translate([jaw_in, x_in_arm])
                            square([r_cap_out - jaw_in + 1.0, r_cap_out - x_in_arm + 1.0]);
                    }
                }

        // Subtract North & East vertical Wall PCB slots (`z = z_cap_bot - 1 .. z_wall_top + 0.08`)
        translate([0, r_wall_c - slot_w * 0.5, z_cap_bot - 1.0])
            cube([pcb_w * 0.5 + 0.18, slot_w, top_wall_h + 1.08]);
        translate([r_wall_c - slot_w * 0.5, 0, z_cap_bot - 1.0])
            cube([slot_w, pcb_h * 0.5 + 0.18, top_wall_h + 1.08]);

        // Crisp debossed "T" (Top) on the flat roof face (prints flat at z = 0, reads right-side-up from above!)
        translate([r_cap_out - 4.8, r_cap_out - 4.8, z_cap_top - 0.40])
            linear_extrude(height = 0.60)
                rotate([0, 0, 135])
                    text("T", size = 4.8, halign = "center", valign = "center", font = "DejaVu Sans:style=Bold");

        // Lead-in chamfers on the bottom entry of the slots
        hull() {
            translate([0, r_wall_c - slot_w * 0.5, z_cap_bot + 1.0])
                cube([pcb_w * 0.5 + 0.18, slot_w, 0.1]);
            translate([0, r_wall_c - slot_w * 0.5 - 0.45, z_cap_bot - 0.1])
                cube([pcb_w * 0.5 + 0.55, slot_w + 0.90, 0.1]);
        }
        hull() {
            translate([r_wall_c - slot_w * 0.5, 0, z_cap_bot + 1.0])
                cube([slot_w, pcb_h * 0.5 + 0.18, 0.1]);
            translate([r_wall_c - slot_w * 0.5 - 0.45, 0, z_cap_bot - 0.1])
                cube([slot_w + 0.90, pcb_h * 0.5 + 0.55, 0.1]);
        }
    }


    // Vertical friction grip ribs inside both North & East Top-Cap Wall-PCB slots!
    if (enable_latch) {
        for (xp = [21.0, 26.8]) {
            slot_grip_ribs_x(xp, r_wall_c, z_cap_bot, z_wall_top, false);
        }
        for (yp = [21.0, 26.8]) {
            slot_grip_ribs_y(r_wall_c, yp, z_cap_bot, z_wall_top, false);
        }
    }


}

module top_corner_cap_print() {
    // Flip 180 deg onto its flat solid roof (`z_cap_top -> z = 0`) so slots point straight UP (`0 deg` overhang!)
    z_cap_top = z_wall_pcb + pcb_h + 1.80;
    translate([-27.0, 27.0, z_cap_top])
        rotate([180, 0, 0])
            top_corner_cap_ne_assembled();
}

// ============================================================================
// Reference 5 PCBs (with exact 8 edge dimples + USB-C notch!) & Timer
// ============================================================================

module ref_single_pcb() {
    difference() {
        linear_extrude(height = pcb_t)
            rrect2d(pcb_w, pcb_h, 1.0);

        translate([-usb_cut_w * 0.5, -pcb_h * 0.5 - 0.5, -0.5])
            cube([usb_cut_w, usb_cut_h + 0.5, pcb_t + 1.0]);

        for (ang = [0, 90, 180, 270]) {
            rotate([0, 0, ang]) {
                for (sx = [-1, 1]) {
                    translate([sx * dimp_pos, pcb_h * 0.5 + 0.45, -0.5])
                        cylinder(h = pcb_t + 1.0, r = 1.05, $fn = 24);
                }
            }
        }
    }
}

// Exact 2D convoluted 4-arm 5.8 GHz FSS loop (`8.00 mm` outer, `0.60 mm` trace, `2.00 x 2.20 mm` U-arms)
module fss_cell_loop_2d() {
    difference() {
        polygon(points = [
            [ 0.40,  1.80], [ 0.40,  4.00], [ 4.00,  4.00], [ 4.00,  0.40], [ 1.80,  0.40],
            [ 1.80, -0.40], [ 4.00, -0.40], [ 4.00, -4.00], [ 0.40, -4.00], [ 0.40, -1.80],
            [-0.40, -1.80], [-0.40, -4.00], [-4.00, -4.00], [-4.00, -0.40], [-1.80, -0.40],
            [-1.80,  0.40], [-4.00,  0.40], [-4.00,  4.00], [-0.40,  4.00], [-0.40,  1.80]
        ]);
        polygon(points = [
            [ 1.00,  1.20], [ 1.00,  3.40], [ 3.40,  3.40], [ 3.40,  1.00], [ 1.20,  1.00],
            [ 1.20, -1.00], [ 3.40, -1.00], [ 3.40, -3.40], [ 1.00, -3.40], [ 1.00, -1.20],
            [-1.00, -1.20], [-1.00, -3.40], [-3.40, -3.40], [-3.40, -1.00], [-1.20, -1.00],
            [-1.20,  1.00], [-3.40,  1.00], [-3.40,  3.40], [-1.00,  3.40], [-1.00,  1.20]
        ]);
    }
}

module fss_panel_grid_2d() {
    for (iy = [0 : 5], ix = [0 : 5]) {
        if (!(iy == 0 && (ix == 2 || ix == 3))) {
            translate([-25.0 + ix * 10.0, -25.0 + iy * 10.0])
                fss_cell_loop_2d();
        }
    }
}

module fss_copper_panel_3d(both_sides = true) {
    translate([0, 0, pcb_t - 0.01])
        linear_extrude(height = 0.05)
            fss_panel_grid_2d();
    if (both_sides) {
        translate([0, 0, -0.04])
            linear_extrude(height = 0.05)
                fss_panel_grid_2d();
    }
}

module ref_floor_pcb() {
    color("#1e293b")
    translate([0, 0, z_floor_pcb + 0.02])
        ref_single_pcb();
}

module ref_floor_copper() {
    translate([0, 0, z_floor_pcb + 0.02])
        fss_copper_panel_3d(true);
}

module ref_wall_pcb_at(ang) {
    rotate([0, 0, ang])
        translate([0, -r_wall_c + pcb_t * 0.5, z_wall_pcb + pcb_h * 0.5])
            rotate([90, 180, 0])
                ref_single_pcb();
}

module ref_wall_copper_at(ang) {
    rotate([0, 0, ang])
        translate([0, -r_wall_c + pcb_t * 0.5, z_wall_pcb + pcb_h * 0.5])
            rotate([90, 180, 0])
                fss_copper_panel_3d(true);
}

module ref_wall_pcbs() {
    color("#1e293b")
    for (ang = [0, 90, 180, 270])
        ref_wall_pcb_at(ang);
}

module reference_zero_timer(include_usb_plug = false) {
    z_tmr = z_hook_base + base_t + 0.02;
    color("#475569")
    translate([0, timer_cy, z_tmr])
        linear_extrude(height = timer_h)
            rrect2d(timer_w, timer_l, 1.2);

    // USB cable passing out through the bottom base opening (`y = -31.0 .. -22.8 mm`, `z < z_wall_pcb`)
    if (include_usb_plug) {
        translate([0, -29.5, 3.40])
            rotate([90, 0, 0])
                linear_extrude(height = 11.0, center = true)
                    rrect2d(10.0, 3.2, 1.2);
    }
}

module all_4_bottom_boots_assembled() {
    for (ang = [0, 90, 180, 270])
        rotate([0, 0, ang]) bottom_corner_boot_ne();
}

module all_4_top_caps_assembled() {
    for (ang = [0, 90, 180, 270])
        rotate([0, 0, ang]) top_corner_cap_ne_assembled();
}

// ---- Automated Verification Checks ----
module check_rigid_all() {
    union() {
        intersection() { all_4_bottom_boots_assembled(); ref_floor_pcb(); }
        intersection() { all_4_bottom_boots_assembled(); ref_wall_pcbs(); }
        intersection() { all_4_bottom_boots_assembled(); flat_hook_base_assembled(); }
        intersection() { all_4_top_caps_assembled();     ref_wall_pcbs(); }
        intersection() { flat_hook_base_assembled();     ref_floor_pcb(); }
        intersection() { flat_hook_base_assembled();     ref_wall_pcbs(); }
        intersection() { flat_hook_base_assembled();     reference_zero_timer(true); }
        intersection() { ref_floor_pcb();                ref_wall_pcbs(); }
        intersection() { ref_wall_pcbs();                reference_zero_timer(true); }
    }
}

module check_cap_detents() {
    // Verify the friction ribs inside Bottom & Top Corner Caps engage when sliding a Wall PCB in/out!
    union() {
        intersection() {
            bottom_corner_boot_ne();
            translate([0, 0, 1.2]) ref_wall_pcbs();
        }
        intersection() {
            top_corner_cap_ne_assembled();
            translate([0, 0, -1.2]) ref_wall_pcbs();
        }
    }
}

if (part == "plate") {
    // Clean compact 9-object print plate (`fits on a 115 x 115 mm area`):
    // Left: 1x Flat Base (`62.0 x 62.0 mm`), Right: 4x `B` Bottom Caps + 4x `T` Top Caps
    translate([-26.0, 0, 0]) flat_hook_base_print();
    for (i = [0 : 3]) {
        translate([26.0, -33.0 + i * 22.0, 0]) bottom_corner_boot_print();
        translate([48.0, -33.0 + i * 22.0, 0]) top_corner_cap_print();
    }
} else if (part == "base") {
    flat_hook_base_print();
} else if (part == "bot_cap") {
    bottom_corner_boot_print();
} else if (part == "top_cap") {
    top_corner_cap_print();
} else if (part == "step_base_caps") {
    ref_floor_pcb();
    color("#60a5fa") flat_hook_base_assembled();
    color("#38bdf8") all_4_bottom_boots_assembled();
    reference_zero_timer(false);
} else if (part == "assembled") {
    ref_floor_pcb();
    ref_wall_pcbs();
    color("#60a5fa") flat_hook_base_assembled();
    color("#38bdf8") all_4_bottom_boots_assembled();
    color("#38bdf8") all_4_top_caps_assembled();
    reference_zero_timer(false);
} else if (part == "preview_frame_base") {
    flat_hook_base_assembled();
    all_4_bottom_boots_assembled();
} else if (part == "preview_frame_top") {
    all_4_top_caps_assembled();
} else if (part == "preview_pcb_floor") {
    ref_floor_pcb();
} else if (part == "preview_pcb_wall_s") {
    ref_wall_pcb_at(0);
} else if (part == "preview_pcb_wall_e") {
    ref_wall_pcb_at(90);
} else if (part == "preview_pcb_wall_n") {
    ref_wall_pcb_at(180);
} else if (part == "preview_pcb_wall_w") {
    ref_wall_pcb_at(270);
} else if (part == "preview_copper_floor") {
    ref_floor_copper();
} else if (part == "preview_copper_wall_s") {
    ref_wall_copper_at(0);
} else if (part == "preview_copper_wall_e") {
    ref_wall_copper_at(90);
} else if (part == "preview_copper_wall_n") {
    ref_wall_copper_at(180);
} else if (part == "preview_copper_wall_w") {
    ref_wall_copper_at(270);
} else if (part == "preview_timer") {
    reference_zero_timer(false);
} else if (part == "check_rigid") {
    check_rigid_all();
} else if (part == "check_cap_detent") {
    check_cap_detents();
}
