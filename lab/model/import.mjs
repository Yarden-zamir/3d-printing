// Registration is separate from evaluation. This command only accepts an explicit private store.
import { readFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { openStore } from '../store.mjs';
import { register } from './draft.mjs';

if (!process.env.LAB_HOME || !process.argv[2]) throw Error('Set LAB_HOME and supply a packaged trial directory.');
const store=openStore(process.env.LAB_HOME);
try {
  for(const folder of process.argv.slice(2)) {
    for(let i=0;i<3;i++){
      const dir=resolve(folder,String(i)), file=join(dir,'record.data');
      if(!existsSync(file)) continue;
      const record=JSON.parse(readFileSync(file,'utf8'));
      if(!record.entry || record.entry.stage!==i || !record.meta?.evaluation) throw Error('Not a trial record');
      const id=record.design+'/'+record.label;
      if(store.version(id)) throw Error('Already imported '+id);
      console.log(register(store,dir,record).id);
    }
  }
} finally { store.close(); }
