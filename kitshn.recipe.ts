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
const limits = load('file-limits');
const files = attachmentQueries(limits);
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
        // Anyone can send a request without an account. Only controllers can read one.
        rules: { create: 'view', read: 'control', update: 'none', delete: 'control' },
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
