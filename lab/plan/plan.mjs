#!/usr/bin/env node
// Slicing and evidence only. No printer integration, queue, job or approval.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { openStore } from '../store.mjs';
import { withSlot } from '../slots.mjs';
import { audit } from './audit.mjs';
import { validate } from './checks.mjs';
import { designLimits, feedback, rank, shortlist, summarize } from './compare.mjs';
import { groupsFor, interfaces, resolveSpool } from './materials.mjs';
import { hash, limits, recipe, slice, studio, tool } from './studio.mjs';

export function prepare(v, brief, spools, store, s) {
  if (!v) throw Error('Unknown version.');
  const { assembly:a } = v, policy = a.plan ?? {};
  if (a.units && a.units !== 'mm') throw Error('Expected millimetres.');
  if (policy.support && !['auto','never','required'].includes(policy.support)) throw Error('Invalid plan.support.');
  const ignored = [], parts = [], rolls = new Map(), meshes = [], names = new Set();
  for (const p of a.parts) {
    if (!p.id || names.has(p.id)) throw Error('Missing or duplicate part id.');
    names.add(p.id);
    if (p.context || p.print === false || /^(steel|rubber|existing device)$/i.test(p.material)) {
      ignored.push({id:p.id, material:p.material}); continue;
    }
    const f = v.files.find(x => x.role === 'mesh' && x.name === p.file);
    if (!f || !/\.(stl|glb)$/i.test(f.name)) throw Error(p.id + ': expected an attached STL or GLB mesh.');
    const path = store.pathOf(f.sha);
    if (hash(readFileSync(path)) !== f.sha) throw Error('Mesh hash mismatch: ' + p.id);
    const m = resolveSpool(p, spools);
    if (!rolls.has(m.id)) rolls.set(m.id, limits(s,m));
    meshes.push({ part: p.id, sha:f.sha });
    parts.push({ ...p, spool:m.id, ext:extname(f.name).slice(1).toLowerCase(), path });
  }
  if (!parts.length) throw Error('No printable parts in assembly.');
  const loads = a.loads ?? [], materials = [...rolls.values()];
  if (loads.some(l => !parts.some(p => l.part === p.id))) throw Error('Load references unknown printable part.');
  const groups = groupsFor(parts, a, policy, materials);
  const purpose = policy.purpose ?? (loads.length || /\bstrong|stand|structural|load.bearing|bracket\b/i.test(brief) ? 'structural' :
    /\bdisplay|figurine|ornament\b/i.test(brief) ? 'display' : 'general');
  if (!['structural','display','general'].includes(purpose)) throw Error('Invalid plan.purpose.');
  const same_grade = new Set(materials.map(m => m.grade)).size === 1;
  const combine = same_grade && Boolean(policy.compare_assembled);
  const hashes = { assembly:hash(a), brief:hash(brief ?? ''), meshes };
  return { id:v.id, policy, purpose, ignored, parts, loads, materials, groups, same_grade, combine, hashes,
    limits:designLimits(v,purpose), radius:s.clearance.radius };
}

const sourceHash = () => hash(['studio.mjs','label.py','audit.mjs','checks.mjs','layout.py','plan.mjs','../slice-file.mjs'].map(f =>
  hash(readFileSync(join(import.meta.dirname,f)))));

function persist(store, input, result, r, a, key) {
  const { facts, sha, path, gcode_sha256 } = result;
  const p = facts.plates[0];
  const manifest = { ...r.meta, slicer:facts.slicer, sha256:sha, gcode_sha256, audit:a,
    checks: { editable_models:false, toolpath_matches_loose:true, overrides_match:true, sequence_matches:true },
    limitations:'Static checks of this Studio export. No GUI, printer or delivery test. Confirm exact file and order before any authorized send.' };
  const id = 'slice-' + sha.slice(0,12);
  const file = store.attach(id, 'gcode', path, {name:id+'.gcode.3mf'});
  if (file.sha !== sha) throw Error('Output changed during import.');
  const report = store.attach(id, 'report', Buffer.from(JSON.stringify(manifest)), {name:'manifest.json'});
  const row = store.put('slices', {
    id, file:sha, version:input.id, label:r.meta.mode + ' · ' + r.meta.objects.flatMap(o => o.ids).join(', '),
    seconds:a.seconds, grams:a.grams, layers:a.layers, changes:a.changes, purge_g:a.purge_g, support_g:a.support_g,
    filaments:p.filaments, settings:{...facts.settings, slicer:facts.slicer, overrides:facts.overrides, plate:p.index, support:p.support, warnings:p.warnings},
    strategy:{ mode:r.meta.mode, order:r.meta.order, tower_g:a.tower_g, manifest:report.sha, cache_key:key },
    provenance:{ seconds:'slicer estimate', grams:'calculated', purge_g:'calculated', support_g:'calculated', changes:'calculated', source:'G-code' },
  });
  return { row, manifest };
}

function reportPlate(row, m, input, cached) {
  const a = m.audit;
  const spools = m.order.map((id,i) => ({ id, slot:input.materials.find(x => x.id === id).slot,
    grams:row.filaments.find(f => f.index === i+1)?.grams ?? null }));
  if (spools.some(s => s.grams == null)) throw Error('Missing per-filament estimate.');
  return { slice:row.id, manifest:row.strategy.manifest, cached, spools, seconds:a.seconds, grams:a.grams, changes:a.changes,
    purge_g:a.purge_g, tower_g:a.tower_g, support_g:a.support_g, layers:a.layers, bridges:a.bridges, height_mm:a.height_mm,
    temperatures:a.temperatures, clearance:a.clearance ?? null, reheat:a.reheat, warnings:a.warnings, risk:a.risk,
    detail_misses:a.thin_details.missed.length, unsupported_starts:a.unsupported_starts.length };
}

function fromCache(store, input, row) {
  const content = readFileSync(store.pathOf(row.strategy.manifest));
  const m = JSON.parse(content);
  if (hash(content) !== row.strategy.manifest || m.sha256 !== row.file || hash(readFileSync(store.pathOf(row.file))) !== row.file)
    throw Error('Stored slice or manifest has changed; refusing cache hit.');
  return reportPlate(row, m, input, true);
}

function advice(input, rejected, history, plans) {
  const lines = [];
  if (input.materials.length > 1) {
    lines.push('Keep colour on removable parts or in flat height bands. Do not paint through every layer; add a keyed seat or captured insert and test it on a coupon.');
    if (!input.same_grade) lines.push('Do not depend on these plastics fusing. Show the retaining lip or fastener in the geometry; software cannot certify the bond.');
    if (plans.some(p => p.plates.some(t => t.reheat))) lines.push('TPU first reduces changes but the hotter second bed reheats it. Prefer separate plates for heat-sensitive faces or snaps.');
  }
  for (const q of plans[0]?.plates ?? []) {
    if (q.support_g > 0) lines.push('Replace support under ledges with 45° chamfers or a separate flat cap; verify removal access.');
    if (q.detail_misses) lines.push('Inspect marked thin features before sending. Widen lost ribs toward two 0.42 mm lines.');
  }
  if (input.purpose === 'structural') lines.push(input.loads.length ?
    'Align dominant loads in XY, then verify the load path, moment arms and layer strength separately.' :
    'Missing load vectors: add assembly.loads before claiming layer strength.');
  if (rejected.some(r => /support|floating/i.test(r.reason))) lines.push('Split a floating detail at its base or add a bed-facing flat; a bridge needs an anchor.');
  for (const h of history) lines.push('Prior ' + h.kind + ': ' + h.message);
  return [...new Set(lines)];
}

export async function plan(store, version, { limit = 6 } = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 16) throw Error('Use --limit 1..16 (number of candidate plans).');
  const v = store.version(version);
  if (!v) throw Error('Unknown version: ' + version);
  const s = studio(), brief = store.get('SELECT brief FROM designs WHERE id=?',v.design).brief;
  const input = prepare(v, brief, store.all('SELECT * FROM spools WHERE slot IS NOT NULL'), store, s);
  const calibration = feedback(store.all("SELECT j.*,s.grams slice_grams,s.seconds slice_seconds FROM jobs j LEFT JOIN slices s ON s.id=j.slice WHERE j.status='finished' ORDER BY j.ended_at"));
  const history = store.all("SELECT e.kind,e.message FROM events e JOIN jobs j ON j.id=e.job WHERE j.version=? AND e.kind IN ('pause','defect')", version);
  const folder = mkdtempSync(join(resolve(store.home), 'planning-'));
  try {
    const path = join(folder, 'input.json');
    writeFileSync(path, JSON.stringify(input));
    const layout = JSON.parse(await withSlot(() => tool('uv', ['run','--no-project','--python','3.13',join(import.meta.dirname,'layout.py'),path],folder)));
    if (layout.error) throw Error(layout.error);
    const { selected, generated, rejected } = shortlist(layout.layouts,input,s.clearance,limit);
    rejected.push(...layout.rejected);
    if (!input.same_grade) rejected.push({ mode:'by layer', reason:'No common validated bed/nozzle settings or inter-layer adhesion qualification for ' +
      input.materials.map(m => m.material + ' ' + m.bed_c + '/' + m.nozzle_c + ' °C').join(' and ') + '. Do not co-print within a layer.' });
    const cache = new Map(v.slices.filter(p => p.strategy.cache_key).map(p => [p.strategy.cache_key,p]));
    const jobs = new Map(), src = sourceHash();
    for (const c of selected) {
      const planned = c.plates.flatMap(p => p.objects.flatMap(o => o.ids)).sort();
      if (hash(planned) !== hash(input.parts.map(p => p.id).sort())) throw Error('Packing omitted or duplicated a part');
      c.keys = c.plates.map(plate => {
        const r = recipe(s,plate,input,c.settings,c.mode,folder);
        const key = hash([src,r.meta]);
        if (!jobs.has(key)) jobs.set(key, { key, plate, r });
        return key;
      });
    }
    // A bounded local pool plus cross-process slots. Never discard a whole
    // comparison when the slicer refuses one of the candidates.
    const queue = [...jobs.values()];
    await Promise.all(Array.from({ length:Math.min(4,queue.length) }, async () => {
      while (queue.length) {
        const job = queue.shift(), { key, plate, r } = job;
        try {
          if (cache.has(key)) job.plateResult = fromCache(store,input,cache.get(key));
          else {
            const work = join(folder,key.slice(0,16));
            const result = await slice(s,r,plate,folder,work);
            const checked = validate(result.path,plate,r,s,result.facts.plates[0],audit);
            const { row,manifest } = persist(store,input,result,r,{...checked.audit, warnings:checked.warnings, risk:checked.risk, reheat:checked.reheat},key);
            job.plateResult = reportPlate(row,manifest,input,false);
            rmSync(work,{recursive:true,force:true});
          }
        } catch(e) { job.reason = e.message; }
      }
    }));
    const plans = [], seen = new Set();
    for (const c of selected) {
      const signature = hash(c.keys);
      if (seen.has(signature)) continue;
      seen.add(signature);
      const error = c.keys.map(k => jobs.get(k).reason).find(Boolean);
      try {
        if (error) throw Error(error);
        const p = summarize(c, c.keys.map(k => jobs.get(k).plateResult), input, calibration);
        plans.push({ id:'plan-'+hash(c.keys).slice(0,12), ...p });
      } catch (e) { rejected.push({ mode:c.mode, variant:c.variant, settings:c.settings, reason:e.message }); }
    }
    const explanation = rank(plans);
    const report = {
      version, purpose:input.purpose, limits:input.limits, recommended:plans[0]?.id ?? null, explanation, plans,
      rejected:[...new Map(rejected.map(x => [JSON.stringify(x),x])).values()],
      materials:input.materials, interfaces:interfaces(input.materials), excluded:input.ignored, feedback:calibration,
      advice:advice(input,rejected,history,plans),
      selection:'Minimize material transitions including plate handoffs. Prefer the Pareto frontier; within 3% time and 0.5 g waste prefer a previously finished recipe and fewer manual steps. Do not replace a good print for an estimate inside this margin.',
      search:{ orientations:layout.screened, groups:layout.groups, generated, selected:selected.length, unique_plates:jobs.size,
        cache_hits:[...jobs.values()].filter(j => j.plateResult?.cached).length },
      provenance:{ seconds:'slicer estimate', grams:'calculated', waste_g:'calculated', predictions:'calculated',
        method:'Waste = AMS flush + tower + support; excludes startup and residue. Manual actions = start + clear per plate, support removals and group joins. Strength and finish higher is better; risk lower is better.',
        limits:'No physical fit, dryness, clearance in transit or adhesion guarantee. No authorization. Traditional timelapse must be enabled separately at send.' },
    };
    store.attach(version,'report',Buffer.from(JSON.stringify(report)),{ name:'print-plan-'+hash(report).slice(0,12)+'.json' });
    return report;
  } finally { rmSync(folder,{recursive:true,force:true}); }
}

if (import.meta.main) {
  let store;
  try {
    const { positionals, values } = parseArgs({ allowPositionals:true,options:{limit:{type:'string',default:'6'}} });
    if (positionals.length !== 1) throw Error('usage: node lab/plan/plan.mjs <version> [--limit 6]');
    store = openStore();
    const report = await plan(store,positionals[0],{limit:Number(values.limit)});
    console.log(JSON.stringify(report,null,2));
    if (!report.recommended) process.exitCode = 2;
  } catch(e) { console.log(JSON.stringify({error:e.message})); process.exitCode = 1; }
  finally { store?.close(); }
}
