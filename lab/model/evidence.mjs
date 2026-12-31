// Publish calculated facts into the local checkout, never sources, paths, or model assets.
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { disqualified } from './slices.mjs';

const load = f=>JSON.parse(readFileSync(f,'utf8').replace(/^\uFEFF/,''));
const fixed = p=>p.settings.layer===.2 && p.settings.walls===3 && p.settings.infill===10 && !p.settings.support;

function planEvidence(folder,row,key) {
  const missing=disqualified(row);
  if(missing.length) return {ineligible:missing};
  const p=join(folder,'slices',key+'-'+row.obj+'-'+row.stage+'.json');
  if(!existsSync(p)) throw Error('Missing comparison: '+p);
  const data=load(p);
  const accepted=(data.plans??[]).filter(fixed).map(p=>({
    mode:p.mode,pose:p.variant,seconds:p.seconds,grams:p.grams,changes:p.changes,
    tower_g:p.tower_g,purge_g:p.purge_g,support_g:p.support_g,
    spools:p.plates.map(q=>q.spools.map(s=>s.id).join('→'))
  }));
  const rejected=(data.rejected??[]).filter(q=>!q.settings||fixed(q)).map(q=>[q.mode,q.reason]);
  if(data.error) rejected.push(['input',data.error]);
  return {accepted,rejected};
}

export function facts(round) {
  const folder=join(process.env.LAB_HOME,round);
  const reads=load(join(folder,'read.json'));
  const entries=load(join(folder,'rows.json'));
  const fit=round==='screen4'?load(join(folder,'warm-only.json')).blind:{};
  return entries.map(r=>{
    const key=[r.arm,r.family,r.run].join('-');
    const {errors,...record}=r;
    if(r.stage===2) record.read_source=reads[key]?.[r.obj]?.read??null;
    if(r.obj==='pet' && r.stage===1 && fit[key]) record.fit_blind=fit[key];
    record.plan=planEvidence(folder,r,key);
    const text=JSON.stringify(record,(_,v)=>typeof v==='number'?Math.round(v*1e5)/1e5:v);
    if(/(?:[a-z]:\\|[a-z]:\/|\/users\/|\/home\/|@|https?:)/i.test(text)) throw Error('Review evidence for paths: '+key);
    return text;
  });
}

if(import.meta.main) {
  const round=process.argv[2];
  if (!['screen4','finals4'].includes(round)) throw Error('Specify screen4 or finals4');
  const rows=facts(round);
  const dest=join(import.meta.dirname,'eval','data');
  mkdirSync(dest,{recursive:true});
  writeFileSync(join(dest,round+'.jsonl'),rows.join('\n')+'\n');
  console.log(rows.length,'stage records');
}
