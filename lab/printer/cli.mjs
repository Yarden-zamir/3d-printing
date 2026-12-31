#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../store.mjs';
import { status, history, problems, materials, diagnose, explain } from './index.mjs';
import { approveContinuation, control } from './control.mjs';
import { watch } from './watch.mjs';
import { simulate } from './simulate.mjs';

const help = {
  command: 'node lab/printer/cli.mjs',
  offline: ['status', 'history', 'problems [--job id]', 'explain <hex code>', 'materials [--slice id]',
    'diagnose [--job id] [--slice id] [--layer n] [--shift-mm mm] [--symptom text] [--path plate.gcode.3mf]',
    'simulate (always creates an isolated temporary store)'],
  live: ['watch [--once] [--frames seconds] [--budget-mb 512]', 'snapshot [--job id]',
    'storage list', 'storage get --path <listed path> [--job id]'],
  connection: '--host <private IPv4> --code-file <private JSON path> [--pin <SHA256>]',
  control: ['pause', 'stop --words "owner quote"', 'approve resume --job id --words "owner quote" (offline)',
    'resume --job id --approval id', 'light on|off', 'speed 1..4 --job id',
    'send --slice id --approval id --map A1,A2', 'release-start --claim id --words "owner quote" (status read, no resend)'],
  safeguards: 'Live control requires --pin, and --confirm-ready except for stop, pause and release-start. Never retries. AMS retry is panel-only.',
};
const output = obj => console.log(JSON.stringify(obj));
async function main() {
  const flags = ['host','code-file','pin','job','slice','layer','shift-mm','symptom','path','frames','budget-mb','route','map','approval','words','claim'];
  const { positionals: [verb, arg, ...extra], values } = parseArgs({
    allowPositionals: true, options: Object.fromEntries([...flags.map(k => [k, { type: 'string' }]),
      ...['once','confirm-ready','help'].map(k => [k, { type: 'boolean' }])]),
  });
  if (!verb || values.help) return help;
  if (extra.length || arg != null && !['explain','storage','speed','light','ams','approve'].includes(verb)) throw Error('Unexpected arguments.');
  const opts = { ...values, codeFile: values['code-file'], shiftMm: values['shift-mm'] == null ? undefined : +values['shift-mm'],
    layer: values.layer == null ? undefined : +values.layer, confirmReady: values['confirm-ready'], budgetMb: values['budget-mb'], value: arg };
  if (verb === 'simulate') return simulate(mkdtempSync(join(tmpdir(), 'printer-simulation-')));
  const store = openStore();
  try {
    switch (verb) {
      case 'status': return status(store);
      case 'history': return history(store);
      case 'problems': return problems(store, opts);
      case 'materials': return materials(store, opts);
      case 'explain': return await explain(store, arg);
      case 'diagnose': return diagnose(store, opts);
      case 'approve': return approveContinuation(store, { ...opts, action: arg });
      case 'watch': {
        const controller = new AbortController();
        process.once('SIGINT', () => controller.abort());
        process.once('SIGTERM', () => controller.abort());
        return await watch(store, { ...opts, signal: controller.signal }, { output });
      }
      case 'snapshot': return await (await import('./media.mjs')).snapshot(store, opts);
      case 'storage': return await (await import('./media.mjs')).storage(store, arg, opts);
      case 'pause': case 'stop': case 'resume': case 'light': case 'speed': case 'ams': case 'send': case 'start': case 'release-start':
        return await control(store, verb, opts);
      default: throw Error('Unknown operation. Use --help.');
    }
  } finally { store.close(); }
}
if (import.meta.main) {
  try { output(await main()); }
  catch (e) {
    output({ error: e.code?.startsWith('ERR_PARSE_ARGS') ? 'Invalid arguments. Use --help.' :
      e.code === 'ERR_MODULE_NOT_FOUND' ? 'Install local printer dependencies: npm ci --prefix lab/printer --ignore-scripts' : e.message });
    process.exitCode = 1;
  }
}
