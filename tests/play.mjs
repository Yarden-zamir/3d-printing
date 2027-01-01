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
  const address = page.url();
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
  await page.waitForFunction((z) => Math.max(...document.querySelector('.play').playground.sim.bodies.map((o) => o.body.worldCom().z)) > z + 2, low[2], { timeout: 20000 });
  await page.mouse.up();
  await settled(page);
  // Every way a release can get lost still ends the hold.
  const held = () => look(page, ({ sim, state }) => !!sim.hand || state.carry);
  const press = async () => {
    const q = await where(page);
    await page.mouse.move(q.x, q.y);
    await page.mouse.down();
    await page.mouse.move(q.x + 10, q.y - 40, { steps: 3 });
    assert(await held());
  };
  await press();
  await page.evaluate(() => {
    window.eat = (e) => e.stopImmediatePropagation();
    addEventListener('pointerup', window.eat, { capture: true, once: true });
    document.querySelector('.play canvas').addEventListener('lostpointercapture', window.eat, { capture: true, once: true });
  });
  await page.mouse.up();
  await page.mouse.move(700, 400);
  assert.equal(await held(), false, 'a mouse without a button holds nothing');
  await settled(page);
  await press();
  await page.mouse.up();
  assert.equal(await held(), false);
  await settled(page);
  // Break and mend.
  // A pin goes in where somebody taps, shows itself, and comes out again.
  await page.locator('[data-do=pin]').click();
  assert.match(await page.locator('.play-state').innerText(), /Tap the print/);
  const spot = await where(page);
  await page.mouse.click(spot.x, spot.y);
  assert.equal(await look(page, ({ sim }) => sim.pins.length), 1);
  assert(await page.locator('[data-do=unpin]').isVisible());
  await page.locator('[data-do=unpin]').click();
  assert.equal(await look(page, ({ sim }) => sim.pins.length), 0);
  await look(page, ({ sim, pinAt }) => {
    sim.brittle = 50;
    pinAt(sim.bodies[0], sim.spot(sim.bodies[0], [0, 0, 0]));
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
  await page.keyboard.press('Escape');
  await page.locator('.play').waitFor({ state: 'detached' });
  await page.waitForURL(address);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'play');
  await begin(page);
  await page.goBack();
  await page.locator('.play').waitFor({ state: 'detached' });
  await page.waitForURL(address);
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
  await page.locator('[data-do=drop]').tap();
  for (const b of await page.locator('.play-drop button').all()) assert((await b.boundingBox()).height >= 43.5);
  await page.locator('[data-do=cancel]').tap();
  await page.locator('[data-tab="0"]').tap();
  await page.locator('[data-thing=ball]').tap();
  assert.equal(await page.locator('[data-thing=ball]').getAttribute('aria-pressed'), 'true');
  await page.locator('[data-thing=table]').tap();
  await settled(page);
  // One finger lifts, a second one turns.
  const at = await where(page),
    before = await middle(page),
    touch = await context.newCDPSession(page),
    send = (type, ...points) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  await send('touchStart', [at.x, at.y]);
  await send('touchMove', [at.x, at.y - 230]);
  await page.waitForFunction((z) => Math.max(...document.querySelector('.play').playground.sim.bodies.map((o) => o.body.worldCom().z)) > z + 1, before[2], { timeout: 20000 });
  await send('touchStart', [at.x, at.y - 230], [at.x + 60, at.y]);
  await send('touchMove', [at.x, at.y - 230], [at.x + 110, at.y]);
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
  await page.waitForFunction(() => document.querySelector('.play').playground.resting(), null, { timeout: 60000 });
  await page.waitForTimeout(1000);
  assert(await look(page, ({ resting }) => resting()), 'it stays at rest');
  assert.deepEqual(errors, []);
  await context.close();
}

// A private copy of the site: every file needs the login cookie. A request without it gets nothing.
async function keyboard() {
  const { context, page, errors } = await open('makerworld-2825204');
  await begin(page);
  await settled(page);
  await page.waitForFunction(() => !document.querySelector('.play').playground.flying(), null, { timeout: 30000 });
  const state = () => look(page, ({ sim, state, middle }) => ({ hand: !!sim.hand, goal: sim.hand?.goal, pins: sim.pins.length, aim: state.aim, z: middle().z }));
  await page.keyboard.press('Space');
  const first = await state();
  assert(first.hand, 'Space picks it up');
  await page.keyboard.down('KeyR');
  await page.waitForFunction((z) => document.querySelector('.play').playground.sim.hand?.goal[2] > z + 3, first.goal[2], { timeout: 20000 });
  await page.keyboard.up('KeyR');
  await page.keyboard.down('ArrowRight');
  await page.waitForFunction(([x, y]) => Math.hypot(...document.querySelector('.play').playground.sim.hand.goal.slice(0, 2).map((v, k) => v - [x, y][k])) > 3, first.goal, { timeout: 20000 });
  await page.keyboard.up('ArrowRight');
  await page.keyboard.press('KeyP');
  const pinned = await state();
  assert.deepEqual([pinned.hand, pinned.pins], [false, 1], 'P pins it in the air and lets go');
  await page.waitForTimeout(800);
  assert((await state()).z > 3, 'it hangs on its pin');
  await page.keyboard.press('Backspace');
  assert.equal((await state()).pins, 0);
  // A drop: time stands still until Enter.
  await page.keyboard.press('KeyX');
  const high = await state();
  assert.equal(high.aim, 'print');
  assert(high.z > 40, 'it hangs at its height');
  assert.match(await page.locator('.play-drop output').innerText(), /cm|m/);
  await page.keyboard.down('ArrowUp');
  await page.waitForFunction((z) => document.querySelector('.play').playground.middle().z > z + 10, high.z, { timeout: 20000 });
  await page.keyboard.up('ArrowUp');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('.play').playground.middle().z < 20, null, { timeout: 30000 });
  // Escape steps back once before it leaves.
  await page.keyboard.press('Shift+Slash');
  assert(await page.locator('.play-help').isVisible());
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.play-help').isVisible(), false);
  await page.keyboard.press('KeyN');
  assert.equal((await state()).aim, 'brick');
  await page.keyboard.press('Escape');
  assert.equal((await state()).aim, undefined);
  await page.keyboard.press('Escape');
  await page.locator('.play').waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
  await context.close();
}

async function gated() {
  const context = await browser.newContext({ viewport: { width: 1100, height: 760 } });
  await context.addCookies([{ name: 'gate', value: 'open', url: base('archive') }]);
  const page = await context.newPage(),
    refused = [];
  await page.route('**/*', async (route) => {
    const sent = (await route.request().allHeaders()).cookie || '';
    if (sent.includes('gate=open') || /\.woff2$/.test(route.request().url())) return route.continue();
    refused.push(new URL(route.request().url()).pathname);
    return route.abort();
  });
  await page.goto(base('archive') + '/?play=solstice');
  await page.waitForFunction(() => document.querySelector('.play')?.playground, null, { timeout: 30000 }).catch(() => {});
  assert.deepEqual(refused, [], 'asked without the login');
  assert(await look(page, ({ sim }) => sim.bodies.length));
  await context.close();
}

// The doors: menu, home page, card, a link of its own, and another model without leaving the desk.
async function doors() {
  const context = await browser.newContext({ viewport: { width: 1100, height: 760 } }),
    page = await context.newPage(),
    loaded = [];
  page.on('request', (r) => own.test(r.url()) && loaded.push(r.url()));
  const at = () => page.evaluate(() => location.hash),
    ready = () => page.waitForFunction(() => document.querySelector('.play')?.playground, null, { timeout: 30000 }),
    gone = () => page.locator('.play').waitFor({ state: 'detached' }),
    heading = (text) => page.getByRole('heading', { level: 1, name: text }).waitFor();
  await page.goto(base('archive'));
  await page.locator('.play-teaser').scrollIntoViewIfNeeded();
  assert.deepEqual(loaded, [], 'the home page loads nothing of the playground');
  assert.match(await page.locator('#account').innerText(), /Sign/);
  await page.locator('nav a[href="#play"]').click();
  await ready();
  assert.equal(await at(), '#play/makerworld-2207601');
  await page.locator('[data-do=choose]').click();
  const picture = page.locator('[data-model=poppy-axolotl]');
  assert((await picture.boundingBox()).height > 150, 'the whole picture shows');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.play').count(), 1, 'Escape closes the shelf first');
  await page.locator('[data-do=choose]').click();
  await picture.click();
  await page.waitForFunction(() => document.querySelector('.play')?.playground?.sim.bodies.length === 8, null, { timeout: 30000 });
  assert.equal(await at(), '#play/poppy-axolotl');
  await page.goBack();
  await gone();
  assert.equal(await at(), '#play');
  await heading('Play');
  await page.goBack();
  await page.locator('.hero').waitFor();
  await page.goForward();
  await ready();
  await page.locator('[data-do=close]').click();
  await gone();
  await page.locator('nav a[href="#models"]').click();
  await page.locator('#results .play-mark').first().click();
  await ready();
  await page.locator('[data-do=close]').click();
  await gone();
  // From a model page back to the same page, not to a new one.
  await page.goto(base('archive') + '/#model/solstice');
  await page.locator('#play').waitFor();
  await page.evaluate(() => (document.querySelector('#play').dataset.same = 'yes'));
  await begin(page);
  assert.equal(await at(), '#play/solstice');
  await page.goBack();
  await gone();
  assert.equal(await page.locator('#play').getAttribute('data-same'), 'yes');
  await page.goto(base('archive') + '/#play/not-a-model');
  await page.getByText('not here anymore').waitFor();
  await context.close();
}

async function missing() {
  const { context, page } = await open('solstice');
  await page.route('**/rapier.wasm', (r) => r.abort());
  await page.locator('#play').click();
  await page.getByText('could not start').waitFor();
  await page.locator('[data-do=close]').click();
  await page.locator('.play').waitFor({ state: 'detached' });
  assert(await page.locator('#zoom').isVisible());
  await context.close();
}

try {
  // Each desk draws in software here. More than three at once starve each other.
  await Promise.all([desktop(), phone(), missing()]);
  await Promise.all([calm(), gated(), doors()]);
  await keyboard();
  console.log('Playground passed: loading, colors, mouse, touch, breaking, ways in and out, a copy behind a login, calm version and a missing engine.');
} finally {
  await browser.close();
  await stop();
}
