// The real page in a real browser, on made-up data. It uses the graphics card when there is one.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { rmSync } from 'node:fs';
import { chromium } from 'playwright';
import { start } from '../serve.mjs';
import { fresh } from './fixture.mjs';

const WIDE = { viewport: { width: 1440, height: 900 } }, PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
let browser, app, path;
before(async () => { path = fresh(null, { large: 1_000_000 }); app = await start({ port: 0, home: path }); browser = await chromium.launch({ args: process.platform === 'win32' ? ['--use-angle=d3d11', '--enable-gpu'] : [] }); });
after(async () => { await browser?.close(); await app?.close(); rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

async function open(t, hash, { size = WIDE, ready = true, expected = [], base = app.url, script } = {}) {
  const context = await browser.newContext(size), page = await context.newPage(), faults = [];
  page.on('pageerror', e => faults.push(e.stack)); page.on('console', m => m.type() === 'error' && !expected.some(x => x.test(m.text() + (m.location().url ?? ''))) && faults.push(m.text() + ' ' + m.location().url));
  if (script) await page.addInitScript(script);
  await page.goto(`${base}#${hash}`); if (ready) await page.waitForFunction(() => window.labBench?.state.ready || window.labPaths || window.labEval?.ready, null, { timeout: 30000 });
  t.after(async () => { await context.close(); assert.deepEqual(faults, [], 'the page stayed free of errors'); });
  return page;
}
const pose = p => p.evaluate(() => labBench.state.pose.hinge ?? 0), set = (p, id, v) => p.locator(id).evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, String(v));

test('every page opens in both sizes, without sideways scrolling', { concurrency: 3 }, async t => {
  const pages = ['now', 'carl', 'prints', 'designs', 'library', 'evaluations', 'public', 'job/job-done', 'job/job-bare', 'job/job-bad', 'compare/job-done/job-bad', 'design/arm', 'plans/arm%2Fone', 'plans/arm%2Ftwo', 'evaluation/round-1', 'benchmark', 'job/job-plan'];
  await Promise.all([WIDE, PHONE].map(async size => { const p = await open(t, 'now', { size, ready: false }); for (const h of pages) { await p.evaluate(x => { location.hash = x; }, h); await p.waitForFunction(() => !/Opening/.test(document.querySelector('main').textContent)); await p.waitForTimeout(150); assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, `${h} at ${size.viewport.width}`); assert.ok(await p.locator('h1').count(), h); assert.doesNotMatch(await p.locator('main').innerText(), /undefined|NaN|\[object|did not open/, h); } }));
});
test('missing facts read as missing', async t => {
  const p = await open(t, 'job/job-bare', { ready: false }); await p.waitForSelector('h1'); const text = await p.locator('main').innerText(); assert.match(text, /not recorded|unknown/i); assert.doesNotMatch(text, /\b0 g\b|\b0 min\b/);
  await p.goto(`${app.url}#now`); await p.waitForFunction(() => /No live printer/.test(document.body.innerText));
});
test('parts: select, isolate, hide, take apart', async t => {
  const p = await open(t, 'bench/arm%2Fone'), seen = () => p.evaluate(() => [...labBench.stage.parts()].filter(x => x.visible).map(x => x.id));
  await p.locator('[data-select]').nth(1).click(); await p.click('[data-act=only]'); assert.deepEqual(await seen(), ['lever']); await p.click('[data-act=all]'); assert.equal((await seen()).length, 2); await p.click('[data-act=hide]'); assert.deepEqual(await seen(), ['base']); await p.click('[data-act=all]');
  const z = () => p.evaluate(() => [...labBench.stage.parts()].map(x => x.world.elements[14])); const before = await z(); await set(p, '#explode', 1); assert.notDeepEqual(await z(), before); await p.click('[data-act=reset]'); assert.deepEqual(await z(), before);
});
test('cut, and measure on the cut face', async t => {
  const p = await open(t, 'bench/arm%2Fone'); await p.click('[data-tab=cut]'); await p.click('[data-axis=y]'); assert.match(await p.locator('#cut-out').innerText(), /^Y 0\.0 mm$/); assert.ok(await p.evaluate(() => labBench.stage.cut.normal.y < 0), 'the side that faces the viewer opens');
  await p.click('[data-view=front]'); await p.click('[data-tool=measure]');
  const at = await p.evaluate(() => { const s = labBench.stage, v = s.views()[0], V = s.camera.position.constructor; return [[-10, 0, 0.001], [10, 0, 0.001]].map(q => s.screen(new V(...q), v)); }), b = await p.locator('#stage').boundingBox();
  for (const [q, dx] of [[at[0], 3], [at[1], -3]]) await p.mouse.click(b.x + q.x + dx, b.y + q.y - 3);
  const mm = await p.evaluate(() => { const [x, y] = [...labBench.stage.labels].filter(([k]) => /^m:\d/.test(k)).map(([, l]) => labBench.stage.point(l)); return x.distanceTo(y); }); assert.ok(Math.abs(mm - 20) < 1.5, `measured ${mm}`); assert.ok(await p.locator('.pin.sum').isVisible());
});
test('joint: slider stops at the limit, collision shows, dragging moves it', async t => {
  const p = await open(t, 'bench/arm%2Fone'); await p.click('[data-tab=joints]'); assert.match(await p.locator('#clash').innerText(), /No overlap/);
  await set(p, '[data-joint=hinge]', 500); assert.equal(await pose(p), 90); await p.waitForFunction(() => labBench.state.pairs.some(x => x.kind === 'clash' || x.depth > 0.1)); assert.doesNotMatch(await p.locator('#clash').innerText(), /No overlap/);
  await p.click('[data-act=rest]'); assert.equal(await pose(p), 0); await p.waitForFunction(() => /No overlap/.test(document.querySelector('#clash').textContent)); await p.click('[data-view=front]'); await p.waitForTimeout(300); await p.click('[data-tool=move]');
  const at = await p.evaluate(() => { const s = labBench.stage, V = s.camera.position.constructor; return s.screen(new V(42, -4, 15), s.views()[0]); }), b = await p.locator('#stage').boundingBox();
  await p.mouse.move(b.x + at.x, b.y + at.y); await p.mouse.down(); await p.mouse.move(b.x + at.x - 10, b.y + at.y - 60, { steps: 6 }); await p.mouse.up(); const turn = await pose(p); assert.ok(turn < -5 && turn >= -90, `hinge at ${turn}`);
});
test('overhang, wall, loads and check places', async t => {
  const p = await open(t, 'bench/arm%2Fone'); await p.click('[data-tab=print]'); await p.click('[data-look=overhang]'); await p.waitForFunction(() => /cm²/.test(document.querySelector('#pane').textContent)); const one = await p.locator('#pane').innerText(); await p.click('[data-up="+x"]'); await p.waitForTimeout(300); assert.notEqual(await p.locator('#pane').innerText(), one);
  await p.click('[data-look=value]'); await p.waitForFunction(() => /Thinnest percent: under 8\.00 mm|Thinnest percent: under 9\.00 mm/.test(document.querySelector('#wall-said')?.textContent ?? '')); 
  await p.click('[data-tab=checks]'); await p.waitForSelector('[data-dots]'); assert.match(await p.locator('#pane').innerText(), /thinner than one line/); await p.click('[data-dots="0"]'); assert.ok(await p.evaluate(() => labBench.stage.models[0].marks.children.some(x => x.name === 'dots'))); assert.ok(await p.locator('.pin').count());
});
test('two versions: linked cameras, overlay, difference', async t => {
  const p = await open(t, 'bench/arm%2Fone/arm%2Ftwo'); assert.equal(await p.evaluate(() => labBench.stage.views().length), 2); await p.click('[data-layout=over]'); assert.equal(await p.evaluate(() => labBench.stage.views()[0].models.length), 2); await p.click('[data-layout=diff]'); await p.waitForFunction(() => /Largest: 5\.00 mm/.test(document.querySelector('#far')?.textContent ?? ''));
});
test('a broken mesh says why, and the rest still works', async t => {
  const p = await open(t, 'bench/arm%2Fbroken', { expected: [/422/] }); const text = await p.locator('#pane').innerText(); assert.match(text, /3 meshes have a problem/); assert.match(text, /no triangle/); assert.match(text, /not in the store/); assert.equal(await p.evaluate(() => [...labBench.stage.parts()].filter(x => x.mesh).length), 2);
  await p.evaluate(() => { location.hash = 'bench/arm%2Fempty'; }); await p.waitForFunction(() => /nothing to show in 3D/.test(document.querySelector('#loading')?.textContent ?? ''));
});
test('the picture comes back after the graphics card drops it', async t => {
  const p = await open(t, 'bench/arm%2Fone', { expected: [/WebGL|context/i] }); const ink = () => p.evaluate(() => { const s = labBench.stage, g = s.renderer.getContext(), w = g.drawingBufferWidth, h = g.drawingBufferHeight, b = new Uint8Array(w * h * 4); s.render(); g.readPixels(0, 0, w, h, g.RGBA, g.UNSIGNED_BYTE, b); let n = 0; for (let i = 0; i < b.length; i += 4) if (b[i] < 90) n++; return n; }); const before = await ink(); assert.ok(before > 1500, `${before} dark pixels`);
  await p.evaluate(() => { window.ext = labBench.stage.renderer.getContext().getExtension('WEBGL_lose_context'); ext.loseContext(); }); await p.waitForFunction(() => /dropped this picture/.test(document.querySelector('#loading').textContent)); await p.evaluate(() => ext.restoreContext()); await p.waitForFunction(() => document.querySelector('#loading').hidden); await p.waitForTimeout(400); const now = await ink(); assert.ok(Math.abs(now - before) < before * 0.02, `${before} dark pixels before, ${now} after`);
});
test('without 3D graphics the facts stay readable', async t => {
  const p = await open(t, 'bench/arm%2Fone', { ready: false, script: () => { const real = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, ...a) { return /webgl/.test(k) ? null : real.call(this, k, ...a); }; } }); await p.waitForFunction(() => /No 3D here/.test(document.body.innerText)); await p.click('[data-tab=checks]'); assert.match(await p.locator('#pane').innerText(), /mesh\.wall/);
});
test('toolpath: layers, colors, predicted risk, and the live layer only while it is live', async t => {
  const p = await open(t, 'paths/slice-tower'); await set(p, '#layer', 3); assert.match(await p.locator('#here').innerText(), /3 of 20/); assert.equal(await p.locator('.pin').count(), 0); assert.match(await p.locator('#pane').innerText(), /prediction, not a result[\s\S]*no track record/i); await p.click('[data-risk="0"]'); assert.match(await p.locator('#here').innerText(), /16 of 20/); assert.ok(await p.locator('.pin.bad').isVisible()); assert.ok(await p.locator('#live').isHidden());
  for (const scene of ['printing', 'stale']) { const home = fresh(), a = await start({ port: 0, home, simulated: scene }); t.after(async () => { await a.close(); rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }); const q = await open(t, 'paths/slice-tower', { base: a.url }); if (scene === 'stale') { await q.waitForTimeout(2500); assert.ok(await q.locator('#live').isHidden(), 'an old report is not followed'); continue; } await set(q, '#layer', 2); await q.check('#follow'); assert.match(await q.locator('#live').innerText(), /SIMULATED/); assert.match(await q.locator('#here').innerText(), /20 of 20/); assert.ok(await q.locator('#fake').isVisible()); }
});
test('the failure test: every method, honest gaps, and links from Carl and the print', async t => {
  const p = await open(t, 'carl', { ready: false }); await p.waitForSelector('.bench-link'); assert.match(await p.locator('main').innerText(), /no track record yet[\s\S]*Predicted too late to count[\s\S]*made after the print/i); await p.click('.bench-link'); await p.waitForSelector('.foresee');
  const row = i => p.locator('.foresee [role=row]').nth(i).locator('[role=cell]'), glance = p.locator('.glance [role=row]'); assert.equal(await row(1).count(), 4); assert.match(await glance.nth(1).innerText(), /Test twin[\s\S]*Blind, after the print[\s\S]*1 of 1[\s\S]*1 of 1[\s\S]*depends on a stiffness that nobody measured/); assert.match(await glance.nth(2).innerText(), /Outcome was known[\s\S]*no answer/); assert.match(await glance.nth(3).innerText(), /a try/);
  assert.match(await row(1).nth(0).innerText(), /Right: the print failed[\s\S]*depends on a stiffness that nobody measured[\s\S]*80%[\s\S]*Starts 6 layers below the first seen damage/); assert.match(await row(1).nth(1).innerText(), /No yes or no[\s\S]*No chance given[\s\S]*2 layers above the first seen damage, so too late/); assert.match(await row(1).nth(2).innerText(), /Not tested/); assert.match(await row(2).nth(0).innerText(), /False alarm/); assert.match(await row(2).nth(2).innerText(), /No yes or no/); assert.match(await row(3).nth(0).innerText(), /Not counted/); assert.match(await row(4).nth(0).innerText(), /Not tested/);
  const mid = async i => { const b = await row(1).nth(i).locator('.height').boundingBox(), u = await row(1).nth(i).locator('.height u').boundingBox(); return (u.x + u.width / 2 - b.x) / b.width; }; for (const i of [0, 1, 3]) assert.ok(Math.abs(await mid(i) - 14.5 / 20) < 0.02, 'the damage stands at the same height for every method');
  await p.click('[data-m=known]'); assert.equal(await row(1).count(), 3); await p.click('[data-m=known]'); assert.equal(await row(1).count(), 4);
  await p.locator('.foresee a', { hasText: 'Tower, failed' }).click(); await p.waitForSelector('.predicted'); assert.match(await p.locator('.predicted').innerText(), /Nothing was predicted before the start[\s\S]*Does not count as a track record/);
});
test('advice before a print shows its false alarms and has nothing to press', async t => {
  const p = await open(t, 'job/job-plan', { ready: false }); for (const at of ['job/job-plan', 'plans/arm%2Fone']) { await p.evaluate(h => { location.hash = h; }, at); await p.waitForFunction(h => location.hash === '#' + h && document.querySelector('.advice'), at); await p.waitForTimeout(200); const text = await p.locator('.advice').first().innerText(); assert.match(text, /Test twin warns[\s\S]*42% chance[\s\S]*1 false alarm in 1 good print[\s\S]*No track record yet[\s\S]*neither blocks nor approves/); assert.equal(await p.locator('.advice button, .advice input, .advice a').count(), 0); }
});
test('a paused fault says what to look at and never suggests a resume', async t => {
  const home = fresh(), a = await start({ port: 0, home, simulated: 'paused' }); t.after(async () => { await a.close(); rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });
  const p = await open(t, 'now', { base: a.url, ready: false }); await p.waitForSelector('.trouble'); const text = await p.locator('.trouble').innerText(); assert.match(text, /Look first: loose parts, broken supports, the head cover, plastic on the nozzle/i); assert.match(text, /made a real failure worse/); assert.doesNotMatch(text, /resume on|continue|firm and clean/i);
});
test('comment on a place and a verdict with a note reach the store', async t => {
  const p = await open(t, 'bench/arm%2Fone'); await p.click('[data-tool=comment]'); const at = await p.evaluate(() => { const s = labBench.stage, V = s.camera.position.constructor; return s.screen(new V(0, -10, 5), s.views()[0]); }), b = await p.locator('#stage').boundingBox(); await p.mouse.click(b.x + at.x, b.y + at.y); await p.locator('#say textarea').fill('Make this rounder'); await p.click('#say button'); await p.waitForFunction(() => /Make this rounder/.test(document.querySelector('.comments')?.textContent ?? ''));
  const c = app.store.commentsOf('arm/one')[0]; assert.equal(c.place.part, 'base'); assert.ok(Math.abs(c.place.at[1] + 10) < 0.01); await p.locator('.verdict [data-kind=rejected]').first().click(); await p.locator('.why textarea').fill('Too thin'); await p.locator('.why .btn').click(); await p.waitForFunction(() => /Rejected/.test(document.querySelector('.bench-bar').textContent)); assert.equal(app.store.version('arm/one').status, 'rejected'); assert.equal(app.store.marksOf('arm/one').verdict.note, 'Too thin'); app.store.mark('arm/one', { kind: 'verdict', by: 'test' });
});
test('sizes: a slider makes a new draft and shows it beside the old one', async t => {
  const p = await open(t, 'bench/clip%2Fone'); await p.click('[data-tab=sizes]'); assert.ok(await p.locator('#build').isDisabled()); await set(p, '#size-0', 15); await p.click('#build'); await p.waitForFunction(() => /^#bench\/clip%2Fsizes-/.test(location.hash) && window.labBench?.state.ready, null, { timeout: 20000 }); const top = await p.evaluate(() => labBench.stage.models.map(m => Math.round(m.box.max.z))); assert.deepEqual(top, [15, 10]); assert.equal(app.store.all("SELECT * FROM versions WHERE design='clip' AND status='draft'").length, 1);
});
test('evaluation: names appear after the pick', async t => {
  const p = await open(t, 'evaluation/round-1/gauge-a'); assert.doesNotMatch(await p.locator('main').innerHTML(), /tool(wood|stone|glass)/i); assert.equal(await p.evaluate(() => labEval.stage.views().length), 2); await p.click('[data-step="0"]'); await p.locator('[data-pick]').first().click(); await p.locator('.why textarea').fill('Clean shape'); await p.locator('.why .btn').click(); await p.waitForFunction(() => /toolwood/.test(document.querySelector('.score').textContent));
});
test('keyboard and touch work the 3D view', async t => {
  const p = await open(t, 'bench/arm%2Fone', { size: PHONE }), eye = () => p.evaluate(() => labBench.stage.camera.position.toArray()); let was = await eye(); await p.evaluate(() => document.body.focus()); await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(200); assert.notDeepEqual(await eye(), was); was = await eye(); await p.keyboard.press('x'); assert.ok(await p.evaluate(() => labBench.state.cut.on));
  const b = await p.locator('#stage').boundingBox(), cdp = await p.context().newCDPSession(p), touch = (type, ...q) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: q.map(([x, y], id) => ({ x: b.x + b.width / 2 + x, y: b.y + b.height / 2 + y, id })) }), far = () => p.evaluate(() => labBench.stage.camera.position.distanceTo(labBench.stage.controls.target));
  await touch('touchStart', [0, 0]); for (let i = 1; i < 8; i++) await touch('touchMove', [i * 10, 0]); await touch('touchEnd'); await p.waitForTimeout(300); assert.notDeepEqual(await eye(), was); const d = await far(); await touch('touchStart', [-20, 0], [20, 0]); for (let i = 1; i < 8; i++) await touch('touchMove', [-20 - i * 8, 0], [20 + i * 8, 0]); await touch('touchEnd'); await p.waitForTimeout(300); assert.ok((await far()) < d * 0.85, 'two fingers zoom in');
});
test('one million triangles stay smooth', async t => {
  const p = await open(t, 'bench/large%2Fone'), r = await p.evaluate(() => labBench.stage.bench(60)), card = await p.evaluate(() => { const g = labBench.stage.renderer.getContext(), e = g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : ''; }); t.diagnostic(`${Math.round(r.triangles)} triangles, median ${r.median.toFixed(1)} ms, p95 ${r.p95.toFixed(1)} ms, ${card}`); assert.ok(r.triangles > 950_000); if (!/SwiftShader|llvmpipe/i.test(card)) assert.ok(r.p95 < 33, `p95 ${r.p95} ms`);
});
