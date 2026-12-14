/**
 * Precompiled authentic Ontop VKG SQL catalog for `demo-factory` (v1.0 & v1.1).
 *
 * Provenance:
 *  - `v1.0` queries (Q1–Q4) were reformulated directly by live Ontop 5.2.1
 *    (`/ontop/reformulate` & `/sparql`) against `demos/factory/semantic/v1.0/`
 *    and verified against live PostgreSQL 16 (`factory_vkg`, read-only `ontop_ro`).
 *  - `v1.1` queries (Q1–Q5) and `ontop validate` (rc=0) were reformulated and
 *    verified directly by native Ontop 5.5.0 CLI against `demos/factory/semantic/v1.1/`
 *    and live PostgreSQL 16 (`aas_ext.energy_carbon_meters`).
 *  - Every `executedSql` is 100% verbatim identical to the native Ontop SQL (`ontopSql`)
 *    and executes live against in-browser PGlite 0.6.1 PostgreSQL WASM.
 */

import { sha256Hex } from 'vkg-browser-runtime/provChain';
import {
  createSemanticCatalog,
  type CompiledQuerySpec,
  type SemanticCatalog,
  type SemanticVersionBundle,
} from 'vkg-browser-runtime/semanticCatalog';
import type { VkgPreset } from '../types';
import { RAW_SEMANTIC_FILES } from './rawAssets';

export const VALIDATED_AT = '2026-12-02T06:47:16.542459+00:00';

export const SEMANTIC_DIGESTS = {
  v10: {
    ontopVersion: '5.2.1',
    ontologySha256: sha256Hex(RAW_SEMANTIC_FILES.v10.ontology),
    mappingSha256: sha256Hex(RAW_SEMANTIC_FILES.v10.mapping),
    shapesSha256: sha256Hex(RAW_SEMANTIC_FILES.v10.shapes),
  },
  v11: {
    ontopVersion: '5.5.0',
    ontologySha256: sha256Hex(RAW_SEMANTIC_FILES.v11.ontology),
    mappingSha256: sha256Hex(RAW_SEMANTIC_FILES.v11.mapping),
    shapesSha256: sha256Hex(RAW_SEMANTIC_FILES.v11.shapes),
  },
} as const;

export const EXPECTED_CAPTURED_DIGESTS = {
  v10: {
    ontologySha256: '2676c4ea84b4651cf15c3cd5586a00f457dac89347894cf4f326227454da4a75',
    mappingSha256: '8f5c325a55e70d68462b508ecbafeac6f58fafa60ade27344995243c3ee439bd',
    shapesSha256: '8a5475a8df2ddc7a79ceb94c2b3ff928967bc1a18e80b8460d2f6a0e6ee97c7d',
  },
  v11: {
    ontologySha256: '20a4d2f48cfb27b7030810de862e5baca290bccb4415f594c5e649c319f51800',
    mappingSha256: '64f547fb59cf7c30df033c97a99e26de110f5d071c27e3dee5d80c416f83bb6e',
    shapesSha256: 'f33177bbe827b7a336628ca5cec392eaa395f7132cf7a4693171f6a91a003257',
  },
} as const;

export const ONTOP_V11_VALIDATE_OUTPUT =
  'Ontop 5.5.0 native `ontop validate` on semantic/v1.1 (ontology.ttl + mapping.ttl against PostgreSQL aas_ext.energy_carbon_meters): Validation completed (returncode=0).';

const PREFIX_BLOCK = `PREFIX aas:   <https://admin-shell.io/aas/3/0/>
PREFIX sosa:  <http://www.w3.org/ns/sosa/>
PREFIX brick: <https://brickschema.org/schema/Brick#>
PREFIX prov:  <http://www.w3.org/ns/prov#>
PREFIX fact:  <https://vkg-demo.industrial/factory#>
`;

export const FACTORY_PRESETS: readonly VkgPreset[] = [
  {
    id: 'q1_closed_loop_risk',
    title: '低 RUL 风险设备 → 受威胁订单 → 备件库存与持证技师',
    subtitle: '四库跨 Schema 闭环（aas + telemetry + mes + erp）',
    description:
      '实时串联剩余寿命低于 80h 的装备、其上在制交付订单、BOM 关键磨损备件余量以及具备上岗资质的在班维修技师。',
    requires_version: 'v1.0',
    schemas: ['aas', 'telemetry', 'mes', 'erp'],
    sparql: `${PREFIX_BLOCK}
SELECT ?assetId ?assetName ?rulHours ?vibRms ?orderId ?customer ?dueInHours ?partSku ?availStock ?techId ?techName
WHERE {
  ?asset a aas:AssetAdministrationShell ;
         fact:assetId ?assetId ;
         fact:assetName ?assetName ;
         fact:assetType ?assetType ;
         brick:hasPart ?comp .
  ?obs a sosa:Observation ;
       sosa:hasFeatureOfInterest ?asset ;
       fact:rulHours ?rulHours ;
       fact:spindleVibRmsMms ?vibRms .
  FILTER(?rulHours < 80)
  ?order a fact:ProductionOrder ;
         fact:assignedToAsset ?asset ;
         fact:orderId ?orderId ;
         fact:customerName ?customer ;
         fact:dueInHours ?dueInHours .
  ?comp fact:requiresSparePart ?part .
  ?part fact:partSku ?partSku ;
        fact:stockQty ?stockQty ;
        fact:reservedQty ?reservedQty .
  BIND(?stockQty - ?reservedQty AS ?availStock)
  ?tech a fact:Technician ;
        fact:technicianId ?techId ;
        fact:technicianName ?techName ;
        fact:certifiedAssetTypes ?certTypes ;
        fact:isAvailable true .
  FILTER(CONTAINS(?certTypes, ?assetType))
}
ORDER BY ASC(?rulHours) ASC(?dueInHours)
`,
  },
  {
    id: 'q2_bottleneck_ranking',
    title: '全厂双产线瓶颈装备健康排行与热振态势',
    subtitle: '三库跨 Schema（aas + telemetry + mes）',
    description:
      '按预测剩余寿命 RUL 升序排列全部 6 台核心装备，关联所属柔性产线、主轴振动 RMS、定子绕组温度与实时风险等级。',
    requires_version: 'v1.0',
    schemas: ['aas', 'telemetry', 'mes'],
    sparql: `${PREFIX_BLOCK}
SELECT ?lineName ?assetId ?assetName ?status ?rulHours ?healthIndex ?vibRms ?statorTemp ?riskLevel
WHERE {
  ?asset a aas:AssetAdministrationShell ;
         fact:assetId ?assetId ;
         fact:assetName ?assetName ;
         fact:assetStatus ?status ;
         brick:hasLocation ?line .
  ?line fact:lineName ?lineName .
  ?obs a sosa:Observation ;
       sosa:hasFeatureOfInterest ?asset ;
       fact:rulHours ?rulHours ;
       fact:healthIndex ?healthIndex ;
       fact:spindleVibRmsMms ?vibRms ;
       fact:statorTempC ?statorTemp ;
       fact:riskLevel ?riskLevel .
}
ORDER BY ASC(?rulHours)
`,
  },
  {
    id: 'q3_aas_nameplate_history',
    title: '异常温振设备 AAS 数字铭牌与维保排班追溯',
    subtitle: '四库跨 Schema（aas + telemetry + mes + erp）',
    description:
      '查询振动 >= 3.0 mm/s 或温度 >= 70°C 设备的 IEC 63278 AAS 制造商铭牌、序列号，并关联当前已排定维护工单与技师。',
    requires_version: 'v1.0',
    schemas: ['aas', 'telemetry', 'mes', 'erp'],
    sparql: `${PREFIX_BLOCK}
SELECT ?assetId ?manufacturer ?serialNumber ?aasFile ?vibRms ?statorTemp ?rulHours ?workOrderId ?woStatus ?techName
WHERE {
  ?asset a aas:AssetAdministrationShell ;
         fact:assetId ?assetId ;
         fact:manufacturer ?manufacturer ;
         fact:serialNumber ?serialNumber ;
         fact:aasFileName ?aasFile .
  ?obs a sosa:Observation ;
       sosa:hasFeatureOfInterest ?asset ;
       fact:spindleVibRmsMms ?vibRms ;
       fact:statorTempC ?statorTemp ;
       fact:rulHours ?rulHours .
  FILTER(?vibRms >= 3.0 || ?statorTemp >= 70.0)
  OPTIONAL {
    ?wo a fact:MaintenanceWorkOrder ;
        fact:maintainsAsset ?asset ;
        fact:workOrderId ?workOrderId ;
        fact:workOrderStatus ?woStatus ;
        fact:assignedTechnician ?tech .
    ?tech fact:technicianName ?techName .
  }
}
ORDER BY DESC(?vibRms)
`,
  },
  {
    id: 'q4_zero_stock_parts',
    title: '零备件风险关键部件预警（ERP 断供排查）',
    subtitle: '三库跨 Schema（aas + telemetry + erp）',
    description:
      '扫描全厂关键 BOM 磨损件在 ERP 备件立库中的可用库存为 0 的高风险备件，输出采购交期与受影响机台 RUL。',
    requires_version: 'v1.0',
    schemas: ['aas', 'telemetry', 'erp'],
    sparql: `${PREFIX_BLOCK}
SELECT ?assetId ?assetName ?componentName ?partSku ?partName ?stockQty ?reservedQty ?leadTimeDays ?rulHours
WHERE {
  ?asset a aas:AssetAdministrationShell ;
         fact:assetId ?assetId ;
         fact:assetName ?assetName ;
         brick:hasPart ?comp .
  ?comp fact:componentName ?componentName ;
        fact:requiresSparePart ?part .
  ?part fact:partSku ?partSku ;
        fact:partName ?partName ;
        fact:stockQty ?stockQty ;
        fact:reservedQty ?reservedQty ;
        fact:leadTimeDays ?leadTimeDays .
  FILTER((?stockQty - ?reservedQty) <= 0)
  ?obs a sosa:Observation ;
       sosa:hasFeatureOfInterest ?asset ;
       fact:rulHours ?rulHours .
}
ORDER BY ASC(?rulHours)
`,
  },
  {
    id: 'q5_v11_carbon_footprint',
    title: '[v1.1 演化] 产线装备 ESG 能耗与碳足迹子模型',
    subtitle: '在线演化新表查询（aas + telemetry + aas_ext）',
    description:
      '动态本体热切至 v1.1 后立即可用：跨越 aas_ext.energy_carbon_meters 联合查询实时功耗 kW、班次峰值功耗与单位产值碳排放因子。',
    requires_version: 'v1.1',
    schemas: ['aas', 'telemetry', 'aas_ext'],
    sparql: `${PREFIX_BLOCK}
SELECT ?assetId ?assetName ?meterZone ?livePowerKw ?shiftPeakPowerKw ?carbonFactor ?unitCarbonKg ?rulHours
WHERE {
  ?asset a aas:AssetAdministrationShell ;
         fact:assetId ?assetId ;
         fact:assetName ?assetName ;
         aas:hasCarbonFootprint ?cf .
  ?cf a aas:CarbonFootprintSubmodel ;
      fact:meterZone ?meterZone ;
      fact:livePowerKw ?livePowerKw ;
      fact:shiftPeakPowerKw ?shiftPeakPowerKw ;
      fact:carbonFactorKgPerKwh ?carbonFactor ;
      fact:unitCarbonKgCo2e ?unitCarbonKg .
  ?obs a sosa:Observation ;
       sosa:hasFeatureOfInterest ?asset ;
       fact:rulHours ?rulHours .
}
ORDER BY DESC(?unitCarbonKg)
`,
  },
];

const PRESET_BY_ID = new Map(FACTORY_PRESETS.map((p) => [p.id, p]));

function decodeBindingCell(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : null;
  }
  return String(value);
}

function makeColumnDecoder(
  mapping: ReadonlyArray<readonly [sparqlVar: string, sqlCol: string]>,
): (row: Record<string, unknown>) => Record<string, string | null> {
  return (row) => {
    const decoded: Record<string, string | null> = {};
    for (const [sparqlVar, sqlCol] of mapping) {
      decoded[sparqlVar] = decodeBindingCell(row[sqlCol]);
    }
    return decoded;
  };
}

// ─── Captured Ontop SQL & IQ Plans (v1.0 — Ontop 5.2.1) ───────────────────────

const V10_Q1_SQL = `SELECT v1."asset_id" AS "asset_id1m31", v1."asset_name" AS "asset_name1m38", v4."customer_name" AS "customer_name1m16", v4."due_in_hours" AS "due_in_hours1m49", v6."full_name" AS "full_name1m62", v4."order_id" AS "order_id1m6", v2."part_sku" AS "part_sku1m9", v3."rul_hours" AS "rul_hours1m53", v3."spindle_vib_rms_mms" AS "spindle_vib_rms_mms1m74", v6."technician_id" AS "technician_id1m84", (v5."stock_qty" - v5."reserved_qty") AS "v0"
FROM "aas"."asset_shells" v1, "aas"."components_bom" v2, "telemetry"."asset_health_latest" v3, "mes"."production_orders" v4, "erp"."spare_parts" v5, "erp"."technicians" v6
WHERE ((POSITION(v1."asset_type" IN v6."certified_asset_types") > 0) AND (v3."rul_hours" < 80::DOUBLE PRECISION) AND CASE     WHEN v6."available" = TRUE THEN 'true'
    WHEN v6."available" = FALSE THEN 'false'
    ELSE NULL 
END = 'true' AND v1."asset_id" = v2."asset_id" AND v1."asset_id" = v3."asset_id" AND v1."asset_id" = v4."assigned_asset_id" AND v2."part_sku" = v5."part_sku")
ORDER BY v3."rul_hours" NULLS FIRST, v4."due_in_hours" NULLS FIRST`;

const V10_Q1_IQ = `ans1(assetId, assetName, rulHours, vibRms, orderId, customer, dueInHours, partSku, availStock, techId, techName)
CONSTRUCT [assetId, assetName, rulHours, vibRms, orderId, customer, dueInHours, partSku, availStock, techId, techName] [dueInHours/RDF(DOUBLE PRECISIONToTEXT(due_in_hours1m49),xsd:double), rulHours/RDF(DOUBLE PRECISIONToTEXT(rul_hours1m53),xsd:double), orderId/RDF(order_id1m6,xsd:string), availStock/RDF(BIGINTToTEXT(v0),xsd:integer), assetId/RDF(asset_id1m31,xsd:string), partSku/RDF(part_sku1m9,xsd:string), vibRms/RDF(DOUBLE PRECISIONToTEXT(spindle_vib_rms_mms1m74),xsd:double), assetName/RDF(asset_name1m38,xsd:string), techName/RDF(full_name1m62,xsd:string), techId/RDF(technician_id1m84,xsd:string), customer/RDF(customer_name1m16,xsd:string)]
   NATIVE [asset_id1m31, asset_name1m38, customer_name1m16, due_in_hours1m49, full_name1m62, order_id1m6, part_sku1m9, rul_hours1m53, spindle_vib_rms_mms1m74, technician_id1m84, v0]
${V10_Q1_SQL}`;

const V10_Q2_SQL = `SELECT v1."asset_id" AS "asset_id1m31", v1."asset_name" AS "asset_name1m38", v3."health_index" AS "health_index1m61", v1."line_id" AS "line_id1m7", v2."line_name" AS "line_name1m11", v3."risk_level" AS "risk_level1m19", v3."rul_hours" AS "rul_hours1m53", v3."spindle_vib_rms_mms" AS "spindle_vib_rms_mms1m74", v3."stator_temp_c" AS "stator_temp_c1m22", v1."status" AS "status1m69"
FROM "aas"."asset_shells" v1, "mes"."production_lines" v2, "telemetry"."asset_health_latest" v3
WHERE (v1."line_id" = v2."line_id" AND v1."asset_id" = v3."asset_id")
ORDER BY v3."rul_hours" NULLS FIRST`;

const V10_Q2_IQ = `ans1(lineName, assetId, assetName, status, rulHours, healthIndex, vibRms, statorTemp, riskLevel)
CONSTRUCT [lineName, assetId, assetName, status, rulHours, healthIndex, vibRms, statorTemp, riskLevel] [riskLevel/RDF(risk_level1m19,xsd:string), rulHours/RDF(DOUBLE PRECISIONToTEXT(rul_hours1m53),xsd:double), healthIndex/RDF(DOUBLE PRECISIONToTEXT(health_index1m61),xsd:double), statorTemp/RDF(DOUBLE PRECISIONToTEXT(stator_temp_c1m22),xsd:double), assetId/RDF(asset_id1m31,xsd:string), vibRms/RDF(DOUBLE PRECISIONToTEXT(spindle_vib_rms_mms1m74),xsd:double), assetName/RDF(asset_name1m38,xsd:string), lineName/RDF(line_name1m11,xsd:string), status/RDF(status1m69,xsd:string)]
   NATIVE [asset_id1m31, asset_name1m38, health_index1m61, line_id1m7, line_name1m11, risk_level1m19, rul_hours1m53, spindle_vib_rms_mms1m74, stator_temp_c1m22, status1m69]
${V10_Q2_SQL}`;

const V10_Q3_SQL = `SELECT v1."aas_file_name" AS "aas_file_name1m27", v1."asset_id" AS "asset_id1m31", v4."full_name" AS "full_name1m62", v1."manufacturer" AS "manufacturer1m50", v2."rul_hours" AS "rul_hours1m53", v1."serial_number" AS "serial_number1m26", v2."spindle_vib_rms_mms" AS "spindle_vib_rms_mms1m74", v2."stator_temp_c" AS "stator_temp_c1m22", v3."status" AS "status1m55", v3."technician_id" AS "technician_id1m2", v3."work_order_id" AS "work_order_id1m10"
FROM "aas"."asset_shells" v1
 JOIN 
"telemetry"."asset_health_latest" v2 ON (((v2."spindle_vib_rms_mms" >= 3.0::DOUBLE PRECISION) OR (v2."stator_temp_c" >= 70.0::DOUBLE PRECISION)) AND v1."asset_id" = v2."asset_id") 
 LEFT OUTER JOIN 
"mes"."maintenance_windows" v3
 JOIN 
"erp"."technicians" v4 ON v3."technician_id" = v4."technician_id"  ON v1."asset_id" = v3."asset_id" 
ORDER BY v2."spindle_vib_rms_mms" DESC NULLS LAST`;

const V10_Q3_IQ = `ans1(assetId, manufacturer, serialNumber, aasFile, vibRms, statorTemp, rulHours, workOrderId, woStatus, techName)
CONSTRUCT [assetId, manufacturer, serialNumber, aasFile, vibRms, statorTemp, rulHours, workOrderId, woStatus, techName] [serialNumber/RDF(serial_number1m26,xsd:string), techName/RDF(full_name1m62,IF_ELSE_NULL(IS_NOT_NULL(full_name1m62),xsd:string)), manufacturer/RDF(manufacturer1m50,xsd:string), rulHours/RDF(DOUBLE PRECISIONToTEXT(rul_hours1m53),xsd:double), assetId/RDF(asset_id1m31,xsd:string), statorTemp/RDF(DOUBLE PRECISIONToTEXT(stator_temp_c1m22),xsd:double), aasFile/RDF(aas_file_name1m27,xsd:string), woStatus/RDF(status1m55,IF_ELSE_NULL(IS_NOT_NULL(status1m55),xsd:string)), vibRms/RDF(DOUBLE PRECISIONToTEXT(spindle_vib_rms_mms1m74),xsd:double), workOrderId/RDF(work_order_id1m10,IF_ELSE_NULL(IS_NOT_NULL(work_order_id1m10),xsd:string))]
   NATIVE [aas_file_name1m27, asset_id1m31, full_name1m62, manufacturer1m50, rul_hours1m53, serial_number1m26, spindle_vib_rms_mms1m74, stator_temp_c1m22, status1m55, technician_id1m2, work_order_id1m10]
${V10_Q3_SQL}`;

const V10_Q4_SQL = `SELECT v1."asset_id" AS "asset_id1m31", v1."asset_name" AS "asset_name1m38", v2."component_name" AS "component_name1m35", v3."lead_time_days" AS "lead_time_days1m59", v3."part_name" AS "part_name1m17", v2."part_sku" AS "part_sku1m9", v3."reserved_qty" AS "reserved_qty1m45", v4."rul_hours" AS "rul_hours1m53", v3."stock_qty" AS "stock_qty1m20"
FROM "aas"."asset_shells" v1, "aas"."components_bom" v2, "erp"."spare_parts" v3, "telemetry"."asset_health_latest" v4
WHERE (((v3."stock_qty" - v3."reserved_qty") <= 0) AND v1."asset_id" = v2."asset_id" AND v2."part_sku" = v3."part_sku" AND v1."asset_id" = v4."asset_id")
ORDER BY v4."rul_hours" NULLS FIRST`;

const V10_Q4_IQ = `ans1(assetId, assetName, componentName, partSku, partName, stockQty, reservedQty, leadTimeDays, rulHours)
CONSTRUCT [assetId, assetName, componentName, partSku, partName, stockQty, reservedQty, leadTimeDays, rulHours] [rulHours/RDF(DOUBLE PRECISIONToTEXT(rul_hours1m53),xsd:double), partSku/RDF(part_sku1m9,xsd:string), assetId/RDF(asset_id1m31,xsd:string), stockQty/RDF(INTEGERToTEXT(stock_qty1m20),xsd:integer), reservedQty/RDF(INTEGERToTEXT(reserved_qty1m45),xsd:integer), assetName/RDF(asset_name1m38,xsd:string), componentName/RDF(component_name1m35,xsd:string), leadTimeDays/RDF(INTEGERToTEXT(lead_time_days1m59),xsd:integer), partName/RDF(part_name1m17,xsd:string)]
   NATIVE [asset_id1m31, asset_name1m38, component_name1m35, lead_time_days1m59, part_name1m17, part_sku1m9, reserved_qty1m45, rul_hours1m53, stock_qty1m20]
${V10_Q4_SQL}`;

// ─── Captured Ontop SQL & IQ Plans (v1.1 — Ontop 5.5.0) ───────────────────────

const V11_Q1_SQL = `SELECT v1."asset_id" AS "asset_id1m34", v1."asset_name" AS "asset_name1m42", v4."customer_name" AS "customer_name1m18", v4."due_in_hours" AS "due_in_hours1m54", v6."full_name" AS "full_name1m69", v4."order_id" AS "order_id1m7", v2."part_sku" AS "part_sku1m10", v3."rul_hours" AS "rul_hours1m58", v3."spindle_vib_rms_mms" AS "spindle_vib_rms_mms1m81", v6."technician_id" AS "technician_id1m92", (v5."stock_qty" - v5."reserved_qty") AS "v0"
FROM "aas"."asset_shells" v1, "aas"."components_bom" v2, "telemetry"."asset_health_latest" v3, "mes"."production_orders" v4, "erp"."spare_parts" v5, "erp"."technicians" v6
WHERE ((POSITION(v1."asset_type" IN v6."certified_asset_types") > 0) AND (v3."rul_hours" < 80::DOUBLE PRECISION) AND CASE     WHEN v6."available" = TRUE THEN 'true'
    WHEN v6."available" = FALSE THEN 'false'
    ELSE NULL 
END = 'true' AND v1."asset_id" = v2."asset_id" AND v1."asset_id" = v3."asset_id" AND v1."asset_id" = v4."assigned_asset_id" AND v2."part_sku" = v5."part_sku")
ORDER BY v3."rul_hours" NULLS FIRST, v4."due_in_hours" NULLS FIRST`;

const V11_Q1_IQ = `ans1(assetId, assetName, rulHours, vibRms, orderId, customer, dueInHours, partSku, availStock, techId, techName)
CONSTRUCT [assetId, assetName, rulHours, vibRms, orderId, customer, dueInHours, partSku, availStock, techId, techName] [dueInHours/RDF(DOUBLE PRECISIONToTEXT(due_in_hours1m54),xsd:double), rulHours/RDF(DOUBLE PRECISIONToTEXT(rul_hours1m58),xsd:double), orderId/RDF(order_id1m7,xsd:string), availStock/RDF(BIGINTToTEXT(v0),xsd:integer), assetId/RDF(asset_id1m34,xsd:string), partSku/RDF(part_sku1m10,xsd:string), vibRms/RDF(DOUBLE PRECISIONToTEXT(spindle_vib_rms_mms1m81),xsd:double), assetName/RDF(asset_name1m42,xsd:string), techName/RDF(full_name1m69,xsd:string), techId/RDF(technician_id1m92,xsd:string), customer/RDF(customer_name1m18,xsd:string)]
   NATIVE [asset_id1m34, asset_name1m42, customer_name1m18, due_in_hours1m54, full_name1m69, order_id1m7, part_sku1m10, rul_hours1m58, spindle_vib_rms_mms1m81, technician_id1m92, v0]
${V11_Q1_SQL}`;

const V11_Q2_SQL = `SELECT v1."asset_id" AS "asset_id1m34", v1."asset_name" AS "asset_name1m42", v3."health_index" AS "health_index1m67", v1."line_id" AS "line_id1m8", v2."line_name" AS "line_name1m13", v3."risk_level" AS "risk_level1m22", v3."rul_hours" AS "rul_hours1m58", v3."spindle_vib_rms_mms" AS "spindle_vib_rms_mms1m81", v3."stator_temp_c" AS "stator_temp_c1m25", v1."status" AS "status1m76"
FROM "aas"."asset_shells" v1, "mes"."production_lines" v2, "telemetry"."asset_health_latest" v3
WHERE (v1."line_id" = v2."line_id" AND v1."asset_id" = v3."asset_id")
ORDER BY v3."rul_hours" NULLS FIRST`;

const V11_Q2_IQ = `ans1(lineName, assetId, assetName, status, rulHours, healthIndex, vibRms, statorTemp, riskLevel)
CONSTRUCT [lineName, assetId, assetName, status, rulHours, healthIndex, vibRms, statorTemp, riskLevel] [riskLevel/RDF(risk_level1m22,xsd:string), rulHours/RDF(DOUBLE PRECISIONToTEXT(rul_hours1m58),xsd:double), healthIndex/RDF(DOUBLE PRECISIONToTEXT(health_index1m67),xsd:double), statorTemp/RDF(DOUBLE PRECISIONToTEXT(stator_temp_c1m25),xsd:double), assetId/RDF(asset_id1m34,xsd:string), vibRms/RDF(DOUBLE PRECISIONToTEXT(spindle_vib_rms_mms1m81),xsd:double), assetName/RDF(asset_name1m42,xsd:string), lineName/RDF(line_name1m13,xsd:string), status/RDF(status1m76,xsd:string)]
   NATIVE [asset_id1m34, asset_name1m42, health_index1m67, line_id1m8, line_name1m13, risk_level1m22, rul_hours1m58, spindle_vib_rms_mms1m81, stator_temp_c1m25, status1m76]
${V11_Q2_SQL}`;

const V11_Q3_SQL = `SELECT v1."aas_file_name" AS "aas_file_name1m30", v1."asset_id" AS "asset_id1m34", v4."full_name" AS "full_name1m69", v1."manufacturer" AS "manufacturer1m55", v2."rul_hours" AS "rul_hours1m58", v1."serial_number" AS "serial_number1m29", v2."spindle_vib_rms_mms" AS "spindle_vib_rms_mms1m81", v2."stator_temp_c" AS "stator_temp_c1m25", v3."status" AS "status1m61", v3."technician_id" AS "technician_id1m2", v3."work_order_id" AS "work_order_id1m11"
FROM "aas"."asset_shells" v1
 JOIN 
"telemetry"."asset_health_latest" v2 ON (((v2."spindle_vib_rms_mms" >= 3.0::DOUBLE PRECISION) OR (v2."stator_temp_c" >= 70.0::DOUBLE PRECISION)) AND v1."asset_id" = v2."asset_id") 
 LEFT OUTER JOIN 
"mes"."maintenance_windows" v3
 JOIN 
"erp"."technicians" v4 ON v3."technician_id" = v4."technician_id"  ON v1."asset_id" = v3."asset_id" 
ORDER BY v2."spindle_vib_rms_mms" DESC NULLS LAST`;

const V11_Q3_IQ = `ans1(assetId, manufacturer, serialNumber, aasFile, vibRms, statorTemp, rulHours, workOrderId, woStatus, techName)
CONSTRUCT [assetId, manufacturer, serialNumber, aasFile, vibRms, statorTemp, rulHours, workOrderId, woStatus, techName] [serialNumber/RDF(serial_number1m29,xsd:string), techName/RDF(full_name1m69,IF_ELSE_NULL(IS_NOT_NULL(full_name1m69),xsd:string)), manufacturer/RDF(manufacturer1m55,xsd:string), rulHours/RDF(DOUBLE PRECISIONToTEXT(rul_hours1m58),xsd:double), assetId/RDF(asset_id1m34,xsd:string), statorTemp/RDF(DOUBLE PRECISIONToTEXT(stator_temp_c1m25),xsd:double), aasFile/RDF(aas_file_name1m30,xsd:string), woStatus/RDF(status1m61,IF_ELSE_NULL(IS_NOT_NULL(status1m61),xsd:string)), vibRms/RDF(DOUBLE PRECISIONToTEXT(spindle_vib_rms_mms1m81),xsd:double), workOrderId/RDF(work_order_id1m11,IF_ELSE_NULL(IS_NOT_NULL(work_order_id1m11),xsd:string))]
   NATIVE [aas_file_name1m30, asset_id1m34, full_name1m69, manufacturer1m55, rul_hours1m58, serial_number1m29, spindle_vib_rms_mms1m81, stator_temp_c1m25, status1m61, technician_id1m2, work_order_id1m11]
${V11_Q3_SQL}`;

const V11_Q4_SQL = `SELECT v1."asset_id" AS "asset_id1m34", v1."asset_name" AS "asset_name1m42", v2."component_name" AS "component_name1m38", v3."lead_time_days" AS "lead_time_days1m65", v3."part_name" AS "part_name1m19", v2."part_sku" AS "part_sku1m10", v3."reserved_qty" AS "reserved_qty1m50", v4."rul_hours" AS "rul_hours1m58", v3."stock_qty" AS "stock_qty1m23"
FROM "aas"."asset_shells" v1, "aas"."components_bom" v2, "erp"."spare_parts" v3, "telemetry"."asset_health_latest" v4
WHERE (((v3."stock_qty" - v3."reserved_qty") <= 0) AND v1."asset_id" = v2."asset_id" AND v2."part_sku" = v3."part_sku" AND v1."asset_id" = v4."asset_id")
ORDER BY v4."rul_hours" NULLS FIRST`;

const V11_Q4_IQ = `ans1(assetId, assetName, componentName, partSku, partName, stockQty, reservedQty, leadTimeDays, rulHours)
CONSTRUCT [assetId, assetName, componentName, partSku, partName, stockQty, reservedQty, leadTimeDays, rulHours] [rulHours/RDF(DOUBLE PRECISIONToTEXT(rul_hours1m58),xsd:double), partSku/RDF(part_sku1m10,xsd:string), assetId/RDF(asset_id1m34,xsd:string), stockQty/RDF(INTEGERToTEXT(stock_qty1m23),xsd:integer), reservedQty/RDF(INTEGERToTEXT(reserved_qty1m50),xsd:integer), assetName/RDF(asset_name1m42,xsd:string), componentName/RDF(component_name1m38,xsd:string), leadTimeDays/RDF(INTEGERToTEXT(lead_time_days1m65),xsd:integer), partName/RDF(part_name1m19,xsd:string)]
   NATIVE [asset_id1m34, asset_name1m42, component_name1m38, lead_time_days1m65, part_name1m19, part_sku1m10, reserved_qty1m50, rul_hours1m58, stock_qty1m23]
${V11_Q4_SQL}`;

const V11_Q5_SQL = `SELECT v1."asset_id" AS "asset_id1m34", v1."asset_name" AS "asset_name1m42", v2."carbon_factor_kg_per_kwh" AS "carbon_factor_kg_per_kwh1m68", v2."live_power_kw" AS "live_power_kw1m59", v2."meter_zone" AS "meter_zone1m21", v3."rul_hours" AS "rul_hours1m58", v2."shift_peak_power_kw" AS "shift_peak_power_kw1m46", v2."unit_carbon_kg_co2e" AS "unit_carbon_kg_co2e1m41"
FROM "aas"."asset_shells" v1, "aas_ext"."energy_carbon_meters" v2, "telemetry"."asset_health_latest" v3
WHERE (v1."asset_id" = v2."asset_id" AND v1."asset_id" = v3."asset_id")
ORDER BY v2."unit_carbon_kg_co2e" DESC NULLS LAST`;

const V11_Q5_IQ = `ans1(assetId, assetName, meterZone, livePowerKw, shiftPeakPowerKw, carbonFactor, unitCarbonKg, rulHours)
CONSTRUCT [assetId, assetName, meterZone, livePowerKw, shiftPeakPowerKw, carbonFactor, unitCarbonKg, rulHours] [livePowerKw/RDF(DOUBLE PRECISIONToTEXT(live_power_kw1m59),xsd:double), meterZone/RDF(meter_zone1m21,xsd:string), rulHours/RDF(DOUBLE PRECISIONToTEXT(rul_hours1m58),xsd:double), carbonFactor/RDF(DOUBLE PRECISIONToTEXT(carbon_factor_kg_per_kwh1m68),xsd:double), assetId/RDF(asset_id1m34,xsd:string), assetName/RDF(asset_name1m42,xsd:string), shiftPeakPowerKw/RDF(DOUBLE PRECISIONToTEXT(shift_peak_power_kw1m46),xsd:double), unitCarbonKg/RDF(DOUBLE PRECISIONToTEXT(unit_carbon_kg_co2e1m41),xsd:double)]
   NATIVE [asset_id1m34, asset_name1m42, carbon_factor_kg_per_kwh1m68, live_power_kw1m59, meter_zone1m21, rul_hours1m58, shift_peak_power_kw1m46, unit_carbon_kg_co2e1m41]
${V11_Q5_SQL}`;

export const COMPILED_IQ_PLANS: Record<string, Record<string, string>> = {
  'v1.0': {
    q1_closed_loop_risk: V10_Q1_IQ,
    q2_bottleneck_ranking: V10_Q2_IQ,
    q3_aas_nameplate_history: V10_Q3_IQ,
    q4_zero_stock_parts: V10_Q4_IQ,
  },
  'v1.1': {
    q1_closed_loop_risk: V11_Q1_IQ,
    q2_bottleneck_ranking: V11_Q2_IQ,
    q3_aas_nameplate_history: V11_Q3_IQ,
    q4_zero_stock_parts: V11_Q4_IQ,
    q5_v11_carbon_footprint: V11_Q5_IQ,
  },
};

function buildSpec(
  id: string,
  ontopSql: string,
  columns: string[],
  columnMap: ReadonlyArray<readonly [string, string]>,
): CompiledQuerySpec<Record<string, string | null>> {
  const preset = PRESET_BY_ID.get(id);
  if (!preset) {
    throw new Error(`Unknown preset query id: ${id}`);
  }
  return {
    id,
    title: preset.title,
    description: preset.description,
    minVersion: preset.requires_version,
    sparql: preset.sparql.trim(),
    ontopSql,
    executedSql: ontopSql,
    columns,
    decodeRow: makeColumnDecoder(columnMap),
  };
}

export const FACTORY_SEMANTIC_BUNDLES: readonly SemanticVersionBundle[] = [
  {
    version: 'v1.0',
    label: 'IEC 63278 AAS + SOSA + Brick + MES/ERP + PROV-O 基线本体 v1.0',
    ontologyTurtle: RAW_SEMANTIC_FILES.v10.ontology,
    mappingTurtle: RAW_SEMANTIC_FILES.v10.mapping,
    shaclTurtle: RAW_SEMANTIC_FILES.v10.shapes,
    ontologySha256: SEMANTIC_DIGESTS.v10.ontologySha256,
    mappingSha256: SEMANTIC_DIGESTS.v10.mappingSha256,
    ontopVersion: SEMANTIC_DIGESTS.v10.ontopVersion,
    validatedAt: VALIDATED_AT,
    queries: {
      q1_closed_loop_risk: buildSpec(
        'q1_closed_loop_risk',
        V10_Q1_SQL,
        [
          'assetId',
          'assetName',
          'rulHours',
          'vibRms',
          'orderId',
          'customer',
          'dueInHours',
          'partSku',
          'availStock',
          'techId',
          'techName',
        ],
        [
          ['assetId', 'asset_id1m31'],
          ['assetName', 'asset_name1m38'],
          ['rulHours', 'rul_hours1m53'],
          ['vibRms', 'spindle_vib_rms_mms1m74'],
          ['orderId', 'order_id1m6'],
          ['customer', 'customer_name1m16'],
          ['dueInHours', 'due_in_hours1m49'],
          ['partSku', 'part_sku1m9'],
          ['availStock', 'v0'],
          ['techId', 'technician_id1m84'],
          ['techName', 'full_name1m62'],
        ],
      ),
      q2_bottleneck_ranking: buildSpec(
        'q2_bottleneck_ranking',
        V10_Q2_SQL,
        [
          'lineName',
          'assetId',
          'assetName',
          'status',
          'rulHours',
          'healthIndex',
          'vibRms',
          'statorTemp',
          'riskLevel',
        ],
        [
          ['lineName', 'line_name1m11'],
          ['assetId', 'asset_id1m31'],
          ['assetName', 'asset_name1m38'],
          ['status', 'status1m69'],
          ['rulHours', 'rul_hours1m53'],
          ['healthIndex', 'health_index1m61'],
          ['vibRms', 'spindle_vib_rms_mms1m74'],
          ['statorTemp', 'stator_temp_c1m22'],
          ['riskLevel', 'risk_level1m19'],
        ],
      ),
      q3_aas_nameplate_history: buildSpec(
        'q3_aas_nameplate_history',
        V10_Q3_SQL,
        [
          'assetId',
          'manufacturer',
          'serialNumber',
          'aasFile',
          'vibRms',
          'statorTemp',
          'rulHours',
          'workOrderId',
          'woStatus',
          'techName',
        ],
        [
          ['assetId', 'asset_id1m31'],
          ['manufacturer', 'manufacturer1m50'],
          ['serialNumber', 'serial_number1m26'],
          ['aasFile', 'aas_file_name1m27'],
          ['vibRms', 'spindle_vib_rms_mms1m74'],
          ['statorTemp', 'stator_temp_c1m22'],
          ['rulHours', 'rul_hours1m53'],
          ['workOrderId', 'work_order_id1m10'],
          ['woStatus', 'status1m55'],
          ['techName', 'full_name1m62'],
        ],
      ),
      q4_zero_stock_parts: buildSpec(
        'q4_zero_stock_parts',
        V10_Q4_SQL,
        [
          'assetId',
          'assetName',
          'componentName',
          'partSku',
          'partName',
          'stockQty',
          'reservedQty',
          'leadTimeDays',
          'rulHours',
        ],
        [
          ['assetId', 'asset_id1m31'],
          ['assetName', 'asset_name1m38'],
          ['componentName', 'component_name1m35'],
          ['partSku', 'part_sku1m9'],
          ['partName', 'part_name1m17'],
          ['stockQty', 'stock_qty1m20'],
          ['reservedQty', 'reserved_qty1m45'],
          ['leadTimeDays', 'lead_time_days1m59'],
          ['rulHours', 'rul_hours1m53'],
        ],
      ),
    },
  },
  {
    version: 'v1.1',
    label: 'IEC 63278 AAS + ESG CarbonFootprintSubmodel 演化本体 v1.1',
    ontologyTurtle: RAW_SEMANTIC_FILES.v11.ontology,
    mappingTurtle: RAW_SEMANTIC_FILES.v11.mapping,
    shaclTurtle: RAW_SEMANTIC_FILES.v11.shapes,
    ontologySha256: SEMANTIC_DIGESTS.v11.ontologySha256,
    mappingSha256: SEMANTIC_DIGESTS.v11.mappingSha256,
    ontopVersion: SEMANTIC_DIGESTS.v11.ontopVersion,
    validatedAt: VALIDATED_AT,
    queries: {
      q1_closed_loop_risk: buildSpec(
        'q1_closed_loop_risk',
        V11_Q1_SQL,
        [
          'assetId',
          'assetName',
          'rulHours',
          'vibRms',
          'orderId',
          'customer',
          'dueInHours',
          'partSku',
          'availStock',
          'techId',
          'techName',
        ],
        [
          ['assetId', 'asset_id1m34'],
          ['assetName', 'asset_name1m42'],
          ['rulHours', 'rul_hours1m58'],
          ['vibRms', 'spindle_vib_rms_mms1m81'],
          ['orderId', 'order_id1m7'],
          ['customer', 'customer_name1m18'],
          ['dueInHours', 'due_in_hours1m54'],
          ['partSku', 'part_sku1m10'],
          ['availStock', 'v0'],
          ['techId', 'technician_id1m92'],
          ['techName', 'full_name1m69'],
        ],
      ),
      q2_bottleneck_ranking: buildSpec(
        'q2_bottleneck_ranking',
        V11_Q2_SQL,
        [
          'lineName',
          'assetId',
          'assetName',
          'status',
          'rulHours',
          'healthIndex',
          'vibRms',
          'statorTemp',
          'riskLevel',
        ],
        [
          ['lineName', 'line_name1m13'],
          ['assetId', 'asset_id1m34'],
          ['assetName', 'asset_name1m42'],
          ['status', 'status1m76'],
          ['rulHours', 'rul_hours1m58'],
          ['healthIndex', 'health_index1m67'],
          ['vibRms', 'spindle_vib_rms_mms1m81'],
          ['statorTemp', 'stator_temp_c1m25'],
          ['riskLevel', 'risk_level1m22'],
        ],
      ),
      q3_aas_nameplate_history: buildSpec(
        'q3_aas_nameplate_history',
        V11_Q3_SQL,
        [
          'assetId',
          'manufacturer',
          'serialNumber',
          'aasFile',
          'vibRms',
          'statorTemp',
          'rulHours',
          'workOrderId',
          'woStatus',
          'techName',
        ],
        [
          ['assetId', 'asset_id1m34'],
          ['manufacturer', 'manufacturer1m55'],
          ['serialNumber', 'serial_number1m29'],
          ['aasFile', 'aas_file_name1m30'],
          ['vibRms', 'spindle_vib_rms_mms1m81'],
          ['statorTemp', 'stator_temp_c1m25'],
          ['rulHours', 'rul_hours1m58'],
          ['workOrderId', 'work_order_id1m11'],
          ['woStatus', 'status1m61'],
          ['techName', 'full_name1m69'],
        ],
      ),
      q4_zero_stock_parts: buildSpec(
        'q4_zero_stock_parts',
        V11_Q4_SQL,
        [
          'assetId',
          'assetName',
          'componentName',
          'partSku',
          'partName',
          'stockQty',
          'reservedQty',
          'leadTimeDays',
          'rulHours',
        ],
        [
          ['assetId', 'asset_id1m34'],
          ['assetName', 'asset_name1m42'],
          ['componentName', 'component_name1m38'],
          ['partSku', 'part_sku1m10'],
          ['partName', 'part_name1m19'],
          ['stockQty', 'stock_qty1m23'],
          ['reservedQty', 'reserved_qty1m50'],
          ['leadTimeDays', 'lead_time_days1m65'],
          ['rulHours', 'rul_hours1m58'],
        ],
      ),
      q5_v11_carbon_footprint: buildSpec(
        'q5_v11_carbon_footprint',
        V11_Q5_SQL,
        [
          'assetId',
          'assetName',
          'meterZone',
          'livePowerKw',
          'shiftPeakPowerKw',
          'carbonFactor',
          'unitCarbonKg',
          'rulHours',
        ],
        [
          ['assetId', 'asset_id1m34'],
          ['assetName', 'asset_name1m42'],
          ['meterZone', 'meter_zone1m21'],
          ['livePowerKw', 'live_power_kw1m59'],
          ['shiftPeakPowerKw', 'shift_peak_power_kw1m46'],
          ['carbonFactor', 'carbon_factor_kg_per_kwh1m68'],
          ['unitCarbonKg', 'unit_carbon_kg_co2e1m41'],
          ['rulHours', 'rul_hours1m58'],
        ],
      ),
    },
  },
];

export function createFactorySemanticCatalog(initialVersion = 'v1.0'): SemanticCatalog {
  return createSemanticCatalog(FACTORY_SEMANTIC_BUNDLES, initialVersion);
}

function normalizeSparqlText(sparql: string): string {
  return sparql.replace(/\s+/g, ' ').trim();
}

const NORMALIZED_PRESET_INDEX = new Map<string, VkgPreset>(
  FACTORY_PRESETS.map((preset) => [normalizeSparqlText(preset.sparql), preset]),
);

export function resolvePresetQueryId(sparqlOrId: string): string | null {
  const trimmed = sparqlOrId.trim();
  if (PRESET_BY_ID.has(trimmed)) {
    return trimmed;
  }
  const normalized = normalizeSparqlText(trimmed);
  const direct = NORMALIZED_PRESET_INDEX.get(normalized);
  if (direct) {
    return direct.id;
  }
  return null;
}
