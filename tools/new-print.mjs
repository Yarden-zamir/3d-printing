/**
 * Turns one finished job into a public print record, in two steps with a look in between.
 *   node tools/new-print.mjs prepare <job.json>   makes the clip, its poster, a photo and a contact sheet
 *   node tools/new-print.mjs add <job.json>       after you looked at the sheet: writes the records and hashes
 *   node tools/new-print.mjs hold <job.json>      parks a job: start, title and why are enough
 * The runbook in docs/new-prints.md explains each field of the job.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const [mode, jobFile] = process.argv.slice(2);
if (!['prepare', 'add', 'hold'].includes(mode) || !jobFile) throw Error('Use prepare, add or hold with a <job.json>.');
const load = (f) => JSON.parse(readFileSync(f, 'utf8'));
const run = (tool, ...args) => execFileSync(tool, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
const job = load(jobFile);
const jobs = load('data/studio-jobs.json');
const prints = load('data/prints.json');

const fail = (why) => {
  throw Error(why);
};
const text = (key) => (typeof job[key] === 'string' && job[key].trim() ? job[key] : fail('Missing ' + key));
if (mode === 'hold') {
  const entry = { start: text('start'), title: text('title'), why: text('why') };
  if (!/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(entry.start)) fail('Write start as 2026-12-26 09:32.');
  jobs.held = [...jobs.held.filter((h) => h.start !== entry.start), entry].sort((a, b) => (a.start < b.start ? -1 : 1));
  if (entry.start > jobs.until) Object.assign(jobs, { until: entry.start, latest: job.studioTitle || entry.title });
  writeFileSync('data/studio-jobs.json', JSON.stringify(jobs, null, 2) + '\n');
  console.log('Held', entry.title);
  process.exit(0);
}
if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(text('id')) || job.id.length > 40) fail('Use a short lowercase ID.');
if (prints.some((p) => p.id === job.id)) fail('A record named ' + job.id + ' exists.');
if (!/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(text('start'))) fail('Write start as 2026-12-26 09:32, as Print History shows it.');
const held = jobs.held.find((h) => h.start === job.start);
if (job.start <= jobs.until && !held) fail('Print History up to ' + jobs.until + ' is already recorded.');
if (!['printed', 'failed'].includes(job.outcome)) fail('outcome is printed or failed.');
for (const key of ['title', 'summary', 'story', 'material', 'setup']) text(key);
if (job.duration !== undefined && !/^(\d+h)?( ?\d+m)?$/.test(job.duration)) fail('Write duration as 1h 56m.');
if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(job.job ?? '')) fail('job is the ID of the print in the workshop store (node lab/cli.mjs job list), or "none" when the store has no such print.');
if (job.job !== 'none' && prints.some((p) => p.job === job.job)) fail('Another record names the job ' + job.job + '.');
if (job.weight !== undefined && !(job.weight > 0)) fail('weight is in grams.');
const sources = load('data/sources.json');
const { key, ...listing } = job.listing ?? fail('Missing listing');
if (!/^makerworld-\d+$|^printables-\d+$|^[a-z0-9-]+$/.test(key || '')) fail('The listing needs a key such as makerworld-545133.');
const known = Object.hasOwn(sources, key);
if (!known) {
  for (const field of ['title', 'by', 'url', 'license', 'device']) if (!listing[field]) fail('The listing needs ' + field + '.');
  if (!listing.url.startsWith('https://')) fail('The listing needs an HTTPS address.');
}

const work = join('.local/new-prints', job.id);
const clip = job.timelapse ? join('private/archive/timelapses', basename(job.timelapse)) : null;
if (clip && !existsSync(clip)) fail('Put the original at ' + clip + '.');
const names = clip
  ? { film: job.id + '-timelapse.mp4', poster: job.id + '-timelapse-poster.webp', plate: job.id + '-plate.webp' }
  : {};

if (mode === 'prepare') {
  if (!clip) fail('This job has no timelapse. Go on with add.');
  mkdirSync(work, { recursive: true });
  const at = (f) => join(work, f);
  const seconds = +run('ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', clip);
  const size = run('ffprobe', '-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', clip).trim();
  if (size !== '1920,1080') fail('Expected a 1920 × 1080 timelapse, not ' + size + '.');
  // Left 1560 pixels: the right edge shows the room. Top 870 rows: a QR label sits below them while the bed is high.
  // A tall print moves the window down once the bed has taken the label out of the frame.
  const down = job.tall ? `'200*clip((t/${seconds}-0.3)/0.4,0,1)'` : '0';
  run('ffmpeg', '-v', 'error', '-y', '-i', clip, '-vf', `crop=1560:870:0:${down},hqdn3d=3:2:4:3,scale=1200:-2`, '-an',
    '-map_metadata', '-1', '-c:v', 'libx264', '-crf', '27', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', at(names.film)); // prettier-ignore
  const last = String(Math.max(0, seconds - 0.2));
  // One still as WebP without metadata. Some FFmpeg builds cannot write WebP, then ImageMagick does.
  const webp = /\blibwebp\b/.test(run('ffmpeg', '-hide_banner', '-encoders'));
  const still = (from, to, quality, ...filter) => {
    const frame = ['-v', 'error', '-y', '-ss', last, '-i', from, '-frames:v', '1', ...filter, '-map_metadata', '-1'];
    if (webp) return run('ffmpeg', ...frame, '-c:v', 'libwebp', '-quality', quality, to);
    run('ffmpeg', ...frame, at('still.png'));
    run('magick', at('still.png'), '-strip', '-quality', quality, to);
  };
  still(at(names.film), at(names.poster), '82');
  const box = job.plate || (job.tall ? '1300x1000+130+60' : '1300x800+130+130');
  const [w, h, x, y] = /^(\d+)x(\d+)\+(\d+)\+(\d+)$/.exec(box)?.slice(1).map(Number) ?? fail('plate is a crop such as 1300x800+130+130.');
  if (x + w > 1560 || y + h > 1080) fail('Keep the plate crop inside the left 1560 pixels.');
  still(clip, at(names.plate), '86', '-vf', `crop=${w}:${h}:${x}:${y}`);
  run('ffmpeg', '-v', 'error', '-y', '-i', at(names.film), '-vf', `fps=24/${seconds},scale=400:-1,tile=6x4`, '-frames:v', '1', at('sheet.png'));
  console.log('Look at both before you go on:\n' + resolve(at('sheet.png')) + '\n' + resolve(at(names.plate)));
  console.log('No person, room, screen, label or serial number may show. Then run add.');
} else {
  if (clip && !existsSync(join(work, names.film))) fail('Run prepare first and look at its contact sheet.');
  const media = [...(job.photos || [])];
  if (clip) {
    for (const f of Object.values(names)) copyFileSync(join(work, f), join('media/approved', f));
    media.push({ id: 'plate', file: 'approved/' + names.plate, caption: job.plateCaption || 'The finished print on the plate, seen by the printer camera.' });
    media.push({ id: 'timelapse', file: 'approved/' + names.film, poster: 'approved/' + names.poster, caption: job.filmCaption || 'The whole print in a few seconds.' });
  }
  const record = {
    id: job.id,
    ...(job.job !== 'none' && { job: job.job }),
    title: job.title,
    date: job.start.slice(0, 10),
    summary: job.summary,
    story: job.story,
    outcomes: { [key]: job.outcome },
    material: job.material,
    printer: 'Bambu Lab P2S',
    ...(job.duration && { duration: job.duration }),
    ...(job.weight && { weight: job.weight }),
    setup: job.setup,
    media,
  };
  // Newest first. A held job from earlier goes to its own place. Existing records keep their formatting.
  const before = prints.find((p) => p.date < record.date) ?? null;
  const row = (x) => '\n      ' + JSON.stringify(x);
  const body = Object.entries(record)
    .map(([k, v]) => `    ${JSON.stringify(k)}:` + (k === 'media' ? '[' + v.map(row).join(',') + (v.length ? '\n    ' : '') + ']' : JSON.stringify(v)))
    .join(',\n');
  let all = readFileSync('data/prints.json', 'utf8');
  const place = before ? all.lastIndexOf('  {', all.indexOf(`"id":"${before.id}"`)) : all.lastIndexOf('\n]');
  all = before ? all.slice(0, place) + `  {\n${body}\n  },\n` + all.slice(place) : all.slice(0, place) + `,\n  {\n${body}\n  }` + all.slice(place);
  const next = JSON.parse(all);
  if (next.length !== prints.length + 1 || next.some((p, i) => i && p.date > next[i - 1].date)) fail('The record landed in the wrong place.');
  writeFileSync('data/prints.json', all);
  if (!known) {
    sources[key] = { standalone: true, ...listing };
    writeFileSync('data/sources.json', JSON.stringify(sources, null, 2) + '\n');
  }
  jobs.held = jobs.held.filter((h) => h !== held);
  if (job.start > jobs.until) Object.assign(jobs, { until: job.start, latest: job.studioTitle || job.title });
  writeFileSync('data/studio-jobs.json', JSON.stringify(jobs, null, 2) + '\n');
  const files = media.flatMap((x) => [x.file, x.poster].filter(Boolean));
  if (files.length) run('node', 'tools/vault.mjs', 'approve', ...files);
  console.log('Added', job.id + '.', 'Run npm run check and the site tests, then commit and publish comments before archive.');
}
