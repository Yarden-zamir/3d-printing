// Two to one | fixed relief for a 12 x 2 mm strap
// All lengths are in millimeters. +Z is the decorated side.
body_size = [64, 36];
body_height = 3.20;
corner_radius = 6.5;
slot_size = [3.2, 14];
slot_inset = 6;
relief_height = 0.64;
join_depth = 0.10;
cut_overrun = 0.20;

gear_module = 1;
teeth = [24, 12];
driver_x = 26;
mid_y = body_size.y/2;
pitch_radii = [for (n = teeth) gear_module*n/2];
gear_centers = [[driver_x, mid_y],
                [driver_x + pitch_radii[0] + pitch_radii[1], mid_y]];
slot_centers = [for (x = [slot_inset, body_size.x-slot_inset]) [x, mid_y]];

// Stub involutes. Open both flanks for a visible seam and transfer 0.02 mm
// of pitch thickness to the pinion so both tip lands print equally wide.
pressure_angle = 18.5;  // degrees
addendum = 0.65 * gear_module;
dedendum = 1.25 * gear_module;
pitch_trim = 0.51;
pinion_bias = 0.02;
root_fillet = 0.30;
flank_steps = 16;
curve_steps = 8;

// Each face has a rim, swept spokes and a recessed hexagonal socket.
spokes = [6, 3];
rim_width = [1.65, 1.10];
hub_radius = [3.60, 2.12];
spoke_width = [1.95, 1.30];
sweep = [24, -24];        // degrees, measured from hub to rim
spoke_phase = [0, 30];
window_radius = [0.76, 0.53];
socket_flats = [3.65, 1.85];

function polar(r, a) = r * [cos(a), sin(a)];
function arc(r, a, b, n) = [for (i = [0:n-1]) polar(r, a+(b-a)*i/n)];
function inv(a) = tan(a)*180/PI - a;  // involute angle in degrees

// One side from the root to the end of a tooth. The fillet is tangent
// to the root circle and to the radial extension below the base circle.
function tooth_side(rp, pitch_width) =
    let(rb = rp*cos(pressure_angle), rf = rp-dedendum, ra = rp+addendum,
        half_base = pitch_width*90/(PI*rp) + inv(pressure_angle),
        root_angle = half_base + asin(root_fillet/(rf+root_fillet)),
        center = polar(rf+root_fillet, root_angle),
        end_angle = acos(rb/ra))
    concat(
        [for (i=[0:curve_steps])
            center + polar(root_fillet, 180+root_angle +
                        (90+half_base-root_angle)*i/curve_steps)],
        [for (i=[0:flank_steps]) let(a=end_angle*i/flank_steps)
            polar(rb/cos(a), half_base-inv(a))]
    );

function rotate_point(p, a) = [p.x*cos(a)-p.y*sin(a), p.x*sin(a)+p.y*cos(a)];
function gear_points(n, rp, width) =
    let(side = tooth_side(rp, width), last = len(side)-1, pitch = 360/n,
        tip = atan2(side[last].y, side[last].x),
        root = atan2(side[0].y, side[0].x),
        segment = concat(
            [for (i=[0:last-1]) [side[i].x, -side[i].y]],
            arc(rp+addendum, -tip, tip, 4),
            [for (i=[last:-1:1]) side[i]],
            arc(rp-dedendum, root, pitch-root, curve_steps)))
    [for (i=[0:n-1], p=segment) rotate_point(p, i*pitch)];

// The sides of a window sweep in opposite senses on the two wheels.
// Keep the spokes substantial near the hub, then soften the four corners.
module window(i) {
    ri = hub_radius[i];
    ro = pitch_radii[i]-dedendum-rim_width[i];
    pitch = 360/spokes[i];
    function radius(t) = ri+(ro-ri)*t;
    function angle(t) = sweep[i]*t;
    function half(t) = asin(spoke_width[i]/(2*radius(t)));
    function point(t, side) = polar(radius(t), angle(t) +
                               (side == 0 ? half(t) : pitch-half(t)));
    count = 32;
    offset(r=window_radius[i], $fn=48)
        offset(delta=-window_radius[i])
            polygon(concat(
                [for (j=[0:count-1]) point(j/count, 0)],
                arc(ro, angle(1)+half(1), angle(1)+pitch-half(1), count),
                [for (j=[count:-1:1]) point(j/count, 1)],
                arc(ri, pitch-half(0), half(0), count)));
}

module gear_face(i) {
    n = teeth[i];
    width = PI*gear_module/2 - pitch_trim + (i == 0 ? -pinion_bias : pinion_bias);
    // A driver tooth points along the centerline into a pinion space.
    difference() {
        rotate(i == 0 ? 0 : 180-180/n)
            polygon(gear_points(n, pitch_radii[i], width));
        for (k=[0:spokes[i]-1])
            rotate(spoke_phase[i]+360*k/spokes[i]) window(i);
        circle(r=socket_flats[i]/sqrt(3), $fn=6);
    }
}

module body() {
    linear_extrude(height=body_height)
        hull()
            for (x=[corner_radius, body_size.x-corner_radius],
                 y=[corner_radius, body_size.y-corner_radius])
                translate([x,y]) circle(r=corner_radius, $fn=128);
}

module openings() {
    end_offset = (slot_size.y-slot_size.x)/2;
    for (p=slot_centers)
        translate([p.x,p.y,-cut_overrun])
            linear_extrude(height=body_height+relief_height+2*cut_overrun)
                hull()
                    for (y=[-end_offset, end_offset])
                        translate([0,y]) circle(d=slot_size.x, $fn=96);
}

module artwork() {
    for (i=[0:1])
        translate([gear_centers[i].x, gear_centers[i].y, body_height-join_depth])
            linear_extrude(height=relief_height+join_depth)
                gear_face(i);
}

color([0.80,0.06,0.08])
    difference() {
        union() {
            body();
            artwork();
        }
        openings();
    }
