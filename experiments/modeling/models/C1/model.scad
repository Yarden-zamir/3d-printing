// Two to one • Red TPU cable label
// Millimetres. Export as one solid in the orientation shown, flat side down.

/* [Strap and plate] */
body_size = [64, 36, 3.20];
corner_radius = 7.2;                 // [4:0.2:10]
top_bevel = 0.48;                    // [0:0.16:0.8]
slot_size = [3.2, 14];
slot_centres = [[6, 18], [58, 18]];

/* [Wheel pair] */
relief = 0.64;
pitch_module = 1;
teeth = [24, 12];
centres = [[26, 18], [44, 18]];
// At the pitch circle each tooth is narrower than a half pitch by this much.
clearance = 0.55;                    // [0.45:0.01:0.56]
// Short addenda keep broad crowns on a 0.4 mm nozzle.
addendum = 0.68;
dedendum = 1.25;
root_fillet = 0.35;
tip_fillet = 0.09;

/* [Spokes] */
// The two wheels curve in opposite directions. Values are in degrees.
sweep = [29, -25];
spokes = [6, 3];
hub_radius = [3.6, 1.87];
window_radius = [8.90, 3.59];
socket_radius = [1.98, 1.0];

/* [Hidden] */
eps = 0.04;
$fn = 80;

function radial(r, a) = r * [cos(a), sin(a)];
function turn(p, a) = [p[0]*cos(a) - p[1]*sin(a),
                        p[0]*sin(a) + p[1]*cos(a)];
function direction(p) = atan2(p[1], p[0]);
function arc(c, r, start, end, steps, trim=0) =
    [for (i=[trim:steps-trim]) c + radial(r, start + (end-start)*i/steps)];

module plate() {
    w = body_size.x;
    d = body_size.y;
    h = body_size.z;
    r = corner_radius;
    // A 45-degree upper edge leaves the entire lower face on the bed.
    difference() {
        hull() for (x=[r,w-r], y=[r,d-r]) translate([x,y,0]) {
            cylinder(h=h-top_bevel,r=r);
            translate([0,0,h-eps]) cylinder(h=eps,r=r-top_bevel);
        }
        for (c=slot_centres)
            translate([c.x,c.y,-eps]) linear_extrude(height=h+2*eps)
                hull() for (side=[-1,1])
                    translate([0,side*(slot_size.y-slot_size.x)/2])
                        circle(d=slot_size.x);
    }
}

// Cycloidal gearing. Each rolling circle has half the mating pitch radius.
// Thus the mating hypocycloid is a straight radial line below pitch.
function epi(r, g, q) = turn([r+g-g*cos(q), -g*sin(q)], q*g/r);

// One flank, traced from a tangent root fillet to a tangent crown fillet.
// For the crown, solve |epicycloid + f * left normal| = outer_radius - f
// for sin(q/2). OpenSCAD trigonometric arguments are in degrees.
function flank(r, g, half) =
    let (root = r-dedendum, outer = r+addendum,
         fil = root_fillet, f = tip_fillet,
         delta = asin(fil/(root+fil)),
         rc = radial(root+fil,-delta),
         A = 4*g*(r+g), B = f*(r+2*g),
         C = (outer-f)*(outer-f) - r*r - f*f,
         q = 2*asin((B + sqrt(B*B + A*C))/A),
         normal = q*(g/r + 0.5) + 90,
         tc = epi(r,g,q) + radial(f,normal),
         path = concat(
             arc(rc,fil,180-delta,90,7),
             [for (i=[0:9]) epi(r,g,q*i/10)],
             arc(tc,f,normal-180,direction(tc),4)))
    [for (p=path) turn(p,-half)];

function profile(n, mate) =
    let (r = n*pitch_module/2, g = mate*pitch_module/4,
         half = (PI*pitch_module/2-clearance)*90/(PI*r),
         side = flank(r,g,half),
         tip = -direction(side[len(side)-1]),
         base = -direction(side[0]),
         tooth = concat(
             side,
             arc([0,0],r+addendum,-tip,tip,4,1),
             [for (i=[len(side)-1:-1:0]) [side[i].x,-side[i].y]],
             arc([0,0],r-dedendum,base,360/n-base,8,1)))
    assert(tip>0 && base<180/n, "Check tooth and fillet dimensions")
    [for (i=[0:n-1], p=tooth) turn(p,360*i/n)];

// Lay out a window between adjacent swept spokes. The arcs at both ends
// follow the hub and rim. Round the four corners before removing the window.
module window(k) {
    inner = hub_radius[k];
    outer = window_radius[k];
    twist = sweep[k];
    root_width = [2.04,1.25][k];
    flare = [0.74,0.40][k];
    roundover = [0.78,0.57][k];
    count = spokes[k];
    function radius(t) = inner + t*(outer-inner);
    function span(t) = 180/count - asin((root_width+flare*t)/(2*radius(t)));
    offset(r=roundover, $fn=40) offset(delta=-roundover)
        polygon(concat(
            [for (i=[0:20]) let(t=i/20) radial(radius(t),twist*t-span(t))],
            arc([0,0],outer,twist-span(1),twist+span(1),30,1),
            [for (i=[20:-1:0]) let(t=i/20) radial(radius(t),twist*t+span(t))],
            arc([0,0],inner,span(0),-span(0),20,1)));
}

module wheel(k) {
    n = teeth[k];
    phase = k==0 ? 0 : 180/n;  // A tooth faces a space on the line of centres.
    clocking = [16,-18][k];
    rounding = [0.26,0.15][k];
    translate([centres[k].x,centres[k].y,body_size.z-eps])
        linear_extrude(height=relief+eps, convexity=10)
            difference() {
                rotate(phase) polygon(profile(n,teeth[1-k]));
                for (i=[0:spokes[k]-1])
                    rotate(clocking + 360*i/spokes[k]) window(k);
                // The rounded hexagons and spoke windows stop on the label face.
                offset(r=rounding,$fn=28) offset(delta=-rounding)
                    circle(r=socket_radius[k],$fn=6);
            }
}

assert(abs(norm(centres[1]-centres[0]) - pitch_module*(teeth[0]+teeth[1])/2)
       < 1e-6, "Pitch circles must touch");
assert(dedendum-addendum >= clearance, "Allow space below each tooth tip");
assert(slot_size.y >= slot_size.x && corner_radius > top_bevel);
union() {
    plate();
    for (k=[0,1]) wheel(k);
}
