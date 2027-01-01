// The built page on this machine only: node designs/poppy/sim/serve.mjs [port]
import { createServer } from 'node:http'; import { readFileSync } from 'node:fs';
const port = +process.argv[2] || 4177;
createServer((q, s) => { const k = /^\/([a-z]+)?$/.exec(q.url.split('?')[0]); try { const b = readFileSync(new URL(`../out/sim/${k[1] || 'flame'}.html`, import.meta.url)); s.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(b); } catch { s.writeHead(404).end(); } }).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/`));
