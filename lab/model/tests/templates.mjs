// Exercise changes and replay in an isolated store. Install the optional OpenSCAD lock first.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { draft } from '../draft.mjs';

const home = mkdtempSync(join(tmpdir(),'model-templates-'));
process.env.LAB_HOME=home;
try {
  for(const [name,cad,before,after] of [
    ['indicator',false,'value=33','value=35'],
    ['pip',false,'value=0,','value=2,'],
    ['tab',true,'width=46','width=61'],
    ['tab_scad',false,'width=46','width=61'],
    ['plate',true,'width = 46','width = 61'],
  ]) {
    const design=name.replace('_','-');
    const text=readFileSync(join(import.meta.dirname,'../examples/',name+'.py'),'utf8');
    assert.ok(text.includes(before));
    const path=join(home,name+'.py'), baseline=[], times=[];
    let parent;
    for (let i=0;i<6;i++) {
      writeFileSync(path, i%2?text.replace(before,after):text);
      const v=await draft(path,{design,label:String(i),cad,parent,reason:'Exercise template',changes:'Alternate dimensions'});
      parent=v.id;
      assert.equal(v.files.some(f=>f.role==='step'),cad);
      const fingerprint=v.files.filter(f=>['mesh','glb','render'].includes(f.role)).map(f=>f.sha);
      if(i<2) baseline.push(fingerprint);
      else assert.deepEqual(fingerprint,baseline[i%2]);
      if(i) {
        const changes=v.part_changes.parts.filter(p=>p.status==='changed');
        if (name==='indicator') assert.deepEqual(changes.map(p=>p.id).sort(),['button','pointer']);
        else assert.equal(changes.length,1);
        if (name.startsWith('tab')||name==='plate') assert.ok(Math.abs(changes[0].changed_mm3-1800)<0.01);
        times.push(v.compiled_ms);
      }
    }
    console.log(design, 'ms',times.join(','),'median',times.sort((a,b)=>a-b)[2]);
  }
} finally {rmSync(home,{recursive:true,force:true});}
