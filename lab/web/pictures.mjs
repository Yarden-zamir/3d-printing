// Small copies of stored photos: at most 1280 pixels, no metadata, no original name. Yarden sees this copy and publishes exactly this copy.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { sha } from './public.mjs';

const LIMIT = 150e3;
// A plain or an extended WebP file. Anything else was not written by us.
export function measure(b) {
  if (b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP') return null;
  const kind = b.toString('latin1', 12, 16);
  if (kind === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  if (kind === 'VP8X') return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
  if (kind === 'VP8L') { const n = b.readUInt32LE(21); return { width: (n & 0x3fff) + 1, height: ((n >> 14) & 0x3fff) + 1 }; }
  return null;
}
export function copies(store, { released = new Set(), convert = ffmpeg } = {}) {
  const folder = join(store.home, 'cache', 'site'), made = new Map();
  mkdirSync(folder, { recursive: true });
  function copy(f) {
    if (made.has(f.sha)) return made.get(f.sha);
    const target = join(folder, `${f.sha}.webp`);
    let out = null;
    if (!existsSync(target)) for (const [size, quality] of [[1280, 80], [1100, 70], [900, 60], [700, 50]]) {
      const part = resolve(`${target}.${process.pid}.part.webp`);
      if (convert(store.pathOf(f.sha), part, size, quality) && existsSync(part)) { const b = readFileSync(part); if (b.length <= LIMIT && !/Exif\0\0|EXIF|XMP |http:\/\/ns\.adobe/.test(b.toString('latin1'))) { renameSync(part, target); break; } }
      rmSync(part, { force: true });
    }
    if (existsSync(target)) { const b = readFileSync(target), size = measure(b); if (size) out = { path: target, sha: sha(b), bytes: b.length, ...size, data: b.toString('base64') }; }
    made.set(f.sha, out);
    return out;
  }
  // Newest first, at most six for one print. What a release already shows needs no second copy.
  const of = job => store.all("SELECT * FROM files WHERE subject=? AND role='photo' ORDER BY at DESC,id DESC", job).filter(f => !released.has(f.sha)).slice(0, 6).map(copy).filter(Boolean);
  return { of, find: (job, hash) => of(job).find(c => c.sha === hash) ?? null };
}
function ffmpeg(from, to, size, quality) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', from, '-frames:v', '1', '-vf', `scale='min(${size},iw)':'min(${size},ih)':force_original_aspect_ratio=decrease`, '-map_metadata', '-1', '-c:v', 'libwebp', '-quality', String(quality), to], { stdio: 'ignore', timeout: 30e3, windowsHide: true });
  return r.status === 0;
}
