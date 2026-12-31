// Temperatures are targets, not measured values. The profile names resolve against
// the installation used for this slice, not whichever slicer is installed later.
const product = name => 'https://us.store.bambulab.com/products/' + name;
const tds = 'https://www.esun3d.com/uploads/eSUN_PETG%2BHS-Filament_TDS_V1.0.pdf#page=2';
const profile = (family, name, page) => ({
  family, profile: name, source: product(page), confidence: 'high for preset targets; not proof of fit or bond',
  drying: 'Dry before use per spool and dryer instructions; store sealed with desiccant.',
});
export const grades = {
  pla: profile('PLA', 'Bambu PLA Basic @BBL P2S', 'pla-basic-filament'),
  petg: profile('PETG', 'Bambu PETG Basic @BBL P2S 0.4 nozzle', 'petg-basic'),
  hf: profile('PETG', 'Bambu PETG HF @BBL P2S 0.4 nozzle', 'petg-hf'),
  hs: {
    family: 'PETG', profile: 'Generic PETG @BBL P2S', source: tds,
    nozzle_range_c: [220, 260], bed_range_c: [75, 90],
    drying: 'No drying schedule in eSUN TDS v1.0; verify spool guidance before drying.',
    confidence: 'high for TDS limits, medium for Generic PETG at 255/75 based on previous Carl jobs',
  },
  // Limits from the box labels that Yarden photographed on 31 December 2026.
  propetg: {
    family: 'PETG', profile: 'Generic PETG @BBL P2S', source: 'ProFilament PETG Plus box label',
    nozzle_range_c: [250, 280], bed_range_c: [70, 90],
    drying: 'No drying schedule on the label.',
    confidence: 'high for label limits; no print on Carl yet',
  },
  propla: {
    family: 'PLA', profile: 'Generic PLA @BBL P2S', source: 'ProFilament PLA Plus box label',
    nozzle_range_c: [195, 225], bed_range_c: [40, 60],
    drying: 'No drying schedule on the label.',
    confidence: 'high for label limits; no print on Carl yet',
  },
  tpu: {
    ...profile('TPU', 'Bambu TPU for AMS @BBL P2S', 'tpu-for-ams'),
    drying: 'Must dry first and keep dry during printing. AMS 2 Pro (65 °C maximum) cannot fully dry it. Use TPU for AMS, not generic TPU or TPU 95A.',
    ams_source: product('ams-2-pro'),
  },
};

const norm = x => String(x ?? '').toLowerCase().replace(/[\s_-]+/g, '');
const aliases = {
  pla: ['pla', 'plabasic'], petg: ['petg', 'petgbasic'], hf: ['petghf'],
  hs: ['petg+hs', 'petghs'], tpu: ['tpuforams', 'tpuams'],
  propetg: ['petgplus'], propla: ['plaplus'],
};
function grade(s) {
  const brand = norm(s.brand), material = norm(s.material).replace(/^bambulab|^bambu|^esun|^profilament/, '');
  if (brand === 'esun' && aliases.hs.includes(material)) return 'hs';
  if (brand === 'profilament') return ['propetg', 'propla'].find(k => aliases[k].includes(material));
  if (['bambu', 'bambulab'].includes(brand))
    return ['pla', 'petg', 'hf', 'tpu'].find(k => aliases[k].includes(material));
}

export function resolveSpool(part, spools) {
  const material = norm(part.material).replace(/^bambulab|^bambu|^esun|^profilament/, '');
  const brand = norm(part.material).match(/^(esun|bambu|profilament)/)?.[0];
  const color = norm(part.color);
  const matches = spools.filter(s => {
    const k = grade(s);
    return k && (!brand || norm(s.brand).startsWith(brand)) && /^A[1-4]$/i.test(s.slot) && (!part.spool || s.id === part.spool) && /^#[\da-f]{6}$/i.test(s.hex)
      && (material === norm(grades[k].family) || aliases[k].includes(material) || (!material && part.spool))
      && (color ? [norm(s.hex), norm(s.color)].includes(color) : part.spool);
  });
  if (matches.length !== 1) throw Error(part.id + ': unknown, incompatible or ambiguous loaded spool; specify part.spool, grade and matching colour. Generic TPU is not AMS-safe.');
  const s = matches[0];
  if (spools.filter(x => norm(x.slot) === norm(s.slot)).length !== 1) throw Error(s.slot + ': conflicting loaded spools');
  const k = grade(s);
  return { id: s.id, slot: s.slot, brand: s.brand, material: s.material, hex: s.hex.toUpperCase(),
    measured_at: s.measured_at, remaining_g: s.remaining_g, grade: k, ...grades[k] };
}

export function interfaces(used) {
  return used.flatMap((a, i) => used.slice(i+1).map(b => {
    const pair = [a.family, b.family].sort().join('/');
    const common = a.grade === b.grade;
    const release = pair === 'PETG/PLA';
    return {
      spools: [a.id, b.id], pair, together_in_layer: common,
      interface: common ? 'Like grade: fusion plausible; test a coupon, including layer direction.'
        : release ? 'Often releases as a support interface; not a structural bond.'
        : 'Bond unknown. Separate and assemble; show real retention geometry and test the fit.',
      confidence: common || release ? 'medium as a screening rule, strength unknown' : 'unknown',
      source: release ? 'https://escholarship.org/content/qt0x77055p/qt0x77055p.pdf#page=6' :
        common ? a.profile : 'No interfacial strength data in these material presets',
    };
  }));
}

// Never silently separate a captive linkage or rely on adhesion between unlike
// plastics. Mates marking intentional overlap are not themselves proof of retention.
export function groupsFor(parts, assembly, policy, used) {
  const groups = parts.map(p => [p.id]);
  const part = id => parts.find(p => p.id === id);
  const join = ids => {
    if (!Array.isArray(ids) || !ids.length || ids.some(k => !part(k))) throw Error('Unknown printable part in group: ' + ids);
    if (new Set(ids.map(k => part(k).spool)).size > 1)
      throw Error('Incompatible materials or colours in required single-tool group: ' + ids + '. Separate, add a tested joint or compare an optional assembly.');
    const target = groups.find(g => g.includes(ids[0]));
    for (const id of ids.slice(1)) {
      const at = groups.findIndex(g => g.includes(id));
      if (groups[at] !== target) target.push(...groups.splice(at, 1)[0]);
    }
  };
  for (const j of assembly.joints ?? []) {
    if ((j.print_in_place ?? (j.type !== 'fixed')) && part(j.parent) && part(j.child)) join([j.parent, j.child]);
  }
  for (const ids of [...(policy.groups ?? []), ...(policy.bonds ?? [])]) join(ids);
  if (used.length > 4) throw Error('More than four loaded spools: split into explicit batches.');
  return groups;
}
