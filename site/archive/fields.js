// The whole list of public fields, with the form of each value. The PC writes through it (lab/web/public.mjs) and the page reads through it,
// so a row that somebody else changed can only carry values of these forms. A field that is not here is never public.
export const { FIELDS, WITHHELD, MATERIALS, isPrivate, shaped, readRow } = (() => {
  const WITHHELD = Symbol('withheld');
  // A net, not a proof: words that look like a path, an address, a contact, a price, a code or a serial number.
  const PRIVATE = [
    /@/, /https?:/i, /[\\/][\w.-]+[\\/]/, /\b[a-z]:[\\/]/i, /\.(?:3mf|gcode|stl|step|obj|mp4|jpe?g|png|webp)\b/i,
    /\b\d{1,3}(?:\.\d{1,3}){3}\b/, /(?:\b[0-9a-f]{1,4}:){3,7}[0-9a-f]{0,4}\b/i, /(?:^|[^:\w])(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4})*)?::(?:[0-9a-f]{1,4}\b)?/i,
    /\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{12,}\b/, /\b(?=[a-z0-9]*\d[a-z0-9]*\d)(?=[a-z0-9]*[a-z])[a-z0-9]{12,}\b/i,
    /\b\d{8}\b/, /\b(?=[a-z0-9]*\d[a-z0-9]*\d)(?=[a-z0-9]*[a-z][a-z0-9]*[a-z])[a-z0-9]{8}\b/i,
    /\b(?:access code|lan code|printer code|pin|serial|password|passcode|token|order (?:no|number|id))\b/i,
    /[€$£₪¥]/, /\b\d+(?:[.,]\d+)?\s*(?:eur|euros?|usd|dollars?|gbp|pounds?|ils|nis|shekels?)\b/i, /\b(?:eur|usd|gbp|ils|nis)\s*\d/i, /\b(?:sold|paid|price|invoice|cost)\b/i,
    /\+?\d[\d ()-]{8,}\d/,
    /\b\d{1,4}[a-z]?,?\s+(?:[\p{L}'.-]+\s+){1,3}(?:street|st|road|rd|avenue|ave|lane|ln|drive|dr|square|sq|boulevard|blvd|court)\b/iu, /(?:\p{L}*(?:straße|strasse|straat|gasse|weg)|\b(?:street|road|avenue|rue|via|calle|rehov|derech|sderot))\s+(?:[\p{L}'.-]+\s+){0,3}\d{1,4}\b/iu,
  ];
  // A date is not a phone number.
  const isPrivate = (v) => {
    const text = v.replace(/(?<!\d)20\d\d-\d\d-\d\d(?!\d)/g, 'day');
    return PRIVATE.some((p) => p.test(text));
  };
  const filled = (v) => typeof v === 'string' && v.trim() !== '';
  const name = (v) => (!filled(v) ? undefined : v.length > 120 || isPrivate(v) ? WITHHELD : v.trim());
  // Words that Yarden published, or that a commit put into this repository. They are read by a person, so they are only limited.
  const words = (v) => (filled(v) ? v.trim().slice(0, 4000) : undefined);
  const number = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && /^-?\d+(\.\d+)?%?$/.test(v) ? parseFloat(v) : undefined);
  const yes = (v) => (typeof v === 'boolean' ? v : v === '1' ? true : v === '0' ? false : undefined);
  const one = (...of) => (v) => (of.includes(v) ? v : filled(v) ? WITHHELD : undefined);
  const time = (v) => (typeof v === 'string' && /^\d{4}-\d\d-\d\d(T[\d:.]+(Z|[+-]\d\d:\d\d))?$/.test(v) && Number.isFinite(Date.parse(v)) ? v : undefined);
  // An ID that publicId() made, or a hash.
  const key = (v) => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : undefined);
  const hex = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined);
  const link = (v) => {
    try {
      const u = new URL(v);
      return u.protocol === 'https:' && !u.username && !u.password && !u.search && u.hostname.includes('.') ? u.href : WITHHELD;
    } catch {
      return filled(v) ? WITHHELD : undefined;
    }
  };
  const picture = (v) => (typeof v === 'string' && /^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(v) && v.length < 220e3 ? v : undefined);
  const many = (shape) => [shape];

  const MATERIALS = ['PLA', 'PLA+', 'PLA Basic', 'PLA Matte', 'PLA Silk', 'PLA High Speed', 'PLA Aero', 'PLA-CF', 'PETG', 'PETG HF', 'PETG+HS', 'PETG-CF', 'PCTG', 'PET', 'TPU', 'TPU-AMS', 'TPU for AMS', 'TPU(2.85mm)', 'TPE', 'ABS', 'ASA', 'PA', 'PA-CF', 'PC', 'PVA', 'BVOH', 'EVA', 'HIPS', 'PE', 'PE-CF', 'PHA', 'PP', 'PP-CF', 'PP-GF', 'PPA-CF', 'PPA-GF', 'PPS', 'PPS-CF'];
  const material = (v) => (!filled(v) ? undefined : v.split(' and ').every((x) => MATERIALS.includes(x)) ? v : WITHHELD);
  const pattern = one('grid', 'line', 'cubic', 'triangles', 'tri-hexagon', 'gyroid', 'honeycomb', 'adaptivecubic', 'alignedrectilinear', '3dhoneycomb', 'hilbertcurve', 'archimedeanchords', 'octagramspiral', 'supportcubic', 'lightning', 'crosshatch', 'zig-zag', 'zigzag', 'crosszag', 'lockedzag', 'rectilinear', 'concentric', 'monotonic', 'monotonicline');
  const bed = one('Cool Plate', 'Cool Plate (SuperTack)', 'Supertack Plate', 'Engineering Plate', 'High Temp Plate', 'Smooth PEI Plate', 'Textured PEI Plate');
  const unit = one('mm', 'cm', 'mm2', 'mm3', 'mm²', 'mm³', 'g', 'kg', '%', '°', 'deg', '°C', 's', 'min', 'h', 'N', 'Nm', 'MPa', 'GPa', 'mm/s', 'layers', 'parts', 'mm/mm', 'safety factor', 'x strength', 'x load', '° of tilt', '% of what it can bear', '° or mm', 'faults');

  const counts = { prints: number, failed: number, caught: number, finished: number, false_alarms: number, other: number, unclear: number };
  const chance = { p: number, range: many(number), basis: { failed: number, prints: number } };
  const recipe = { layer: number, walls: number, infill: number, pattern, support: yes };
  const kindOfTest = one('before', 'blind', 'known', 'baseline');
  // The prints and designs that a row tells about, as hashes. A hide removes every row that names it.
  const needs = many(key);
  const FIELDS = {
    print: {
      type: one('print'), needs, record: key, title: name, design: name, version: name, status: one('finished', 'failed', 'cancelled'), result: one('finished', 'incident', 'failed'),
      started: time, ended: time, seconds: { planned: number, real: number, paused: number }, grams: number, grams_from: one('estimate', 'measured'),
      filaments: many({ material, hex, grams: number, metres: number }), waste: { purge: number, tower: number, support: number, changes: number },
      layers: number, layer: number, plate: name,
      settings: { layer: number, first_layer: number, walls: number, infill: number, pattern, support: yes, support_type: one('normal(auto)', 'tree(auto)', 'normal(manual)', 'tree(manual)', 'hybrid(auto)', 'default'), sequence: one('by layer', 'by object'), bed, brim: one('auto_brim', 'brim_ears', 'painted', 'outer_only', 'inner_only', 'outer_and_inner', 'no_brim'), nozzle: number, prime_tower: yes },
      defects: many(one('stringing', 'layer shift', 'warping', 'support marks', 'broken part', 'rough surface', 'other')), fit: one('fits', 'tight', 'loose', 'does not fit'),
      checks: many({ name, status: one('pass', 'warn', 'fail', 'unknown'), value: number, limit: number, unit, physical: yes }),
      predictions: many({ by: key, alarm: yes, ...chance, at: time, timing: one('before', 'after', 'unknown') }),
      source: { title: name, by: name, url: link, license: name }, plans: key, words: { summary: words, story: words }, pictures: many(key),
    },
    // The published archive holds a print that Yarden hid. The hash lets the page leave it out without a name here.
    gone: { type: one('gone'), hash: key },
    plans: { type: one('plans'), needs, design: name, version: name, at: time, recommended: key, plans: many({ id: key, mode: one('separate', 'by object', 'by layer'), variant: one('best pose', 'alternate pose'), seconds: number, grams: number, changes: number, purge: number, tower: number, support: number, waste: number, strength: number, finish: number, risk: number, best: yes, settings: recipe }), rejected: number },
    now: { type: one('now'), needs, print: key, title: name, state: one('printing', 'paused', 'preparing'), percent: number, layer: number, layers: number, ends: time, at: time },
    foresight: {
      type: one('foresight'), needs, title: words, at: time, not_proven: many(words), record: many({ by: key, ...counts }),
      methods: many({ id: key, title: words, kind: words, test: kindOfTest, limits: many(words), notes: many(words), counts: many({ test: kindOfTest, ...counts }) }),
      cases: many({ print: key, outcome: one('failed', 'finished', 'incident'), layers: number, seen: number, seen_as: one('Damage first seen', 'Incident'), answers: many({ method: key, alarm: yes, ...chance, layers: many(number), score: number, test: kindOfTest }) }),
    },
    picture: { type: one('picture'), needs, print: key, width: number, height: number, data: picture },
  };
  // Copies the listed fields and nothing else. `lost` collects the places of values that were withheld. The page passes `loose`: it drops what does not fit.
  function shaped(shape, value, at = '', lost = [], loose = false) {
    if (value === null || value === undefined) return undefined;
    if (Array.isArray(shape)) return Array.isArray(value) ? value.map((v, i) => shaped(shape[0], v, `${at}[${i}]`, lost, loose)).filter((v) => v !== undefined) : undefined;
    if (typeof shape === 'function') {
      const v = shape(value);
      if (v !== WITHHELD) return v;
      lost.push(at);
      return undefined;
    }
    if (typeof value !== 'object' || Array.isArray(value)) {
      if (loose) return undefined;
      throw Error(`Not public: ${at || 'a row'} has the wrong form.`);
    }
    const extra = Object.keys(value).filter((k) => !Object.hasOwn(shape, k));
    if (extra.length && !loose) throw Error(`Not public: ${extra.map((k) => (at ? `${at}.${k}` : k)).join(', ')} is not in the list of public fields.`);
    const out = Object.fromEntries(Object.keys(shape).map((k) => [k, shaped(shape[k], value[k], at ? `${at}.${k}` : k, lost, loose)]).filter(([, v]) => v !== undefined));
    return Object.keys(out).length ? out : undefined;
  }
  // What the page makes of a row from the site, or null.
  function readRow(data) {
    try {
      const v = typeof data === 'string' ? JSON.parse(data) : data;
      return Object.hasOwn(FIELDS, v?.type) ? (shaped(FIELDS[v.type], v, '', [], true) ?? null) : null;
    } catch {
      return null;
    }
  }
  return { FIELDS, WITHHELD, MATERIALS, isPrivate, shaped, readRow };
})();
