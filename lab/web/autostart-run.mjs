// What the Windows task starts: `watch` with a log and a note of its process. See autostart.ps1.
import { spawn } from 'node:child_process';
import { existsSync, openSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HOME } from '../store.mjs';

const home = HOME(), log = join(home, 'sync.log');
if (existsSync(log) && statSync(log).size > 1e6) renameSync(log, `${log}.old`);
const out = openSync(log, 'a');
const child = spawn(process.execPath, [join(import.meta.dirname, 'sync.mjs'), 'watch'], { stdio: ['ignore', out, out], windowsHide: true });
writeFileSync(join(home, 'sync.pid'), String(child.pid));
child.on('exit', code => { process.exitCode = code ?? 1; });
