// The playground in a real browser: what it loads, touch, colors, every way out, and the calm version.
process.env.SITE_PORT ||= '8951';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium, devices } from 'playwright';
import { build } from './build.mjs';
const { start, base } = await import('./serve.mjs');
build();
mkdirSync('test-results', { recursive: true });
const stop = await start('archive', 'view');
const browser = await chromium.launch({ executablePath: process.env.TEST_CHROMIUM || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const own = /\/(play\.(js|css)|rapier\.wasm|play\/[^/]+\.json)$/;

async function open(id, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1100, height: 760 }, ...options });
  const page = await context.newPage();
  const errors = [],
    loaded = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => /Content Security Policy|wasm/i.test(m.text()) && errors.push(m.text()));
  page.on('request', (r) => own.test(r.url()) && loaded.push(new URL(r.url()).pathname));
  await page.goto(base('archive') + '/#model/' + id);
  await page.locator('#play').waitFor();
  await page.locator('#zoom.view-ready').waitFor();
  return { context, page, errors, loaded };
}
async function begin(page) {
  await page.locator('#play').click();
  await page.waitForFunction(() => document.querySelector('.play')?.playground, null, { timeout: 30000 });
}
const look = (page, f, x) => page.evaluate(`(${f})(document.querySelector('.play').playground, ${JSON.stringify(x) ?? 'undefined'})`);
// A place on the screen where the pointer meets the print.
const where = async (page) => {
  // The camera flies to the print first.
  await page.waitForFunction(() => !document.querySelector('.play').playground.flying(), null, { timeout: 30000 });
  return look(page, ({ sim, cam }) => {
    const r = document.querySelector('.play canvas').getBoundingClientRect();
    const eye = cam.position.toArray();
    for (const o of sim.bodies)
      for (const s of sim.solids[o.part]) {
        const at = sim.spot(o, s.at),
          v = cam.position.clone().set(...at),
          found = sim.find(eye, v.clone().sub(cam.position).normalize().toArray());
        v.project(cam);
        const x = r.left + ((v.x + 1) / 2) * r.width,
          y = r.top + ((1 - v.y) / 2) * r.height;
        if (found?.o && document.elementFromPoint(x, y)?.tagName === 'CANVAS') return { x, y };
      }
  });
};
const middle = (page) => look(page, ({ middle }) => middle().toArray());
const settled = (page) => page.waitForFunction(() => document.querySelector('.play').playground.sim.speed() < 1, null, { timeout: 30000 });

async function desktop() {
  const { context, page, errors, loaded } = await open('poppy-axolotl/10601+53200');
  await page.locator('#play').hover();
  assert.deepEqual(loaded, [], 'nothing of the playground before Play');
  await begin(page);
  assert.deepEqual(loaded.sort(), ['/play.css', '/play.js', '/play/poppy-axolotl.json', '/rapier.wasm']);
  const text = await page.locator('.play').innerText();
  for (const word of ['Poppy the articulated axolotl', 'Yarden’s workshop', 'no license chosen yet', 'A simulation']) assert(text.includes(word), word);
  // The visitor's own two filaments.
  const colors = await look(page, ({ sim }) => [...new Set(sim.bodies.flatMap((o) => o.look.children.map((m) => '#' + m.material.color.getHexString())))]);
  const chosen = await page.evaluate(async () => {
    const { filaments } = await (await fetch('/catalog.json')).json();
    const rows = Object.values(filaments.shades).flat();
    return ['10601', '53200'].map((id) => rows.find((r) => r[0] === id)[2].toLowerCase());
  });
  assert.deepEqual(colors.sort(), chosen.sort());
  assert.equal(await page.locator('[data-material="pla"]').getAttribute('aria-pressed'), 'true', 'the plastic of the chosen filament');
  // Lift with the mouse, let go.
  await settled(page);
  const at = await where(page),
    low = await middle(page);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 20, at.y - 170, { steps: 12 });
  await page.waitForFunction((z) => document.querySelector('.play').playground.middle().z > z + 2, low[2], { timeout: 20000 });
  await page.mouse.up();
  await settled(page);
  // Break and mend.
  await page.locator('[data-do=hold]').click();
  assert.match(await page.locator('.play-state').innerText(), /Tap the end/);
  await look(page, ({ sim }) => {
    sim.brittle = 50;
    sim.hold(sim.bodies[0], sim.spot(sim.bodies[0], [0, 0, 0]));
    const o = sim.bodies.at(-1),
      p = sim.spot(o, [0, 0, 0]);
    sim.grab(o, p).goal = [p[0], p[1] + 15, p[2]];
  });
  await page.locator('[data-do=look]').click();
  await page.waitForFunction(() => document.querySelector('.play').playground.sim.broken > 0, null, { timeout: 20000 });
  assert.match(await page.locator('.play-state').innerText(), /came apart|broke/);
  await page.screenshot({ path: 'test-results/play-broken.png' });
  await page.locator('[data-do=mend]').click();
  assert.deepEqual(await look(page, ({ sim }) => [sim.broken, sim.bodies.length, sim.joints.length]), [0, 8, 7]);
  // Three ways out. The page behind stays as it was.
  const address = page.url();
  await page.keyboard.press('Escape');
  await page.locator('.play').waitFor({ state: 'detached' });
  assert.equal(page.url(), address);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'play');
  await begin(page);
  await page.goBack();
  await page.locator('.play').waitFor({ state: 'detached' });
  assert.equal(page.url(), address);
  await begin(page);
  await page.locator('[data-do=close]').click();
  await page.locator('.play').waitFor({ state: 'detached' });
  assert(await page.locator('#zoom.view-ready').isVisible());
  assert.deepEqual(errors, []);
  await context.close();
}

async function phone() {
  const { defaultBrowserType, ...pixel } = devices['Pixel 7'];
  const { context, page, errors } = await open('makerworld-1090887', { ...pixel, deviceScaleFactor: 1 });
  await begin(page);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert(wide <= 0, 'no sideways scrolling');
  for (const b of await page.locator('.play button:visible').all()) assert((await b.boundingBox()).height >= 43.5, 'a finger needs 44 pixels');
  assert.equal(await page.locator('[data-group="1"]').isVisible(), false);
  await page.locator('[data-tab="1"]').tap();
  assert(await page.locator('[data-do=drop]').isVisible());
  await page.locator('[data-tab="0"]').tap();
  await page.locator('[data-thing=ball]').tap();
  assert.equal(await page.locator('[data-thing=ball]').getAttribute('aria-pressed'), 'true');
  await settled(page);
  // One finger lifts, a second one turns.
  const at = await where(page),
    before = await middle(page),
    touch = await context.newCDPSession(page),
    send = (type, ...points) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  await send('touchStart', [at.x, at.y]);
  await send('touchMove', [at.x, at.y - 90]);
  await page.waitForFunction((z) => document.querySelector('.play').playground.middle().z > z + 1, before[2], { timeout: 20000 });
  await send('touchStart', [at.x, at.y - 90], [at.x + 60, at.y]);
  await send('touchMove', [at.x, at.y - 90], [at.x + 110, at.y]);
  await page.waitForFunction(() => document.querySelector('.play').playground.sim.hand?.rot, null, { timeout: 10000 });
  await send('touchEnd');
  assert.equal(await look(page, ({ sim }) => !!sim.hand), false);
  await page.screenshot({ path: 'test-results/play-phone.png' });
  assert.deepEqual(errors, []);
  await context.close();
}

async function calm() {
  const { context, page, errors } = await open('solstice', { reducedMotion: 'reduce' });
  await begin(page);
  const camera = () => look(page, ({ cam }) => cam.position.toArray().map((x) => +x.toFixed(2)));
  const first = await camera();
  await page.waitForTimeout(500);
  assert.deepEqual(await camera(), first, 'the camera does not fly');
  await page.locator('[data-thing=mug]').click();
  assert((await look(page, ({ sim }) => sim.speed())) < 2, 'the print already lies still');
  // Nothing moves: no more frames, so a phone can rest.
  await page.waitForFunction(() => document.querySelector('.play').playground.sim.asleep(), null, { timeout: 20000 });
  const frames = () =>
    page.evaluate(
      () =>
        new Promise((done) => {
          const real = requestAnimationFrame;
          let n = 0;
          window.requestAnimationFrame = (f) => (n++, real(f));
          setTimeout(() => ((window.requestAnimationFrame = real), done(n)), 500);
        }),
    );
  for (let i = 0; i < 30 && (await frames()); i++);
  assert.equal(await frames(), 0);
  assert.deepEqual(errors, []);
  await context.close();
}

async function missing() {
  const { context, page } = await open('solstice');
  await page.route('**/rapier.wasm', (r) => r.abort());
  await page.locator('#play').click();
  await page.getByText('could not start here').waitFor();
  await page.locator('[data-do=close]').click();
  await page.locator('.play').waitFor({ state: 'detached' });
  assert(await page.locator('#zoom').isVisible());
  await context.close();
}

try {
  await Promise.all([desktop(), phone(), calm(), missing()]);
  console.log('Playground passed: loading, colors, mouse, touch, breaking, ways out, calm version and a missing engine.');
} finally {
  await browser.close();
  await stop();
}
