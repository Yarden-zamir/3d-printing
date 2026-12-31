const round = x => Math.round(x * 100) / 100;
const sum = (list, key) => list.every(x => Number.isFinite(x[key])) ? round(list.reduce((n, x) => n + x[key], 0)) : null;
const median = xs => {
  const a = xs.toSorted((x, y) => x - y);
  return (a[Math.floor((a.length - 1)/2)] + a[Math.floor(a.length/2)]) / 2;
};

// Separate observed scale weights from slicer numbers copied into job history.
// A pause with unknown length is not zero. Do not train on interrupted prints.
export function feedback(jobs) {
  const clean = jobs.filter(j => j.status === 'finished' && /^(?:Carl|Bambu Lab P2S)$/i.test(j.printer));
  const time = [], weight = [];
  for (const j of clean) {
    const src = j.provenance ?? {};
    const recorded = s => /printer|user|measured|scale|weighed|calculated from both times|studio history/i.test(s)
      && !/never|estimate|unweighed|not weighed|unknown|inferred/i.test(s);
    const s = j.slice_seconds ?? j.estimated_s;
    if (s > 0 && j.actual_s > 0 && j.paused_s === 0 && recorded(src.actual_s))
      time.push({ job: j.id, estimated: s, actual: j.actual_s });
    if (j.slice_grams > 0 && j.grams > 0 && recorded(src.grams) && /scale|weighed|measured|^user$/i.test(src.grams))
      weight.push({ job: j.id, estimated: j.slice_grams, actual: j.grams });
  }
  function model(rows) {
    const n = rows.length, ratios = rows.map(r => r.actual / r.estimated);
    const factor = n >= 5 ? median(ratios) : null;
    return { samples: n, factor, method: n < 5 ? 'Not enough measured samples (need 5); use uncorrected estimate.' :
      'Median actual / sliced for finished P2S jobs; not an actual measurement.', recent: rows.slice(-5) };
  }
  return { seconds: model(time), grams: model(weight) };
}

// Conservative rectangular toolhead envelope. Keep completed objects below
// the rod even when in different Y rows: homing/travel may cross either row.
export function clearance(boxes, h) {
  if (!boxes?.length || boxes.length < 2) throw Error('By-object clearance unknown: need measured object envelopes');
  const gaps = [];
  for (const [i, a] of boxes.slice(0,-1).entries()) {
    if (!Number.isFinite(a.height_mm) || a.height_mm + 1 > Math.min(h.rod, h.lid))
      throw Error('By-object gantry collision: earlier object exceeds rod/lid clearance');
    for (const b of boxes.slice(i+1)) {
      const dx = Math.max(0, a.bbox[0]-b.bbox[2], b.bbox[0]-a.bbox[2]);
      const dy = Math.max(0, a.bbox[1]-b.bbox[3], b.bbox[1]-a.bbox[3]);
      const gap = Math.hypot(dx, dy);
      if (!(gap >= h.radius+1 && dy >= h.offset+1))
        throw Error('By-object nozzle collision: too little toolhead or rod clearance');
      gaps.push(round(gap));
    }
  }
  return { smallest_xy_mm: Math.min(...gaps), highest_earlier_mm: Math.max(...boxes.slice(0,-1).map(x => x.height_mm)),
    envelope_mm: h, method: 'Object envelopes, full toolhead radius, Y rod offset, earlier heights + 1 mm. Not a motion simulation.' };
}

export function shortlist(layouts, input, head, limit) {
  const { purpose, materials, policy } = input;
  const structural = purpose === 'structural', display = purpose === 'display';
  const presets = structural ? [[.25,4,20], [.24,4,25], [.25,5,20]]
    : display ? [[.16,3,10], [.2,3,10], [.12,3,12]]
    : [[.2,3,10], [.2,3,8], [.16,3,10], [.22,3,10]];
  const rejected = [], candidates = [];
  for (const layout of layouts) {
    const { mode, plates, variant } = layout;
    const seq = mode === 'by object';
    const alt = variant === 'alternate pose';
    const hasOverhang = plates.some(p => p.poses.some(o => o.needs_support));
    try {
      if (seq) {
        const objects = plates[0].objects;
        clearance(objects.map(({ bounds: [lo,hi] }) => ({ bbox: [...lo.slice(0,2), ...hi.slice(0,2)], height_mm: hi[2] })), head);
        const order = objects.map(o => materials.find(m => m.id === o.spool));
        const grades = order.map(m => m.grade);
        if (new Set(grades).size > 1 && grades.join() !== 'tpu,hs')
          throw Error('No verified handover for ' + order.map(m => m.material + ' (' + m.bed_c + ' °C bed)').join(' → ') +
            '; cooling may release earlier parts, heating may deform them. Use separate plates.');
      }
      const mixed = mode === 'by layer' || mode === 'height';
      const sink = mixed && variant !== 'assembled' && plates.some(p => p.objects.some(o => o.extra));
      const variants = alt ? [0] : presets.map((_,i) => i);
      for (const i of variants) {
        const [layer,walls,infill] = presets[i];
        const eligible = mixed && materials.length > 1 && !structural;
        const flush = eligible ? (sink && i === 0 ? 'extra' : i === 1 ? 'tower' : 'infill') : 'tower';
        const gentle = structural || plates.some(p => p.poses.some(o => o.size[2] > 90));
        if (policy.support === 'required' && seq) continue;
        for (const support of policy.support === 'required' ? [true] :
          policy.support === 'never' || seq || !hasOverhang || i !== 0 ? [false] : [false, true]) {
          const penalty = (alt ? 2.5 : 0) + (mixed ? variant === 'assembled' ? .25 : 1.2 : mode === 'separate' ? .5 : 0)
            + (support ? 1.6 : 0) + i + (mode === 'separate' && materials.length > 1 && i > 0 ? 1.5 : 0);
          const settings = { layer,walls,infill,flush,support,gentle };
          candidates.push({ ...layout, settings, penalty });
        }
      }
    } catch (e) { rejected.push({ mode, reason:e.message }); }
  }
  return { selected: candidates.sort((a,b) => a.penalty-b.penalty).slice(0, limit), generated: candidates.length, rejected };
}

export function summarize(candidate, plates, input, calibration) {
  const { mode, variant, settings:q } = candidate;
  const totals = Object.fromEntries(['seconds','grams','changes','purge_g','support_g','tower_g'].map(k => [k, sum(plates,k)]));
  if (Object.values(totals).some(x => x === null)) throw Error('Incomplete counters; cannot rank waste or time.');
  const waste_g = round(totals.purge_g + totals.tower_g + totals.support_g);
  const poses = candidate.plates.flatMap(p => p.poses);
  const cross = Math.max(...poses.map(p => p.across_layers ?? 0));
  const scars = Math.max(...poses.map(p => p.visible_down ?? 0));
  const warnings = new Set(plates.flatMap(p => p.warnings));
  for (const m of input.materials) {
    const required = plates.flatMap(p => p.spools).filter(s => s.id === m.id).reduce((n,s) => n+s.grams,0);
    if (m.remaining_g != null && required > m.remaining_g) throw Error(m.id + ': estimated ' + round(required) + ' g exceeds stored remainder.');
    if (m.remaining_g == null) warnings.add(m.slot + ': unknown remaining weight. Verify at least ' + round(required) + ' g plus setup margin.');
  }
  const assembly = variant === 'assembled' ? 0 : Math.max(0, input.groups.length-1);
  const actions = 2*plates.length + assembly + plates.filter(p => p.support_g > 0).length;
  const strength = round(Math.min(100, (q.walls*15 + q.infill*1.5) * (1 - .55*cross)));
  const finish = round(Math.max(0, 100 - 320*(q.layer-.12) - 25*scars - (totals.support_g > 0 ? 12 : 0)));
  const risk = round(plates.reduce((n,p) => n + p.risk, 0) + 5*scars + 10*cross +
    (variant === 'assembled' ? 5 : 0) + Math.min(20, totals.changes*.25));
  // Count transitions across plate boundaries too. Otherwise a plate per
  // colour looks free even though it still requires a material handoff.
  const transitions = totals.changes + plates.slice(1).filter((p,i) => p.spools[0].id !== plates[i].spools.at(-1).id).length;
  return { mode, variant, settings:q, plates, ...totals, waste_g, strength, finish, actions, risk, transitions,
    predicted_s: Math.round(totals.seconds * (calibration.seconds.factor ?? 1)),
    predicted_g: round(totals.grams * (calibration.grams.factor ?? 1)), warnings: [...warnings] };
}

export function rank(plans) {
  const costs = p => [p.predicted_s, p.waste_g, -p.strength, -p.finish, p.actions, p.risk];
  function dominates(a,b) {
    const x = costs(a), y = costs(b);
    return x.every((v,i) => v <= y[i]) && x.some((v,i) => v < y[i]);
  }
  for (const p of plans) p.pareto = !plans.some(o => dominates(o,p));
  // High price for manual steps, not for using material in a structural part.
  const cost = p => p.predicted_s + 240*p.waste_g + 360*p.actions + 32*p.risk - 5*p.strength - 4*p.finish;
  plans.sort((a,b) => a.transitions-b.transitions || Number(b.pareto)-Number(a.pareto) || cost(a)-cost(b));
  const [first, next] = plans;
  if (!first) return 'No plan passed the toolpath gates. Revise the inputs or split the design before slicing again.';
  const count = first.plates.length;
  const result = 'Choose ' + first.id + ' (' + first.mode + '): ' + count + ' plate' + (count === 1 ? '' : 's')
    + ', ' + first.changes + ' in-print changes, ' + first.waste_g + ' g purge/tower/support and about ' + Math.round(first.predicted_s/60) + ' min.';
  const trade = first.plates.some(p => p.reheat) ? 'One plate saves a clearance and restart, but the finished TPU is reheated to a 75 °C bed; separate plates avoid this.'
    : next ? 'Against ' + next.id + ' this trades ' + (first.predicted_s-next.predicted_s) + ' s, ' + round(first.waste_g-next.waste_g) + ' g waste and ' +
       (first.actions-next.actions) + ' manual steps (signed differences); strength and finish are heuristics.'
    : 'No alternative passed for this budget; fit and strength remain unverified.';
  return result + ' ' + trade;
}
