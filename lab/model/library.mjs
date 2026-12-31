// Install the four measured examples into an explicit private store. No updates or overwrites.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { withSlot } from '../slots.mjs';
import { openStore } from '../store.mjs';
import { draft } from './draft.mjs';

const here = import.meta.dirname;
if (!process.env.LAB_HOME) throw Error('Set LAB_HOME to the intended private store.');
const { data } = await withSlot(async () => JSON.parse(execFileSync('uv', [
  'run','--locked','--project',here,join(here,'tests','geometry.py'),
], {encoding:'utf8',windowsHide:true,env:{...process.env,PYTHONOPTIMIZE:'0',OMP_NUM_THREADS:'1',OPENBLAS_NUM_THREADS:'1'}})));
const result = (name,value,method,limitations) => ({
  name:name.toLowerCase().replaceAll(' ','-'),status:'pass',value,unit:'mm',method,limitations,detail:{physical:false},
});
const cards = [
  ['holes','hole','M3 seat and heat-set pocket',
    'Two separate sections. The 5 mm insert is an example; follow the supplier’s pilot size.',
    [result('Clearance bore',data.screw.bore_mm,'Diameter at z=2. A 3.6 mm pin collides.','Check head height and bore shrinkage.'),
     result('Blind pocket depth',data.insert.depth_mm,'Axial ray. A 6 mm insert bottoms out.','Iron temperature, torque and pull-out untested.')]],
  ['clip','snap','Cantilever latch and pocket',
    'Join the upper end of the latch to a lid. The lower shoulder catches on the wall.',
    [result('Lateral release',data.snap.release_translation_mm,'16 clear lift poses after translating the latch; straight lift catches.','Rigid motion only. Check root strain, print direction and fatigue.')]],
  ['bearing','joint','Pin with a free-running bearing',
    '6 mm shaft through a 4 mm plate. Add shoulders and retainers in the host.',
    [result('Minimum gap',data.journal.min_gap_mm,'73 angular poses. A 0.5 mm offset hits.','No printed play or torque measurement.')]],
  ['ball','joint','Ball and split socket',
    'Assemble the halves around the ball and secure them in the host. Intended swing ±20°.',
    [result('Minimum gap',data.ball.min_gap_mm,'54 neck poses. A 40° tilt collides and 2 mm axial pull catches.','Check housing retention, wear and print clearance.')]],
];
const store=openStore(process.env.LAB_HOME);
try {
  for (const [key,kind,title,brief,checks] of cards) {
    const design='kit-'+key;
    if (store.design(design)) { console.log(design,'exists; skipped'); continue; }
    const item = await draft(join(here,'examples',key+'.py'),{
      design,title,brief,label:'nominal',reason:'Reusable dimensions with calculated controls',
      changes:'Initial section at the documented defaults',checks,meta:{library:{kind,use:brief}},
    });
    console.log(item.id,item.compiled_ms);
  }
} finally { store.close(); }
