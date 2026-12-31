// The toolpath of one plate as flat arrays: every extruding move with its layer, filament, kind and width.
// The sum of extruded filament is compared with the slicer's own header, so a parser gap shows on the page.
import { readZip } from '../slice-file.mjs';

export const PATHS = 2;
const KINDS = ['Outer wall', 'Inner wall', 'Overhang wall', 'Top surface', 'Bottom surface', 'Internal solid infill', 'Sparse infill', 'Bridge', 'Gap infill', 'Support', 'Support interface', 'Prime tower', 'Other'];

export function packPaths(file, plate = 1) {
  const entry = readZip(file).get(`Metadata/plate_${plate}.gcode`);
  if (!entry) throw Error(`Plate ${plate} holds no toolpath.`);
  const text = entry().toString('latin1');
  let room = 1 << 18, n = 0;
  const grow = (a, k) => { const b = new a.constructor(room * k); b.set(a); return b; };
  let xy = new Int16Array(room * 4), z = new Uint16Array(room), layer = new Uint16Array(room), kind = new Uint8Array(room), tool = new Uint8Array(room), width = new Uint8Array(room);
  const layers = [], length = {}, unknown = new Set();
  let X = 0, Y = 0, Z = 0, k = 12, w = 42, t = 0, at = -1, absolute = false, E = 0, clipped = 0, left = null, start = null, running = false;
  const add = (x, y) => {
    if (at < 0 || !running) return;
    const p = [X, Y, x, y].map(v => Math.round(v * 100));
    if (p.some(v => v > 32767 || v < -32768)) return clipped++;
    if (n === room) { room *= 2; xy = grow(xy, 4); [z, layer, kind, tool, width] = [z, layer, kind, tool, width].map(a => grow(a, 1)); }
    xy.set(p, n * 4); z[n] = Math.round(Z * 100); layer[n] = at; kind[n] = k; tool[n] = t; width[n] = Math.min(255, Math.round(w * 100)); n++;
  };
  w = 0.42;
  for (let from = 0, to; from < text.length; from = to + 1) {
    to = text.indexOf('\n', from); if (to < 0) to = text.length;
    while (text.charCodeAt(from) === 32 || text.charCodeAt(from) === 9) from++;
    const c = text[from];
    if (c === ';') {
      const line = text.slice(from + 1, Math.min(to, from + 90)).trim();
      if (line === 'CHANGE_LAYER') { if (layers.length) layers.at(-1).end = n; at++; layers.push({ z: null, h: null, end: n, left }); }
      else if (line.startsWith('Z_HEIGHT:') && at >= 0) layers[at].z = +line.slice(9);
      else if (line.startsWith('LAYER_HEIGHT:') && at >= 0) layers[at].h ??= +line.slice(13);
      else if (line.startsWith('LINE_WIDTH:')) w = +line.slice(11) || w;
      else if (line === 'MACHINE_START_GCODE_END') running = true;
      else if (line === 'MACHINE_END_GCODE_START') running = false;
      else if (line.startsWith('FEATURE:')) {
        const name = line.slice(8).trim(), found = KINDS.indexOf(name === 'Floating vertical shell' ? 'Internal solid infill' : name === 'Support transition' ? 'Support interface' : name);
        if (found < 0) unknown.add(name);
        k = found < 0 ? 12 : found;
      }
      continue;
    }
    if (c === 'T') { const m = +text.slice(from + 1, to).split(/[ ;]/)[0]; if (m < 255) t = m; continue; }
    if (c === 'M') {
      if (text.startsWith('M83', from)) absolute = false; else if (text.startsWith('M82', from)) absolute = true;
      else if (text.startsWith('M73', from)) { const m = /\bR(\d+)/.exec(text.slice(from, to)); if (m) { left = +m[1]; start ??= left; } }
      continue;
    }
    if (c !== 'G') continue;
    const semi = text.indexOf(';', from), line = text.slice(from, semi >= 0 && semi < to ? semi : to), code = /^G(\d+)/.exec(line)?.[1];
    if (code === '92') { const e = /E(-?[\d.]+)/.exec(line); if (e) E = +e[1]; continue; }
    if (code !== '0' && code !== '1' && code !== '2' && code !== '3') continue;
    const v = {};
    for (const m of line.matchAll(/([XYZEIJ])(-?\d*\.?\d+)/g)) v[m[1]] = +m[2];
    const nx = v.X ?? X, ny = v.Y ?? Y, e = v.E === undefined ? 0 : absolute ? v.E - E : v.E;
    if (absolute && v.E !== undefined) E = v.E;
    if (v.Z !== undefined) Z = v.Z;
    if (e && running) length[t] = (length[t] ?? 0) + e; // retractions included, as the slicer counts
    if (e > 0 && (nx !== X || ny !== Y)) {
      if (code > 1 && (v.I !== undefined || v.J !== undefined)) {
        const cx = X + (v.I ?? 0), cy = Y + (v.J ?? 0), r = Math.hypot(X - cx, Y - cy), a = Math.atan2(Y - cy, X - cx);
        let turn = Math.atan2(ny - cy, nx - cx) - a;
        if (code === '2' && turn >= 0) turn -= 2 * Math.PI;
        if (code === '3' && turn <= 0) turn += 2 * Math.PI;
        const steps = Math.max(1, Math.ceil(Math.abs(turn) / Math.max(0.05, 2 * Math.acos(Math.max(0, 1 - 0.01 / Math.max(r, 0.02))))));
        for (let i = 1; i <= steps; i++) { const x = i === steps ? nx : cx + r * Math.cos(a + (turn * i) / steps), y = i === steps ? ny : cy + r * Math.sin(a + (turn * i) / steps); add(x, y); X = x; Y = y; }
      } else add(nx, ny);
    }
    X = nx; Y = ny;
  }
  if (layers.length) layers.at(-1).end = n;
  if (!n) throw Error('No extruding move was found in this toolpath.');
  const says = (text.match(/^; total filament length \[mm\] : (.+)$/m)?.[1] ?? '').split(',').map(Number), who = (text.match(/^; filament: (.+)$/m)?.[1] ?? '').split(',').map(Number);
  const parts = [xy.subarray(0, n * 4), z.subarray(0, n), layer.subarray(0, n), kind.subarray(0, n), tool.subarray(0, n), width.subarray(0, n)];
  const used = [...new Set(kind.subarray(0, n))].sort((a, b) => a - b);
  const head = Buffer.from(JSON.stringify({
    v: PATHS, moves: n, kinds: KINDS, used, layers, minutes: start, clipped, unknown: [...unknown], bed: [256, 256],
    filament_mm: Object.entries(length).map(([tool, mm]) => ({ tool: +tool, read: Math.round(mm), slicer: says[who.indexOf(+tool + 1)] ?? null })),
  }).padEnd(4, ' '));
  const lead = Buffer.alloc(4); lead.writeUInt32LE(head.length);
  return Buffer.concat([lead, head, ...parts.map(a => new Uint8Array(a.buffer, a.byteOffset, a.byteLength))]);
}
