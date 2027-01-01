#!/usr/bin/env node
// The own login of the sync: one group in kitshn that may only list and change rows of Print Lab.
//   node lab/web/login.mjs <group id> [name]   asks Yarden for a token, waits for the yes and saves it
// The code and the token never reach the screen, a command line or a log. Only this Windows user can read the file.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HOME } from '../store.mjs';

const SERVER = 'https://kitshn.yarden-zamir.com', FILE = 'site-login.json';

// What the sync adds to the environment of its two calls. Without the file it stays with the login of the caller.
export function loginEnv(home, env = process.env) {
  const f = join(home, FILE); if (!existsSync(f)) return env;
  let v; try { v = JSON.parse(readFileSync(f, 'utf8')); } catch { throw Error(`${FILE} in LAB_HOME is broken. Run lab/web/login.mjs again.`); }
  if (![v?.clientId, v?.clientSecret, v?.server].every(x => typeof x === 'string' && x)) throw Error(`${FILE} in LAB_HOME is incomplete. Run lab/web/login.mjs again.`);
  // The attestation of a T3 thread would name another caller.
  const rest = Object.fromEntries(Object.entries(env).filter(([k]) => !/^KITSHN_/i.test(k)));
  return { ...rest, KITSHN_SERVER: v.server, KITSHN_TOKEN: `${v.clientId}:${v.clientSecret}` };
}

export function save(file, value) {
  // Close the empty file to others first, then write. The account goes by its SID: a PC can have the same name as its user.
  writeFileSync(file, '', { mode: 0o600 });
  if (process.platform === 'win32') {
    const sid = execFileSync(join(process.env.SystemRoot, 'System32/whoami.exe'), ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8' }).match(/S-1-[0-9-]+/)[0];
    execFileSync(join(process.env.SystemRoot, 'System32/icacls.exe'), [file, '/inheritance:r', '/grant:r', `*${sid}:F`], { stdio: 'ignore' });
  }
  writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
}

const invite = (group, name) => new Promise((done, fail) => {
  const child = spawn('kitshn', ['op', 'device.invite', '--input', '-', '--intent', 'A token for the sync program on windows3', '--json', '--wait-for-approval', '1500'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let out = '', shown = false;
  child.stdout.on('data', s => (out += s));
  // Only the address of the request is passed on.
  child.stderr.on('data', s => { const url = String(s).match(/https:\/\/\S+\/ask\/[0-9a-f-]+(\?request=1)?/); if (url && !shown) { shown = true; console.log(`Approve: ${url[0]}`); } });
  child.on('error', fail);
  child.on('close', code => {
    let v = null; try { v = JSON.parse(out); } catch { /* said below */ }
    if (code !== 0 || !v) return fail(Error(`device.invite ended with ${code}. Nothing was saved.`));
    done(v);
  });
  child.stdin.end(JSON.stringify({ name, memberSetId: group }));
});
const names = v => (v && typeof v === 'object' ? Object.entries(v).map(([k, x]) => (x && typeof x === 'object' ? `${k}{${names(x)}}` : k)).join(', ') : typeof v);

async function main() {
  const group = process.argv[2]; if (!/^[0-9a-f-]{36}$/.test(group ?? '')) throw Error('Name the group of the sync.');
  const file = join(HOME(), FILE); if (existsSync(file)) throw Error('A login is there already. End it in kitshn and move the file away first.');
  // The code works once. Prove that the file can be written before anybody is asked.
  const part = `${file}.part`; rmSync(part, { force: true }); save(part, { test: true }); save(part, { test: JSON.parse(readFileSync(part, 'utf8')).test }); rmSync(part);
  const asked = await invite(group, process.argv[3] ?? 'Print Lab sync');
  if (typeof asked.code !== 'string') throw Error(`The answer has no code. It has: ${names(asked)}`);
  const r = await fetch(`${SERVER}/join/device`, { method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: asked.code, device: 'windows3 sync' }) });
  const text = await r.text(); let got = null; try { got = JSON.parse(text); } catch { /* said below */ }
  if (!r.ok) throw Error(`The exchange answered ${r.status}.`);
  const t = got?.serviceToken;
  // The code works once, so keep an unexpected answer where only this user can read it.
  if (!t?.clientId || !t?.clientSecret) { save(`${file}.answer`, got ?? { text }); throw Error(`The answer looks different: ${names(got)}. It is in ${FILE}.answer.`); }
  save(part, { server: SERVER, clientId: t.clientId, clientSecret: t.clientSecret, memberId: got.memberId ?? null, group, at: new Date().toISOString() });
  renameSync(part, file);
  console.log(`Saved. Device: ${got.memberId ?? names(got)}`);
}
if (import.meta.main) await main().catch(e => { console.error(e.message); process.exitCode = 1; });
