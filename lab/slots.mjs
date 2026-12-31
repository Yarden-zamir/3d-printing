#!/usr/bin/env node
// Four heavy jobs at once on this machine, over all agents and checkouts: slicing, meshing, simulation.
//   node lab/slots.mjs <command> [arguments…]     or     await withSlot(() => …)
// A slot is a local port that this process holds. The system frees it when the process ends, also after a crash.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';

const FIRST = 47811, SLOTS = 4;
const hold = port => new Promise((done, fail) => {
  const server = createServer(socket => socket.destroy());
  server.once('error', e => e.code === 'EADDRINUSE' ? done(null) : fail(e));
  server.listen({ port, host: '127.0.0.1', exclusive: true }, () => done(server));
});
export async function withSlot(work, { first = FIRST, slots = SLOTS, pollMs = 500 } = {}) {
  for (;;) {
    for (let i = 0; i < slots; i++) {
      const slot = await hold(first + i);
      if (slot) try { return await work(); } finally { await new Promise(done => slot.close(done)); }
    }
    await new Promise(done => setTimeout(done, pollMs * (0.5 + Math.random())));
  }
}
if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  if (!command) { console.error('usage: node lab/slots.mjs <command> [arguments…]'); process.exit(2); }
  process.exitCode = await withSlot(() => new Promise(done => {
    const child = spawn(command, args, { stdio: 'inherit' });
    child.on('error', e => { console.error(e.message); done(127); });
    child.on('exit', code => done(code ?? 1));
  }));
}
