// Each run of a test program has its own build folder, so two programs can start together. Its children use the same one.
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
export function build(env = {}) {
  if (process.env.SITE_OUT) return;
  process.env.SITE_OUT = '.local/preview-' + process.pid;
  process.on('exit', () => rmSync(process.env.SITE_OUT, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  execFileSync(process.execPath, ['tools/build.mjs'], { env: { ...process.env, REHEARSE: 'local', ...env }, stdio: 'inherit' });
}
