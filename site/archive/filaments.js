// Stock matches an exact spool or color code. A Studio profile alone never implies availability.
const norm = (s) =>
  s
    .toLowerCase()
    .replace(/\+/g, ' plus ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const short = (s) => norm(s).replaceAll(' ', '');
const labelKey = (s) => s.toLowerCase().replace(/\s*·\s*/g, ' ');
const swatchCode = /^#[0-9A-F]{6}$/i;
export const genericColors = [
  ['any', 'Any color'],
  ['white', 'White', '#F3F1E9'],
  ['black', 'Black', '#232526'],
  ['blue', 'Blue', '#2449AB'],
  ['red', 'Red', '#DF3032'],
  ['green', 'Green', '#299B62'],
  ['yellow', 'Yellow', '#FFD04C'],
  ['orange', 'Orange', '#F57C32'],
  ['gray', 'Gray', '#999C99'],
  ['purple', 'Purple', '#884DB5'],
  ['pink', 'Pink', '#EE8BAD'],
];
const isSupport = (name) => ['BVOH', 'HIPS', 'PVA'].includes(name);
const stockTypes = new Map([
  ['PLA', 'PLA Basic'],
  ['PETG', 'PETG+HS'],
  ['TPU', 'TPU for AMS'],
]);
const describe = (s) => [s.brand, s.name].filter(Boolean).join(' ') + (s.color ? ' · ' + s.color : '');
export function indexFilaments(data) {
  const choices = new Map(),
    labels = new Map(),
    lines = [],
    stock = [];
  const add = (s) => {
    if (
      !/^[a-z0-9-]+$/i.test(s.id) ||
      choices.has(s.id) ||
      !s.name ||
      !s.paints.every((v) => swatchCode.test(v))
    )
      throw Error('Invalid filament ' + s.id);
    s.label = describe(s);
    if (s.brand || s.color) labels.set(labelKey(s.label), s);
    if (s.brand === 'Bambu Lab') labels.set(labelKey(s.label.replace('Bambu Lab ', 'Bambu ')), s);
    choices.set(s.id, s);
    return s;
  };
  const automatic = add({ id: 'auto', name: 'Let Yarden choose', paints: [] });
  const custom = add({ id: 'custom', name: 'Custom filament', paints: [] });
  for (const f of data.families) {
    if (!/^GF[A-Z]\d\d$/.test(f.id) || !f.group || !f.name || !Array.isArray(data.shades[f.id]))
      throw Error('Invalid Bambu family ' + f.id);
    const family = { ...f, brand: 'Bambu Lab', group: f.group, bucket: 'bambu' };
    const rows = data.shades[f.id];
    const variants = rows.length
      ? rows.map(([id, color, ...paints]) => {
          if (!/^\d{5}$/.test(id) || !color || !paints.length) throw Error('Invalid color ' + id);
          const style = f.products?.find(
            ([label]) => (label.includes('Gradient') || label.includes('Multi-Color')) && paints.length > 1,
          );
          return add({
            id,
            color,
            paints,
            brand: family.brand,
            name: style?.[0] || f.name,
            group: f.group,
            family: f.id,
            url: style?.[1] || (f.name !== 'PLA Silk' ? f.products?.[0][1] : undefined),
            issue: f.issue,
          });
        })
      : [add({ ...family, id: f.id, family: f.id, paints: [] })];
    lines.push({ ...family, variants });
  }
  for (const item of data.spools) {
    const s = item.brand ? add({ ...item, paints: [item.hex] }) : choices.get(item.id);
    if (!s?.color || stock.includes(s) || !item.note || ['hardware', 'support'].includes(s.issue))
      throw Error('Invalid workshop spool ' + item.id);
    s.note = item.note;
    s.stock = true;
    stock.push(s);
  }
  for (const name of data.common) {
    const id = 'any-' + norm(name).replaceAll(' ', '-');
    const group = name === 'PA' ? 'Nylon' : name.split(/[\s(+]/)[0];
    const issue = isSupport(name) ? 'support' : /^(PPS|TPU\()/.test(name) ? 'hardware' : '';
    const variants = genericColors.map(([tag, color, ...paints]) => {
      const match = stock.find(
        (s) => s.name === (stockTypes.get(name) || name) && (tag === 'any' || s.color === color),
      );
      return match || add({ id: id + '-' + tag, family: id, name, group, color, paints, issue });
    });
    // The choice of each basic color. An exact spool in the workshop stands in for its generic color.
    const tones = new Map(genericColors.map(([tone], i) => [tone, variants[i]]));
    lines.push({ id, name, group, bucket: 'common', tones, variants: [...new Set(variants)] });
  }
  for (const f of lines) {
    // Product labels such as Gradient describe only specific variants of a Studio family.
    const labels = [...(f.aliases || []), ...(f.products || []).map(([label]) => label)];
    const effect = (label) => /gradient|(?:multi|dual)[ -]color/i.test(label);
    const effects = labels.filter(effect).join(' ');
    f.familyTerms = norm(
      [
        f.brand,
        f.name,
        f.group,
        f.id,
        ...labels.filter((label) => !effect(label)),
        /-CF$/.test(f.name) ? 'carbon fiber fibre' : '',
        /-GF$/.test(f.name) ? 'glass fiber fibre' : '',
        /^PA/.test(f.name) ? 'nylon' : '',
        f.issue,
      ].join(' '),
    );
    f.shadeTerms = f.variants.map((v) =>
      norm([v.brand, v.name, v.color, v.id, v.paints.length > 1 ? effects : ''].join(' ')),
    );
  }
  return { choices, labels, lines, stock, automatic, custom };
}

// The types people know best. Every other common type sits behind "More types".
export const basicTypes = new Map([
  ['PLA', 'Rigid · most models'],
  ['PETG', 'Tough · everyday parts'],
  ['TPU', 'Flexible · phone cases'],
  ['ABS', 'Heat resistant'],
  ['ASA', 'Outdoor use'],
]);
// The basic color and type that lead to a filament, if there are any.
export function stepsTo(index, item) {
  for (const line of index.lines)
    for (const [tone, variant] of line.tones || [])
      if (variant === item && (tone !== 'any' || !item.stock)) return { tone, line };
  return {};
}

export function findLines(index, bucket, query) {
  return index.lines.filter(
    (line) => (!bucket || line.bucket === bucket) && matchingShades(line, query).length,
  );
}

export function matchingShades(line, query) {
  const words = norm(query)
    .split(' ')
    .filter((w) => w && !line.familyTerms.includes(w));
  if (!words.length) return line.variants;
  return line.variants.filter((_, i) => words.every((word) => line.shadeTerms[i].includes(word)));
}

export function pickVariant(line, query) {
  const term = norm(query);
  if (!term) return line.variants.find((v) => v.stock) || line.variants[0];
  const matches = matchingShades(line, term);
  if (matches.length === 1) return matches[0];
  const byColor = matches
    .filter((v) => v.color && (' ' + term + ' ').includes(' ' + norm(v.color) + ' '))
    .sort((a, b) => b.color.length - a.color.length);
  if (byColor[0]) return byColor[0];
  // A search such as "PLA Basic green" needs an explicit shade, even with another color in stock.
  if (matches !== line.variants) return null;
  return line.variants.find((v) => v.stock) || line.variants[0];
}

export function customMaterial(index, text) {
  const name = text.trim().replace(/\s+/g, ' ');
  if (!name || name.length > 100 || /[\u0000-\u001f\u007f]/.test(name)) return null;
  const exact = index.labels.get(labelKey(name));
  if (exact) return exact;
  const family = index.lines.find(
    (f) =>
      f.bucket === 'bambu' &&
      f.issue &&
      labelKey(name).replace(/^bambu (lab )?/, '') === labelKey(f.name) &&
      /^bambu /i.test(name),
  );
  if (family) return { ...index.custom, name, label: name, issue: family.issue, group: family.group };
  const code = short(name);
  if (/^\d{5}$/.test(name) && index.choices.has(name)) return index.choices.get(name);
  for (const s of index.stock) {
    const labels = [
      s.label,
      s.name + ' ' + s.color,
      s.color + ' ' + s.name,
      s.color + ' ' + s.brand + ' ' + s.name,
    ];
    if (s.brand === 'Bambu Lab') labels.push('Bambu ' + s.name + ' ' + s.color);
    if (/^[a-z0-9 ·+._-]+$/i.test(name) && labels.some((l) => short(l) === code)) return s;
  }
  // A handwritten grade never becomes an approved print setup.
  const issue = /2[.,]85\s*mm|TPU[\s-]*(75|85)\s*A|PPS[\s-]*CF/i.test(name)
    ? 'hardware'
    : /^(bambu (lab )?)?(support\b|pva\b|bvoh\b)/i.test(name)
      ? 'support'
      : 'grade';
  return { ...index.custom, name, label: name, issue };
}

export function supplyFor(item) {
  if (item.items) {
    const needs = item.items.map(supplyFor);
    return ['review', 'supply', 'choose', 'stock'].find((state) => needs.includes(state));
  }
  if (item.id === 'auto') return 'choose';
  if (item.stock) return 'stock';
  if (['support', 'hardware', 'legacy'].includes(item.issue)) return 'review';
  return 'supply';
}

export function filamentFields(item) {
  if (!item) return null;
  const filamentRef = item.items ? item.items.map((s) => s.id).join('+') : item.id;
  return { filamentRef, filament: item.label, supply: supplyFor(item) };
}

// Order is the design's area order. Keep both the stable IDs for a link and a
// readable snapshot for requests, even after the catalog or workshop changes.
export function areaSelection(areas, items) {
  if (items.some((item) => !item)) return null;
  const original = items.every((item, i) => item.id === areas[i].filament);
  return {
    items,
    id: original ? 'auto' : items.map((item) => item.id).join('+'),
    label: items.map((item, i) => areas[i].name + ': ' + item.label).join(' · '),
  };
}

export function selectionFor(index, model, ref) {
  if (!model?.areas) return index.choices.get(ref);
  // Old links and the catalog sampler specify only the main area.
  const ids = ref?.split('+') || [];
  const valid = (ids.length === 1 || ids.length === model.areas.length) &&
    ids.every((id) => index.choices.has(id));
  return areaSelection(model.areas, model.areas.map((area, i) =>
    index.choices.get(valid && ids[i] && ids[i] !== 'auto' ? ids[i] : area.filament),
  ));
}

export function checkFilaments(data) {
  const allowed = (item, keys) => {
    if (Object.keys(item).some((k) => !keys.includes(k))) throw Error('Unexpected public filament field');
  };
  allowed(data, ['checked', 'studio', 'families', 'common', 'shades', 'spools']);
  const ids = new Set();
  for (const f of data.families) {
    allowed(f, ['id', 'group', 'name', 'aliases', 'products', 'issue']);
    if (ids.has(f.id)) throw Error('Duplicate family');
    ids.add(f.id);
    for (const pair of f.products || []) {
      const [label, link] = pair,
        url = new URL(link);
      if (
        !label ||
        pair.length !== 2 ||
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        !/^[a-z]+\.store\.bambulab\.com$/.test(url.hostname) ||
        !url.pathname.startsWith('/products/')
      )
        throw Error('Invalid product link');
    }
  }
  if (Object.keys(data.shades).some((key) => !ids.has(key))) throw Error('Unmatched color family');
  for (const s of data.spools) allowed(s, ['id', 'brand', 'name', 'group', 'color', 'hex', 'note']);
  return indexFilaments(data);
}

export const messages = {
  hardware:
    'Carl’s current nozzle or feed system cannot print this grade. Ask about an alternative before buying anything.',
  support: 'This is support material. Choose another filament for the object itself.',
  legacy: 'Bambu lists this grade as discontinued. Ask Yarden about alternatives before buying it.',
  grade: 'The exact grade needs a compatibility check.',
  review: 'Check nozzle wear, drying and feed requirements with Yarden.',
  external: 'This grade may need an external spool.',
};
// Anything beyond the usual "will we have a spool" question, such as a nozzle that cannot print it.
export function materialWarning(item) {
  if (item?.items) return [...new Set(item.items.map(materialWarning).filter(Boolean))].join(' ');
  return item?.issue ? messages[item.issue] : '';
}
export function supplyMessage(item) {
  const state = supplyFor(item);
  if (state === 'stock') return 'In the workshop. Yarden will check how much is left.';
  if (state === 'choose') return 'Yarden will pick a suitable filament from the workshop.';
  if (state === 'review') return messages[item.issue];
  if (item.id === 'custom' && item.name === 'Custom filament')
    return 'For a filament outside the workshop, you will need to buy Yarden a spool after he confirms the choice.';
  return 'Yarden does not have this spool. Please buy him the filament after he confirms the exact type and color for your print.';
}
