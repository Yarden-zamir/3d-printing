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

// A designer's recipe and previously finished settings are constraints, not
// opportunities to claim easy savings. Do not train on our own unprinted slices.
export function designLimits(version, purpose) {
  const p = version.assembly.plan ?? {};
  const done = new Set(version.jobs.filter(j => j.status === 'finished').map(j => j.slice));
  const earlier = version.slices.filter(s => done.has(s.id));
  const past = earlier.map(s => s.settings);
  const numeric = (v,min,max) => {
    const x = Number(String(v).replace(/%$/,''));
    if (!(x >= min && x <= max)) throw Error('Invalid layer, wall or infill limit: '+v);
    return x;
  };
  const values = (key,min,max) => past.filter(o => o[key] != null).map(o => numeric(o[key],min,max));
  const defaults = purpose === 'structural' ? [.25,4,25] : purpose === 'display' ? [.16,3,10] : [.20,3,10];
  const walls = Math.max(numeric(p.walls ?? p.wall_loops ?? defaults[1],1,30),...values('wall_loops',1,30));
  if (!Number.isInteger(walls)) throw Error('Wall count must be integral.');
  const pattern = p.pattern ?? past[0]?.sparse_infill_pattern ?? 'gyroid';
  if (!['grid','gyroid','cubic','rectilinear'].includes(pattern)) throw Error('Unsupported infill pattern: '+pattern);
  return {
    layer: Math.min(numeric(p.layer_height ?? defaults[0],.08,.28),...values('layer_height',.08,.28)),
    walls, infill: Math.max(numeric(p.infill ?? p.sparse_infill_density ?? defaults[2],0,100),...values('sparse_infill_density',0,100)),
    pattern, finished_slices:earlier.map(s => s.id), sequences:[...new Set(past.map(s => s.print_sequence))],
    rule:'Maximum layer height, minimum walls and infill. Defaults by purpose unless specified. Finished profiles are floors, not proof of strength.',
  };
}

export function shortlist(layouts, input, head, limit) {
  const { purpose, materials, policy, limits:q } = input;
  const structural = purpose === 'structural';
  const presets = [[q.layer,q.walls,q.infill], [q.layer,Math.min(30,q.walls+1),q.infill],
    [Math.max(.08,round(q.layer-.04)),q.walls,q.infill], [q.layer,q.walls,Math.min(100,q.infill+5)]];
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
          const penalty = (alt ? 2.5 : 0) + (mixed ? variant === 'assembled' ? .25 : .85 : mode === 'separate' ? .5 : 0)
            + (support ? 1.6 : 0) + i + (mode === 'separate' && materials.length > 1 && i > 0 ? 1.5 : 0);
          const settings = { layer,walls,infill,pattern:q.pattern,flush,support,gentle };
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
  if (q.flush === 'infill') warnings.add('Check for colour showing through the outside walls when purging into infill.');
  if (q.flush === 'extra') warnings.add('The designated extra may show mixed colours; verify the object tool list in the audit.');
  if (variant === 'assembled') warnings.add('This slice preserves assembled positions. Check that every intended joint can still move or lock before printing.');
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
  const differences = ['walls','infill','layer','pattern'].filter(k => q[k] !== input.limits[k])
    .map(k => k + ' ' + input.limits[k] + ' → ' + q[k]);
  const prior_recipe = !differences.length && input.limits.sequences.includes(mode === 'by object' ? mode : 'by layer');
  return { mode, variant, settings:q, differences, prior_recipe, plates, ...totals, waste_g, strength, finish, actions, risk, transitions,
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
  // Prefer the proven process and fewer handoffs inside a conservative 3%
  // time band. This is a decision margin, not a statistical confidence claim.
  const cost = p => p.predicted_s + 240*p.waste_g + 360*p.actions + 32*p.risk - 5*p.strength - 4*p.finish;
  plans.sort((a,b) => a.transitions-b.transitions || Number(b.pareto)-Number(a.pareto) || cost(a)-cost(b));
  const best = plans[0];
  if (best) {
    const close = plans.filter(p => p.transitions === best.transitions && p.pareto &&
      Math.abs(p.predicted_s-best.predicted_s) <= .03*best.predicted_s && p.waste_g <= best.waste_g+.5);
    close.sort((a,b) => Number(b.prior_recipe)-Number(a.prior_recipe) || a.actions-b.actions ||
      a.differences.length-b.differences.length || a.risk-b.risk || cost(a)-cost(b));
    if (close.length) plans.unshift(...plans.splice(plans.indexOf(close[0]),1));
  }
  const first = plans[0], next = plans.find(p => p.mode !== first.mode) ?? plans[1];
  if (!first) return 'No plan passed the toolpath gates. Revise the inputs or split the design before slicing again.';
  const count = first.plates.length;
  const result = 'Choose ' + first.id + ' (' + first.mode + '): ' + count + ' plate' + (count === 1 ? '' : 's')
    + ', ' + first.changes + ' in-print change' + (first.changes === 1 ? '' : 's') + ', ' + first.waste_g + ' g purge/tower/support and about ' + Math.round(first.predicted_s/60) + ' min.';
  const compare = (a,b,unit) => a === b ? 'no change in '+unit : Math.abs(round(a-b))+' '+unit+(a>b?' more':' less');
  const trade = first.plates.some(p => p.reheat) ? 'One plate avoids a plate swap, but the finished TPU is reheated to a 75 °C bed; separate plates avoid this.'
    : next ? 'Compared with ' + next.id + ': ' + compare(first.predicted_s,next.predicted_s,'seconds') +
      ' and ' + compare(first.waste_g,next.waste_g,'grams of waste') + '; ' +
      (first.differences.length ? first.differences.join(', ') + ' versus the design limits' : 'the design limits are unchanged') + '.'
    : 'No alternative passed for this budget; fit and strength remain unverified.';
  return result + ' ' + trade;
}
