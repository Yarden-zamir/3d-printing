import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openStore } from '../store.mjs';
import { details } from './checks.mjs';
import { clearance, designLimits, feedback, rank, shortlist } from './compare.mjs';
import { interfaces, resolveSpool, groupsFor } from './materials.mjs';
import { samples } from './fixtures.mjs';
import { plan } from './plan.mjs';
import { checkPackage } from './studio.mjs';

const material = { id:'r',slot:'A1',brand:'Bambu Lab',material:'TPU for AMS',color:'red',hex:'#C12E1F' };
const part = { id:'a',material:'TPU',color:'Red' };
test('only a unique, compatible loaded spool and actual AMS grade', () => {
  assert.equal(resolveSpool(part,[material]).grade,'tpu');
  for (const spools of [[],[{...material,slot:null}],[{...material,slot:'external'}],[{...material,material:'TPU'}],
    [material,{...material,id:'b',slot:'A2'}],[material,{...material,id:'b',color:'blue'}]])
    assert.throws(() => resolveSpool(part,spools),/spool/);
  assert.throws(() => resolveSpool({...part,spool:'unknown'},[material]),/unknown/);
  assert.throws(() => resolveSpool({...part,color:'#112233'},[material]),/unknown/);
  const hs = resolveSpool({material:'PETG',color:'black'},[{...material,brand:'eSUN',material:'PETG+HS',color:'Black'}]);
  assert.deepEqual(hs.nozzle_range_c,[220,260]);
  assert.equal(interfaces([hs,{family:'PLA',grade:'pla'}])[0].together_in_layer,false);
});

test('two loaded blacks of different brands are never swapped silently', () => {
  const esun = {id:'e',slot:'A1',brand:'eSUN',material:'PETG+HS',color:'Black',hex:'#222425'};
  const pro = {id:'p',slot:'A4',brand:'ProFilament',material:'PETG Plus',color:'Black',hex:'#161616'};
  const black = {id:'a',material:'PETG',color:'Black'};
  assert.throws(() => resolveSpool(black,[esun,pro]),/ambiguous/);
  const chosen = resolveSpool({...black,spool:'p'},[esun,pro]);
  assert.equal(chosen.slot,'A4');
  assert.deepEqual(chosen.nozzle_range_c,[250,280]);
  assert.equal(resolveSpool({...black,material:'ProFilament PETG Plus'},[esun,pro]).id,'p');
  assert.equal(resolveSpool({...black,material:'eSUN PETG+HS'},[esun,pro]).id,'e');
  assert.throws(() => resolveSpool({material:'PLA',color:'Peacock Blue'},[{...pro,material:'PLA Plus',color:'Peacock Blue',slot:null}]),/unknown/);
});

test('do not separate a captive joint or assume dissimilar materials bond', () => {
  const parts = ['x','y','z'].map(id => ({id,spool:'a'}));
  const a = { joints:[{type:'revolute',parent:'x',child:'y'}] };
  assert.deepEqual(groupsFor(parts,a,{},[]),[['x','y'],['z']]);
  parts[2].spool = 'b';
  assert.throws(() => groupsFor(parts,a,{bonds:[['x','z']]},[]),/Incompatible/);
});

test('clearance uses both deposition order and separation, not just XY overlap', () => {
  const h = {rod:32.5,lid:141.5,offset:36.5,radius:72};
  const a = {bbox:[0,0,10,10],height_mm:12}, b = {bbox:[0,90,10,100],height_mm:120};
  assert.equal(clearance([a,b],h).smallest_xy_mm,80);
  assert.throws(() => clearance([b,a],h),/gantry/);
  assert.throws(() => clearance([a,{...b,bbox:[0,81,10,91]}],h),/nozzle/);
  assert.throws(() => clearance(null,h),/unknown/);
});

test('finished recipes and designer constraints are not weakened to claim gains', () => {
  const v = {assembly:{plan:{infill:25}},jobs:[{status:'finished',slice:'chosen'}],slices:[
    {id:'chosen',settings:{layer_height:'.2',wall_loops:'4',sparse_infill_density:'10%',print_sequence:'by object'}},
    {id:'unproven',settings:{wall_loops:'8'}},
  ]};
  const limits = designLimits(v,'general');
  assert.deepEqual([limits.walls,limits.infill,limits.layer],[4,25,.2]);
  const layout = { mode:'separate',variant:'best pose',plates:[{poses:[{size:[1,2,3]}]}] };
  const {selected} = shortlist([layout],{materials:[material],limits,policy:{},purpose:'general'},null,16);
  assert.ok(selected.length > 1);
  assert.ok(selected.every(({settings:q}) => q.layer <= .2 && q.walls >= 4 && q.infill >= 25));
});

test('small estimate differences do not displace a proven recipe', () => {
  const first = { id:'unproven',mode:'separate',predicted_s:8000,waste_g:0,risk:0,actions:2,strength:60,
    finish:80,transitions:0,changes:0,differences:[],plates:[{}],prior_recipe:false };
  const plans = [first,{...first,id:'proven',prior_recipe:true,predicted_s:8092,strength:61}];
  rank(plans);
  assert.equal(plans[0].id,'proven');
  assert.ok(plans.every(p => p.pareto));
  assert.match(rank([]),/No plan/);
});

test('measured weight only, medians after five completed samples, unknown pauses excluded', () => {
  const job = {printer:'Carl',status:'finished',grams:12,actual_s:110,slice_grams:10,slice_seconds:100,
    paused_s:0,provenance:{actual_s:'printer',grams:'user scale'}};
  const few = feedback([job,job,job,job,{...job,paused_s:null,provenance:{actual_s:'printer',grams:'slicer estimate'}}]);
  assert.equal(few.grams.samples,4);
  assert.equal(few.seconds.factor,null);
  const ok = feedback([job,job,job,job,{...job,grams:9000,actual_s:20000}]);
  assert.equal(ok.seconds.factor,1.1);
  assert.equal(ok.grams.factor,1.2);
});

test('a missing thin tip remains visible even when infill or a support is nearby', () => {
  const paths = '; Z_HEIGHT: 1.2\n; FEATURE: Outer wall\nG1 X0 Y0 E1\n; FEATURE: Support\nG1 X4 Y4 E1\n';
  const p = details(paths,[{probes:{fin:[[0,0,1],[4,4,1]]}}],.2);
  assert.deepEqual(p.missed.map(m => m.x),[4]);
});

// Explicit opt-in because these tests use the installed P2S CLI and a UV environment.
test('private end-to-end geometry, colour, cache, handoff and refusals', {skip:process.env.PLAN_E2E !== '1'}, async t => {
  const home = mkdtempSync(join(tmpdir(),'plan-test-')), s = openStore(home);
  t.after(() => { s.close(); rmSync(home,{recursive:true,force:true}); });
  samples(s);
  const run = (name,limit=1) => plan(s,'lab/'+name,{limit});
  for (const [name,msg] of [['bond',/Incompatible/],['unknown',/unknown/],['large',/Too big/],['floating',/unsupported start/]])
    await assert.rejects(run(name),msg);
  const collision = await run('collision');
  assert.equal(collision.plans[0].mode,'separate');
  assert.ok(collision.rejected.some(q => q.mode === 'by object' && q.reason.includes('clearance')));
  const hook = await run('hook',5), overhang = await run('overhang');
  assert.equal(hook.plans[0].support_g,0);
  assert.ok(overhang.plans[0].support_g > 1 && overhang.plans[0].seconds > hook.plans[0].seconds);
  const again = await run('hook',5);
  assert.equal(again.recommended,hook.recommended);
  assert.equal(again.search.cache_hits,again.search.unique_plates);
  const bands = await run('bands',5);
  assert.ok(bands.plans.some(p => p.mode === 'height' && p.changes === 1));
  assert.ok(bands.plans.some(p => p.mode === 'by layer' && p.changes > 1));
  const sink = await run('sink',4);
  const purge = sink.plans.find(p => p.mode === 'by layer' && p.settings.flush === 'extra');
  assert.ok(purge?.changes > 1);
  const m = JSON.parse(readFileSync(s.pathOf(purge.plates[0].manifest)));
  assert.ok(m.audit.objects.some(o => o.tools.length === 2));
  const path = s.pathOf(m.sha256);
  assert.equal(checkPackage(path,m).sha,m.sha256);
  const {labels,profiles} = m;
  for (const [i,p] of profiles.entries()) assert.deepEqual(labels[i].split(';').filter(Boolean),Object.keys(p.overrides).sort());
  assert.throws(() => checkPackage(path,{...m,mode:'by object'}),/sequence changed/);
  assert.throws(() => checkPackage(path,{...m,labels:[]}),/labels/);
  writeFileSync(path,'wrong bytes');
  const damaged = await run('sink',4);
  assert.ok(damaged.rejected.some(r => /cache hit/.test(r.reason)));
  for (const table of ['jobs','approvals']) assert.equal(s.all('SELECT id FROM '+table).length,0);
});
