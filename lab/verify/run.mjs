#!/usr/bin/env node
// Test a version before it costs plastic: node lab/verify/run.mjs <version> [--full] [--only mesh,fit,motion,strength] [--assume file.json]
// Exit code: 0 no check failed (read `status`, it may be warn or unknown), 1 a check failed, 2 the bench itself could not run.
// It waits for one of the four heavy slots of this machine.
import { spawn } from 'node:child_process';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withSlot } from '../slots.mjs';

const here = dirname(fileURLToPath(import.meta.url));
process.exitCode = await withSlot(() => new Promise(done => {
  const child = spawn('uv', ['run', '--project', here, '--locked', 'python', `${here}/bench.py`, ...process.argv.slice(2)], { stdio: 'inherit', env: { UV_LINK_MODE: 'copy', PYTHONUTF8: '1', LAB_OWNER: String(process.pid), ...process.env } });
  child.on('error', e => { console.error(e.message); done(127); });
  child.on('exit', code => done(code ?? 2));
}));
