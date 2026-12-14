/**
 * Offline-captured 100% real Ontop GeoSPARQL -> PostGIS SQL catalog for `demo-water`.
 *
 * Provenance:
 * - v1.0 preset queries (4): captured directly from live Ontop 5.2.1 HTTP
 *   (`/ontop/reformulate` + `/sparql` on `127.0.0.1:19302`) and cross-verified
 *   against native Ontop 5.5.0 CLI (`ontop validate` passed, rc=0) on PostGIS 16
 *   (`POSTGIS="3.5.2"`, `127.0.0.1:19303`).
 * - v1.1 evolved query (`stormwater_v11_coupled`): validated and captured directly
 *   from native Ontop 5.5.0 CLI (`ontop validate` + temporary read-only `ontop endpoint`
 *   using `ontop_ro` against `127.0.0.1:19303`).
 *
 * Execution parity:
 * - All 5 verbatim `ontopSql` statements execute UNMODIFIED (`executedSql === ontopSql`)
 *   inside `@electric-sql/pglite` + `@electric-sql/pglite-postgis` (PostGIS 3.7.0 / GEOS 3.14 / PROJ 9.7),
 *   producing identical row sets and `ST_DistanceSphere` values within 0.0 m of PostGIS 16.
 */

export type SemanticVersion = 'v1.0' | 'v1.1';
export type OntopCaptureSource = 'ontop-5.2.1-http' | 'ontop-5.5.0-cli';
export type SqlColumnValueType = 'string' | 'double' | 'integer' | 'boolean';

export interface SemanticArtifactChecksums {
  version: SemanticVersion;
  ontologySha256: string;
  mappingSha256: string;
  shapesSha256: string;
}

export interface OntopColumnBinding {
  sparqlVar: string;
  sqlAlias: string;
  valueType: SqlColumnValueType;
  /** Optional non-null guard column emitted by Ontop CONSTRUCT IF_ELSE_NULL(...) */
  nullGuardSqlAlias?: string;
}

export interface CompiledWaterQuery {
  id: string;
  title: string;
  description: string;
  version: SemanticVersion;
  schemasTouched: readonly string[];
  expectedPostgisFns: readonly string[];
  spatialFocus: { type: string; radius_m?: number };
  sparql: string;
  captureSource: OntopCaptureSource;
  /** Raw SQL emitted verbatim by Ontop `/ontop/reformulate`. */
  ontopSql: string;
  /** Exact SQL executed in PGlite + PostGIS (`executedSql === ontopSql`). */
  executedSql: string;
  /** Whether any SQL rewrite was needed for PGlite execution (false for all 5 queries). */
  sqlAdapted: false;
  adaptationNote: null;
  /** Cross-verified SQL emitted by native Ontop 5.5.0 CLI on semantic/v1.1/. */
  crossVerifiedOntop550Sql: string;
  semanticChecksums: SemanticArtifactChecksums;
  columns: readonly string[];
  columnBindings: readonly OntopColumnBinding[];
  /**
   * Reference baseline rows captured against live PostGIS 16 (`127.0.0.1:19303`)
   * in the deterministic `burst_P-21` + `hydro.stormwater_drain_nodes` state.
   */
  postgisBaselineRows: ReadonlyArray<Record<string, string | number | boolean | null>>;
}

export const SEMANTIC_CHECKSUMS: Readonly<Record<SemanticVersion, SemanticArtifactChecksums>> = {
  'v1.0': {
    version: 'v1.0',
    ontologySha256: '899ff54f573efc70363866d3716b9a4f99766632cb54bfb6f1ea6123d5841634',
    mappingSha256: 'dc23d3869d9f4fb03f6046ea3b809b682583ba40ba33d8d5dd9c367c0b6849fb',
    shapesSha256: '874576717ca566c234e489e264e0a3d9988a95b926ea09054e49643f886e6afd',
  },
  'v1.1': {
    version: 'v1.1',
    ontologySha256: 'c0f991ac90026ee0eb75d93986dcb56bca5522bfcd4752ed9f28f8a95501d9ca',
    mappingSha256: '72aaf2255efd6708ffd0595882594aac3c4954bee70468b6b8a11b0480e17a31',
    shapesSha256: 'a1d15c4c39bbe622095e0d71ecf616c247439da485a1102b431a5bc0e98aa8f3',
  },
};

const SQL_LEAK_AFFECTED_FACILITIES_V10 = `SELECT v2."facility_type" AS "facility_type1m33", v2."is_critical" AS "is_critical1m12", v2."name" AS "name13m41", v2."facility_id" AS "pipe_id17m31", v3."pressure_drop_m" AS "pressure_drop_m3m16", v3."pressure_m" AS "pressure_m2m24", ST_DISTANCESPHERE(v1."geom",v2."geom") AS "v0"
FROM "hydraulic"."leak_events" v1, "gis"."sensitive_facilities" v2, "hydraulic"."node_telemetry" v3
WHERE ((ST_DISTANCESPHERE(v1."geom",v2."geom") <= 500::DOUBLE PRECISION) AND v2."served_by_node_id" = v3."node_id" AND 'ACTIVE' = v1."status")
ORDER BY ST_DISTANCESPHERE(v1."geom",v2."geom") NULLS FIRST`;

const SQL_NEARBY_ISOLATION_VALVES_V10 = `SELECT v2."crew_team" AS "crew_team1m25", v2."name" AS "name13m41", v2."valve_id" AS "pipe_id17m31", v2."pipe_id" AS "pipe_id1m7", v2."status" AS "status10m4", ST_DISTANCESPHERE(v1."geom",v2."geom") AS "v0", v2."valve_role" AS "valve_role1m23"
FROM "hydraulic"."leak_events" v1, "gis"."valves" v2, "hydraulic"."pipe_telemetry" v3
WHERE ((ST_DISTANCESPHERE(v1."geom",v2."geom") <= 650::DOUBLE PRECISION) AND v2."pipe_id" = v3."pipe_id" AND 'ACTIVE' = v1."status")
ORDER BY ST_DISTANCESPHERE(v1."geom",v2."geom") NULLS FIRST`;

const SQL_NEAREST_IDLE_CREW_V10 = `SELECT v7."crew_id0m50" AS "crew_id0m50", v7."name13m41" AS "name13m41", v7."specialty1m18" AS "specialty1m18", v7."status10m4" AS "status10m4", v7."team_code1m34" AS "team_code1m34", ST_DISTANCESPHERE(v1."geom",v7."geom16m30") AS "v0"
FROM "hydraulic"."leak_events" v1, ((SELECT v2."crew_id" AS "crew_id0m50", v2."geom" AS "geom16m30", v2."name" AS "name13m41", v2."specialty" AS "specialty1m18", v2."status" AS "status10m4", v2."team_code" AS "team_code1m34"
FROM "ops"."repair_crews" v2
WHERE (v2."status" = 'IDLE')
)UNION ALL 
(SELECT v4."crew_id" AS "crew_id0m50", v5."geom" AS "geom16m30", v5."name" AS "name13m41", v5."specialty" AS "specialty1m18", v5."status" AS "status10m4", v5."team_code" AS "team_code1m34"
FROM "ops"."work_orders" v4, "ops"."repair_crews" v5
WHERE ((v5."status" = 'IDLE') AND v4."crew_id" = v5."crew_id")
)) v7
WHERE 'ACTIVE' = v1."status"
ORDER BY ST_DISTANCESPHERE(v1."geom",v7."geom16m30") NULLS FIRST`;

const SQL_LOW_PRESSURE_ZONE_OVERLAY_V10 = `SELECT DISTINCT v4."facility_id" AS "facility_id1m52", v3."name" AS "name13m4", v2."name" AS "name13m41", v4."name" AS "name13m51", v1."pipe_id" AS "pipe_id2m63", v5."pressure_m" AS "pressure_m2m24", v1."velocity_ms" AS "velocity_ms2m21"
FROM "hydraulic"."pipe_telemetry" v1, "gis"."water_pipes" v2, "gis"."service_zones" v3, "gis"."sensitive_facilities" v4, "hydraulic"."node_telemetry" v5, (VALUES  ('fire_hydrant'), ('hospital'), ('water_plant')) AS v6 ("v0m2")
WHERE (ST_WITHIN(v4."geom",v3."geom") AND ST_INTERSECTS(v2."geom",v3."geom") AND CASE     WHEN v1."is_low_pressure_risk" = TRUE THEN 'true'
    WHEN v1."is_low_pressure_risk" = FALSE THEN 'false'
    ELSE NULL 
END = 'true' AND v1."pipe_id" = v2."pipe_id" AND v4."served_by_node_id" = v5."node_id" AND v4."facility_type" = v6."v0m2")
ORDER BY v5."pressure_m" NULLS FIRST, v1."pipe_id" NULLS FIRST`;

const SQL_STORMWATER_V11_COUPLED = `SELECT v1."drain_id" AS "drain_id1m73", v1."drain_status" AS "drain_status1m31", v1."flood_risk_threshold_cm" AS "flood_risk_threshold_cm1m33", v3."geom" AS "geom20m63", v2."name" AS "name16m4", v1."name" AS "name16m44", ST_DISTANCESPHERE(v1."geom",v3."geom") AS "v0", v1."water_level_cm" AS "water_level_cm1m48"
FROM "hydro"."stormwater_drain_nodes" v1
 JOIN 
"gis"."service_zones" v2 ON ST_WITHIN(v1."geom",v2."geom") 
 LEFT OUTER JOIN 
"hydraulic"."leak_events" v3 ON 1 = 1 
ORDER BY v1."water_level_cm" DESC NULLS LAST`;

export const COMPILED_WATER_QUERIES: readonly CompiledWaterQuery[] = [
  {
    id: 'leak_affected_facilities',
    title: '爆管 500m 内受压降影响的敏感建筑',
    description:
      'geof:distance → ST_DistanceSphere · 跨 hydraulic + gis Schema · OWL 2 QL 子类推理',
    version: 'v1.0',
    schemasTouched: ['hydraulic', 'gis'],
    expectedPostgisFns: ['ST_DISTANCESPHERE'],
    spatialFocus: { type: 'leak_radius', radius_m: 500.0 },
    sparql: `PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
PREFIX uom: <http://www.opengis.net/def/uom/OGC/1.0/>
PREFIX water: <https://vkg.city/water#>

SELECT ?facilityId ?facilityName ?facilityType ?isCritical ?pressureM ?dropM ?distMeters
WHERE {
  ?leak a water:LeakEvent ;
        water:status "ACTIVE" ;
        geo:hasGeometry/geo:asWKT ?leakWkt .
  ?fac a water:SensitiveFacility ;
       water:entityId ?facilityId ;
       water:name ?facilityName ;
       water:facilityType ?facilityType ;
       water:isCritical ?isCritical ;
       water:servedByNode ?node ;
       geo:hasGeometry/geo:asWKT ?facWkt .
  ?node water:pressureM ?pressureM ;
        water:pressureDropM ?dropM .
  BIND(geof:distance(?leakWkt, ?facWkt, uom:metre) AS ?distMeters)
  FILTER(?distMeters <= 500)
}
ORDER BY ?distMeters`,
    captureSource: 'ontop-5.2.1-http',
    ontopSql: SQL_LEAK_AFFECTED_FACILITIES_V10,
    executedSql: SQL_LEAK_AFFECTED_FACILITIES_V10,
    sqlAdapted: false,
    adaptationNote: null,
    crossVerifiedOntop550Sql: `SELECT v2."facility_type" AS "facility_type1m36", v2."is_critical" AS "is_critical1m12", v2."name" AS "name16m44", v2."facility_id" AS "pipe_id19m34", v3."pressure_drop_m" AS "pressure_drop_m3m17", v3."pressure_m" AS "pressure_m2m25", ST_DISTANCESPHERE(v1."geom",v2."geom") AS "v0"
FROM "hydraulic"."leak_events" v1, "gis"."sensitive_facilities" v2, "hydraulic"."node_telemetry" v3
WHERE ((ST_DISTANCESPHERE(v1."geom",v2."geom") <= 500::DOUBLE PRECISION) AND v2."served_by_node_id" = v3."node_id" AND 'ACTIVE' = v1."status")
ORDER BY ST_DISTANCESPHERE(v1."geom",v2."geom") NULLS FIRST`,
    semanticChecksums: SEMANTIC_CHECKSUMS['v1.0'],
    columns: [
      'facilityId',
      'facilityName',
      'facilityType',
      'isCritical',
      'pressureM',
      'dropM',
      'distMeters',
    ],
    columnBindings: [
      { sparqlVar: 'facilityId', sqlAlias: 'pipe_id17m31', valueType: 'string' },
      { sparqlVar: 'facilityName', sqlAlias: 'name13m41', valueType: 'string' },
      { sparqlVar: 'facilityType', sqlAlias: 'facility_type1m33', valueType: 'string' },
      { sparqlVar: 'isCritical', sqlAlias: 'is_critical1m12', valueType: 'boolean' },
      { sparqlVar: 'pressureM', sqlAlias: 'pressure_m2m24', valueType: 'double' },
      { sparqlVar: 'dropM', sqlAlias: 'pressure_drop_m3m16', valueType: 'double' },
      { sparqlVar: 'distMeters', sqlAlias: 'v0', valueType: 'double' },
    ],
    postgisBaselineRows: [
      {
        facilityId: 'FAC-HYD-01',
        facilityName: '中环广场消防栓 #01',
        facilityType: 'fire_hydrant',
        isCritical: true,
        pressureM: 59.445,
        dropM: 24.094,
        distMeters: 134.47985024,
      },
      {
        facilityId: 'FAC-SCH-01',
        facilityName: '市实验第一中学',
        facilityType: 'school',
        isCritical: false,
        pressureM: 59.445,
        dropM: 24.094,
        distMeters: 134.84627319,
      },
      {
        facilityId: 'FAC-HOSP-01',
        facilityName: '市中心三甲医院',
        facilityType: 'hospital',
        isCritical: true,
        pressureM: 44.54,
        dropM: 38.227,
        distMeters: 143.0199662,
      },
      {
        facilityId: 'FAC-RES-01',
        facilityName: '翠湖花园小区',
        facilityType: 'residential',
        isCritical: false,
        pressureM: 44.54,
        dropM: 38.227,
        distMeters: 254.66563474,
      },
      {
        facilityId: 'FAC-HYD-02',
        facilityName: '城南大道消防栓 #02',
        facilityType: 'fire_hydrant',
        isCritical: true,
        pressureM: 44.543,
        dropM: 36.958,
        distMeters: 335.22159173,
      },
      {
        facilityId: 'FAC-RES-02',
        facilityName: '南岸安居苑',
        facilityType: 'residential',
        isCritical: false,
        pressureM: 44.511,
        dropM: 33.423,
        distMeters: 341.74000046,
      },
      {
        facilityId: 'FAC-RES-04',
        facilityName: '文昌雅苑小区',
        facilityType: 'residential',
        isCritical: false,
        pressureM: 79.247,
        dropM: 4.643,
        distMeters: 429.54089725,
      },
      {
        facilityId: 'FAC-HOSP-02',
        facilityName: '城北妇幼保健院',
        facilityType: 'hospital',
        isCritical: true,
        pressureM: 82.094,
        dropM: 0.223,
        distMeters: 448.99716576,
      },
      {
        facilityId: 'FAC-SCH-02',
        facilityName: '城东科创小学',
        facilityType: 'school',
        isCritical: false,
        pressureM: 62.178,
        dropM: 22.753,
        distMeters: 450.85470212,
      },
      {
        facilityId: 'FAC-HYD-03',
        facilityName: '东环园区消防栓 #03',
        facilityType: 'fire_hydrant',
        isCritical: true,
        pressureM: 62.178,
        dropM: 22.753,
        distMeters: 488.79467069,
      },
    ],
  },
  {
    id: 'nearby_isolation_valves',
    title: '爆管点 650m 内可用隔离阀门空间定位',
    description: 'geof:distance → ST_DistanceSphere · 跨 hydraulic + gis Schema',
    version: 'v1.0',
    schemasTouched: ['hydraulic', 'gis'],
    expectedPostgisFns: ['ST_DISTANCESPHERE'],
    spatialFocus: { type: 'leak_radius', radius_m: 650.0 },
    sparql: `PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
PREFIX uom: <http://www.opengis.net/def/uom/OGC/1.0/>
PREFIX s4watr: <https://saref.etsi.org/saref4watr/>
PREFIX water: <https://vkg.city/water#>

SELECT ?valveId ?valveName ?valveRole ?status ?pipeId ?crewTeam ?distMeters
WHERE {
  ?leak a water:LeakEvent ;
        water:status "ACTIVE" ;
        geo:hasGeometry/geo:asWKT ?leakWkt .
  ?valve a s4watr:Valve ;
         water:entityId ?valveId ;
         water:name ?valveName ;
         water:valveRole ?valveRole ;
         water:status ?status ;
         water:crewTeam ?crewTeam ;
         water:controlsPipe ?pipe ;
         geo:hasGeometry/geo:asWKT ?valveWkt .
  ?pipe water:entityId ?pipeId .
  BIND(geof:distance(?leakWkt, ?valveWkt, uom:metre) AS ?distMeters)
  FILTER(?distMeters <= 650)
}
ORDER BY ?distMeters`,
    captureSource: 'ontop-5.2.1-http',
    ontopSql: SQL_NEARBY_ISOLATION_VALVES_V10,
    executedSql: SQL_NEARBY_ISOLATION_VALVES_V10,
    sqlAdapted: false,
    adaptationNote: null,
    crossVerifiedOntop550Sql: `SELECT v2."crew_team" AS "crew_team1m26", v2."name" AS "name16m44", v2."valve_id" AS "pipe_id19m34", v2."pipe_id" AS "pipe_id1m7", v2."status" AS "status10m4", ST_DISTANCESPHERE(v1."geom",v2."geom") AS "v0", v2."valve_role" AS "valve_role1m24"
FROM "hydraulic"."leak_events" v1, "gis"."valves" v2, "hydraulic"."pipe_telemetry" v3
WHERE ((ST_DISTANCESPHERE(v1."geom",v2."geom") <= 650::DOUBLE PRECISION) AND v2."pipe_id" = v3."pipe_id" AND 'ACTIVE' = v1."status")
ORDER BY ST_DISTANCESPHERE(v1."geom",v2."geom") NULLS FIRST`,
    semanticChecksums: SEMANTIC_CHECKSUMS['v1.0'],
    columns: ['valveId', 'valveName', 'valveRole', 'status', 'pipeId', 'crewTeam', 'distMeters'],
    columnBindings: [
      { sparqlVar: 'valveId', sqlAlias: 'pipe_id17m31', valueType: 'string' },
      { sparqlVar: 'valveName', sqlAlias: 'name13m41', valueType: 'string' },
      { sparqlVar: 'valveRole', sqlAlias: 'valve_role1m23', valueType: 'string' },
      { sparqlVar: 'status', sqlAlias: 'status10m4', valueType: 'string' },
      { sparqlVar: 'pipeId', sqlAlias: 'pipe_id1m7', valueType: 'string' },
      { sparqlVar: 'crewTeam', sqlAlias: 'crew_team1m25', valueType: 'string' },
      { sparqlVar: 'distMeters', sqlAlias: 'v0', valueType: 'double' },
    ],
    postgisBaselineRows: [
      {
        valveId: 'V-ISO-21A',
        valveName: '中环主干西侧隔离阀 V21A',
        valveRole: 'isolation',
        status: 'OPEN',
        pipeId: 'P-21',
        crewTeam: '城中阀门精控班',
        distMeters: 100.68462547,
      },
      {
        valveId: 'V-ISO-21B',
        valveName: '中环主干东侧隔离阀 V21B',
        valveRole: 'isolation',
        status: 'OPEN',
        pipeId: 'P-21',
        crewTeam: '城中阀门精控班',
        distMeters: 100.68462547,
      },
      {
        valveId: 'V-ISO-122',
        valveName: '城南东线隔离阀 V122',
        valveRole: 'isolation',
        status: 'OPEN',
        pipeId: 'P-122',
        crewTeam: '城南应急运维班',
        distMeters: 241.89516247,
      },
      {
        valveId: 'V-ISO-121',
        valveName: '城南西线隔离阀 V121',
        valveRole: 'isolation',
        status: 'OPEN',
        pipeId: 'P-121',
        crewTeam: '城南应急运维班',
        distMeters: 241.89516247,
      },
      {
        valveId: 'V-TRUNK-112',
        valveName: '中轴主干进水总阀 V112',
        valveRole: 'trunk_main',
        status: 'OPEN',
        pipeId: 'P-112',
        crewTeam: '主干管网运维班',
        distMeters: 294.89243416,
      },
      {
        valveId: 'V-TRUNK-111',
        valveName: '城西主干进水总阀 V111',
        valveRole: 'trunk_main',
        status: 'OPEN',
        pipeId: 'P-111',
        crewTeam: '主干管网运维班',
        distMeters: 294.89243417,
      },
      {
        valveId: 'V-ISO-22',
        valveName: '东环联络隔离阀 V22',
        valveRole: 'isolation',
        status: 'OPEN',
        pipeId: 'P-22',
        crewTeam: '城东阀门运维班',
        distMeters: 359.60029801,
      },
      {
        valveId: 'V-TRUNK-10',
        valveName: '西线主干总阀 V10',
        valveRole: 'trunk_main',
        status: 'OPEN',
        pipeId: 'P-10',
        crewTeam: '水厂调度一班',
        distMeters: 449.4939263,
      },
      {
        valveId: 'V-TRUNK-110',
        valveName: '水塔出流总阀 V110',
        valveRole: 'trunk_main',
        status: 'OPEN',
        pipeId: 'P-110',
        crewTeam: '水厂调度一班',
        distMeters: 512.06329576,
      },
      {
        valveId: 'V-BYP-113',
        valveName: '城东环网保压旁路阀 V113',
        valveRole: 'bypass',
        status: 'OPEN',
        pipeId: 'P-113',
        crewTeam: '城东阀门运维班',
        distMeters: 568.56995289,
      },
    ],
  },
  {
    id: 'nearest_idle_crew',
    title: '距离漏点最近的空闲抢修车队空间检索',
    description: 'geof:distance → ST_DistanceSphere · 跨 hydraulic + ops Schema',
    version: 'v1.0',
    schemasTouched: ['hydraulic', 'ops'],
    expectedPostgisFns: ['ST_DISTANCESPHERE'],
    spatialFocus: { type: 'leak_crews', radius_m: 800.0 },
    sparql: `PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
PREFIX uom: <http://www.opengis.net/def/uom/OGC/1.0/>
PREFIX water: <https://vkg.city/water#>

SELECT ?crewId ?crewName ?teamCode ?status ?specialty ?distMeters
WHERE {
  ?leak a water:LeakEvent ;
        water:status "ACTIVE" ;
        geo:hasGeometry/geo:asWKT ?leakWkt .
  ?crew a water:RepairCrew ;
        water:entityId ?crewId ;
        water:name ?crewName ;
        water:teamCode ?teamCode ;
        water:status ?status ;
        water:specialty ?specialty ;
        geo:hasGeometry/geo:asWKT ?crewWkt .
  FILTER(?status = "IDLE")
  BIND(geof:distance(?leakWkt, ?crewWkt, uom:metre) AS ?distMeters)
}
ORDER BY ?distMeters`,
    captureSource: 'ontop-5.2.1-http',
    ontopSql: SQL_NEAREST_IDLE_CREW_V10,
    executedSql: SQL_NEAREST_IDLE_CREW_V10,
    sqlAdapted: false,
    adaptationNote: null,
    crossVerifiedOntop550Sql: `SELECT v2."crew_id" AS "crew_id1m54", v2."name" AS "name16m44", v2."specialty" AS "specialty1m19", v2."status" AS "status10m4", v2."team_code" AS "team_code1m37", ST_DISTANCESPHERE(v1."geom",v2."geom") AS "v0"
FROM "hydraulic"."leak_events" v1, "ops"."repair_crews" v2
WHERE ((v2."status" = 'IDLE') AND 'ACTIVE' = v1."status")
ORDER BY ST_DISTANCESPHERE(v1."geom",v2."geom") NULLS FIRST`,
    semanticChecksums: SEMANTIC_CHECKSUMS['v1.0'],
    columns: ['crewId', 'crewName', 'teamCode', 'status', 'specialty', 'distMeters'],
    columnBindings: [
      { sparqlVar: 'crewId', sqlAlias: 'crew_id0m50', valueType: 'string' },
      { sparqlVar: 'crewName', sqlAlias: 'name13m41', valueType: 'string' },
      { sparqlVar: 'teamCode', sqlAlias: 'team_code1m34', valueType: 'string' },
      { sparqlVar: 'status', sqlAlias: 'status10m4', valueType: 'string' },
      { sparqlVar: 'specialty', sqlAlias: 'specialty1m18', valueType: 'string' },
      { sparqlVar: 'distMeters', sqlAlias: 'v0', valueType: 'double' },
    ],
    postgisBaselineRows: [
      {
        crewId: 'CREW-01',
        crewName: '城中突击抢修一队',
        teamCode: 'T-01',
        status: 'IDLE',
        specialty: 'DN300+主干爆管抢修',
        distMeters: 157.94130345,
      },
      {
        crewId: 'CREW-02',
        crewName: '城南应急保障三队',
        teamCode: 'T-03',
        status: 'IDLE',
        specialty: '消防与医院保压',
        distMeters: 288.29606056,
      },
      {
        crewId: 'CREW-03',
        crewName: '城北管网巡检二队',
        teamCode: 'T-02',
        status: 'IDLE',
        specialty: '主干阀门机电维护',
        distMeters: 401.78899247,
      },
    ],
  },
  {
    id: 'low_pressure_zone_overlay',
    title: '低压越限管段与敏感建筑片区空间叠加',
    description:
      'geof:sfIntersects + geof:sfWithin → ST_Intersects + ST_Within · 跨 gis + hydraulic',
    version: 'v1.0',
    schemasTouched: ['gis', 'hydraulic'],
    expectedPostgisFns: ['ST_INTERSECTS', 'ST_WITHIN'],
    spatialFocus: { type: 'zone_overlay' },
    sparql: `PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
PREFIX s4watr: <https://saref.etsi.org/saref4watr/>
PREFIX water: <https://vkg.city/water#>

SELECT DISTINCT ?zoneName ?pipeId ?pipeName ?velocityMs ?facilityId ?facilityName ?pressureM
WHERE {
  ?pipe a s4watr:Pipe ;
        water:entityId ?pipeId ;
        water:name ?pipeName ;
        water:velocityMs ?velocityMs ;
        water:isLowPressureRisk true ;
        geo:hasGeometry/geo:asWKT ?pipeWkt .
  ?zone a water:ServiceZone ;
        water:name ?zoneName ;
        geo:hasGeometry/geo:asWKT ?zoneWkt .
  ?fac a water:CriticalFacility ;
       water:entityId ?facilityId ;
       water:name ?facilityName ;
       water:servedByNode ?node ;
       geo:hasGeometry/geo:asWKT ?facWkt .
  ?node water:pressureM ?pressureM .
  FILTER(geof:sfIntersects(?pipeWkt, ?zoneWkt))
  FILTER(geof:sfWithin(?facWkt, ?zoneWkt))
}
ORDER BY ?pressureM ?pipeId`,
    captureSource: 'ontop-5.2.1-http',
    ontopSql: SQL_LOW_PRESSURE_ZONE_OVERLAY_V10,
    executedSql: SQL_LOW_PRESSURE_ZONE_OVERLAY_V10,
    sqlAdapted: false,
    adaptationNote: null,
    crossVerifiedOntop550Sql: `SELECT DISTINCT v4."facility_id" AS "facility_id1m57", v3."name" AS "name16m4", v2."name" AS "name16m44", v4."name" AS "name16m54", v1."pipe_id" AS "pipe_id2m67", v5."pressure_m" AS "pressure_m2m25", v1."velocity_ms" AS "velocity_ms2m22"
FROM "hydraulic"."pipe_telemetry" v1, "gis"."water_pipes" v2, "gis"."service_zones" v3, "gis"."sensitive_facilities" v4, "hydraulic"."node_telemetry" v5, (VALUES  ('fire_hydrant'), ('hospital'), ('water_plant')) AS v6 ("v0m2")
WHERE (ST_WITHIN(v4."geom",v3."geom") AND ST_INTERSECTS(v2."geom",v3."geom") AND CASE     WHEN v1."is_low_pressure_risk" = TRUE THEN 'true'
    WHEN v1."is_low_pressure_risk" = FALSE THEN 'false'
    ELSE NULL 
END = 'true' AND v1."pipe_id" = v2."pipe_id" AND v4."served_by_node_id" = v5."node_id" AND v4."facility_type" = v6."v0m2")
ORDER BY v5."pressure_m" NULLS FIRST, v1."pipe_id" NULLS FIRST`,
    semanticChecksums: SEMANTIC_CHECKSUMS['v1.0'],
    columns: [
      'zoneName',
      'pipeId',
      'pipeName',
      'velocityMs',
      'facilityId',
      'facilityName',
      'pressureM',
    ],
    columnBindings: [
      { sparqlVar: 'zoneName', sqlAlias: 'name13m4', valueType: 'string' },
      { sparqlVar: 'pipeId', sqlAlias: 'pipe_id2m63', valueType: 'string' },
      { sparqlVar: 'pipeName', sqlAlias: 'name13m41', valueType: 'string' },
      { sparqlVar: 'velocityMs', sqlAlias: 'velocity_ms2m21', valueType: 'double' },
      { sparqlVar: 'facilityId', sqlAlias: 'facility_id1m52', valueType: 'string' },
      { sparqlVar: 'facilityName', sqlAlias: 'name13m51', valueType: 'string' },
      { sparqlVar: 'pressureM', sqlAlias: 'pressure_m2m24', valueType: 'double' },
    ],
    postgisBaselineRows: [
      {
        zoneName: '城中核心医疗商业片区',
        pipeId: 'P-111',
        pipeName: '城西纵贯主干管 P111',
        velocityMs: 1.972,
        facilityId: 'FAC-HOSP-01',
        facilityName: '市中心三甲医院',
        pressureM: 44.54,
      },
      {
        zoneName: '城中核心医疗商业片区',
        pipeId: 'P-112',
        pipeName: '中轴纵贯主干管 P112',
        velocityMs: 1.738,
        facilityId: 'FAC-HOSP-01',
        facilityName: '市中心三甲医院',
        pressureM: 44.54,
      },
      {
        zoneName: '城中核心医疗商业片区',
        pipeId: 'P-121',
        pipeName: '城南西线配水管 P121',
        velocityMs: 0.011,
        facilityId: 'FAC-HOSP-01',
        facilityName: '市中心三甲医院',
        pressureM: 44.54,
      },
      {
        zoneName: '城中核心医疗商业片区',
        pipeId: 'P-122',
        pipeName: '城南东线配水管 P122',
        velocityMs: 0.711,
        facilityId: 'FAC-HOSP-01',
        facilityName: '市中心三甲医院',
        pressureM: 44.54,
      },
      {
        zoneName: '城中核心医疗商业片区',
        pipeId: 'P-21',
        pipeName: '中环核心配水主干 P21',
        velocityMs: 2.495,
        facilityId: 'FAC-HOSP-01',
        facilityName: '市中心三甲医院',
        pressureM: 44.54,
      },
      {
        zoneName: '城中核心医疗商业片区',
        pipeId: 'P-22',
        pipeName: '东环配水主干 P22',
        velocityMs: 0.345,
        facilityId: 'FAC-HOSP-01',
        facilityName: '市中心三甲医院',
        pressureM: 44.54,
      },
      {
        zoneName: '城南安居与消防保障片区',
        pipeId: 'P-121',
        pipeName: '城南西线配水管 P121',
        velocityMs: 0.011,
        facilityId: 'FAC-HYD-02',
        facilityName: '城南大道消防栓 #02',
        pressureM: 44.543,
      },
      {
        zoneName: '城南安居与消防保障片区',
        pipeId: 'P-122',
        pipeName: '城南东线配水管 P122',
        velocityMs: 0.711,
        facilityId: 'FAC-HYD-02',
        facilityName: '城南大道消防栓 #02',
        pressureM: 44.543,
      },
      {
        zoneName: '城南安居与消防保障片区',
        pipeId: 'P-31',
        pipeName: '南环联络配水管 P31',
        velocityMs: 0.365,
        facilityId: 'FAC-HYD-02',
        facilityName: '城南大道消防栓 #02',
        pressureM: 44.543,
      },
      {
        zoneName: '城中核心医疗商业片区',
        pipeId: 'P-111',
        pipeName: '城西纵贯主干管 P111',
        velocityMs: 1.972,
        facilityId: 'FAC-HYD-01',
        facilityName: '中环广场消防栓 #01',
        pressureM: 59.445,
      },
      {
        zoneName: '城中核心医疗商业片区',
        pipeId: 'P-112',
        pipeName: '中轴纵贯主干管 P112',
        velocityMs: 1.738,
        facilityId: 'FAC-HYD-01',
        facilityName: '中环广场消防栓 #01',
        pressureM: 59.445,
      },
      {
        zoneName: '城中核心医疗商业片区',
        pipeId: 'P-121',
        pipeName: '城南西线配水管 P121',
        velocityMs: 0.011,
        facilityId: 'FAC-HYD-01',
        facilityName: '中环广场消防栓 #01',
        pressureM: 59.445,
      },
      {
        zoneName: '城中核心医疗商业片区',
        pipeId: 'P-122',
        pipeName: '城南东线配水管 P122',
        velocityMs: 0.711,
        facilityId: 'FAC-HYD-01',
        facilityName: '中环广场消防栓 #01',
        pressureM: 59.445,
      },
      {
        zoneName: '城中核心医疗商业片区',
        pipeId: 'P-21',
        pipeName: '中环核心配水主干 P21',
        velocityMs: 2.495,
        facilityId: 'FAC-HYD-01',
        facilityName: '中环广场消防栓 #01',
        pressureM: 59.445,
      },
      {
        zoneName: '城中核心医疗商业片区',
        pipeId: 'P-22',
        pipeName: '东环配水主干 P22',
        velocityMs: 0.345,
        facilityId: 'FAC-HYD-01',
        facilityName: '中环广场消防栓 #01',
        pressureM: 59.445,
      },
      {
        zoneName: '城东滨河科创片区',
        pipeId: 'P-113',
        pipeName: '城东环网联络管 P113',
        velocityMs: 1.068,
        facilityId: 'FAC-HYD-03',
        facilityName: '东环园区消防栓 #03',
        pressureM: 62.178,
      },
      {
        zoneName: '城东滨河科创片区',
        pipeId: 'P-22',
        pipeName: '东环配水主干 P22',
        velocityMs: 0.345,
        facilityId: 'FAC-HYD-03',
        facilityName: '东环园区消防栓 #03',
        pressureM: 62.178,
      },
      {
        zoneName: '城北水厂与科教片区',
        pipeId: 'P-111',
        pipeName: '城西纵贯主干管 P111',
        velocityMs: 1.972,
        facilityId: 'FAC-HOSP-02',
        facilityName: '城北妇幼保健院',
        pressureM: 82.094,
      },
      {
        zoneName: '城北水厂与科教片区',
        pipeId: 'P-112',
        pipeName: '中轴纵贯主干管 P112',
        velocityMs: 1.738,
        facilityId: 'FAC-HOSP-02',
        facilityName: '城北妇幼保健院',
        pressureM: 82.094,
      },
      {
        zoneName: '城北水厂与科教片区',
        pipeId: 'P-113',
        pipeName: '城东环网联络管 P113',
        velocityMs: 1.068,
        facilityId: 'FAC-HOSP-02',
        facilityName: '城北妇幼保健院',
        pressureM: 82.094,
      },
      {
        zoneName: '城北水厂与科教片区',
        pipeId: 'P-111',
        pipeName: '城西纵贯主干管 P111',
        velocityMs: 1.972,
        facilityId: 'FAC-PLANT-01',
        facilityName: '西郊中心净水厂',
        pressureM: 85.633,
      },
      {
        zoneName: '城北水厂与科教片区',
        pipeId: 'P-112',
        pipeName: '中轴纵贯主干管 P112',
        velocityMs: 1.738,
        facilityId: 'FAC-PLANT-01',
        facilityName: '西郊中心净水厂',
        pressureM: 85.633,
      },
      {
        zoneName: '城北水厂与科教片区',
        pipeId: 'P-113',
        pipeName: '城东环网联络管 P113',
        velocityMs: 1.068,
        facilityId: 'FAC-PLANT-01',
        facilityName: '西郊中心净水厂',
        pressureM: 85.633,
      },
    ],
  },
  {
    id: 'stormwater_v11_coupled',
    title: '[v1.1 演化] 暴雨内涝排水井与供水爆管空间联防',
    description:
      's4watr:StormwaterDrain · geof:distance + geof:sfWithin → ST_DistanceSphere + ST_Within · 跨 hydro + hydraulic + gis',
    version: 'v1.1',
    schemasTouched: ['hydro', 'hydraulic', 'gis'],
    expectedPostgisFns: ['ST_DISTANCESPHERE', 'ST_WITHIN'],
    spatialFocus: { type: 'stormwater_overlay', radius_m: 650.0 },
    sparql: `PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
PREFIX uom: <http://www.opengis.net/def/uom/OGC/1.0/>
PREFIX s4watr: <https://saref.etsi.org/saref4watr/>
PREFIX water: <https://vkg.city/water#>

SELECT ?drainId ?drainName ?waterLevelCm ?thresholdCm ?drainStatus ?zoneName ?distToLeakM
WHERE {
  ?drain a s4watr:StormwaterDrain ;
         water:entityId ?drainId ;
         water:name ?drainName ;
         water:waterLevelCm ?waterLevelCm ;
         water:floodRiskThresholdCm ?thresholdCm ;
         water:drainStatus ?drainStatus ;
         geo:hasGeometry/geo:asWKT ?drainWkt .
  ?zone a water:ServiceZone ;
        water:name ?zoneName ;
        geo:hasGeometry/geo:asWKT ?zoneWkt .
  FILTER(geof:sfWithin(?drainWkt, ?zoneWkt))
  OPTIONAL {
    ?leak a water:LeakEvent ;
          geo:hasGeometry/geo:asWKT ?leakWkt .
  }
  BIND(geof:distance(?drainWkt, ?leakWkt, uom:metre) AS ?distToLeakM)
}
ORDER BY DESC(?waterLevelCm)`,
    captureSource: 'ontop-5.5.0-cli',
    ontopSql: SQL_STORMWATER_V11_COUPLED,
    executedSql: SQL_STORMWATER_V11_COUPLED,
    sqlAdapted: false,
    adaptationNote: null,
    crossVerifiedOntop550Sql: SQL_STORMWATER_V11_COUPLED,
    semanticChecksums: SEMANTIC_CHECKSUMS['v1.1'],
    columns: [
      'drainId',
      'drainName',
      'waterLevelCm',
      'thresholdCm',
      'drainStatus',
      'zoneName',
      'distToLeakM',
    ],
    columnBindings: [
      { sparqlVar: 'drainId', sqlAlias: 'drain_id1m73', valueType: 'string' },
      { sparqlVar: 'drainName', sqlAlias: 'name16m44', valueType: 'string' },
      { sparqlVar: 'waterLevelCm', sqlAlias: 'water_level_cm1m48', valueType: 'double' },
      { sparqlVar: 'thresholdCm', sqlAlias: 'flood_risk_threshold_cm1m33', valueType: 'double' },
      { sparqlVar: 'drainStatus', sqlAlias: 'drain_status1m31', valueType: 'string' },
      { sparqlVar: 'zoneName', sqlAlias: 'name16m4', valueType: 'string' },
      {
        sparqlVar: 'distToLeakM',
        sqlAlias: 'v0',
        valueType: 'double',
        nullGuardSqlAlias: 'geom20m63',
      },
    ],
    postgisBaselineRows: [
      {
        drainId: 'DRAIN-01',
        drainName: '中环医院北侧雨水井 #01',
        waterLevelCm: 136.5,
        thresholdCm: 120.0,
        drainStatus: 'FLOOD_ALERT',
        zoneName: '城中核心医疗商业片区',
        distToLeakM: 105.00290927,
      },
      {
        drainId: 'DRAIN-02',
        drainName: '中环广场低洼排水井 #02',
        waterLevelCm: 128.0,
        thresholdCm: 120.0,
        drainStatus: 'FLOOD_ALERT',
        zoneName: '城中核心医疗商业片区',
        distToLeakM: 52.14589809,
      },
      {
        drainId: 'DRAIN-03',
        drainName: '实验中学西门排水井 #03',
        waterLevelCm: 94.2,
        thresholdCm: 120.0,
        drainStatus: 'WARNING',
        zoneName: '城中核心医疗商业片区',
        distToLeakM: 123.3479156,
      },
      {
        drainId: 'DRAIN-05',
        drainName: '城东科创河岸排水井 #05',
        waterLevelCm: 85.4,
        thresholdCm: 120.0,
        drainStatus: 'WARNING',
        zoneName: '城东滨河科创片区',
        distToLeakM: 399.67405476,
      },
      {
        drainId: 'DRAIN-04',
        drainName: '城南消防大道排水井 #04',
        waterLevelCm: 72.8,
        thresholdCm: 120.0,
        drainStatus: 'NORMAL',
        zoneName: '城南安居与消防保障片区',
        distToLeakM: 279.19851645,
      },
      {
        drainId: 'DRAIN-06',
        drainName: '城北妇幼院门前排水井 #06',
        waterLevelCm: 58.6,
        thresholdCm: 120.0,
        drainStatus: 'NORMAL',
        zoneName: '城北水厂与科教片区',
        distToLeakM: 391.03303047,
      },
    ],
  },
];

export const COMPILED_QUERY_BY_ID: Readonly<Record<string, CompiledWaterQuery>> = Object.fromEntries(
  COMPILED_WATER_QUERIES.map((q) => [q.id, q]),
);

/**
 * Project a raw PostgreSQL/PGlite row from `executedSql` into the exact SPARQL variable
 * dictionary returned by `demos/water/backend/queries.py`.
 */
export function projectOntopRow(
  query: CompiledWaterQuery,
  rawRow: Record<string, unknown>,
  options: { roundDecimals?: number | null } = {},
): Record<string, string | number | boolean | null> {
  const roundDecimals = options.roundDecimals ?? null;
  const out: Record<string, string | number | boolean | null> = {};

  for (const binding of query.columnBindings) {
    if (binding.nullGuardSqlAlias && rawRow[binding.nullGuardSqlAlias] == null) {
      out[binding.sparqlVar] = null;
      continue;
    }
    const raw = rawRow[binding.sqlAlias];
    if (raw === null || raw === undefined) {
      out[binding.sparqlVar] = null;
      continue;
    }
    if (binding.valueType === 'double') {
      const num = Number(raw);
      if (Number.isNaN(num)) {
        out[binding.sparqlVar] = String(raw);
      } else if (roundDecimals !== null) {
        const f = 10 ** roundDecimals;
        out[binding.sparqlVar] = Math.round((num + Number.EPSILON) * f) / f;
      } else {
        out[binding.sparqlVar] = num;
      }
    } else if (binding.valueType === 'integer') {
      const num = Number.parseInt(String(raw), 10);
      out[binding.sparqlVar] = Number.isNaN(num) ? String(raw) : num;
    } else if (binding.valueType === 'boolean') {
      out[binding.sparqlVar] = typeof raw === 'boolean' ? raw : String(raw) === 'true';
    } else {
      out[binding.sparqlVar] = String(raw);
    }
  }
  return out;
}

/** Extract sorted unique PostGIS `ST_*` function names from SQL text. */
export function detectPostgisFunctions(sqlText: string): string[] {
  const matches = sqlText.match(/\bST_[A-Za-z0-9_]+\b/gi) ?? [];
  return Array.from(new Set(matches.map((m) => m.toUpperCase()))).sort();
}
