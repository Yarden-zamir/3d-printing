"""Same mounting tab on the offline WASM engine; selects a part by its id."""

from kit import Assembly, OpenSCAD


def build(width=46):
    a = Assembly(engine="OpenSCAD · Manifold")
    tab = OpenSCAD(f"""
$fn=96;
if (part=="tab") linear_extrude(5) difference() {{
  offset(r=3) square([{width}-6,18],center=true);
  for (x=[-15,15]) translate([x,0]) circle(r=1.7);
}}
""")
    a.add("tab", tab, color="#8BAA9D")
    return a
