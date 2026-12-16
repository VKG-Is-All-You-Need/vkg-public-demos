import type { PgRuntime } from 'vkg-browser-runtime/pgRuntime';
import { ensureDayHydrated } from './cityQueriesPg';
import type { SemanticVersionId } from './semanticBundles';

const functions = new Set(
  (
    'count sum avg min max round trunc floor ceil ceiling abs sqrt power mod greatest least coalesce nullif ' +
    'lower upper length char_length trim substring concat concat_ws split_part replace left right strpos ' +
    'cast extract date_trunc to_char to_timestamp string_agg array_agg bool_and bool_or ' +
    'row_number rank dense_rank lag lead first_value last_value ntile percent_rank ' +
    'select as in not exists any all filter over from where on and or join by having when then else ' +
    'with within group distinct values union except intersect numeric decimal varchar'
  ).split(' '),
);

// Deliberately small SQL surface. Never send a model's string to exec().
// PostgreSQL's read-only transaction, restricted role and rollback are
// independent of the lexical checks and prepared, row-bounded SELECT.
export function readQuery(sql: string, version: SemanticVersionId) {
  const body = sql.trim().replace(/;$/, '').trim();
  if (!body || body.length > 4000 || /[\\$\0]|--|\/\*/.test(body)) throw new Error('Unsupported SQL syntax');
  const tokens = body.replace(/'(?:[^']|'')*'/g, ' ? ').replace(/"([a-zA-Z_][a-zA-Z_0-9]*)"/g, '$1');
  if (
    !/^\s*(?:select|with)\b/i.test(tokens) ||
    !/\bselect\b/i.test(tokens) ||
    /[;'"\u0080-\uffff]|\b(?:insert|update|delete|merge|truncate|into|copy|alter|grant|revoke|drop|create|call|execute|do|set|reset|lock|listen|notify|vacuum|analyze|prepare|recursive|operator|information_schema|pg_\w+)\b/i.test(
      tokens,
    ) ||
    (version !== 'v1.1' && /\bhydro_ext\b/i.test(tokens))
  ) {
    throw new Error('Only a single read-only SELECT or WITH … SELECT is allowed');
  }
  for (const match of tokens.matchAll(/([a-z_][a-z0-9_]*)\s*\(/gi)) {
    if (!functions.has(match[1].toLowerCase())) throw new Error('Unsupported SQL function');
  }
  return `SELECT * FROM (\n${body}\n) AS city_result LIMIT 50`;
}

export async function queryCitySql(pg: PgRuntime, sql: string, version: SemanticVersionId, detail: boolean, day: number) {
  const statement = readQuery(sql, version);
  // A simple day filter is common. For expressions, IN lists, ranges and joins
  // load the entire week so a partial cache cannot change SQL semantics.
  const references = sql.match(/\bday_idx\b/gi) ?? [];
  const filter = /\bday_idx"?\s*=\s*'?([0-6])'?(?=\s*(?:$|;|\)|and\b|order\b|group\b|limit\b))/i.exec(sql);
  const days = new Set([day]);
  if (references.length === 1 && filter) days.add(Number(filter[1]));
  else if (references.length) for (let i = 0; i < 7; i++) days.add(i);
  for (const d of days) await ensureDayHydrated(pg, d);
  return pg.runTransaction(async (tx) => {
    await tx.exec('SET TRANSACTION READ ONLY');
    await tx.exec("SET LOCAL statement_timeout = '2500ms'; SET LOCAL search_path = pg_catalog");
    await tx.exec(detail ? 'SET LOCAL ROLE city_detail_reader' : 'SET LOCAL ROLE city_public_reader');
    const result = await tx.query<Record<string, unknown>>(statement);
    await tx.rollback();
    return { sql: statement, rows: result.rows, columns: result.fields.map((f) => f.name) };
  });
}
