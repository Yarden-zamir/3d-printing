export function attachmentQueries(limits) {
  const fileRefs = Array.from(
    { length: limits.perRequest },
    (_, i) => `json_extract(r.data_json,'$.file${i + 1}')`,
  ).join(',');
  const formats = limits.formats
    .map((ext) => {
      if (!/^[a-z0-9]+$/.test(ext)) throw Error('Invalid file format');
      return `lower(u.filename) LIKE '%.${ext}'`;
    })
    .join(' OR ');
  // Rank by commit order. Kitshn sets created_at before the transfer starts, so ordering by it
  // could let a slow transfer displace an attachment already saved by another device.
  const filesFor = (owner) => `WITH ranked AS (
    SELECT id, filename, size_bytes, created_by,
      row_number() OVER (PARTITION BY created_by ORDER BY rowid) AS slot
    FROM uploads WHERE created_by IS NOT NULL ${owner ? '' : 'AND created_by=:me'}
  )
  SELECT r.id AS requestId, u.id, u.filename, u.size_bytes AS bytes
  FROM rows r JOIN ranked u ON u.created_by = r.created_by AND u.id IN (${fileRefs})
  WHERE r.collection='requests' AND u.slot <= ${limits.perPerson} AND u.size_bytes BETWEEN 1 AND ${limits.perFileBytes}
    AND lower(u.filename) NOT LIKE '%.gcode.3mf' AND (${formats})
  ORDER BY r.created_at DESC, r.id DESC, u.slot LIMIT 300`;
  return {
    uploads: `SELECT u.id, u.filename, u.size_bytes AS bytes,
          EXISTS (SELECT 1 FROM rows r WHERE r.collection='requests' AND r.created_by = u.created_by
            AND u.id IN (${fileRefs})) AS linked
          FROM uploads u WHERE u.created_by=:me AND :me IS NOT NULL ORDER BY u.rowid LIMIT 100`,
    mine: filesFor(false),
    inbox: filesFor(true),
  };
}
