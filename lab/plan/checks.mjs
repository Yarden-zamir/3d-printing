import { readZip } from '../slice-file.mjs';
import { clearance } from './compare.mjs';

// Is there a wall near each extreme of every input solid? Endpoints only;
// report uncertainty on rounded, tapered and arc-fitted edges, not a false pass.
export function details(gcode, objects, layer) {
  const checks = objects.flatMap(o => Object.entries(o.probes).flatMap(([id, points]) =>
    points.map(([x,y,z]) => ({ id,x,y,z, near:false }))));
  let active = [], wall = false, x, y;
  for (const m of gcode.matchAll(/^; (?:Z_HEIGHT: [\d.]+|FEATURE: [^\n]+)|^G[0123] [^\n]*/gm)) {
    const l = m[0];
    if (l.startsWith('; Z_HEIGHT:')) {
      const z = Number(l.slice(12));
      active = checks.filter(p => !p.near && Math.abs(z-p.z) <= Math.max(.5, layer*2.1));
    } else if (l.startsWith('; FEATURE:')) {
      wall = /wall|gap infill|top surface|bottom surface/i.test(l);
    } else if (active.length) {
      const a = l.match(/ X(-?[\d.]+)/), b = l.match(/ Y(-?[\d.]+)/);
      if (a) x = +a[1];
      if (b) y = +b[1];
      if (wall && (a || b) && / E[.\d]/.test(l)) for (const p of active) {
        if ((x-p.x)**2 + (y-p.y)**2 < 1.2**2) p.near = true;
      }
    }
  }
  const missed = checks.filter(p => !p.near);
  return { checked:checks.length, missed, method:'Extruding wall/surface endpoints within 1.2 mm XY and two layers (at least 0.5 mm) of six mesh extremes.',
    limitations:'Sampled endpoints only. Curves may miss; nearby walls can mask losses. Inspect thin features in preview.' };
}

export function validate(path, plate, r, s, summary, audit) {
  const a = audit(path);
  const require = (ok, msg) => { if (!ok) throw Error(msg); };
  require(!a.errors.length, a.errors.join('; '));
  const { mode } = r.meta, seq = mode === 'by object';
  require(a.tools?.length === r.rolls.length, 'Unexpected tool count in G-code');
  require(a.changes === summary.changes && Math.abs(a.grams-summary.grams) < .1 && Math.abs(a.seconds-summary.seconds) <= 2,
    'Studio metadata and G-code totals disagree');
  require(Number.isFinite(a.height_mm) && a.height_mm <= 256, 'Unknown height or exceeds build volume');
  const risks = [];
  if (seq) {
    require(a.tools.every((t,i) => i === t) && a.changes === r.rolls.length-1, 'By-object tool order changed');
    require(a.objects?.length === plate.objects.length && a.objects.every((o,i) => o.tools.length === 1 && o.tools[0] === i),
      'Cannot verify individual by-object envelopes and order');
    a.clearance = clearance(a.objects, s.clearance);
  }
  if (mode === 'height') require(a.changes === r.rolls.length-1, 'Height bands became within-layer switches.');
  for (const [i,m] of r.rolls.entries()) {
    const t = a.temperatures?.find(o => o.tool === i);
    require(t?.bed_c?.length && t.bed_c.every(x => x === m.bed_c), m.id + ': bed target does not match preset');
    require(t?.nozzle_c?.length && t.nozzle_c.every(x => [m.nozzle_c,m.first_nozzle_c].includes(x)), m.id + ': nozzle target does not match preset');
  }
  const code = readZip(path).get('Metadata/plate_1.gcode')().toString('latin1');
  const reheat = r.rolls.map(m => m.grade).join() === 'tpu,hs';
  if (reheat) require(/^\s*M190 S75\s+G4 S90\s+M109 S230\b/m.test(code), 'Unverified bed warm-up');
  for (const m of code.matchAll(/^\s*M620\.10 A1\b[^\n]*?\bT(\d+)\s+P(\d+)[^\n]*[\s\S]*?^\s*T(\d+)\b/gm)) {
    const roll = r.rolls[+m[3]];
    if (roll?.grade === 'hs') require(+m[1] <= 260 && +m[2] <= 260, 'eSUN PETG+HS exceeds 260 °C during flush');
  }
  a.thin_details = details(code, plate.objects, +r.meta.profiles[0].overrides.layer_height);
  const missing = a.thin_details.missed;
  if (missing.length) {
    risks.push('Check ' + missing.length + ' potentially lost edge samples: ' + [...new Set(missing.map(p => p.id))].join(', '));
    for (const obj of plate.objects) for (const [id, pts] of Object.entries(obj.probes)) {
      require(missing.filter(p => p.id === id).length < pts.length, id + ': no matching deposition at any sampled extreme');
    }
  }
  if (reheat) risks.push('Finished TPU sees 35 → 75 °C; check softening or release. Bed wait duration is not guaranteed by the estimate.');
  for (const w of summary.warnings) risks.push(JSON.stringify(w));
  const warnings = [...new Set([...a.warnings,...risks])];
  return { audit:a, reheat, warnings, risk: Math.min(25, warnings.length*2 + (reheat ? 5 : 0)
    + (a.support_g > 0 ? 3 : 0) + (a.height_mm > 100 ? 3 : 0) + (seq ? 2 : 0)) };
}
