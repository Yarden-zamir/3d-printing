// Pocket guard | red TPU for AMS | millimeters | print as drawn, +Z open

/* [Sensor and fit] */
sensor = [34, 22];
corner = 3;
clearance = 0.40;
floor_z = 1.60;
wall = 1.60;
height = 8;
lead = 0.40;                   // Equal rise and run on the inside rim.

/* [Openings] */
window_xy = [-7, 2];
window_d = 10;
cable_width = 10;

/* [Exterior grips] */
grip_count = 8;                // [5:1:8]
grip_lean = 13;                // [-15:1:15]
grip_relief = 0.56;            // [0.48:0.02:0.60]

/* [Hidden] */
core = sensor - [2*corner, 2*corner];
pocket_r = corner + clearance;
shell_r = pocket_r + wall;
past = 0.04;                   // Carry cutters past exposed faces.
$fn = 160;

// Keeping the four arc centers fixed gives a uniform normal offset.
module plan(r) {
    offset(r = r) square(core, center = true);
}

module pocket() {
    // One cutter gives the cable exit exactly the same floor as the pocket.
    translate([0, 0, floor_z])
        linear_extrude(height = height - floor_z + past)
            union() {
                plan(pocket_r);
                translate([core.x/2, -cable_width/2])
                    square([shell_r + past, cable_width]);
            }

    // Loft two offsets instead of scaling the outline at the mouth.
    hull()
        for (rise = [0, lead + past])
            translate([0, 0, height - lead + rise])
                linear_extrude(height = past) plan(pocket_r + rise);
}

// Hull the two ends of a capsule. Each [fraction of relief, radius]
// rounds the crown while keeping the underside shallower than 45 degrees.
module rib(length) {
    profile = [[0, 1.10], [0.68, 0.65], [0.90, 0.48],
               [0.98, 0.35], [1, 0.27]];
    hull()
        for (end = [-1, 1], ring = profile)
            translate([0, ring.x * grip_relief, end * length/2])
                rotate([90, 0, 0]) cylinder(r = ring.y, h = 0.08, $fn = 32);
}

module grip() {
    for (i = [0 : grip_count - 1]) {
        t = 2*i/(grip_count - 1) - 1;
        translate([t * (core.x/2 - 2.8), core.y/2 + shell_r, height/2])
            rotate([0, grip_lean, 0]) rib(3.9 - 3.1*t*t);
    }
}

module guard() {
    difference() {
        linear_extrude(height = height) plan(shell_r);
        pocket();
        translate([window_xy.x, window_xy.y, -past])
            cylinder(d = window_d, h = floor_z + 2*past);
    }
    grip();
    mirror([0, 1, 0]) grip();
}

color("#d72b33") guard();
