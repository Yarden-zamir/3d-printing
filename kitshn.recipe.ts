import { readFileSync } from 'node:fs';
import { topicsFor } from './site/shared/core.js';
import { defineApps, site } from 'kitshn';

const load = (key: string) => JSON.parse(readFileSync('data/' + key + '.json', 'utf8'));
const topics = topicsFor([...load('cases'), ...load('studies')], load('prints'));
if (topics.some((key: string) => !/^[-a-z0-9]{1,64}$/.test(key))) throw Error('Invalid topic');
const allowedTopics = topics.map((key: string) => "'" + key + "'").join(',');
const text = { type: 'string' } as const;
const optionalText = { type: 'string', optional: true } as const;
const limits = load('file-limits');
const fileRefs = Array.from(
  { length: limits.perRequest },
  (_, i) => `json_extract(r.data_json,'$.file${i + 1}')`,
).join(',');
const formats = limits.formats
  .map((ext: string) => {
    if (!/^[a-z0-9]+$/.test(ext)) throw Error('Invalid file format');
    return `lower(u.filename) LIKE '%.${ext}'`;
  })
  .join(' OR ');
// Only the author's first four stored files can appear on a request. The same order decides
// admission on every device. Raw Kitshn bucket storage also has its own Site-wide limit.
const filesFor = (owner: boolean) => `WITH ranked AS (
    SELECT id, filename, size_bytes, created_by,
      row_number() OVER (PARTITION BY created_by ORDER BY created_at,id) AS slot
    FROM uploads WHERE created_by IS NOT NULL ${owner ? '' : 'AND created_by=:me'}
  )
  SELECT r.id AS requestId, u.id, u.filename, u.size_bytes AS bytes
  FROM rows r JOIN ranked u ON u.created_by = r.created_by AND u.id IN (${fileRefs})
  WHERE r.collection='requests' AND u.slot <= ${limits.perPerson} AND u.size_bytes BETWEEN 1 AND ${limits.perFileBytes}
    AND lower(u.filename) NOT LIKE '%.gcode.3mf' AND (${formats})
  ORDER BY r.created_at DESC, r.id DESC, u.slot LIMIT 300`;
export default defineApps({
  archive: site({
    hostname: 'prints.yarden-zamir.com',
    card: 'd4016b27-d06d-411e-be64-5b12002a5f7f',
    output: 'dist/archive',
    build: 'node tools/build.mjs',
    uploads: {
      enabled: true,
      create: 'use',
      read: 'control',
      delete: 'author | control',
      maxBytes: limits.perFileBytes,
      maxTotalBytes: limits.siteBytes,
    },
    collections: {
      requests: {
        rules: { create: 'use', read: 'control', update: 'none', delete: 'control' },
        shape: {
          fields: {
            model: text,
            details: text,
            filamentRef: optionalText,
            filament: optionalText,
            supply: optionalText,
            modelUrl: optionalText,
            file1: optionalText,
            file2: optionalText,
            file3: optionalText,
          },
          allowExtra: false,
        },
        createRateLimit: { max: 4, windowSec: 300 },
        maxCreateBodyBytes: 10240,
      },
    },
    queries: {
      // A passkey challenge is meaningful only when proof could raise this caller's access.
      // These constant queries test that condition without fetching anyone's request rows.
      request_access: { level: 'use', sql: 'SELECT 1 AS allowed' },
      inbox_access: { level: 'control', sql: 'SELECT 1 AS allowed' },
      my_uploads: {
        level: 'use',
        sql: `SELECT u.id, u.filename, u.size_bytes AS bytes,
          EXISTS (SELECT 1 FROM rows r WHERE r.collection='requests' AND r.created_by = u.created_by
            AND u.id IN (${fileRefs})) AS linked
          FROM uploads u WHERE u.created_by=:me AND :me IS NOT NULL ORDER BY u.created_at, u.id LIMIT 100`,
      },
      my_files: { level: 'use', sql: filesFor(false) },
      inbox_files: { level: 'control', sql: filesFor(true) },
      // Both the role and the principal come from Kitshn. No public SQL touches this database.
      mine: {
        level: 'use',
        sql: `SELECT id, created_at AS at, json_extract(data_json,'$.model') AS model,
          json_extract(data_json,'$.details') AS details,
          json_extract(data_json,'$.filamentRef') AS filamentRef,
          json_extract(data_json,'$.filament') AS filament,
          json_extract(data_json,'$.supply') AS supply,
          json_extract(data_json,'$.modelUrl') AS modelUrl FROM rows
          WHERE collection='requests' AND created_by=:me AND :me IS NOT NULL
          ORDER BY created_at DESC, id DESC LIMIT 100`,
      },
    },
  }),
  comments: site({
    hostname: 'print-comments.yarden-zamir.com',
    card: 'bffcb6ce-227f-451d-b6d0-fd1bac8d7114',
    output: 'dist/comments',
    build: 'node tools/build.mjs',
    collections: {
      comments: {
        rules: { create: 'use', read: 'author | control', update: 'none', delete: 'author | control' },
        shape: { fields: { topic: text, body: text, alias: text }, allowExtra: false },
        indexes: ['topic'],
        createRateLimit: { max: 6, windowSec: 60 },
        maxCreateBodyBytes: 4096,
      },
    },
    queries: {
      // Project only public fields. Never publish the Member ID, email or group membership.
      conversation: {
        level: 'view',
        params: ['topic', 'before', 'tie'],
        sql: `SELECT id, created_at AS at, json_extract(data_json,'$.body') AS body,
          json_extract(data_json,'$.alias') AS alias, created_by=:me AS mine FROM rows
          WHERE collection='comments' AND created_by IS NOT NULL
          AND json_extract(data_json,'$.topic')=:topic AND :topic IN (${allowedTopics})
          AND length(trim(json_extract(data_json,'$.body'),char(9,10,13,32))) BETWEEN 1 AND 800
          AND length(json_extract(data_json,'$.body'))<=800
          AND length(json_extract(data_json,'$.alias')) BETWEEN 1 AND 32
          AND instr(json_extract(data_json,'$.alias'),'@')=0
          AND (created_at<:before OR (created_at=:before AND id<:tie))
          ORDER BY created_at DESC, id DESC LIMIT 31`,
      },
    },
  }),
});
