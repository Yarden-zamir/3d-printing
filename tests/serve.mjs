import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve, extname, sep } from 'node:path';
import { once } from 'node:events';
import { setTimeout as pause } from 'node:timers/promises';

// The built site behind the real rules of kitshn, on this computer only.
// Another pair of ports lets roles run side by side. The built page looks for the comments at 8912.
const first = Number(process.env.SITE_PORT || 8911);
const ports = { archive: first, comments: first + 1 };
export const base = (app) => 'http://127.0.0.1:' + ports[app];
const types = {
  '.bin': 'application/octet-stream',
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.css': 'text/css',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.jpg': 'image/jpeg',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
};
export async function start(app, identity, cwd) {
  const root = resolve(process.env.SITE_OUT || '.local/preview', app);
  const upstream = createServer((req, res) => {
    const path = new URL(req.url, 'http://test').pathname;
    const file = join(root, path === '/' ? 'index.html' : path);
    if (!file.startsWith(root + sep) || !existsSync(file) || !types[extname(file)]) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': types[extname(file)] }).end(readFileSync(file));
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  const child = spawn(
    'kitshn',
    [
      'try',
      '--app',
      app,
      '--port',
      String(ports[app]),
      '--upstream',
      'http://127.0.0.1:' + upstream.address().port,
    ],
    { cwd, env: { ...process.env, KITSHN_TRY_AS: identity }, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let log = '';
  child.stdout.on('data', (s) => (log += s));
  child.stderr.on('data', (s) => (log += s));
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit');
      child.kill('SIGINT');
      await done;
    }
    upstream.closeAllConnections();
    upstream.close();
  };
  const end = Date.now() + 60000;
  while (Date.now() < end && child.exitCode === null) {
    if (log.includes(' runs at ')) return stop;
    await pause(120);
  }
  await stop();
  throw Error('Local Kitshn did not start. ' + log.slice(-1000));
}
