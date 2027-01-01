// A print that bends: the same solids in slices along its long side, with a spring between each two.
// The springs come from the real section and the stiffness of the material, as in a beam.
const MPA = 1e7;
export const NEWTON = 1e5;

// The outline where a plane across `axis` cuts a convex solid, as corners in the two other directions.
function section(points, axis, at) {
  const [u, v] = [0, 1, 2].filter((k) => k !== axis),
    low = [],
    high = [];
  for (let i = 0; i < points.length; i += 3) (points[i + axis] < at ? low : high).push([points[i], points[i + 1], points[i + 2]]);
  const cut = [];
  for (const a of low)
    for (const b of high) {
      const k = (at - a[axis]) / (b[axis] - a[axis]);
      cut.push([a[u] + (b[u] - a[u]) * k, a[v] + (b[v] - a[v]) * k]);
    }
  if (cut.length < 3) return [];
  // Every crossing lies inside or on the outline, so their hull is the section.
  cut.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]),
    half = (list) => {
      const h = [];
      for (const p of list) {
        while (h.length > 1 && turn(h.at(-2), h.at(-1), p) <= 1e-12) h.pop();
        h.push(p);
      }
      return h.slice(0, -1);
    };
  return [...half(cut), ...half(cut.reverse())];
}
// Area, middle and second moments of all outlines together.
function measure(outlines) {
  let A = 0,
    U = 0,
    V = 0,
    uu = 0,
    vv = 0;
  for (const q of outlines)
    for (let i = 0; i < q.length; i++) {
      const [a, b] = q[i],
        [c, d] = q[(i + 1) % q.length],
        w = (a * d - c * b) / 2;
      A += w;
      U += (w * (a + c)) / 3;
      V += (w * (b + d)) / 3;
      uu += (w * (a * a + a * c + c * c)) / 6;
      vv += (w * (b * b + b * d + d * d)) / 6;
    }
  if (A < 1e-5) return;
  const mid = [U / A, V / A],
    all = outlines.flat();
  return {
    area: A,
    mid,
    u: Math.max(1e-9, uu - A * mid[0] ** 2), // bending over the first direction
    v: Math.max(1e-9, vv - A * mid[1] ** 2),
    far: [0, 1].map((k) => Math.max(...all.map((p) => Math.abs(p[k] - mid[k])))),
  };
}
// The part of a convex solid between two planes.
function slab(points, axis, from, to) {
  const out = [];
  for (let i = 0; i < points.length; i += 3) if (points[i + axis] >= from && points[i + axis] <= to) out.push(points[i], points[i + 1], points[i + 2]);
  const [u, v] = [0, 1, 2].filter((k) => k !== axis);
  for (const at of [from, to])
    for (const [a, b] of section(points, axis, at)) {
      const p = [0, 0, 0];
      p[axis] = at;
      p[u] = a;
      p[v] = b;
      out.push(...p);
    }
  return out;
}

// The print in slices, or undefined when it would hardly bend. `data` holds one part, lengths of its solids in 0.01 mm.
export function slices(data, { young, breaks }) {
  const part = data.parts[0],
    hulls = part.hulls.map((h) => h.map((x) => x / 1000)),
    at = part.at;
  const axis = data.size.indexOf(Math.max(...data.size)),
    lo = Math.min(...hulls.flatMap((h) => h.filter((_, i) => i % 3 === axis))),
    hi = Math.max(...hulls.flatMap((h) => h.filter((_, i) => i % 3 === axis))),
    long = hi - lo;
  const count = Math.max(8, Math.min(16, Math.round(long / 0.6))),
    planes = Array.from({ length: count - 1 }, (_, i) => lo + (long * (i + 1)) / count);
  // Where a calculation says that it breaks, there is a joint.
  for (const [a, x] of breaks || [])
    if ('xyz'.indexOf(a) === axis) planes[planes.reduce((best, p, i) => (Math.abs(p - x / 10) < Math.abs(planes[best] - x / 10) ? i : best), 0)] = x / 10;
  // A plane on the border of two solids misses one of them. The fullest section within a hair is the real one.
  const cuts = planes.map((x, i) => {
    let best;
    for (const d of [0, 0.02, -0.02]) {
      const found = measure(hulls.map((h) => section(h, axis, x + d)).filter((q) => q.length > 2));
      if (found && !(best?.area >= found.area * 0.98)) (best = found), (planes[i] = x + d);
    }
    return best;
  });
  if (cuts.some((c) => !c)) return;
  // How far 10 N at the end would bend it, as a beam held at the other end. Less than 5 mm is a stiff thing.
  const tip = cuts.reduce((sum, c, i) => sum + (10 * NEWTON * (hi - planes[i]) ** 2 * (long / count)) / (young * MPA * Math.min(c.u, c.v)), 0);
  if (tip < 0.5) return;
  const edges = [lo - 1e-3, ...planes, hi + 1e-3],
    lists = edges.slice(1).map((to, i) => hulls.map((h) => slab(h, axis, edges[i], to)).filter((p) => p.length >= 18));
  if (lists.some((l) => !l.length)) return;
  const [u, v] = [0, 1, 2].filter((k) => k !== axis);
  const middles = lists.map((_, i) => {
    const p = [0, 0, 0];
    p[axis] = (edges[i] + edges[i + 1]) / 2;
    return p;
  });
  return {
    ...data,
    flex: { axis, edges: edges.map((e) => e + at[axis]), young },
    parts: lists.map((l, i) => ({
      name: 'slice-' + i,
      at: middles[i].map((x, k) => x + at[k]),
      grams: part.grams / lists.length, // weighed below, when the solids are known
      hulls: l.map((p) => p.map((x, k) => (x - middles[i][k % 3]) * 1000)),
    })),
    joints: cuts.map((c, i) => {
      const gap = (edges[i + 2] - edges[i]) / 2,
        p = [0, 0, 0];
      p[axis] = planes[i];
      p[u] = c.mid[0];
      p[v] = c.mid[1];
      // Turning about u bends over v, and the other way round. A flat section twists with four times its weak side.
      const k = [0, 0, 0];
      k[u] = (young * MPA * c.v) / gap;
      k[v] = (young * MPA * c.u) / gap;
      k[axis] = (1.43 * young * MPA * Math.min(c.u, c.v)) / gap;
      return { a: i, b: i + 1, at: p.map((x, q) => x + at[q]), spring: k, section: { axis, across: [u, v], ...c } };
    }),
  };
}
// Stress in a slice joint, in the frame of the print: pull and shear over the area, bending at the farthest fiber.
export function strain(s, f, m) {
  const [u, v] = s.across;
  return Math.hypot(...f) / s.area + (Math.abs(m[u]) * s.far[1]) / s.v + (Math.abs(m[v]) * s.far[0]) / s.u;
}
