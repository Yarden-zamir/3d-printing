// Coordinator only. Scratch estimates, no upload, send, Studio UI or printer.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { homedir } from 'node:os';
import { openStore } from '../store.mjs';

const required = {
  gauge: ['shaft','capture','sweep','spring','flex','stop'],
  pet: ['socket','margin','turn'],
  case: ['cushion','restraint','retention','release','strain','access'],
  stand: ['support','interlock','piers','span'],
};
const read = f => JSON.parse(readFileSync(f,'utf8').replace(/^\uFEFF/,''));
const fixed = p => p.settings.layer === .2 && p.settings.walls === 3 &&
  p.settings.infill === 10 && p.settings.support === false;

export function disqualified(row) {
  const needed=['export','closed','declaration','envelope','fit',...required[row.obj]];
  if(row.obj!=='pet') needed.push('contacts');
  return needed.filter(k=>row.checks?.[k]!==true);
}

function collect(home,round) {
  const dir=join(home,round), out=join(dir,'slices');
  const planner=join(home,'planner-f35305c','lab','plan','plan.mjs');
  if (!existsSync(planner)) throw Error('Supply the frozen offline planner in scratch.');
  mkdirSync(out,{recursive:true});
  const db=openStore(home);
  try {
    for(const name of readdirSync(join(dir,'scores')).filter(n=>n.endsWith('.json'))) {
      for(const row of read(join(dir,'scores',name))) {
        const key=name.slice(0,-5)+'-'+row.stage, path=join(out,key+'.json');
        if (existsSync(path) || disqualified(row).length) continue;
        const version='cad-'+round+'-'+row.obj+'/'+[row.arm,row.family,row.run,row.stage].join('-');
        if(!db.version(version)) continue;
        const r=spawnSync(process.execPath,[planner,version,'--limit','3'],{
          windowsHide:true,encoding:'utf8',maxBuffer:16*1024*1024
        });
        if(!r.stdout?.trim()) throw Error('No planner output for '+version);
        const report=JSON.parse(r.stdout);
        if(report.version && report.version!==version) throw Error('Mismatched version');
        writeFileSync(path, JSON.stringify(report),{flag:'wx'});
        console.log(key,report.error || (report.plans??[]).filter(fixed).length);
      }
    }
  } finally { db.close(); }
}

if (import.meta.main) {
  const home=process.env.LAB_HOME,round=process.argv[2];
  if(!home||resolve(home).toLowerCase()===resolve(homedir(),'.print-lab').toLowerCase()||
    !/^[a-z0-9_-]+$/.test(round??'')||!existsSync(join(home,round,'scores'))) throw Error('Use a private scratch LAB_HOME and round name.');
  collect(home,round);
}
