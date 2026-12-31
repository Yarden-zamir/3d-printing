import { attachmentQueries } from './tools/attachment-queries.js';
import { readFileSync } from 'node:fs';
import { topicsFor } from './site/shared/core.js';
import { defineApps, site } from 'kitshn';

const load = (key: string) => JSON.parse(readFileSync('data/' + key + '.json', 'utf8'));
const topics = topicsFor(['cases', 'studies', 'published-models'].flatMap(load), load('prints'));
if (topics.some((key: string) => !/^[-a-z0-9]{1,64}$/.test(key))) throw Error('Invalid topic');
const allowedTopics = topics.map((key: string) => "'" + key + "'").join(',');
const text = { type: 'string' } as const;
const optionalText = { type: 'string', optional: true } as const;
// Rows that only the workshop PC and Yarden may touch.
const owner = { create: 'control', read: 'control', update: 'control', delete: 'control' } as const;
const limits = load('file-limits');
const files = attachmentQueries(limits);
export default defineApps({
  archive: site({
    hostname: 'prints.yarden-zamir.com',
    card: 'd4016b27-d06d-411e-be64-5b12002a5f7f',
    output: 'dist/archive',
    // Refuses a build that did not come from tools/release.mjs, because it may contain hidden prints.
    build: 'node tools/release.mjs verify',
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
            contact: optionalText,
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
      // The PC writes these from its store (lab/web/sync.mjs). A list shows the account that wrote a row,
      // so visitors read them only through the queries below.
      prints: { rules: owner },
      pictures: { rules: owner },
      desk: { rules: owner },
      previews: { rules: owner },
      // Nobody can edit an order. Else another controller could change it and it would still carry Yarden's name.
      orders: {
        rules: { ...owner, update: 'none' },
        shape: {
          fields: { kind: text, subject: text, value: optionalText, note: optionalText, base: optionalText },
          allowExtra: false,
        },
        maxCreateBodyBytes: 6144,
      },
    },
    queries: {
      // A passkey challenge is meaningful only when proof could raise this caller's access.
      // These constant queries test that condition without fetching anyone's request rows.
      request_access: { level: 'use', sql: 'SELECT 1 AS allowed' },
      inbox_access: { level: 'control', sql: 'SELECT 1 AS allowed' },
      my_uploads: {
        level: 'use',
        sql: files.uploads,
      },
      my_files: { level: 'use', sql: files.mine },
      inbox_files: { level: 'control', sql: files.inbox },
      // Public by name: the data of a row and its time, never who wrote it.
      lab: {
        level: 'view',
        params: ['after'],
        sql: `SELECT id, data_json AS data, updated_at AS at FROM rows WHERE collection='prints' AND id>:after ORDER BY id LIMIT 200`,
      },
      lab_now: {
        level: 'view',
        sql: `SELECT data_json AS data, CAST(unixepoch('subsec')*1000 AS INTEGER) AS clock FROM rows WHERE collection='prints' AND id='now'`,
      },
      lab_pictures: {
        level: 'view',
        params: ['print'],
        sql: `SELECT id, data_json AS data FROM rows WHERE collection='pictures' AND json_extract(data_json,'$.print')=:print ORDER BY created_at, id LIMIT 12`,
      },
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
    // Refuses a build that did not come from tools/release.mjs, because it may contain hidden prints.
    build: 'node tools/release.mjs verify',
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
