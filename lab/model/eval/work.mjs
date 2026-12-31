// Contest-wide two-job gate, then acquire any of the four shared lab slots.
import { withSlot } from './slots.mjs';
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const [marker, command, ...args] = process.argv.slice(2);
const started = performance.now();
process.exitCode = await withSlot(() => withSlot(() => new Promise(done => {
  if (marker !== '-') writeFileSync(marker, String((performance.now() - started) / 1000));
  const child = spawn(command, args, {stdio:'inherit'});
  child.on('error', e => { console.error(e.message); done(127); });
  child.on('exit', code => done(code ?? 1));
})), {first:47831, slots:2});
