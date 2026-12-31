export function result(values) {
  const states = new Set(values);
  if (states.has('printed')) return 'printed';
  if (states.has('failed')) return 'failed';
  return 'unprinted';
}

export function statusFor(id, prints) {
  return result(prints.map((p) => p.outcomes[id]));
}

export const isDrawing = (item) => /^illustration(?:-|$)/.test(item?.id);
const validSize = (v) => Array.isArray(v) && v.length === 3 && v.every((x) => Number.isFinite(x) && x > 0);

// A tilted display mesh has a different bounding box (mm) from the actual assembly.
export const physicalSize = (m) => m.size ? m.size.map((x) => x.toFixed(1)).join(' × ') + ' mm' : '';

export function validate({ models, prints, sources }) {
  const unique = (items) => {
    const keys = new Set();
    for (const { id } of items) {
      if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,43}$/.test(id) || keys.has(id))
        throw Error('Invalid or duplicated id ' + id);
      keys.add(id);
    }
    return keys;
  };
  const ids = unique(models);
  const published = Object.entries(sources).filter(([, s]) => s.standalone);
  const publishedIds = unique(published.map(([id]) => ({ id })));
  for (const [id, source] of published) {
    // A design with geometry has one model under the same key. It never shares a key with workshop models.
    if (source.standalone !== true || !source.url || models.some((m) => (m.id === id) !== (m.source === id)))
      throw Error('Invalid standalone design ' + id);
  }
  unique(prints);
  for (const m of models) {
    if (
      !Object.hasOwn(sources, m.source) ||
      !m.name ||
      !m.variant ||
      !m.series ||
      !m.description ||
      !m.device ||
      !validSize(m.mm) ||
      (m.size !== undefined && !validSize(m.size)) ||
      m.image !== 'models/' + m.id + '.webp' ||
      (m.photo !== undefined &&
        !prints.some((p) => m.id in p.outcomes && p.media.some((x) => x.file === m.photo && !x.poster && !isDrawing(x))))
    )
      throw Error('Incomplete model ' + m.id);
    if (m.estimate && !(m.estimate.minutes > 0 && m.estimate.grams > 0))
      throw Error('Invalid estimate ' + m.id);
    // Ordered, separately posed meshes. The mask has three channels plus the base.
    if (m.areas !== undefined && (
      !sources[m.source].standalone || !Array.isArray(m.areas) ||
      m.areas.length < 2 || m.areas.length > 4 ||
      !m.areas.every((a) => typeof a?.name === 'string' && a.name.trim() && a.name.length <= 60 &&
        typeof a.filament === 'string' && /^[a-z0-9-]+$/i.test(a.filament)) ||
      new Set(m.areas.map((a) => a.name)).size !== m.areas.length
    )) throw Error('Invalid color areas for ' + m.id);
  }
  for (const source of Object.values(sources)) {
    if (
      !source.by ||
      !source.license ||
      !source.title ||
      (!source.standalone && !source.change) ||
      Boolean(source.creditUrl) !== Boolean(source.creditTitle)
    )
      throw Error('Missing design credit');
    for (const field of ['url', 'creditUrl', 'licenseUrl']) {
      if (source[field] && new URL(source[field]).protocol !== 'https:') throw Error('Invalid source URL');
    }
  }
  for (const p of prints) {
    if (
      !Object.keys(p.outcomes).length ||
      !p.title ||
      !p.summary ||
      !p.story ||
      !/^\d{4}-\d\d-\d\d$/.test(p.date) ||
      !Number.isFinite(Date.parse(p.date)) ||
      new Date(p.date).toISOString().slice(0, 10) !== p.date ||
      (p.weight !== undefined && !(Number.isFinite(p.weight) && p.weight > 0))
    )
      throw Error('Incomplete record ' + p.id);
    for (const [id, outcome] of Object.entries(p.outcomes)) {
      if ((!ids.has(id) && !publishedIds.has(id)) || !['printed', 'failed'].includes(outcome))
        throw Error('Unknown model or outcome ' + id);
    }
    unique(p.media);
    let drawings = false;
    for (const item of p.media) {
      const drawing = isDrawing(item);
      if (drawing !== /^(drawing|illustration)\b/i.test(item.caption) || (drawing && (item.by || item.poster)))
        throw Error('Drawing ID and caption must agree in ' + p.id);
      if (drawings && !drawing) throw Error('Put the drawing after the photos in ' + p.id);
      drawings = drawing;
      if (item.of && !(item.of in p.outcomes)) throw Error('Unknown object in ' + p.id);
      if (
        !item.caption ||
        (item.by !== undefined && !(typeof item.by === 'string' && item.by)) ||
        item.id.length + p.id.length > 55 ||
        (item.file?.endsWith('.mp4') && !item.poster?.endsWith('.webp'))
      )
        throw Error('Invalid media for ' + p.id);
      for (const f of [item.file, ...(item.poster ? [item.poster] : [])]) {
        if (!/^approved\/[a-z0-9-]+\.(webp|jpg|mp4)$/.test(f)) throw Error('Non-public file ' + f);
      }
    }
  }
}

export const fullDate = (date) =>
  new Date(date + 'T12:00:00Z').toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
export const elapsed = (minutes) =>
  [Math.floor(minutes / 60) ? Math.floor(minutes / 60) + 'h' : '', minutes % 60 ? (minutes % 60) + 'm' : '']
    .filter(Boolean)
    .join(' ');
export function matches(m, query, filter, state) {
  const haystack = [m.name, m.series, m.device, m.variant, m.description, m.status, physicalSize(m)].join(' ').toLowerCase();
  return (
    (!state || state === m.status) &&
    (!filter || [m.series, m.device].includes(filter)) &&
    query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .every((term) => haystack.includes(term))
  );
}
export function topicsFor(models, prints) {
  return [
    'home',
    'models',
    'prints',
    'filaments',
    ...models.map((m) => 'model-' + m.id),
    ...prints.flatMap((p) => ['print-' + p.id, ...p.media.map((m) => 'media-' + p.id + '-' + m.id)]),
  ];
}
