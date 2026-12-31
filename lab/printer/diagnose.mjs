// Read-only. A layer number is one-based; shiftMm is the height of the defect, NOT the lateral offset.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readZip } from '../slice-file.mjs';

const number = v => (typeof v === 'number' || (typeof v === 'string' && v.trim())) && Number.isFinite(+v) ? +v : null;
const layerOf = v => Number.isSafeInteger(number(v)) && +v > 0 ? +v : null;
const incident = e => ['pause', 'problem'].includes(e.kind);

// Earlier history has prose instead of data.layer. Never take "shift of 1 to 2 mm" as a Z.
function noteLayer(text) {
  return layerOf(text?.match(/\blayer\s+#?(\d+)\b/i)?.[1]);
}
// Match positive observations, not e.g. "no layer shift" or "no visible lifting".
function mentions(text, pattern) {
  const match = text?.match(pattern);
  return match && !/\b(?:no|not|without|never)\b[^.;,]*$/i.test(text.slice(0, match.index));
}
const shifted = text => mentions(text, /\bshift(?:ed)?\b/i);
function shiftHeight(text) {
  if (!shifted(text)) return null;
  return number(text.match(/(\d+(?:\.\d+)?)\s*mm\s+(?:up|above the bed)\b/i)?.[1]
    ?? text.match(/\b(?:at|above|height|Z)\s*(?:about|around|[~=≈:])?\s*(\d+(?:\.\d+)?)\s*mm\b/i)?.[1]);
}

function readPlate(path, slice) {
  const sha = createHash('sha256').update(readFileSync(path)).digest('hex');
  if (slice && sha !== slice.file) throw Error('G-code file does not match the stored slice');
  const zip = readZip(path);
  const plates = [...zip.keys()].flatMap(name => name.match(/^Metadata\/plate_(\d+)\.gcode$/)?.[1] ?? []);
  const plate = slice?.settings?.plate ?? (plates.length === 1 ? Number(plates[0]) : null);
  if (plate === null && plates.length > 1) throw Error('Multiple plates: use a stored slice with a selected plate');
  const code = zip.get(`Metadata/plate_${plate}.gcode`)?.().toString('latin1');
  if (!code) throw Error('No G-code for this plate');
  const layers = code.split(/^;[ \t]*(?:CHANGE_LAYER|LAYER_CHANGE)\s*$/gm).slice(1).map((body, i) => ({
    layer: layerOf(body.match(/^\s*M73\s+L(\d+)\b/m)?.[1]) ?? i + 1,
    zMm: number(body.match(/^;\s*(?:Z_HEIGHT|Z):\s*([\d.]+)/m)?.[1]),
    body,
  }));
  return { sha, plate, layers };
}

function nearestLayer(plate, height) {
  if (!plate || height === null) return null;
  const known = plate.layers.filter(l => l.zMm !== null);
  if (!known.some(l => l.zMm <= height) || !known.some(l => l.zMm >= height)) return null;
  return known.reduce((a, b) => Math.abs(a.zMm - height) <= Math.abs(b.zMm - height) ? a : b);
}

// Coordinates are literal commanded endpoints, not a simulation of the machine or the shape.
function layerFacts({ layer, zMm, body }) {
  const features = new Set(), commands = [], pauses = [];
  let feature, bounds = null;
  for (const raw of body.split('\n')) {
    if (/^;\s*MACHINE_END_GCODE_START/.test(raw)) break;
    const tag = raw.match(/^;\s*FEATURE:\s*(.+)/);
    if (tag) { feature = tag[1].trim(); features.add(feature); }
    const line = raw.split(';', 1)[0].trim();
    if (/^(?:M400\s+U1|PAUSE|M0|M25)\b/.test(line)) pauses.push(line);
    if (/^(?:M104|M109|M140|M190|M600)\b/.test(line) || Number(line.match(/^T(\d+)\b/)?.[1]) < 255) commands.push(line);
    if (feature !== 'Outer wall') continue;
    const move = line.match(/^G[123]\s+X(-?[\d.]+)\s+Y(-?[\d.]+)\s+E([\d.]+)/);
    if (!move || !(+move[3] > 0)) continue;
    const x = +move[1], y = +move[2];
    bounds ??= { minX: x, maxX: x, minY: y, maxY: y };
    bounds.minX = Math.min(bounds.minX, x); bounds.maxX = Math.max(bounds.maxX, x);
    bounds.minY = Math.min(bounds.minY, y); bounds.maxY = Math.max(bounds.maxY, y);
  }
  return { layer, zMm, features: [...features], pauses, toolOrHeatCommands: commands, outerWallEndpointsMm: bounds };
}

function temperatureSamples(log, nearby) {
  const samples = new Map();
  for (const { id, at, source, data } of log) {
    const t = data?.temperatures, layer = layerOf(data?.layer);
    if (!t || !nearby(layer)) continue;
    const sample = { at, source, layer, nozzle: number(t.nozzle), bed: number(t.bed),
      chamber: number(t.chamber), nozzleTarget: number(t.nozzleTarget), bedTarget: number(t.bedTarget) };
    // One status frame can emit a layer, temperature, problem and pause event.
    const key = JSON.stringify(sample);
    if (!samples.has(key)) samples.set(key, { event: id, ...sample });
  }
  return [...samples.values()];
}

function picture({ id, name, meta }) {
  const annotations = [meta.caption, meta.annotation, meta.annotations, meta.note].flat()
    .map(a => typeof a === 'string' ? a : a?.text).filter(a => typeof a === 'string' && a.trim());
  return { id, name, layer: layerOf(meta.layer), annotations,
    ...(meta.receivedAt && { receivedAt: meta.receivedAt, observedAt: meta.observedAt ?? null, age: meta.age ?? null }) };
}

function rank({ layer, shiftMm, shiftLayer, symptom, evidence }, requested) {
  const { events, pictures, temperatures, gcode } = evidence;
  const guesses = [];
  const add = (cause, evidence, check) => guesses.push({ rank: guesses.length + 1, cause, evidence, check });
  const cite = e => `Event ${e.id} (${e.source}): ${e.message}`;
  const notes = [
    ...(symptom ? [`Reported: ${symptom}`] : []),
    ...events.map(cite),
    ...pictures.flatMap(p => p.annotations.map(a => `Photo ${p.id}: ${a}`)),
  ];
  const shift = notes.find(shifted);
  const alert = notes.find(n => mentions(n, /\bspaghetti\b/i));
  // A caption can describe the intended shape, e.g. a curled tail, not a fault.
  const lift = notes.find(n => /\b(?:edge|corner|support|base|bed|plate|part|layer|print|warping)\b/i.test(n)
    && mentions(n, /\b(?:lift(?:ed|ing)|warp(?:ed|ing)|curl(?:ed|ing)|detached)\b/i));
  const pause = events.findLast(e => e.kind === 'pause' && e.layer === layer)
    ?? events.findLast(e => e.kind === 'pause' && e.layer !== null);
  // A layer inferred from the defect itself cannot independently place a pause.
  const paused = pause ? cite(pause) : requested && mentions(symptom, /\bpaus(?:e|ed)\b/i) ? notes[0] : null;
  const current = gcode?.layers.find(l => l.layer === layer);
  const atPause = pause ? gcode?.layers.find(l => l.layer === pause.layer) : current;
  const aligned = paused && atPause?.zMm != null && shiftLayer !== null && Math.abs(shiftLayer - atPause.layer) <= 1;
  const height = shiftMm === null ? null : `Reported shift at about Z ${shiftMm} mm`;
  if (aligned) {
    const distance = +Math.abs(atPause.zMm - shiftMm).toFixed(4);
    const why = [paused, `${height} (nearest layer ${shiftLayer}); layer ${atPause.layer} is Z ${atPause.zMm} mm, ${distance} mm away.`];
    if (shift && shift !== paused) why.push(shift);
    if (!atPause.pauses.length) why.push(`No explicit pause command found on layer ${atPause.layer}.`);
    add('XY position may have changed during the pause or resume', why,
      'Compare the last frame before the pause with the first after it. Did the plate move, or did only the new paths move?');
  }
  if (current?.pauses.length) {
    add('The slice requests a pause', [`Layer ${layer}: ${current.pauses.join(', ')}`],
      'Compare the stop reason with the programmed pause. A command in a slice does not prove execution.');
  }
  if (lift) add('A raised edge or loose part may have caught the nozzle', [lift],
    'Look for curling, contact marks and movement of the base before the first bad layer.');
  if (shift || height) {
    add(aligned ? 'The shift may have started before the pause' : 'The toolhead may have lost position or the part moved',
      [...new Set([shift, height, alert].filter(Boolean))],
      'Check earlier frames for an offset or nozzle strike. Compare multiple parts for a common XY displacement.');
  }
  for (const sensor of ['nozzle', 'bed']) {
    const target = sensor + 'Target', threshold = sensor === 'nozzle' ? 15 : 10;
    const sample = temperatures.find(t => t[sensor] !== null && t[target] > 0 && Math.abs(t[sensor] - t[target]) >= threshold);
    if (sample) add(`A ${sensor} temperature excursion could affect adhesion`,
      [`Event ${sample.event}, layer ${sample.layer}: ${sample[sensor]} °C versus target ${sample[target]} °C.`],
      'Check for a sustained deviation before the defect. Heating or a pause can explain a single sample.');
  }
  if (alert) add('Loose strands may have triggered detection, or the camera may have misclassified the print', [alert],
    'Check the alert frame for unsupported extrusion, detached strands or a displaced part. The alert alone is not confirmation.');
  const problem = events.find(e => e.kind === 'problem');
  if (problem) add('A reported printer problem may explain the interruption', [cite(problem)],
    problem.code ? `Check the cause and remedy for ${problem.code} against the event time.` : 'Check the printer fault history at this time.');
  return guesses;
}

export function diagnose(store, { job, slice, layer, shiftMm, symptom, path } = {}) {
  const record = job == null ? null : store.job(job);
  if (job != null && !record) throw Error(`Unknown job: ${job}`);
  if (slice != null && record?.slice && slice !== record.slice) throw Error('Slice does not match this job');
  slice ??= record?.slice ?? null;
  const saved = slice === null ? null : store.get('SELECT * FROM slices WHERE id=?', slice);
  if (slice !== null && !saved) throw Error(`Unknown slice: ${slice}`);
  if (layer != null && !layerOf(layer)) throw Error('Layer must be a positive integer');
  if (shiftMm != null && !(number(shiftMm) > 0)) throw Error('Shift height must be positive in mm');
  let plate = null;
  if (path != null || saved) {
    try { plate = readPlate(path ?? store.pathOf(saved.file), saved); }
    catch (error) { if (path != null || error.code !== 'ENOENT') throw error; }
  }
  const log = record?.events ?? [];
  const incidents = log.filter(e => incident(e) || ['resume', 'pause-end', 'cleared', 'defect'].includes(e.kind))
    .map(({ id, kind, at, source, code, message, data }) => ({
      id, kind, at, source, code, message, layer: layerOf(data?.layer) ?? noteLayer(message),
      ...(['resume', 'pause-end'].includes(kind) && { observedSeconds: number(data?.observedSeconds), uncertain: data?.uncertain ?? null }),
    }));
  const defect = incidents.findLast(e => e.kind === 'defect' && shiftHeight(e.message) !== null);
  const reported = number(shiftMm) ?? shiftHeight(symptom);
  shiftMm = reported ?? shiftHeight(defect?.message);
  const nearest = nearestLayer(plate, shiftMm);
  const requested = layerOf(layer) ?? noteLayer(symptom);
  const stops = incidents.filter(e => incident(e) && e.layer !== null);
  const stop = stops.findLast(e => nearest && Math.abs(e.layer - nearest.layer) <= 1) ?? stops.at(-1);
  const anchor = stop ?? incidents.findLast(e => e.kind === 'defect' && e.layer !== null);
  layer = requested ?? anchor?.layer ?? nearest?.layer ?? layerOf(record?.layer);
  const nearby = n => layer !== null && n !== null && Math.abs(n - layer) <= 1;
  const events = incidents.filter(e => nearby(e.layer) || e.layer === null);
  const pictures = (record?.files ?? []).filter(f => f.role === 'photo').map(picture).filter(p => nearby(p.layer) || p.layer === null);
  const samples = temperatureSamples(log, nearby);
  const gcode = plate && { sha: plate.sha, plate: plate.plate, layers: plate.layers.filter(l => nearby(l.layer)).map(layerFacts) };
  const zMm = gcode?.layers.find(l => l.layer === layer)?.zMm ?? null;
  const deltaMm = zMm !== null && shiftMm !== null ? +Math.abs(zMm - shiftMm).toFixed(4) : null;
  const limitations = ['Layer proximity cannot establish the order or cause of a physical shift. G-code describes intent, not actual motion.'];
  if (record && plate && !record.slice) limitations.push('The supplied slice is not linked to this job.');
  if (record?.meta?.gap || record?.meta?.partial) limitations.push('The recorder did not observe the entire job.');
  if (layer === null) limitations.push('No layer identified. Supply a layer or an incident with a layer number.');
  if (!plate) limitations.push(saved ? 'Stored G-code file is missing.' : 'No sliced G-code supplied.');
  else if (zMm === null) limitations.push('No matching G-code layer with an explicit Z height.');
  if (plate && shiftMm !== null && !nearest) limitations.push('The reported shift height is outside the known G-code heights.');
  if (nearest && !nearby(nearest.layer)) limitations.push('The reported shift height is outside the selected layer window.');
  if (!events.length) limitations.push('No matching pause, resume, problem or defect records.');
  if (!samples.some(t => t.nozzle !== null || t.bed !== null || t.chamber !== null)) limitations.push('No temperature samples with matching layers.');
  else limitations.push('Temperature snapshots may carry forward readings between sensor updates.');
  if (!pictures.length) limitations.push('No matching job photos attached.');
  else limitations.push('Photo annotations only; pixels were not examined.');
  if ([...events, ...pictures].some(e => e.layer === null)) limitations.push('Records without a layer are job context only.');
  const report = {
    job: job ?? null, slice, layer, zMm, symptom: symptom ?? null, shiftMm, shiftLayer: nearest?.layer ?? null, deltaMm,
    method: 'Inspect the selected layer and its immediate neighbours. Use M73 L or one-based layer order and explicit Z comments. Outer wall bounds cover only positive-E XY endpoints. Flag nozzle/bed deviations of at least 15/10 °C from active targets.',
    provenance: {
      layer: requested ? 'user' : anchor?.source ?? (nearest ? 'calculated' : record?.provenance?.layer ?? null),
      shiftMm: reported !== null ? 'user' : defect?.source ?? null,
      slice: record?.provenance?.slice ?? (slice && !record?.slice ? 'user' : null),
      gcode: plate ? 'slicer estimate' : null, guesses: 'calculated',
    },
    evidence: { events, temperatures: samples, pictures, gcode }, limitations,
  };
  return { ...report, guesses: rank(report, requested) };
}
