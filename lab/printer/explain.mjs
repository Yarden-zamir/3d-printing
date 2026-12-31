import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Pin the public P2S (N7, prefix 22E) English list, not any local Studio installation.
// No serial number, symptom, code or other lab data goes into the URL.
export const catalog = 'https://raw.githubusercontent.com/bambulab/BambuStudio/613ba466542f049150998e17ebfb76cb03311863/resources/hms/hms_en_22E.json';
const expected = '87426021aea2bd4e8d721e46e1c86808fd7c6fc06f52baf6d952ead9e8d14d1e';
export const spaghettiAlert = code => ['0C00030000030008', '0C00C004', '03008003'].includes(code);

async function official(store) {
  const path = join(store.home, 'hms-en-' + expected + '.json');
  const cached = existsSync(path);
  const data = cached ? readFileSync(path) : Buffer.from(await (await fetch(catalog, { signal: AbortSignal.timeout(15000) })).arrayBuffer());
  if (createHash('sha256').update(data).digest('hex') !== expected) throw Error('P2S catalog unavailable or changed; no verified explanation.');
  if (!cached) writeFileSync(path, data);
  return JSON.parse(data);
}

export function lookup(raw, list) {
  const code = String(raw).toUpperCase().replace(/^(HMS[-_ ]?|0X)/, '').replace(/[-_ ]/g, '');
  if (!/^([0-9A-F]{8}|[0-9A-F]{16})$/.test(code)) throw Error('Use an 8-digit print or 16-digit HMS hex code.');
  const kind = code.length === 16 ? 'device_hms' : 'device_error';
  const cause = list.data[kind].en.find(item => item.ecode.toUpperCase() === code && item.intro?.trim())?.intro ?? null;
  let fix = cause?.match(/\b(?:please|try |check |restart |replace |reinstall |make sure |you can )[\s\S]+/i)?.[0] ?? null;
  let guidance = fix ? 'Bambu Lab' : null;
  if (spaghettiAlert(code)) {
    fix = 'Inspect the print and footage for loose plastic, a shifted part or failed supports. Stop if unsafe. Never resume over missing supports.';
    guidance = 'workshop';
  } else if (!fix && cause) {
    fix = 'Check this exact code in the printer help screen or Bambu support before continuing. No specific fix is verified here.';
    guidance = 'workshop';
  }
  return { code, kind, cause, fix, guidance, catalog, version: list.ver };
}
export async function explain(store, code) {
  return lookup(code, await official(store));
}
