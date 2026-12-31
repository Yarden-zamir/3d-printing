"""An R3 mounting tab with M3 through holes. Pass --cad for PartUp."""

from kit import Assembly, Partdown


def build(width=46):
    a = Assembly(engine="PartUp")
    tab = Partdown(f"""partdown 2
part "Tab" {{
  sketch plate on xy(0) {{
    rim = rect({width}, 24, corner: 3) - move(circle(r: 1.7), by: [-15, 0]) - move(circle(r: 1.7), by: [15, 0])
  }}
  base = extrude(plate, 5)
}}
""")
    a.add("tab", tab, color="#8BAA9D")
    return a
