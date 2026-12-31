// The store, shaped for the pages. Nothing is guessed here: an unknown value stays null and keeps its source.
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { event } from './caution.mjs';

const VIEWABLE = ['photo', 'render', 'video', 'timelapse', 'recording'];
const slim = f => ({ id: f.id, role: f.role, name: f.name, bytes: f.bytes, sha: f.sha, ext: f.meta.ext ?? '', caption: f.meta.caption ?? null });
const pick = (files, roles) => files.find(f => roles.includes(f.role) && /^(png|jpe?g|webp|gif|avif)$/.test(f.meta.ext ?? ''));

export function jobRow(store, j) {
  const slice = j.slice && store.get('SELECT * FROM slices WHERE id=?', j.slice), files = store.filesOf(j.id);
  const cover = pick(files, ['photo']) ?? (j.version && pick(store.filesOf(j.version), ['render']));
  return {
    ...j, slice_facts: slice ? { id: slice.id, label: slice.label, seconds: slice.seconds, grams: slice.grams, layers: slice.layers, changes: slice.changes, purge_g: slice.purge_g, support_g: slice.support_g, provenance: slice.provenance } : null,
    cover: cover ? { ...slim(cover), render: cover.subject !== j.id } : null, design: j.version?.split('/')[0] ?? null,
    media: files.filter(f => VIEWABLE.includes(f.role)).length, problems: store.get("SELECT count(*) AS n FROM events WHERE job=? AND severity<>'info'", j.id).n,
  };
}
export const jobs = store => store.all('SELECT * FROM jobs ORDER BY coalesce(started_at,ended_at,created_at) DESC').map(j => jobRow(store, j));
export function job(store, id) {
  const j = store.job(id);
  if (!j) return null;
  const version = j.version && store.get('SELECT id,label,status,design FROM versions WHERE id=?', j.version);
  return { ...jobRow(store, j), files: j.files.map(slim), events: j.events.map(event), checks: j.checks, marks: store.marksOf(id), version_facts: version ?? null, slice_full: j.slice ? slice(store, j.slice) : null, renders: j.version ? store.filesOf(j.version).filter(f => f.role === 'render').map(slim) : [] };
}
export function slice(store, id) {
  const s = store.get('SELECT * FROM slices WHERE id=?', id);
  if (!s) return null;
  return { ...s, files: store.filesOf(id).map(slim), checks: store.checksOf(id), jobs: store.all('SELECT id,title,status,started_at FROM jobs WHERE slice=? ORDER BY started_at', id) };
}
export function versionRow(store, v) {
  const files = store.filesOf(v.id), checks = store.checksOf(v.id), cover = pick(files, ['render']);
  return {
    ...v, assembly: undefined, parts: v.assembly.parts.length, joints: v.assembly.joints.filter(j => j.type !== 'fixed').length, meshes: files.filter(f => ['mesh', 'glb'].includes(f.role)).length,
    cover: cover ? slim(cover) : null, marks: v.marks ?? store.marksOf(v.id), checks: Object.fromEntries(['pass', 'warn', 'fail', 'unknown'].map(k => [k, checks.filter(c => c.status === k).length])),
    slices: store.get('SELECT count(*) AS n FROM slices WHERE version=?', v.id).n, jobs: store.get('SELECT count(*) AS n FROM jobs WHERE version=?', v.id).n,
  };
}
export const designs = store => store.all('SELECT * FROM designs ORDER BY created_at DESC,id').map(d => {
  const versions = store.design(d.id).versions.map(v => versionRow(store, v));
  return { ...d, versions, cover: (versions.find(v => v.status === 'chosen' && v.cover) ?? versions.findLast(v => v.cover))?.cover ?? null };
});
export const design = (store, id) => { const d = store.design(id); return d && { ...d, versions: d.versions.map(v => versionRow(store, v)) }; };

// The parts of the bench. Without a recorded assembly every mesh file stands at its own coordinates, and the page says so.
export function version(store, id) {
  const v = store.version(id);
  if (!v) return null;
  const meshes = v.files.filter(f => ['mesh', 'glb'].includes(f.role)), byName = new Map(meshes.map(f => [f.name, f]));
  const recorded = v.assembly.parts?.length > 0, unit = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const parts = (recorded ? v.assembly.parts : meshes.map(f => ({ id: f.name, name: f.name.replace(/\.\w+$/, ''), file: f.name }))).map((p, i) => {
    const f = byName.get(p.file), good = Array.isArray(p.transform) && p.transform.length === 16 && p.transform.every(Number.isFinite);
    return { ...p, id: p.id ?? `part-${i + 1}`, name: p.name ?? p.id ?? `Part ${i + 1}`, transform: good ? p.transform : unit, moved: p.transform !== undefined && !good, mesh: f ? { id: f.id, sha: f.sha, bytes: f.bytes } : null };
  });
  const ids = new Set(parts.map(p => p.id));
  const row = store.get('SELECT * FROM versions WHERE id=?', id);
  return {
    ...versionRow(store, row), recorded, assembly: { ...v.assembly, parts, joints: (v.assembly.joints ?? []).filter(j => ids.has(j.parent) && ids.has(j.child)), lost_joints: (v.assembly.joints ?? []).filter(j => !ids.has(j.parent) || !ids.has(j.child)).map(j => j.id), mates: v.assembly.mates ?? [], loads: v.assembly.loads ?? [] },
    parameters: v.provenance.parameters?.items ?? [], comments: v.comments, files: v.files.map(slim), check_list: v.checks, slice_list: v.slices.map(s => ({ ...s, settings: undefined })), job_list: v.jobs.map(j => ({ id: j.id, title: j.title, status: j.status, started_at: j.started_at })),
    siblings: store.all('SELECT id,label,status FROM versions WHERE design=? ORDER BY created_at,id', v.design), history: store.all('SELECT kind,value,note,by,at FROM marks WHERE subject=? ORDER BY id DESC LIMIT 50', id),
  };
}

// Printer and planner come from other folders and may be missing or incomplete. Their absence is an answer, not an error.
const repo = resolve(import.meta.dirname, '..');
const modules = new Map();
export async function optional(path) {
  if (!modules.has(path)) modules.set(path, existsSync(join(repo, path)) ? import(pathToFileURL(join(repo, path))).catch(e => ({ broken: e.message })) : null);
  return modules.get(path);
}

// What Yarden picked for the public site. This only describes; publishing stays with the runbook in docs/new-prints.md.
export function selection(store) {
  const chosen = store.all("SELECT subject,value,note,by,at FROM marks WHERE kind='public' AND id IN (SELECT max(id) FROM marks WHERE kind='public' GROUP BY subject) ORDER BY id DESC").filter(m => m.value);
  return chosen.map(m => {
    const j = store.get('SELECT * FROM jobs WHERE id=?', m.subject), v = store.get('SELECT * FROM versions WHERE id=?', m.subject) ?? (j?.version && store.get('SELECT * FROM versions WHERE id=?', j.version)), d = v && store.get('SELECT * FROM designs WHERE id=?', v.design);
    const now = store.filesOf(m.subject), want = JSON.parse(m.value);
    const files = want.map(w => { const f = now.find(x => x.role === w.role && x.name === w.name); return { ...w, id: f?.id ?? null, ext: f?.meta.ext ?? '', caption: f?.meta.caption ?? null, state: !f ? 'gone' : f.sha !== w.sha ? 'changed' : 'same' }; });
    const todo = [];
    if (j?.meta?.public) todo.push({ level: 'info', text: `This print is already on the public site as “${j.meta.public}”. A new selection changes that record.` });
    if (!d && !j?.meta?.public) todo.push({ level: 'stop', text: 'No design is linked, so the credit and license are unknown.' });
    if (d) todo.push(/undecided|unknown/i.test(d.rights ?? '') || !d.rights ? { level: 'stop', text: `Rights: ${d.rights ?? 'unknown'}` } : { level: 'info', text: `Rights: ${d.rights}` });
    if (j && !['finished', 'failed'].includes(j.status)) todo.push({ level: 'stop', text: `The print is ${j.status}. The archive takes a finished or failed attempt.` });
    if (j && !files.some(f => f.role === 'photo')) todo.push({ level: 'warn', text: 'No photo is selected. A render must be labelled as a render.' });
    if (files.some(f => f.state !== 'same')) todo.push({ level: 'stop', text: 'A selected file changed or is gone. Select it again after a look.' });
    if (files.some(f => /^(mp4|webm|mov|png|jpe?g|webp)$/.test(f.ext))) todo.push({ level: 'warn', text: 'Before publishing, crop out the room and the QR label, strip metadata and remove sound.' });
    if (files.some(f => ['mesh', 'step', 'project', 'gcode', 'source', 'glb'].includes(f.role))) todo.push({ level: 'warn', text: 'A model file is selected. Its public copy can be downloaded and edited by anyone.' });
    const record = j && { id: j.id.replace(/^job-/, ''), title: j.title, date: j.started_at?.slice(0, 10) ?? null, summary: j.outcome, story: j.story, outcomes: j.meta?.models ?? { [v?.design ?? '?']: j.status === 'failed' ? 'failed' : 'printed' }, material: [...new Set(j.filaments.map(f => f.material))].join(' and '), printer: j.printer, weight: j.grams, media: files.filter(f => VIEWABLE.includes(f.role)).map(f => ({ id: f.role, from: f.name, caption: f.caption })) };
    return { subject: m.subject, title: j?.title ?? `${d?.title ?? ''} · ${v?.label ?? ''}`, kind: j ? 'job' : 'version', note: m.note, by: m.by, at: m.at, files, todo, ready: !todo.some(t => t.level === 'stop'), record };
  });
}
