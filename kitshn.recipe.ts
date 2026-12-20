import { defineApps, site } from "kitshn";

const text = { type: "string" } as const;
export default defineApps({
  archive: site({
    hostname: "prints.yarden-zamir.com",
    suggest: { room: "Private" },
    output: "dist/archive",
    build: "node tools/build.mjs",
    collections: {
      requests: {
        rules: { create: "use", read: "control", update: "none", delete: "control" },
        shape: { fields: { model: text, details: text }, allowExtra: false },
        createRateLimit: { max: 4, windowSec: 300 },
        maxCreateBodyBytes: 4608,
      },
    },
    queries: {
      // Both the role and the principal come from Kitshn. No public SQL touches this database.
      mine: {
        level: "use",
        sql: `SELECT id, created_at AS at, json_extract(data_json,'$.model') AS model,
          json_extract(data_json,'$.details') AS details FROM rows
          WHERE collection='requests' AND created_by=:me AND :me IS NOT NULL
          ORDER BY created_at DESC, id DESC LIMIT 100`,
      },
    },
  }),
  comments: site({
    hostname: "print-comments.yarden-zamir.com",
    suggest: { room: "Private" },
    output: "dist/comments",
    build: "node tools/build.mjs",
    collections: {
      comments: {
        rules: { create: "use", read: "author | control", update: "none", delete: "author | control" },
        shape: { fields: { topic: text, body: text, alias: text }, allowExtra: false },
        indexes: ["topic"],
        createRateLimit: { max: 6, windowSec: 60 },
        maxCreateBodyBytes: 4096,
      },
    },
    queries: {
      // Project only public fields. Never publish the Member ID, email or group membership.
      conversation: {
        level: "view",
        params: ["topic", "before", "tie"],
        sql: `SELECT id, created_at AS at, json_extract(data_json,'$.body') AS body,
          json_extract(data_json,'$.alias') AS alias, created_by=:me AS mine FROM rows
          WHERE collection='comments' AND created_by IS NOT NULL
          AND json_extract(data_json,'$.topic')=:topic
          AND (created_at<:before OR (created_at=:before AND id<:tie))
          ORDER BY created_at DESC, id DESC LIMIT 31`,
      },
    },
  }),
});
