/**
 * Versioned precompiled Ontop VKG query catalog for `demo-netops` (v1.0 & v1.1).
 *
 * Every `ontopSql` and `ontopIq` below was captured verbatim from live Ontop 5.2.1
 * (`/ontop/reformulate` + `/sparql`) against PostgreSQL 16 (`ontop_ro` read-only)
 * and cross-validated with native Ontop 5.5.0 (`ontop validate` & `ontop query`).
 *
 * Because Ontop emits clean standard PostgreSQL SQL, `executedSql === ontopSql`
 * executes directly on the live in-browser PGlite multi-schema database.
 */
import v10MappingTtl from '../../../semantic/v1.0/mapping.ttl?raw';
import v10OntologyTtl from '../../../semantic/v1.0/ontology.ttl?raw';
import v10ShapesTtl from '../../../semantic/v1.0/shapes.ttl?raw';
import v11MappingTtl from '../../../semantic/v1.1/mapping.ttl?raw';
import v11OntologyTtl from '../../../semantic/v1.1/ontology.ttl?raw';
import v11ShapesTtl from '../../../semantic/v1.1/shapes.ttl?raw';
import { sha256Hex } from 'vkg-browser-runtime/provChain';
import {
  createSemanticCatalog,
  type CompiledQuerySpec,
  type SemanticCatalog,
  type SemanticVersionBundle,
} from 'vkg-browser-runtime/semanticCatalog';

export const ONTOP_COMPILED_VERSION = 'Ontop 5.2.1 (validated with Ontop 5.5.0)';
export const ONTOP_VALIDATED_AT = '2026-12-02T01:33:54Z';

export const V10_SEMANTIC_DIGESTS = {
  ontologySha256: sha256Hex(v10OntologyTtl),
  mappingSha256: sha256Hex(v10MappingTtl),
  shapesSha256: sha256Hex(v10ShapesTtl),
  expectedOntologySha256: '04c9d450b51d41be0b2c4f75290b0f618c7f06fa5efe179d52edb0302cdda3c8',
  expectedMappingSha256: '1341eef07338c91591da8dd410991ec238e86fdbd66beb35fe6b9f624c5b7b20',
  expectedShapesSha256: '23e5f69ec0d8218c552bf26bd21e4537f0c77bcc142ba550b7c380a926054365',
} as const;

export const V11_SEMANTIC_DIGESTS = {
  ontologySha256: sha256Hex(v11OntologyTtl),
  mappingSha256: sha256Hex(v11MappingTtl),
  shapesSha256: sha256Hex(v11ShapesTtl),
  expectedOntologySha256: 'c83032325c3a070dfbbd356e44d2091d384c1d142cf07d43160644f559d69a30',
  expectedMappingSha256: 'b308b35a19a973cdef770e2381e6a8ef9dde73b571aac253da037b1b3d9c3e2a',
  expectedShapesSha256: '0707d911fe03bf573f128aa9cb96d57714fb98bf24d8e86f2c3ba2fbc181afe3',
} as const;

export const RAW_SEMANTIC_FILES = {
  'v1.0': {
    'ontology.ttl': v10OntologyTtl,
    'mapping.ttl': v10MappingTtl,
    'shapes.ttl': v10ShapesTtl,
  },
  'v1.1': {
    'ontology.ttl': v11OntologyTtl,
    'mapping.ttl': v11MappingTtl,
    'shapes.ttl': v11ShapesTtl,
  },
} as const;

export interface NetOpsCompiledQuerySpec extends CompiledQuerySpec<Record<string, string | null>> {
  subtitle: string;
  schemas: string[];
  ontopIq: string;
}

function toSparqlString(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : null;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  return String(value);
}

const ALARM_STORM_ROOT_CAUSE_SQL = `SELECT v1."correlated_change_id" AS "correlated_change_id1m2", v2."latency_ms" AS "latency_ms1m76", v2."link_status" AS "link_status1m36", v2."optical_rx_dbm" AS "optical_rx_dbm1m27", v2."packet_loss_pct" AS "packet_loss_pct1m83", v1."root_cause_link_id" AS "root_cause_link_id1m15", v3."status" AS "status1m77", v3."title" AS "title1m90", COUNT(*) AS "v10"
FROM "telemetry"."event_records" v1, "cmdb"."network_links" v2, "itsm"."change_requests" v3
WHERE (v1."root_cause_link_id" = v2."link_id" AND v1."correlated_change_id" = v3."cr_id" AND 'ACTIVE' = v1."status")
GROUP BY v2."link_status", v2."optical_rx_dbm", v1."correlated_change_id", v1."root_cause_link_id", v3."title", v3."status", v2."packet_loss_pct", v2."latency_ms"
ORDER BY COUNT(*) DESC NULLS LAST`;

const ALARM_STORM_ROOT_CAUSE_IQ = `ans1(rootLinkId, linkStatus, opticalRxDbm, packetLossPct, latencyMs, crId, crTitle, crStatus, activeAlarmCount)
CONSTRUCT [rootLinkId, linkStatus, opticalRxDbm, packetLossPct, latencyMs, crId, crTitle, crStatus, activeAlarmCount] [linkStatus/RDF(link_status1m36,xsd:string), crId/RDF(correlated_change_id1m2,xsd:string), opticalRxDbm/RDF(DOUBLE PRECISIONToTEXT(optical_rx_dbm1m27),xsd:double), rootLinkId/RDF(root_cause_link_id1m15,xsd:string), crTitle/RDF(title1m90,xsd:string), crStatus/RDF(status1m77,xsd:string), packetLossPct/RDF(DOUBLE PRECISIONToTEXT(packet_loss_pct1m83),xsd:double), activeAlarmCount/RDF(BIGINTToTEXT(v10),xsd:integer), latencyMs/RDF(DOUBLE PRECISIONToTEXT(latency_ms1m76),xsd:double)]
   NATIVE [correlated_change_id1m2, latency_ms1m76, link_status1m36, optical_rx_dbm1m27, packet_loss_pct1m83, root_cause_link_id1m15, status1m77, title1m90, v10]
${ALARM_STORM_ROOT_CAUSE_SQL}`;

const TIER1_SLA_BLAST_RADIUS_SQL = `SELECT v1."app_id" AS "app_id1m16", v2."app_name" AS "app_name1m33", v2."current_status" AS "current_status1m67", v1."dependency_role" AS "dependency_role1m89", v3."latency_ms" AS "latency_ms1m76", v1."link_id" AS "link_id1m5", v3."link_status" AS "link_status1m36", v2."max_latency_sla_ms" AS "max_latency_sla_ms1m64", v2."sla_tier" AS "sla_tier1m38", v1."traffic_share_pct" AS "traffic_share_pct1m93"
FROM "cmdb"."application_link_deps" v1, "cmdb"."applications" v2, "cmdb"."network_links" v3
WHERE (v1."app_id" = v2."app_id" AND v1."link_id" = v3."link_id")
ORDER BY v2."sla_tier" NULLS FIRST, v1."app_id" NULLS FIRST, v1."traffic_share_pct" DESC NULLS LAST`;

const TIER1_SLA_BLAST_RADIUS_IQ = `ans1(appId, appName, slaTier, appStatus, maxLatencySlaMs, linkId, depRole, trafficSharePct, linkStatus, latencyMs)
CONSTRUCT [appId, appName, slaTier, appStatus, maxLatencySlaMs, linkId, depRole, trafficSharePct, linkStatus, latencyMs] [linkStatus/RDF(link_status1m36,xsd:string), maxLatencySlaMs/RDF(DOUBLE PRECISIONToTEXT(max_latency_sla_ms1m64),xsd:double), linkId/RDF(link_id1m5,xsd:string), appName/RDF(app_name1m33,xsd:string), trafficSharePct/RDF(DOUBLE PRECISIONToTEXT(traffic_share_pct1m93),xsd:double), appId/RDF(app_id1m16,xsd:string), slaTier/RDF(sla_tier1m38,xsd:string), depRole/RDF(dependency_role1m89,xsd:string), appStatus/RDF(current_status1m67,xsd:string), latencyMs/RDF(DOUBLE PRECISIONToTEXT(latency_ms1m76),xsd:double)]
   NATIVE [app_id1m16, app_name1m33, current_status1m67, dependency_role1m89, latency_ms1m76, link_id1m5, link_status1m36, max_latency_sla_ms1m64, sla_tier1m38, traffic_share_pct1m93]
${TIER1_SLA_BLAST_RADIUS_SQL}`;

const BACKUP_PATH_CAPACITY_SQL = `SELECT v1."dst_device_id" AS "dst_device_id1m1", v3."hostname" AS "hostname1m5", v2."hostname" AS "hostname1m51", v1."link_id" AS "link_id1m86", v1."link_status" AS "link_status1m36", v1."optical_rx_dbm" AS "optical_rx_dbm1m27", v1."redundancy_group" AS "redundancy_group1m49", v1."src_device_id" AS "src_device_id1m18", v1."traffic_role" AS "traffic_role1m34", v1."utilization_pct" AS "utilization_pct1m35"
FROM "cmdb"."network_links" v1, "cmdb"."network_devices" v2, "cmdb"."network_devices" v3
WHERE (((v1."traffic_role" = 'BACKUP') OR (v1."link_status" = 'DEGRADED')) AND v1."src_device_id" = v2."device_id" AND v1."dst_device_id" = v3."device_id")
ORDER BY v1."redundancy_group" NULLS FIRST, v1."utilization_pct" NULLS FIRST`;

const BACKUP_PATH_CAPACITY_IQ = `ans1(redundancyGroup, backupLinkId, linkStatus, trafficRole, utilizationPct, opticalRxDbm, srcHost, dstHost)
CONSTRUCT [redundancyGroup, backupLinkId, linkStatus, trafficRole, utilizationPct, opticalRxDbm, srcHost, dstHost] [linkStatus/RDF(link_status1m36,xsd:string), opticalRxDbm/RDF(DOUBLE PRECISIONToTEXT(optical_rx_dbm1m27),xsd:double), srcHost/RDF(hostname1m51,xsd:string), redundancyGroup/RDF(redundancy_group1m49,xsd:string), dstHost/RDF(hostname1m5,xsd:string), utilizationPct/RDF(DOUBLE PRECISIONToTEXT(utilization_pct1m35),xsd:double), trafficRole/RDF(traffic_role1m34,xsd:string), backupLinkId/RDF(link_id1m86,xsd:string)]
   NATIVE [dst_device_id1m1, hostname1m5, hostname1m51, link_id1m86, link_status1m36, optical_rx_dbm1m27, redundancy_group1m49, src_device_id1m18, traffic_role1m34, utilization_pct1m35]
${BACKUP_PATH_CAPACITY_SQL}`;

const OPEN_TICKETS_ASSETS_SQL = `SELECT v2."app_name" AS "app_name1m33", v1."assigned_team_id" AS "assigned_team_id1m12", v3."link_status" AS "link_status1m36", v5."on_call_engineer" AS "on_call_engineer1m73", v1."primary_app_id" AS "primary_app_id1m22", v1."root_cause_link_id" AS "root_cause_link_id1m10", v1."severity" AS "severity1m60", v4."status" AS "status1m77", v1."status" AS "status1m80", v1."suspected_cr_id" AS "suspected_cr_id1m6", v5."team_name" AS "team_name1m75", v1."ticket_id" AS "ticket_id1m85"
FROM "itsm"."trouble_tickets" v1, "cmdb"."applications" v2, "cmdb"."network_links" v3, "itsm"."change_requests" v4, "itsm"."sre_teams" v5
WHERE (v1."primary_app_id" = v2."app_id" AND v1."root_cause_link_id" = v3."link_id" AND v1."suspected_cr_id" = v4."cr_id" AND v1."assigned_team_id" = v5."team_id")
ORDER BY v1."ticket_id" NULLS FIRST`;

const OPEN_TICKETS_ASSETS_IQ = `ans1(ticketId, severity, ticketStatus, appName, linkId, linkStatus, crId, crStatus, teamName, onCallEngineer)
CONSTRUCT [ticketId, severity, ticketStatus, appName, linkId, linkStatus, crId, crStatus, teamName, onCallEngineer] [severity/RDF(severity1m60,xsd:string), teamName/RDF(team_name1m75,xsd:string), crId/RDF(suspected_cr_id1m6,xsd:string), appName/RDF(app_name1m33,xsd:string), crStatus/RDF(status1m77,xsd:string), linkStatus/RDF(link_status1m36,xsd:string), linkId/RDF(root_cause_link_id1m10,xsd:string), ticketStatus/RDF(status1m80,xsd:string), onCallEngineer/RDF(on_call_engineer1m73,xsd:string), ticketId/RDF(ticket_id1m85,xsd:string)]
   NATIVE [app_name1m33, assigned_team_id1m12, link_status1m36, on_call_engineer1m73, primary_app_id1m22, root_cause_link_id1m10, severity1m60, status1m77, status1m80, suspected_cr_id1m6, team_name1m75, ticket_id1m85]
${OPEN_TICKETS_ASSETS_SQL}`;

const V11_RDMA_GPU_SLICES_SQL = `SELECT v1."current_ecn_drop_pct" AS "current_ecn_drop_pct1m79", v1."ecn_drop_threshold_pct" AS "ecn_drop_threshold_pct1m52", v1."gpu_cluster_model" AS "gpu_cluster_model1m91", v1."gpu_count" AS "gpu_count1m59", v2."hostname" AS "hostname1m51", v1."leaf_device_id" AS "leaf_device_id1m3", v1."roce_version" AS "roce_version1m88", v1."slice_id" AS "slice_id1m31", v1."slice_name" AS "slice_name1m41", v1."uplink_link_id" AS "uplink_link_id1m9", v3."utilization_pct" AS "utilization_pct1m35"
FROM "ai_fabric"."rdma_gpu_slices" v1, "cmdb"."network_devices" v2, "cmdb"."network_links" v3
WHERE (v1."leaf_device_id" = v2."device_id" AND v1."uplink_link_id" = v3."link_id")
ORDER BY v1."slice_id" NULLS FIRST`;

const V11_RDMA_GPU_SLICES_IQ = `ans1(sliceId, sliceName, gpuModel, gpuCount, roceVersion, ecnDropPct, ecnThresholdPct, leafHost, uplinkId, uplinkUtilPct)
CONSTRUCT [sliceId, sliceName, gpuModel, gpuCount, roceVersion, ecnDropPct, ecnThresholdPct, leafHost, uplinkId, uplinkUtilPct] [ecnDropPct/RDF(DOUBLE PRECISIONToTEXT(current_ecn_drop_pct1m79),xsd:double), sliceName/RDF(slice_name1m41,xsd:string), uplinkUtilPct/RDF(DOUBLE PRECISIONToTEXT(utilization_pct1m35),xsd:double), roceVersion/RDF(roce_version1m88,xsd:string), sliceId/RDF(slice_id1m31,xsd:string), ecnThresholdPct/RDF(DOUBLE PRECISIONToTEXT(ecn_drop_threshold_pct1m52),xsd:double), gpuModel/RDF(gpu_cluster_model1m91,xsd:string), uplinkId/RDF(uplink_link_id1m9,xsd:string), leafHost/RDF(hostname1m51,xsd:string), gpuCount/RDF(INTEGERToTEXT(gpu_count1m59),xsd:integer)]
   NATIVE [current_ecn_drop_pct1m79, ecn_drop_threshold_pct1m52, gpu_cluster_model1m91, gpu_count1m59, hostname1m51, leaf_device_id1m3, roce_version1m88, slice_id1m31, slice_name1m41, uplink_link_id1m9, utilization_pct1m35]
${V11_RDMA_GPU_SLICES_SQL}`;

export const NETOPS_COMPILED_QUERIES: Record<string, NetOpsCompiledQuerySpec> = {
  'alarm-storm-root-cause': {
    id: 'alarm-storm-root-cause',
    title: '告警风暴溯源：唯一根因变更与劣化光链路',
    subtitle: '跨 telemetry × cmdb × itsm 三 Schema 虚拟关联',
    schemas: ['telemetry', 'cmdb', 'itsm'],
    minVersion: 'v1.0',
    description:
      '将 20+ 条级联症状告警实时聚合至唯一根因劣化光链路，并定位关联的高危变更发布单。',
    sparql: `PREFIX noria:  <https://w3id.org/noria/ontology/>
PREFIX otel:   <https://opentelemetry.io/semantic-conventions/>
PREFIX netops: <https://netops.vkg.local/ontology/>

SELECT ?rootLinkId ?linkStatus ?opticalRxDbm ?packetLossPct ?latencyMs ?crId ?crTitle ?crStatus (COUNT(?ev) AS ?activeAlarmCount)
WHERE {
  ?ev a noria:EventRecord ;
      netops:eventStatus "ACTIVE" ;
      netops:rootCauseLink ?link ;
      netops:correlatedChangeRequest ?cr .
  ?link a noria:NetworkLink ;
        netops:linkId ?rootLinkId ;
        netops:linkStatus ?linkStatus ;
        otel:opticalRxDbm ?opticalRxDbm ;
        otel:packetLossPct ?packetLossPct ;
        otel:latencyMs ?latencyMs .
  ?cr a noria:ChangeRequest ;
      netops:crId ?crId ;
      netops:crTitle ?crTitle ;
      netops:crStatus ?crStatus .
}
GROUP BY ?rootLinkId ?linkStatus ?opticalRxDbm ?packetLossPct ?latencyMs ?crId ?crTitle ?crStatus
ORDER BY DESC(?activeAlarmCount)`,
    ontopSql: ALARM_STORM_ROOT_CAUSE_SQL,
    executedSql: ALARM_STORM_ROOT_CAUSE_SQL,
    ontopIq: ALARM_STORM_ROOT_CAUSE_IQ,
    columns: [
      'rootLinkId',
      'linkStatus',
      'opticalRxDbm',
      'packetLossPct',
      'latencyMs',
      'crId',
      'crTitle',
      'crStatus',
      'activeAlarmCount',
    ],
    decodeRow: (row) => ({
      rootLinkId: toSparqlString(row.root_cause_link_id1m15),
      linkStatus: toSparqlString(row.link_status1m36),
      opticalRxDbm: toSparqlString(row.optical_rx_dbm1m27),
      packetLossPct: toSparqlString(row.packet_loss_pct1m83),
      latencyMs: toSparqlString(row.latency_ms1m76),
      crId: toSparqlString(row.correlated_change_id1m2),
      crTitle: toSparqlString(row.title1m90),
      crStatus: toSparqlString(row.status1m77),
      activeAlarmCount: toSparqlString(row.v10),
    }),
  },

  'tier1-sla-blast-radius': {
    id: 'tier1-sla-blast-radius',
    title: 'Tier-1 业务 SLA 切片影响面全景',
    subtitle: '跨 cmdb × telemetry × itsm 追踪劣化链路波及的核心业务',
    schemas: ['cmdb', 'telemetry', 'itsm'],
    minVersion: 'v1.0',
    description:
      '沿着光链路依赖关系追溯受影响的核心业务切片、SLA 延迟红线与当前路由流量占比。',
    sparql: `PREFIX noria:  <https://w3id.org/noria/ontology/>
PREFIX otel:   <https://opentelemetry.io/semantic-conventions/>
PREFIX netops: <https://netops.vkg.local/ontology/>

SELECT ?appId ?appName ?slaTier ?appStatus ?maxLatencySlaMs ?linkId ?depRole ?trafficSharePct ?linkStatus ?latencyMs
WHERE {
  ?dep a netops:ApplicationLinkDependency ;
       netops:dependsOnApplication ?app ;
       netops:dependsOnLink ?link ;
       netops:dependencyRole ?depRole ;
       netops:trafficSharePct ?trafficSharePct .
  ?app a noria:Application ;
       netops:appId ?appId ;
       netops:appName ?appName ;
       netops:slaTier ?slaTier ;
       netops:appStatus ?appStatus ;
       netops:maxLatencySlaMs ?maxLatencySlaMs .
  ?link a noria:NetworkLink ;
        netops:linkId ?linkId ;
        netops:linkStatus ?linkStatus ;
        otel:latencyMs ?latencyMs .
}
ORDER BY ?slaTier ?appId DESC(?trafficSharePct)`,
    ontopSql: TIER1_SLA_BLAST_RADIUS_SQL,
    executedSql: TIER1_SLA_BLAST_RADIUS_SQL,
    ontopIq: TIER1_SLA_BLAST_RADIUS_IQ,
    columns: [
      'appId',
      'appName',
      'slaTier',
      'appStatus',
      'maxLatencySlaMs',
      'linkId',
      'depRole',
      'trafficSharePct',
      'linkStatus',
      'latencyMs',
    ],
    decodeRow: (row) => ({
      appId: toSparqlString(row.app_id1m16),
      appName: toSparqlString(row.app_name1m33),
      slaTier: toSparqlString(row.sla_tier1m38),
      appStatus: toSparqlString(row.current_status1m67),
      maxLatencySlaMs: toSparqlString(row.max_latency_sla_ms1m64),
      linkId: toSparqlString(row.link_id1m5),
      depRole: toSparqlString(row.dependency_role1m89),
      trafficSharePct: toSparqlString(row.traffic_share_pct1m93),
      linkStatus: toSparqlString(row.link_status1m36),
      latencyMs: toSparqlString(row.latency_ms1m76),
    }),
  },

  'backup-path-capacity': {
    id: 'backup-path-capacity',
    title: '可用冗余备用路径与切换容量核查',
    subtitle: '跨 cmdb 冗余组核查备用链路光功率与 85% 容量余量',
    schemas: ['cmdb'],
    minVersion: 'v1.0',
    description:
      '自动发现所有备用链路及其所属冗余组、当前利用率、接收光功率及对端 Spine 核心交换机，为 SHACL 护栏决策提供依据。',
    sparql: `PREFIX noria:  <https://w3id.org/noria/ontology/>
PREFIX otel:   <https://opentelemetry.io/semantic-conventions/>
PREFIX netops: <https://netops.vkg.local/ontology/>

SELECT ?redundancyGroup ?backupLinkId ?linkStatus ?trafficRole ?utilizationPct ?opticalRxDbm ?srcHost ?dstHost
WHERE {
  ?link a noria:NetworkLink ;
        netops:linkId ?backupLinkId ;
        netops:redundancyGroup ?redundancyGroup ;
        netops:trafficRole ?trafficRole ;
        netops:linkStatus ?linkStatus ;
        otel:utilizationPct ?utilizationPct ;
        otel:opticalRxDbm ?opticalRxDbm ;
        noria:networkLinkTerminationResourceOrigin ?src ;
        noria:networkLinkTerminationResourceDestination ?dst .
  ?src noria:resourceHostName ?srcHost .
  ?dst noria:resourceHostName ?dstHost .
  FILTER (?trafficRole = "BACKUP" || ?linkStatus = "DEGRADED")
}
ORDER BY ?redundancyGroup ?utilizationPct`,
    ontopSql: BACKUP_PATH_CAPACITY_SQL,
    executedSql: BACKUP_PATH_CAPACITY_SQL,
    ontopIq: BACKUP_PATH_CAPACITY_IQ,
    columns: [
      'redundancyGroup',
      'backupLinkId',
      'linkStatus',
      'trafficRole',
      'utilizationPct',
      'opticalRxDbm',
      'srcHost',
      'dstHost',
    ],
    decodeRow: (row) => ({
      redundancyGroup: toSparqlString(row.redundancy_group1m49),
      backupLinkId: toSparqlString(row.link_id1m86),
      linkStatus: toSparqlString(row.link_status1m36),
      trafficRole: toSparqlString(row.traffic_role1m34),
      utilizationPct: toSparqlString(row.utilization_pct1m35),
      opticalRxDbm: toSparqlString(row.optical_rx_dbm1m27),
      srcHost: toSparqlString(row.hostname1m51),
      dstHost: toSparqlString(row.hostname1m5),
    }),
  },

  'open-tickets-assets': {
    id: 'open-tickets-assets',
    title: '未关闭高危故障单关联物理资产与值班 SRE',
    subtitle: '跨 itsm × cmdb 贯通工单、业务切片、故障链路与责任人',
    schemas: ['itsm', 'cmdb'],
    minVersion: 'v1.0',
    description:
      '将 ITSM 故障工单与 CMDB 业务切片、物理链路、疑似根因变更单及值班 SRE 班组虚拟关联。',
    sparql: `PREFIX noria:  <https://w3id.org/noria/ontology/>
PREFIX netops: <https://netops.vkg.local/ontology/>

SELECT ?ticketId ?severity ?ticketStatus ?appName ?linkId ?linkStatus ?crId ?crStatus ?teamName ?onCallEngineer
WHERE {
  ?t a noria:TroubleTicket ;
     netops:ticketId ?ticketId ;
     netops:ticketSeverity ?severity ;
     netops:ticketStatus ?ticketStatus ;
     noria:troubleTicketRelatedService ?app ;
     noria:troubleTicketTrigger ?link ;
     netops:suspectedChangeRequest ?cr ;
     netops:assignedTeam ?team .
  ?app netops:appName ?appName .
  ?link netops:linkId ?linkId ;
        netops:linkStatus ?linkStatus .
  ?cr netops:crId ?crId ;
      netops:crStatus ?crStatus .
  ?team netops:teamName ?teamName ;
        netops:onCallEngineer ?onCallEngineer .
}
ORDER BY ?ticketId`,
    ontopSql: OPEN_TICKETS_ASSETS_SQL,
    executedSql: OPEN_TICKETS_ASSETS_SQL,
    ontopIq: OPEN_TICKETS_ASSETS_IQ,
    columns: [
      'ticketId',
      'severity',
      'ticketStatus',
      'appName',
      'linkId',
      'linkStatus',
      'crId',
      'crStatus',
      'teamName',
      'onCallEngineer',
    ],
    decodeRow: (row) => ({
      ticketId: toSparqlString(row.ticket_id1m85),
      severity: toSparqlString(row.severity1m60),
      ticketStatus: toSparqlString(row.status1m80),
      appName: toSparqlString(row.app_name1m33),
      linkId: toSparqlString(row.root_cause_link_id1m10),
      linkStatus: toSparqlString(row.link_status1m36),
      crId: toSparqlString(row.suspected_cr_id1m6),
      crStatus: toSparqlString(row.status1m77),
      teamName: toSparqlString(row.team_name1m75),
      onCallEngineer: toSparqlString(row.on_call_engineer1m73),
    }),
  },

  'v11-rdma-gpu-slices': {
    id: 'v11-rdma-gpu-slices',
    title: '[v1.1 演化] 智算 RDMA RoCEv2 GPU 训练切片与光纤依赖',
    subtitle: '跨 ai_fabric × cmdb 查询新接入的 GPU 训练集群无损网络切片',
    schemas: ['ai_fabric', 'cmdb'],
    minVersion: 'v1.1',
    description:
      '仅在在线演化激活 v1.1 本体后可用：虚拟关联 ai_fabric.rdma_gpu_slices 与 cmdb 交换机/光链路，监控 ECN 丢包红线。',
    sparql: `PREFIX noria:  <https://w3id.org/noria/ontology/>
PREFIX otel:   <https://opentelemetry.io/semantic-conventions/>
PREFIX netops: <https://netops.vkg.local/ontology/>

SELECT ?sliceId ?sliceName ?gpuModel ?gpuCount ?roceVersion ?ecnDropPct ?ecnThresholdPct ?leafHost ?uplinkId ?uplinkUtilPct
WHERE {
  ?s a noria:RdmaGpuSlice ;
     netops:sliceId ?sliceId ;
     netops:sliceName ?sliceName ;
     netops:gpuClusterModel ?gpuModel ;
     netops:gpuCount ?gpuCount ;
     netops:roceVersion ?roceVersion ;
     netops:currentEcnDropPct ?ecnDropPct ;
     netops:ecnDropThresholdPct ?ecnThresholdPct ;
     netops:attachedLeafDevice ?leaf ;
     netops:attachedUplink ?link .
  ?leaf noria:resourceHostName ?leafHost .
  ?link netops:linkId ?uplinkId ;
        otel:utilizationPct ?uplinkUtilPct .
}
ORDER BY ?sliceId`,
    ontopSql: V11_RDMA_GPU_SLICES_SQL,
    executedSql: V11_RDMA_GPU_SLICES_SQL,
    ontopIq: V11_RDMA_GPU_SLICES_IQ,
    columns: [
      'sliceId',
      'sliceName',
      'gpuModel',
      'gpuCount',
      'roceVersion',
      'ecnDropPct',
      'ecnThresholdPct',
      'leafHost',
      'uplinkId',
      'uplinkUtilPct',
    ],
    decodeRow: (row) => ({
      sliceId: toSparqlString(row.slice_id1m31),
      sliceName: toSparqlString(row.slice_name1m41),
      gpuModel: toSparqlString(row.gpu_cluster_model1m91),
      gpuCount: toSparqlString(row.gpu_count1m59),
      roceVersion: toSparqlString(row.roce_version1m88),
      ecnDropPct: toSparqlString(row.current_ecn_drop_pct1m79),
      ecnThresholdPct: toSparqlString(row.ecn_drop_threshold_pct1m52),
      leafHost: toSparqlString(row.hostname1m51),
      uplinkId: toSparqlString(row.uplink_link_id1m9),
      uplinkUtilPct: toSparqlString(row.utilization_pct1m35),
    }),
  },
};

export const NETOPS_PRESET_ORDER = [
  'alarm-storm-root-cause',
  'tier1-sla-blast-radius',
  'backup-path-capacity',
  'open-tickets-assets',
  'v11-rdma-gpu-slices',
] as const;

export const NETOPS_SEMANTIC_BUNDLES: readonly SemanticVersionBundle[] = [
  {
    version: 'v1.0',
    label: 'NORIA-O v1.0 基线（CMDB + Telemetry + ITSM + Audit）',
    ontologyTurtle: v10OntologyTtl,
    mappingTurtle: v10MappingTtl,
    shaclTurtle: v10ShapesTtl,
    ontologySha256: V10_SEMANTIC_DIGESTS.ontologySha256,
    mappingSha256: V10_SEMANTIC_DIGESTS.mappingSha256,
    ontopVersion: ONTOP_COMPILED_VERSION,
    validatedAt: ONTOP_VALIDATED_AT,
    queries: {
      'alarm-storm-root-cause': NETOPS_COMPILED_QUERIES['alarm-storm-root-cause'],
      'tier1-sla-blast-radius': NETOPS_COMPILED_QUERIES['tier1-sla-blast-radius'],
      'backup-path-capacity': NETOPS_COMPILED_QUERIES['backup-path-capacity'],
      'open-tickets-assets': NETOPS_COMPILED_QUERIES['open-tickets-assets'],
    },
  },
  {
    version: 'v1.1',
    label: 'NORIA-O v1.1 动态演化（+ AI Fabric RDMA RoCEv2 GPU 切片）',
    ontologyTurtle: v11OntologyTtl,
    mappingTurtle: v11MappingTtl,
    shaclTurtle: v11ShapesTtl,
    ontologySha256: V11_SEMANTIC_DIGESTS.ontologySha256,
    mappingSha256: V11_SEMANTIC_DIGESTS.mappingSha256,
    ontopVersion: ONTOP_COMPILED_VERSION,
    validatedAt: ONTOP_VALIDATED_AT,
    queries: {
      'alarm-storm-root-cause': NETOPS_COMPILED_QUERIES['alarm-storm-root-cause'],
      'tier1-sla-blast-radius': NETOPS_COMPILED_QUERIES['tier1-sla-blast-radius'],
      'backup-path-capacity': NETOPS_COMPILED_QUERIES['backup-path-capacity'],
      'open-tickets-assets': NETOPS_COMPILED_QUERIES['open-tickets-assets'],
      'v11-rdma-gpu-slices': NETOPS_COMPILED_QUERIES['v11-rdma-gpu-slices'],
    },
  },
];

export function createNetOpsSemanticCatalog(initialVersion: 'v1.0' | 'v1.1' = 'v1.0'): SemanticCatalog {
  return createSemanticCatalog(NETOPS_SEMANTIC_BUNDLES, initialVersion);
}

function normalizeSparqlKey(sparql: string): string {
  return sparql.replace(/\r\n/g, '\n').trim().replace(/\s+/g, ' ');
}

const SPARQL_TO_QUERY_ID = new Map<string, string>(
  Object.values(NETOPS_COMPILED_QUERIES).map((q) => [normalizeSparqlKey(q.sparql), q.id]),
);

export function findCompiledQueryIdBySparql(sparql: string): string | null {
  const exact = SPARQL_TO_QUERY_ID.get(normalizeSparqlKey(sparql));
  return exact ?? null;
}

/**
 * Generates a unified diff between immutable v1.0 and v1.1 semantic TTL files
 * (matches Python `difflib.unified_diff(..., n=2)` output format).
 */
export function buildUnifiedDiff(
  oldText: string,
  newText: string,
  filename: string,
  contextLines = 2,
): string {
  const oldLines = oldText.replace(/\r\n/g, '\n').split('\n');
  const newLines = newText.replace(/\r\n/g, '\n').split('\n');
  // Remove trailing empty line artifact if file ends with newline
  if (oldLines.length > 0 && oldLines[oldLines.length - 1] === '') oldLines.pop();
  if (newLines.length > 0 && newLines[newLines.length - 1] === '') newLines.pop();

  // Compute common prefix & suffix (v1.1 extends v1.0 monotonically at the tail)
  let prefix = 0;
  while (
    prefix < oldLines.length &&
    prefix < newLines.length &&
    oldLines[prefix] === newLines[prefix]
  ) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const removed = oldLines.slice(prefix, oldLines.length - suffix);
  const added = newLines.slice(prefix, newLines.length - suffix);
  if (removed.length === 0 && added.length === 0) {
    return '';
  }

  const ctxStart = Math.max(0, prefix - contextLines);
  const ctxEndSuffix = Math.min(suffix, contextLines);
  const preCtx = oldLines.slice(ctxStart, prefix);
  const postCtx =
    ctxEndSuffix > 0 ? oldLines.slice(oldLines.length - suffix, oldLines.length - suffix + ctxEndSuffix) : [];

  const oldStartLine = ctxStart + 1;
  const oldCount = preCtx.length + removed.length + postCtx.length;
  const newStartLine = ctxStart + 1;
  const newCount = preCtx.length + added.length + postCtx.length;

  const out: string[] = [
    `--- semantic/v1.0/${filename}`,
    `+++ semantic/v1.1/${filename}`,
    `@@ -${oldStartLine},${oldCount} +${newStartLine},${newCount} @@`,
    ...preCtx.map((l) => ` ${l}`),
    ...removed.map((l) => `-${l}`),
    ...added.map((l) => `+${l}`),
    ...postCtx.map((l) => ` ${l}`),
  ];

  return `${out.join('\n')}\n`;
}

export function buildV11SemanticDiffs(): Record<string, string> {
  return {
    'ontology.ttl': buildUnifiedDiff(v10OntologyTtl, v11OntologyTtl, 'ontology.ttl'),
    'mapping.ttl': buildUnifiedDiff(v10MappingTtl, v11MappingTtl, 'mapping.ttl'),
    'shapes.ttl': buildUnifiedDiff(v10ShapesTtl, v11ShapesTtl, 'shapes.ttl'),
  };
}
