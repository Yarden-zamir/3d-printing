#!/usr/bin/env node
// Compile only trusted, standalone source. No printer, slicing or publication.
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve, extname, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { parseArgs } from 'node:util';
import { withSlot } from '../slots.mjs';
import { openStore } from '../store.mjs';

const here = import.meta.dirname;
const roles = { '.stl':'mesh', '.step':'step', '.png':'render', '.glb':'glb',
  '.json':'report', '.py':'source', '.scad':'source', '.cjs':'source', '.part':'source', '.md':'report' };
const string = { type:'string' };
const getJSON = path => JSON.parse(readFileSync(path, 'utf8'));

// The store owns database writes. Hold the SQLite writer slot from the uniqueness
// check until all links are attached; failure leaves at most unreferenced blobs.
export function register(store, folder, { design, title, brief, label, parent=null, reason, changes, engine,
  meta={}, entry, checks=[], rights='Original geometry', provenance={} }) {
  if (![design,label].every(x=>/^[a-z0-9][a-z0-9._-]{0,50}$/.test(x ?? '')) ||
      ![reason,changes,engine].every(x=>typeof x==='string' && x.trim())) throw Error('Need design, label, reason, changes and engine.');
  const id=design+'/'+label;
  const assembly=getJSON(join(folder,'assembly.json'));
  const files=readdirSync(folder,{withFileTypes:true}).filter(d=>d.isFile() && roles[extname(d.name)]);
  for (const part of assembly.parts) {
    if (!files.some(f=>roles[extname(f.name)]==='mesh' && f.name===part.file)) throw Error('Missing mesh for '+part.id);
  }
  store.db.exec('BEGIN IMMEDIATE');
  try {
    const known=store.design(design);
    if (store.version(id)) throw Error('Already stored; choose a fresh label: '+id);
    if (parent && store.version(parent)?.design!==design) throw Error('Parent must exist on the same design.');
    if (known?.versions.length && !parent && !entry) throw Error('Supply --parent design/version for an edit.');
    if (!known) store.put('designs',{id:design,title:title||design,brief,rights,meta});
    store.put('versions',{id,design,label,parent,rationale:reason,changes,engine,status:'draft',assembly,
      provenance:{assembly:'calculated',...provenance,...(entry?{entry}:{})}});
    for (const f of files) store.attach(id,roles[extname(f.name)],join(folder,f.name));
    for (const check of checks) store.check(id,check);
    const links=store.filesOf(id);
    store.db.exec('COMMIT');
    return {id,parent,files:links.map(f=>({name:f.name,role:f.role,sha:f.sha,bytes:f.bytes,path:store.pathOf(f.sha)}))};
  } catch(e) {
    store.db.exec('ROLLBACK');
    throw e;
  }
}

function parentMeshes(store,opt) {
  if (!opt.parent) return null;
  const prior=store.version(opt.parent);
  if (prior?.design!==opt.design) throw Error('Parent must exist on the same design.');
  return prior.assembly.parts.map(p=>{
    const mesh=prior.files.find(f=>f.role==='mesh' && f.name===p.file);
    return {id:p.id,transform:p.transform,path:mesh && /\.stl$/i.test(mesh.name)?store.pathOf(mesh.sha):null};
  });
}

async function compile(folder,cad,previous) {
  const args=['run','--python','3.13.18','--locked','--project',here,...(cad?['--extra','cad']:[]),join(here,'compile.py'),folder];
  const env={...process.env,OPENBLAS_NUM_THREADS:'1',OMP_NUM_THREADS:'1',MKL_NUM_THREADS:'1',
    UV_PROJECT_ENVIRONMENT:join(here,cad?'.venv-cad':'.venv')};
  await withSlot(()=>new Promise((done,fail)=>{
    const proc=spawn('uv',args,{cwd:folder,stdio:['pipe',process.stderr,process.stderr],windowsHide:true,env});
    proc.stdin.on('error',fail);
    proc.stdin.end(JSON.stringify(previous));
    proc.once('error',fail);
    proc.once('exit',code=>code===0?done():fail(Error('Model failed. Nothing registered.')));
  }));
}

export async function draft(source,opt) {
  const start=performance.now();
  if (!source?.endsWith('.py') || !opt.design || !opt.label || !opt.reason || !opt.changes)
    throw Error('node lab/model/draft.mjs SOURCE.py --design ID --label NAME --reason TEXT --changes TEXT [--parent ID/NAME] [--cad] [--out NEW_FOLDER]');
  const folder=opt.out?resolve(opt.out):mkdtempSync(join(tmpdir(),'print-draft-'));
  if (opt.out) {
    mkdirSync(dirname(folder), {recursive:true});
    mkdirSync(folder);
  }
  let store;
  try {
    copyFileSync(resolve(source),join(folder,'model.py'));
    store=openStore(process.env.LAB_HOME);
    await compile(folder,opt.cad,parentMeshes(store,opt));
    const compiled_ms=Math.round(performance.now()-start);
    const sizes=join(folder,'sizes.json');
    const provenance=existsSync(sizes)?{parameters:getJSON(sizes)}:{};
    const part_changes=opt.parent?getJSON(join(folder,'part-changes.json')):undefined;
    if (part_changes) provenance.part_changes=part_changes;
    const version=register(store,folder,{...opt,provenance,engine:readFileSync(join(folder,'engine.txt'),'utf8')});
    return {part_changes,...version,compiled_ms,total_ms:Math.round(performance.now()-start)};
  } finally {
    store?.close();
    if (!opt.out) rmSync(folder,{recursive:true,force:true});
  }
}
if (import.meta.main) {
  try {
    const { positionals:[source],values }=parseArgs({allowPositionals:true,options:{
      design:string,title:string,label:string,parent:string,reason:string,changes:string,out:string,cad:{type:'boolean'}}});
    console.log(JSON.stringify(await draft(source,values)));
  } catch(e) { console.error(e.message);process.exitCode=1; }
}
