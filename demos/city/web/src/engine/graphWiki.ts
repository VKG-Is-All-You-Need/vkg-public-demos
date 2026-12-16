import type { PgRuntime } from 'vkg-browser-runtime/pgRuntime';
import type { SourceId } from '../lib/city/sources';
import type { WikiLinkItem, WikiFactRow } from './cityWiki';
import type { CaseId } from './rcaCases';

export const semanticKey = /^(time|event|doc|action-type|action):/;
export interface GraphEntity {
  entity_key: string;
  class_name: string;
  title_zh: string;
  title_en: string;
  description_zh: string | null;
  description_en: string | null;
  case_id: CaseId | null;
  branch_id: string | null;
  status: string | null;
  evidence_ref: string | null;
  start_sim_time: number | null;
  end_sim_time: number | null;
}
export interface GraphLink {
  src: string;
  dst: string;
  predicate: string;
  evidence_status: string | null;
}
export interface Activity {
  action_type: string;
  target_entity: string;
  audit_timestamp: string;
  ontology_version: string;
  sha256: string;
  audit_id: string;
}
export const resource = (key: string) => '<https://vkg.city/entity/' + key.replace(':', '/') + '>';

export function graphTurtle(
  key: string,
  cls: string,
  links: GraphLink[],
  entity?: GraphEntity,
  action?: Activity,
) {
  const s = resource(key);
  const lines = [
    '@prefix city: <https://vkg.city/ontology#> .',
    '@prefix time: <http://www.w3.org/2006/time#> .',
    '@prefix prov: <http://www.w3.org/ns/prov#> .',
    '@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .',
    `${s} a city${cls}${cls === ':TimeWindow' ? ', time:Interval' : action ? ', prov:Activity' : ''} ; city:entityKey ${JSON.stringify(key)} .`,
  ];
  if (entity?.status) lines.push(`${s} city:status ${JSON.stringify(entity.status)} .`);
  if (entity?.end_sim_time)
    lines.push(`${s} city:startSimTime ${entity.start_sim_time} ; city:endSimTime ${entity.end_sim_time} .`);
  if (action)
    lines.push(
      `${s} prov:endedAtTime "${action.audit_timestamp}"^^xsd:dateTime ; city:simTime ${entity?.start_sim_time} ; city:sha256 "${action.sha256}" ; city:auditId "${action.audit_id}" ; city:ontologyVersion "${action.ontology_version}" .`,
    );
  for (const l of links) {
    const [a, b] = [resource(l.src), resource(l.dst)];
    // Describe a hypothesis without asserting a causal triple.
    lines.push(
      l.predicate === 'candidateCause'
        ? `[ a city:CausalAssessment ; city:candidateCause ${a} ; city:incident ${b} ; city:evidenceStatus "${l.evidence_status ?? 'unassessed'}" ] .`
        : `${a} city:${l.predicate} ${b} .`,
    );
  }
  return lines.join('\n');
}

export async function readGraphWiki(pg: PgRuntime, key: string, sources: ReadonlySet<SourceId>) {
  const isDoc = key.startsWith('doc:'),
    docs = sources.has('community');
  const entity = semanticKey.test(key)
    ? (await pg.query<GraphEntity>('SELECT * FROM semantic.entities WHERE entity_key=$1', [key])).rows[0]
    : undefined;
  if (semanticKey.test(key) && !entity) throw Error('Unknown Wiki entity ' + key);
  const action = key.startsWith('action:')
    ? (await pg.query<Activity>('SELECT * FROM semantic.actions WHERE op_id=$1', [key.slice(7)])).rows[0]
    : undefined;
  const { rows } = await pg.query<GraphLink & { title_zh: string; title_en: string }>(
    `
 SELECT l.*,e.title_zh,e.title_en FROM semantic.links l LEFT JOIN semantic.entities e
 ON e.entity_key=CASE WHEN l.src=$1 THEN l.dst ELSE l.src END
 WHERE (src=$1 OR dst=$1) AND ($2 OR (src NOT LIKE 'doc:%' AND dst NOT LIKE 'doc:%'))
 ORDER BY src,predicate,dst`,
    [key, docs],
  );
  const outgoing: WikiLinkItem[] = [],
    incoming: WikiLinkItem[] = [],
    facts: WikiFactRow[] = [];
  for (const l of rows) {
    const forward = l.src === key,
      targetKey = forward ? l.dst : l.src;
    const label = l.predicate + (l.evidence_status ? ' · ' + l.evidence_status : '');
    (forward ? outgoing : incoming).push({
      targetKey,
      labelZh: l.title_zh ?? targetKey,
      labelEn: l.title_en ?? targetKey,
      relationZh: label,
      relationEn: label,
    });
  }
  const add = (labelZh: string, labelEn: string, zh: string, en = zh) => {
    const source = isDoc ? 'community' : 'ops';
    facts.push({ source, connected: isDoc ? docs : true, labelZh, labelEn, valueZh: zh, valueEn: en });
  };
  if (entity) {
    if (entity.status)
      add('状态', 'Status', entity.status === 'Citizen report' ? '市民报告' : entity.status, entity.status);
    if (entity.description_en && !isDoc)
      add('说明', 'Description', entity.description_zh!, entity.description_en);
    if (entity.start_sim_time !== null)
      add(
        '模拟秒',
        'Simulation seconds',
        entity.end_sim_time
          ? `[${entity.start_sim_time}, ${entity.end_sim_time})`
          : String(entity.start_sim_time),
      );
    if (entity.evidence_ref)
      add(isDoc ? '版本' : '证据引用', isDoc ? 'Version' : 'Evidence', entity.evidence_ref);
  }
  if (action) {
    add('作用对象', 'Target', action.target_entity);
    add('操作时间', 'Audited at', action.audit_timestamp);
    add('执行版本', 'Executed under', action.ontology_version);
    add('SHA-256', 'SHA-256', action.sha256);
  }
  return {
    entity,
    action,
    outgoing,
    incoming,
    facts,
    links: rows,
    documentText: isDoc && docs ? { zh: entity!.description_zh!, en: entity!.description_en! } : undefined,
  };
}
