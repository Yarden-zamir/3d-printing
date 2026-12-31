// A read-only audit of Studio's P2S toolpath. No printer, slicer, or store access.
import { readZip } from '../slice-file.mjs';

const round = (n, places = 2) => Number.isFinite(n) ? Number(n.toFixed(places)) : null;
const add = (a, v) => { if (v !== null && !a.includes(v)) a.push(v); };

function duration(header) {
  const time = /; total estimated time:\s*([^;\r\n]+)/i.exec(header)?.[1].trim();
  if (!time || !/^(?:\d+[dhms]\s*)+$/.test(time)) return null;
  let seconds = 0;
  for (const [, n, unit] of time.matchAll(/(\d+)([dhms])/g))
    seconds += n * { d: 86400, h: 3600, m: 60, s: 1 }[unit];
  return seconds;
}

// A new stroke must touch something *already* printed. Defer marking the
// entire stroke until travel so a floating loop cannot support itself.
function contactScan(settings) {
  const pitch = 0.25, side = 1040; // P2S bed plus padding
  const tops = new Float32Array(side * side); // negative marks support
  const cells = [], unsupported_starts = [];
  let start, anchored, gap, support, support_gap_starts = 0;
  const topGap = Number(settings.support_top_z_distance ?? 0);
  const bottomGap = Number(settings.support_bottom_z_distance ?? 0);

  function finish() {
    if (!start) return;
    if (!anchored) {
      if (gap) support_gap_starts++;
      else unsupported_starts.push(start);
    }
    for (const cell of cells) tops[cell] = support ? -start.z : start.z;
    cells.length = 0;
    start = null;
  }

  function segment(x, y, x1, y1, z, width, thickness, isSupport, where) {
    if (start && (z !== start.z || support !== isSupport)) finish();
    if (!start) {
      start = { ...where(), x, y, z };
      anchored = z <= thickness + 0.01;
      gap = false;
      support = isSupport;
    }
    // Intentionally generous: allow a wide lower bead and grid rounding.
    const radius = Math.ceil((width / 2 + 0.45 + pitch) / pitch);
    const steps = Math.ceil(Math.max(Math.abs(x1 - x), Math.abs(y1 - y)) / pitch);
    for (let k = 0; k <= steps; k++) {
      const ix = Math.round((x + (x1 - x) * k / steps) / pitch) + 7;
      const iy = Math.round((y + (y1 - y) * k / steps) / pitch) + 7;
      const cell = iy * side + ix;
      if (cell === cells.at(-1)) continue;
      cells.push(cell);
      if (anchored) continue;
      for (let j = -radius; j <= radius && !anchored; j++) {
        for (let i = -radius; i <= radius; i++) {
          const lower = tops[cell + j * side + i];
          if (!lower || Math.abs(lower) > z + 0.01) continue;
          const air = z - thickness - Math.abs(lower);
          if (air <= 0.01) { anchored = true; break; }
          if ((lower < 0 && !support && air <= topGap + 0.01) ||
              (lower > 0 && support && air <= bottomGap + 0.01)) gap = true;
        }
      }
    }
  }
  return { segment, finish, result() { finish(); return { unsupported_starts, support_gap_starts }; } };
}

// M140 after a matching M190 does not cancel the wait. A new target does.
// Keep the wait status as of the *first* deposition at the new target.
function thermal(errors, warnings, objects) {
  const temperature_changes = [], reheats = [], waits = [];
  const bed = { heater: 'bed' }, nozzle = { heater: 'nozzle' };
  let lastTool, dirty = true, missingNozzleWaits = 0;
  function set(heater, target, command, line) {
    if (target === undefined) return;
    if (target !== heater.target) {
      // A target can drop and rise between deposits (e.g. a long park).
      heater.riseFrom = target > heater.target && heater.printed !== undefined ? heater.target : null;
      Object.assign(heater, { target, command, line, wait_line: null });
      dirty = true;
    }
    if (command === 'M190' || command === 'M109') {
      heater.wait_line = line;
      waits.push({ line, command, target_c: target });
    }
  }
  function deposit(row, layer, line) {
    if (!dirty && lastTool === row.tool) return;
    lastTool = row.tool;
    add(row.bed_c, bed.target ?? null);
    add(row.nozzle_c, nozzle.target ?? null);
    for (const h of [bed, nozzle]) {
      if (h.target === h.printed && h.riseFrom == null) continue;
      const from = h.target > h.printed ? h.printed : h.riseFrom ?? h.printed;
      const event = { heater: h.heater, from_c: from ?? null, to_c: h.target,
        command: h.command, line: h.line, wait_line: h.wait_line, layer, deposit_line: line, tool: row.tool };
      temperature_changes.push(event);
      if (h.target > from && h === bed) {
        if (!h.wait_line) errors.push(`Bed rise ${from} → ${h.target} °C without M190 before deposition at layer ${layer}, line ${line}`);
        const ids = [...objects.keys()];
        if (ids.length) {
          reheats.push({ ...event, objects: ids });
          warnings.add(`Bed rise ${from} → ${h.target} °C reheats previously printed objects: ${ids.join(', ')}`);
        }
      }
      if (h === nozzle && h.printed !== undefined && !h.wait_line) missingNozzleWaits++;
      h.printed = h.target;
      h.riseFrom = null;
    }
    dirty = false;
  }
  return {
    bed: (...args) => set(bed, ...args), nozzle: (...args) => set(nozzle, ...args), deposit,
    result() {
      if (missingNozzleWaits) warnings.add(`${missingNozzleWaits} nozzle target change(s) without explicit M109; AMS firmware waits unknown`);
      return { temperature_changes, reheats, waits };
    },
  };
}

// Studio fits G17 I/J arcs to tree supports. Approximate each by chords
// with sagitta <= 0.005 mm; account for E only once, not per chord.
function arcPath(cmd, a, x0, y0, x, y) {
  const i = a.I ?? 0, j = a.J ?? 0, radius = Math.hypot(i, j);
  const cx = x0 + i, cy = y0 + j;
  if (!(radius > 0) || Math.abs(Math.hypot(x - cx, y - cy) - radius) > 0.01 || a.P > 1) return null;
  const angle = Math.atan2(-j, -i);
  let sweep = Math.atan2(y - cy, x - cx) - angle;
  if (x === x0 && y === y0) sweep = 0;
  if (cmd === 'G2' && sweep >= 0) sweep -= 2 * Math.PI;
  if (cmd === 'G3' && sweep <= 0) sweep += 2 * Math.PI;
  const steps = Math.ceil(Math.abs(sweep) * Math.sqrt(radius / 0.04));
  if (!(steps > 0 && steps <= 2048)) return null;
  const path = [];
  for (let k = 1; k < steps; k++) {
    const theta = angle + sweep * k / steps;
    path.push([cx + radius * Math.cos(theta), cy + radius * Math.sin(theta)]);
  }
  path.push([x, y]);
  return { path, length: Math.abs(sweep) * radius };
}

function argumentsOf(code) {
  const args = {};
  const re = /([A-Z])([-+]?(?:\d+\.?\d*|\.\d+))/g;
  let match;
  while ((match = re.exec(code))) args[match[1]] = Number(match[2]);
  return args;
}

export function audit(path) {
  const zip = readZip(path);
  const plates = [...zip.keys()].filter(name => /^Metadata\/plate_\d+\.gcode$/.test(name));
  if (plates.length !== 1) throw Error('Expected exactly one sliced plate');
  const settings = JSON.parse(zip.get('Metadata/project_settings.config')?.().toString() ?? '{}');
  const gcode = zip.get(plates[0])().toString('latin1');
  const header = gcode.slice(0, 4096);
  const densities = settings.filament_density ?? /; filament_density: (.*)/.exec(header)?.[1].split(',');
  const diameters = settings.filament_diameter ?? /; filament_diameter: (.*)/.exec(header)?.[1].split(',');
  const seconds = duration(header);
  const errors = [], warnings = new Set(), pauses = [];
  const objects = new Map(), rows = new Map();
  const heat = thermal(errors, warnings, objects), scan = contactScan(settings);
  let line = 0, layer = 0, layers = 0, active = false;
  let tool = null, row, pending, changes = 0, unknownFlush = false;
  let feature = '', bridge = false, bridges = 0, id = null, labelled = true;
  let thickness = Number(settings.initial_layer_print_height ?? settings.layer_height), width = Number(settings.line_width);
  let nominal = thickness, newLayer = false;
  let x, y, z, e = 0, relative = false, relativeE = true, feed;
  let motion = 0, dwell = 0, height = null, complete = true;
  const where = () => ({ line, layer, feature, object: id, tool });

  function select(index) {
    if (index >= 255) return;
    if (!rows.has(index)) {
      const density = Number(densities?.[index]), diameter = Number(diameters?.[index]);
      rows.set(index, { tool: index, material: settings.filament_type?.[index] ?? null,
        bed_c: [], nozzle_c: [], deposited: 0, tower: 0, support: 0, purge: 0,
        factor: density > 0 && diameter > 0 ? density * Math.PI * (diameter / 2) ** 2 / 1000 : NaN });
    }
    row = rows.get(index);
    if (tool !== null && index !== tool) {
      changes++;
      if (pending?.L >= 0) row.purge += pending.L;
      else unknownFlush = true;
    }
    if (pending) heat.nozzle(pending.P, 'M620.10', pending.line);
    pending = null;
    tool = index;
  }

  function move(cmd, a) {
    const x0 = x, y0 = y, z0 = z;
    if (a.X !== undefined) x = relative ? x + a.X : a.X;
    if (a.Y !== undefined) y = relative ? y + a.Y : a.Y;
    if (a.Z !== undefined) z = relative ? z + a.Z : a.Z;
    const extrusion = a.E === undefined ? 0 : relativeE ? a.E : a.E - e;
    e += extrusion;
    feed = a.F ?? feed;
    if (!active) return;
    const xy = x !== x0 || y !== y0;
    const curved = cmd === 'G2' || cmd === 'G3';
    const arc = curved && arcPath(cmd, a, x0, y0, x, y);
    const distance = arc ? Math.hypot(arc.length, z - z0) :
      xy || z !== z0 ? Math.hypot(x - x0, y - y0, z - z0) : Math.abs(extrusion);
    if (distance) motion += feed > 0 ? 60 * distance / feed : NaN;
    if (!(extrusion > 0 && (xy || curved))) {
      if (xy || curved || z !== z0 || extrusion < 0) scan.finish();
      return;
    }
    if (!row || !feature || feature === 'Custom' || !Number.isFinite(x0 + y0 + x + y + z) ||
        (curved && (!arc || z !== z0))) {
      if (complete) errors.push(`Cannot audit deposition at line ${line}: missing tool, feature or coordinates, or unsupported arc`);
      complete = false;
      return;
    }
    row.deposited += extrusion;
    heat.deposit(row, layer, line);
    height = Math.max(height ?? z, z);
    if (bridge) { bridges++; bridge = false; }
    if (/^(?:Prime|Wipe) tower/i.test(feature)) { row.tower += extrusion; return; }
    const support = /^Support/i.test(feature);
    if (support) row.support += extrusion;
    if (arc) {
      let px = x0, py = y0;
      for (const [nx, ny] of arc.path) {
        if (nx !== px || ny !== py) segment(px, py, nx, ny, support, width / 2 + 0.01);
        px = nx; py = ny;
      }
    } else segment(x0, y0, x, y, support, width / 2);
  }

  function segment(x0, y0, x, y, support, radius) {
    if (!(width > 0 && width <= 2 && thickness > 0 && thickness <= 0.5) ||
        !(z > 0 && z <= 256) || Math.min(x, y, x0, y0) < 0 || Math.max(x, y, x0, y0) > 256) {
      if (complete) errors.push(`Cannot check stroke at line ${line}: missing or out of range width, layer height or XY`);
      complete = false;
      return;
    }
    // A bridge's strand diameter may be twice the actual layer step.
    const step = /\bBridge$/i.test(feature) ? nominal : thickness;
    scan.segment(x0, y0, x, y, z, width, step, support, where);
    if (/^(?:Skirt|Brim)/i.test(feature)) return;
    if (!Number.isInteger(id)) { labelled = false; return; }
    if (!objects.has(id)) objects.set(id, { id, bbox: [x, y, x, y], height_mm: z, tools: [] });
    const obj = objects.get(id), box = obj.bbox;
    box[0] = Math.min(box[0], Math.min(x0, x) - radius);
    box[1] = Math.min(box[1], Math.min(y0, y) - radius);
    box[2] = Math.max(box[2], Math.max(x0, x) + radius);
    box[3] = Math.max(box[3], Math.max(y0, y) + radius);
    obj.height_mm = Math.max(obj.height_mm, z);
    add(obj.tools, tool);
  }

  // Avoid splitting large plates into millions of retained strings.
  let start = 0, end;
  while (start < gcode.length) {
    line++;
    end = gcode.indexOf('\n', start);
    if (end < 0) end = gcode.length;
    const text = gcode.slice(start, end).trim();
    start = end + 1;
    if (!text) continue;
    if (text[0] === ';') {
      if (text === '; CHANGE_LAYER') {
        scan.finish();
        layer = ++layers;
        active = newLayer = true;
      } else if (text === '; MACHINE_END_GCODE_START') active = false;
      else if (text.startsWith('; FEATURE: ')) {
        feature = text.slice(11);
        bridge = /\bBridge$/i.test(feature);
      } else if (text.startsWith('; LAYER_HEIGHT: ')) {
        thickness = Number(text.slice(16));
        if (newLayer) nominal = thickness;
        newLayer = false;
      } else if (text.startsWith('; LINE_WIDTH: ')) width = Number(text.slice(14));
      else if (text.startsWith('; OBJECT_ID: ')) id = Number(text.slice(13));
      else if (text.startsWith('; start printing object, unique label id: ')) id = Number(text.split(': ')[1]);
      else if (text.startsWith('; stop printing object, unique label id: ') && id === Number(text.split(': ')[1])) id = null;
      continue;
    }
    const semicolon = text.indexOf(';');
    const code = semicolon < 0 ? text : text.slice(0, semicolon);
    const cmd = /^\S+/.exec(code)[0];
    const a = argumentsOf(code.slice(cmd.length));
    if (cmd === 'G1' || cmd === 'G0' || cmd === 'G2' || cmd === 'G3') move(cmd, a);
    else if (cmd === 'G90' || cmd === 'G91') relative = cmd === 'G91';
    else if (cmd === 'M82' || cmd === 'M83') relativeE = cmd === 'M83';
    else if (cmd === 'G92') { x = a.X ?? x; y = a.Y ?? y; z = a.Z ?? z; e = a.E ?? e; }
    else if (cmd === 'M73' && a.L > 0) layer = a.L;
    else if (cmd === 'M620.10' && a.A === 1) pending = { ...a, line };
    else if (/^T\d+$/.test(cmd)) select(Number(cmd.slice(1)));
    else if (cmd === 'M140' || cmd === 'M190') heat.bed(a.S ?? a.R, cmd, line);
    else if (cmd === 'M104' || cmd === 'M109') heat.nozzle(a.S ?? a.R, cmd, line);
    else if ((cmd === 'M400' && a.U === 1) || /^(?:PAUSE|M0|M1|M25|M600)$/.test(cmd)) {
      const command = cmd === 'M400' ? 'M400 U1' : cmd;
      pauses.push({ layer: layer || null, line, command });
      errors.push(`Planned pause ${command} at layer ${layer || 'unknown'}, line ${line}`);
    } else if (active && (cmd === 'G4' || cmd === 'M400')) dwell += a.S ?? (a.P ?? 0) / 1000;
  }

  const contacts = scan.result();
  const first = contacts.unsupported_starts[0];
  if (first) errors.push(`${contacts.unsupported_starts.length} unsupported start(s); first at layer ${first.layer}, line ${first.line}`);
  if (height === null) { complete = false; errors.push('No auditable deposition on plate'); }
  if (!labelled) warnings.add('Missing object labels; per-object bounds unknown');
  if (seconds === null) warnings.add('Missing G-code time estimate');
  if (unknownFlush) warnings.add('Missing AMS flush length for a tool change');
  const materials = [...rows.values()];
  const mass = key => materials.reduce((g, r) => g + (r[key] ? r[key] * r.factor : 0), 0);
  const deposited = complete ? mass('deposited') : NaN;
  const purge = unknownFlush || !rows.size ? NaN : mass('purge');
  if (complete && !Number.isFinite(deposited)) warnings.add('Missing filament diameter or density');
  const temperatures = materials.map(({ tool, material, bed_c, nozzle_c }) => ({
    tool, material, bed_c: bed_c.length ? bed_c : null, nozzle_c: nozzle_c.length ? nozzle_c : null,
  }));
  return {
    seconds, motion_seconds: complete ? round(motion) : null, dwell_seconds: layers ? round(dwell) : null,
    grams: round(deposited + purge), deposited_g: round(deposited), purge_g: round(purge),
    tower_g: complete ? round(mass('tower')) : null, support_g: complete ? round(mass('support')) : null,
    tools: [...rows.keys()], changes: rows.size ? changes : null, layers: layers || null,
    bridges: complete ? bridges : null, height_mm: complete ? round(height, 4) : null,
    objects: complete && labelled ? [...objects.values()].map(o => ({ ...o, bbox: o.bbox.map(v => round(v, 5)) })) : null,
    ...contacts, temperatures, ...heat.result(), pauses, errors, warnings: [...warnings],
    provenance: { seconds: 'slicer estimate', grams: 'calculated', source: 'G-code' },
  };
}
