// Registration is separate from evaluation. This command only accepts an explicit private store.
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { openStore } from '../store.mjs';
import { register } from './draft.mjs';

if (!process.env.LAB_HOME || !process.argv[2]) throw Error('Set LAB_HOME and supply a packaged trial directory.');
const store=openStore(process.env.LAB_HOME);
const evidence = new Map();
for (const round of ['screen4','finals4']) {
  const path=join(import.meta.dirname,'eval','data',round+'.jsonl');
  if (!existsSync(path)) continue;
  for(const line of readFileSync(path,'utf8').trim().split('\n')) {
    const row=JSON.parse(line);
    evidence.set('cad-'+round+'-'+row.obj+'/'+[row.arm,row.family,row.run,row.stage].join('-'),row);
  }
}
try {
  for(const folder of process.argv.slice(2)) {
    for(let i=0;i<3;i++){
      const dir=resolve(folder,String(i)), file=join(dir,'record.data');
      if(!existsSync(file)) continue;
      const record=JSON.parse(readFileSync(file,'utf8'));
      if(!record.entry || record.entry.stage!==i || !record.meta?.evaluation) throw Error('Not a trial record');
      const id=record.design+'/'+record.label;
      if(store.version(id)) throw Error('Already imported '+id);
      const group=record.meta.evaluation;
      const round=group.id==='cad-screen4'?'Screening':'Finalists';
      group.title='CAD evaluation · '+round;
      record.title=group.object+' · CAD '+round.toLowerCase();
      const facts=evidence.get(id);
      if(facts) {
        writeFileSync(join(dir,'evidence.json'),JSON.stringify(facts,null,2));
        const {numbers}=record.entry;
        if(facts.wall_s!=null) numbers.active_seconds=+(facts.wall_s-facts.wait_s).toFixed(2);
        if(facts.stage===2 && facts.read_source!=null) numbers.read_source=Number(facts.read_source);
        const modes = new Set();
        for (const plate of (facts.plan.accepted??[]).toSorted((a,b)=>a.seconds-b.seconds || a.grams-b.grams)) {
          if(modes.has(plate.mode)) continue; // one best time per mode, all poses in evidence.json
          modes.add(plate.mode);
          const prefix=plate.mode==='separate'?'separate':'combined';
          for (const metric of ['seconds','grams','changes','purge_g','tower_g','support_g']) {
            if(plate[metric]!=null) numbers[prefix+'_'+metric]=plate[metric];
          }
        }
        record.provenance={measurements:'calculated',plan:'slicer estimate'};
      }
      console.log(register(store,dir,record).id);
    }
  }
} finally { store.close(); }
