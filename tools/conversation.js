// Store each shared prefix once. The input is the exact public list from topicsFor,
// not a grammar: e.g. a media suffix on one plate grants nothing on another.
export function conversationSql(topics) {
  if (topics.some((t) => !/^[-a-z0-9]{1,64}$/.test(t))) throw Error('Invalid discussion topic');
  const prefixes = ['model-', 'print-', ...topics.filter((t) => t.startsWith('print-')).map((t) => 'media-' + t.slice(6) + '-')];
  const groups = new Map();
  for (const topic of topics) {
    const prefix = prefixes.find((p) => topic.startsWith(p)) || '';
    if (!groups.has(prefix)) groups.set(prefix, []);
    groups.get(prefix).push(topic.slice(prefix.length));
  }
  // Neither delimiters nor NUL (which truncates SQLite text substrings) are legal in an ID.
  const pairs = [...groups].map(([p, ids]) => `('${p}',',${ids.join(',')},')`).join(',');
  const sql = `WITH allowed(prefix,ids) AS (VALUES ${pairs})
    SELECT id, created_at AS at, json_extract(data_json,'$.body') AS body,
      json_extract(data_json,'$.alias') AS alias, created_by=:me AS mine FROM rows
    WHERE collection='comments' AND created_by IS NOT NULL
      AND json_extract(data_json,'$.topic')=:topic
      AND instr(:topic,',')=0 AND instr(:topic,char(0))=0
      AND EXISTS (SELECT 1 FROM allowed WHERE substr(:topic,1,length(prefix))=prefix
        AND instr(ids,','||substr(:topic,length(prefix)+1)||',')>0)
      AND length(trim(json_extract(data_json,'$.body'),char(9,10,13,32))) BETWEEN 1 AND 800
      AND length(json_extract(data_json,'$.body'))<=800
      AND length(json_extract(data_json,'$.alias')) BETWEEN 1 AND 32
      AND instr(json_extract(data_json,'$.alias'),'@')=0
      AND (created_at<:before OR (created_at=:before AND id<:tie))
    ORDER BY created_at DESC, id DESC LIMIT 31`.replace(/\s+/g, ' ');
  if (sql.length > 3900)
    throw Error(`Conversation query uses ${sql.length} characters (budget 3900, Kitshn limit 4096). Compact the exact topic list before publishing.`);
  return sql;
}
