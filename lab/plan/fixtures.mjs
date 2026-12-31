// Deterministic, private evaluation inputs; no packaged meshes needed.
import { openStore } from '../store.mjs';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';

// Extrude a CCW XZ outline along Y. Faces refer to polygon indices.
function prism(path, faces, depth) {
  const triangles = [], front = path.map(([x,z]) => [x,0,z]), back = path.map(([x,z]) => [x,depth,z]);
  for (const tri of faces) triangles.push(tri.map(i => front[i]),tri.map(i => back[i]).reverse());
  for (let i=0; i<path.length; i++) {
    const j = (i+1)%path.length;
    triangles.push([front[i],back[i],back[j]],[front[i],back[j],front[j]]);
  }
  return triangles.map(tri => 'facet normal 0 0 0\nouter loop\n' + tri.map(v => 'vertex '+v.join(' ')+'\n').join('') + 'endloop\nendfacet\n').join('');
}
export function box(x,y,z,x0=0,z0=0) {
  return prism([[x0,z0],[x+x0,z0],[x+x0,z+z0],[x0,z+z0]],[[0,1,2],[0,2,3]],y);
}

export function samples(store) {
  const add = (id,mesh,opts={},plan={}) => {
    const parts = Object.keys(mesh).map(k => ({ id:k,file:k+'.stl',material:'PLA',color:k==='cap'?'red':'blue',...opts[k] }));
    store.put('versions',{id:'lab/'+id,design:'lab',label:id,status:'draft',assembly:{parts,plan}});
    for (const p of parts) {
      const path = join(store.home,p.file);
      writeFileSync(path,'solid sample\n'+mesh[p.id]+'endsolid sample\n');
      store.attach('lab/'+id,'mesh',path);
    }
  };
  store.put('designs',{id:'lab',title:'Planner tests'});
  for (const [id,slot,color,hex] of [['blue','A1','blue','#0A2989'],['red','A2','red','#C12E1F']])
    store.put('spools',{id,brand:'Bambu Lab',slot,color,hex,material:'PLA Basic'});
  const hook = prism([[0,0],[10,0],[10,20],[40,20],[40,26],[0,26]],[[0,1,2],[0,2,5],[2,3,4],[2,4,5]],22);
  add('hook',{hook});
  add('overhang',{hook},{hook:{keep_pose:true}},{support:'required'});
  add('bands',{base:box(30,20,3),cap:box(30,20,1,0,3)}, { base:{keep_pose:true},cap:{keep_pose:true} }, {compare_assembled:true});
  add('sink',{base:box(30,20,8),cap:box(15,15,4),spacer:box(20,20,12)}, {spacer:{purge_sink:true}});
  add('floating',{base:box(10,10,3)+box(6,6,3,16,6)}, {base:{keep_pose:true}});
  add('large',{base:box(300,300,300)});
  add('unknown',{base:box(10,10,10)}, {base:{spool:'missing'}});
  add('collision',{base:box(190,190,40),cap:box(190,190,40)}, {base:{keep_pose:true},cap:{keep_pose:true}});
  store.put('spools',{id:'petg',brand:'eSUN',material:'PETG+HS',hex:'#222425',color:'black',slot:'A3'});
  add('bond',{base:box(20,20,4),cap:box(20,20,2,0,4)}, {cap:{material:'PETG',color:'black'}},{bonds:[['base','cap']]});
}

if (import.meta.main) {
  if (!process.env.LAB_HOME) throw Error('Supply a new LAB_HOME for fixtures.');
  const store = openStore();
  try {
    if (store.all('SELECT id FROM designs').length || store.all('SELECT id FROM spools').length) throw Error('Need an empty test store.');
    samples(store);
  } finally { store.close(); }
}
