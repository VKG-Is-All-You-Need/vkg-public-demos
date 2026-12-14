/**
 * Authentic Ontop 5.5.0 Precompiled SQL Catalog for `demo-grid` (v1.0 & v1.1).
 *
 * Captured offline via native `ontop-5.5.0-cli` (`ontop`)
 * against live PostgreSQL `127.0.0.1:19103/grid_vkg` using read-only role `ontop_ro`
 * at `2026-12-02T06:14:18.264232+00:00`.
 *
 * Every `ontopSql` and `iqPlan` string below is 100% verbatim Ontop output; zero hand-written SQL.
 */

export type SemanticVersion = 'v1.0' | 'v1.1';
export type XsdColumnType = 'xsd:string' | 'xsd:integer' | 'xsd:double' | 'xsd:boolean';

export interface CompiledColumnBinding {
  readonly variable: string;
  readonly sqlAlias: string;
  readonly datatype: XsdColumnType;
}

export interface SemanticArtifactHashes {
  readonly version: SemanticVersion;
  readonly ontologySha256: string;
  readonly mappingSha256: string;
  readonly shapesSha256: string;
}

export interface CompiledOntopQuery {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly minVersion: SemanticVersion;
  readonly act: number;
  readonly version: SemanticVersion;
  readonly sparql: string;
  readonly isEmptyPlan: boolean;
  readonly ontopSql: string;
  readonly iqPlan: string;
  readonly columns: readonly string[];
  readonly columnBindings: readonly CompiledColumnBinding[];
  readonly schemasTouched: readonly string[];
  readonly tablesTouched: readonly string[];
  readonly capturedBy: 'ontop-5.5.0-cli';
  readonly capturedAt: string;
  readonly ontologySha256: string;
  readonly mappingSha256: string;
  readonly shapesSha256: string;
}

export const ONTOP_CAPTURE_META = {
  capturedBy: "ontop-5.5.0-cli",
  capturedAt: "2026-12-02T06:14:18.264232+00:00",
  semanticArtifacts: {
    'v1.0': {
      version: 'v1.0' as const,
      ontologySha256: "3ac1737019a4e3eaa2e13305fb820d6720d58790beeee6cdee89255f0cf75599",
      mappingSha256: "8b51cc0870b0b861e197f473e4ae27906aa8d91daa4dc70b8074233071b9d445",
      shapesSha256: "549f4d74babd4da562396f5cf2e6df9541223a9747204c578ede141f78429706",
    },
    'v1.1': {
      version: 'v1.1' as const,
      ontologySha256: "3baa2817dfe5734a83071186f7d1d86c75857f9b43475987fd8bc85810437237",
      mappingSha256: "8f9fc963e99956244a63a7249920263cf236e8662d56fd3cfd7cdf95a95ce652",
      shapesSha256: "80ff0f667b38b6b8caa722ba2c916efe8028cff2aeb72d1fdbdc63dd84b9acc6",
    },
  },
} as const satisfies {
  capturedBy: 'ontop-5.5.0-cli';
  capturedAt: string;
  semanticArtifacts: Record<SemanticVersion, SemanticArtifactHashes>;
};

export const COMPILED_QUERY_CATALOG: readonly CompiledOntopQuery[] = [
  {
    "id": "critical_line_impact",
    "title": "过载/跳闸线路与下游一级负荷影响追踪",
    "description": "跨 Schema 虚拟查询：pms.lines × scada.line_telemetry × pms.buses × scada.bus_telemetry",
    "minVersion": "v1.0",
    "act": 1,
    "version": "v1.0",
    "sparql": "PREFIX cim: <http://iec.ch/TC57/CIM100#>\nPREFIX grid: <http://vkg.demo/grid#>\n\nSELECT ?lineName ?lineStatus ?loading ?toBusName ?customer ?loadTier ?vmPu ?energized\nWHERE {\n  ?line a cim:ACLineSegment ;\n        cim:IdentifiedObject.name ?lineName ;\n        grid:loadingPercent ?loading ;\n        grid:lineStatus ?lineStatus ;\n        grid:toBus ?bus .\n  ?bus cim:IdentifiedObject.name ?toBusName ;\n       grid:customerName ?customer ;\n       grid:loadTier ?loadTier ;\n       grid:voltagePu ?vmPu ;\n       grid:isEnergized ?energized .\n  FILTER (?loadTier = 1 || ?loading >= 70.0 || ?lineStatus = \"FAULT_TRIP\" || ?energized = false)\n}\nORDER BY ?energized DESC(?loading) ?vmPu\nLIMIT 20",
    "isEmptyPlan": false,
    "ontopSql": "SELECT v3.\"customer_name\" AS \"customer_name1m51\", v4.\"is_energized\" AS \"is_energized1m57\", v1.\"line_id\" AS \"line_id1m36\", v2.\"line_status\" AS \"line_status1m61\", v3.\"load_tier\" AS \"load_tier1m40\", v2.\"loading_percent\" AS \"loading_percent1m36\", v1.\"name\" AS \"name8m35\", v3.\"name\" AS \"name8m5\", v1.\"to_bus_id\" AS \"to_bus_id1m2\", v4.\"vm_pu\" AS \"vm_pu1m26\"\nFROM \"pms\".\"lines\" v1, \"scada\".\"line_telemetry\" v2, \"pms\".\"buses\" v3, \"scada\".\"bus_telemetry\" v4\nWHERE ((v4.\"is_energized\" = FALSE OR (v3.\"load_tier\" = 1) OR (v2.\"loading_percent\" >= 70.0::DOUBLE PRECISION) OR (v2.\"line_status\" = 'FAULT_TRIP')) AND v1.\"line_id\" = v2.\"line_id\" AND v1.\"to_bus_id\" = v3.\"bus_id\" AND v1.\"to_bus_id\" = v4.\"bus_id\")\nORDER BY v4.\"is_energized\" NULLS FIRST, v2.\"loading_percent\" DESC NULLS LAST, v4.\"vm_pu\" NULLS FIRST\nLIMIT 20",
    "iqPlan": "ans1(lineName, lineStatus, loading, toBusName, customer, loadTier, vmPu, energized)\nCONSTRUCT [lineName, lineStatus, loading, toBusName, customer, loadTier, vmPu, energized] [lineStatus/RDF(line_status1m61,xsd:string), toBusName/RDF(name8m5,xsd:string), loadTier/RDF(INTEGERToTEXT(load_tier1m40),xsd:integer), lineName/RDF(name8m35,xsd:string), energized/RDF(booleanLexicalNorm(is_energized1m57),xsd:boolean), vmPu/RDF(DOUBLE PRECISIONToTEXT(vm_pu1m26),xsd:double), loading/RDF(DOUBLE PRECISIONToTEXT(loading_percent1m36),xsd:double), customer/RDF(customer_name1m51,xsd:string)]\n   NATIVE [customer_name1m51, is_energized1m57, line_id1m36, line_status1m61, load_tier1m40, loading_percent1m36, name8m35, name8m5, to_bus_id1m2, vm_pu1m26]\nSELECT v3.\"customer_name\" AS \"customer_name1m51\", v4.\"is_energized\" AS \"is_energized1m57\", v1.\"line_id\" AS \"line_id1m36\", v2.\"line_status\" AS \"line_status1m61\", v3.\"load_tier\" AS \"load_tier1m40\", v2.\"loading_percent\" AS \"loading_percent1m36\", v1.\"name\" AS \"name8m35\", v3.\"name\" AS \"name8m5\", v1.\"to_bus_id\" AS \"to_bus_id1m2\", v4.\"vm_pu\" AS \"vm_pu1m26\"\nFROM \"pms\".\"lines\" v1, \"scada\".\"line_telemetry\" v2, \"pms\".\"buses\" v3, \"scada\".\"bus_telemetry\" v4\nWHERE ((v4.\"is_energized\" = FALSE OR (v3.\"load_tier\" = 1) OR (v2.\"loading_percent\" >= 70.0::DOUBLE PRECISION) OR (v2.\"line_status\" = 'FAULT_TRIP')) AND v1.\"line_id\" = v2.\"line_id\" AND v1.\"to_bus_id\" = v3.\"bus_id\" AND v1.\"to_bus_id\" = v4.\"bus_id\")\nORDER BY v4.\"is_energized\" NULLS FIRST, v2.\"loading_percent\" DESC NULLS LAST, v4.\"vm_pu\" NULLS FIRST\nLIMIT 20",
    "columns": [
      "lineName",
      "lineStatus",
      "loading",
      "toBusName",
      "customer",
      "loadTier",
      "vmPu",
      "energized"
    ],
    "columnBindings": [
      {
        "variable": "lineName",
        "sqlAlias": "name8m35",
        "datatype": "xsd:string"
      },
      {
        "variable": "lineStatus",
        "sqlAlias": "line_status1m61",
        "datatype": "xsd:string"
      },
      {
        "variable": "loading",
        "sqlAlias": "loading_percent1m36",
        "datatype": "xsd:double"
      },
      {
        "variable": "toBusName",
        "sqlAlias": "name8m5",
        "datatype": "xsd:string"
      },
      {
        "variable": "customer",
        "sqlAlias": "customer_name1m51",
        "datatype": "xsd:string"
      },
      {
        "variable": "loadTier",
        "sqlAlias": "load_tier1m40",
        "datatype": "xsd:integer"
      },
      {
        "variable": "vmPu",
        "sqlAlias": "vm_pu1m26",
        "datatype": "xsd:double"
      },
      {
        "variable": "energized",
        "sqlAlias": "is_energized1m57",
        "datatype": "xsd:boolean"
      }
    ],
    "schemasTouched": [
      "pms",
      "scada"
    ],
    "tablesTouched": [
      "pms.lines",
      "scada.line_telemetry",
      "pms.buses",
      "scada.bus_telemetry"
    ],
    "capturedBy": "ontop-5.5.0-cli",
    "capturedAt": "2026-12-02T06:14:18.264232+00:00",
    "ontologySha256": "3ac1737019a4e3eaa2e13305fb820d6720d58790beeee6cdee89255f0cf75599",
    "mappingSha256": "8b51cc0870b0b861e197f473e4ae27906aa8d91daa4dc70b8074233071b9d445",
    "shapesSha256": "549f4d74babd4da562396f5cf2e6df9541223a9747204c578ede141f78429706"
  },
  {
    "id": "tie_transfer_erp_check",
    "title": "可用联络转供开关与 ERP 班组/备件联合核查",
    "description": "跨 Schema 虚拟查询：pms.lines × scada.line_telemetry × pms.buses × erp.crews × erp.spare_parts",
    "minVersion": "v1.0",
    "act": 1,
    "version": "v1.0",
    "sparql": "PREFIX cim: <http://iec.ch/TC57/CIM100#>\nPREFIX grid: <http://vkg.demo/grid#>\n\nSELECT ?tieName ?fromBusName ?toBusName ?crewName ?qualification ?etaMin ?partName ?stockQty\nWHERE {\n  ?tie a cim:ACLineSegment ;\n       cim:IdentifiedObject.name ?tieName ;\n       grid:isTieSwitch true ;\n       grid:isClosed false ;\n       grid:fromBus ?fb ;\n       grid:toBus ?tb .\n  ?fb cim:IdentifiedObject.name ?fromBusName .\n  ?tb cim:IdentifiedObject.name ?toBusName .\n  ?crew a cim:Crew ;\n        cim:IdentifiedObject.name ?crewName ;\n        grid:qualification ?qualification ;\n        grid:onDuty true ;\n        grid:available true ;\n        grid:etaMinutes ?etaMin .\n  ?part a grid:SparePart ;\n        cim:IdentifiedObject.name ?partName ;\n        grid:stockQty ?stockQty .\n  FILTER (?stockQty > 0)\n}\nORDER BY ?tieName ?etaMin\nLIMIT 24",
    "isEmptyPlan": false,
    "ontopSql": "SELECT v5.\"available\" AS \"available1m49\", v5.\"eta_minutes\" AS \"eta_minutes1m21\", v1.\"from_bus_id\" AS \"from_bus_id1m7\", v2.\"is_closed\" AS \"is_closed1m47\", v1.\"is_tie_switch\" AS \"is_tie_switch1m50\", v1.\"line_id\" AS \"line_id1m50\", v4.\"name\" AS \"name8m15\", v5.\"name\" AS \"name8m25\", v1.\"name\" AS \"name8m35\", v6.\"name\" AS \"name8m38\", v3.\"name\" AS \"name8m5\", v5.\"on_duty\" AS \"on_duty1m34\", v5.\"qualification\" AS \"qualification1m18\", v6.\"stock_qty\" AS \"stock_qty1m23\", v1.\"to_bus_id\" AS \"to_bus_id1m2\"\nFROM \"pms\".\"lines\" v1, \"scada\".\"line_telemetry\" v2, \"pms\".\"buses\" v3, \"pms\".\"buses\" v4, \"erp\".\"crews\" v5, \"erp\".\"spare_parts\" v6\nWHERE ((v6.\"stock_qty\" > 0) AND CASE     WHEN v1.\"is_tie_switch\" = TRUE THEN 'true'\n    WHEN v1.\"is_tie_switch\" = FALSE THEN 'false'\n    ELSE NULL \nEND = 'true' AND CASE     WHEN v2.\"is_closed\" = TRUE THEN 'true'\n    WHEN v2.\"is_closed\" = FALSE THEN 'false'\n    ELSE NULL \nEND = 'false' AND CASE     WHEN v5.\"on_duty\" = TRUE THEN 'true'\n    WHEN v5.\"on_duty\" = FALSE THEN 'false'\n    ELSE NULL \nEND = 'true' AND CASE     WHEN v5.\"available\" = TRUE THEN 'true'\n    WHEN v5.\"available\" = FALSE THEN 'false'\n    ELSE NULL \nEND = 'true' AND v1.\"line_id\" = v2.\"line_id\" AND v1.\"from_bus_id\" = v3.\"bus_id\" AND v1.\"to_bus_id\" = v4.\"bus_id\")\nORDER BY v1.\"name\" NULLS FIRST, v5.\"eta_minutes\" NULLS FIRST\nLIMIT 24",
    "iqPlan": "ans1(tieName, fromBusName, toBusName, crewName, qualification, etaMin, partName, stockQty)\nCONSTRUCT [tieName, fromBusName, toBusName, crewName, qualification, etaMin, partName, stockQty] [stockQty/RDF(INTEGERToTEXT(stock_qty1m23),xsd:integer), tieName/RDF(name8m35,xsd:string), etaMin/RDF(INTEGERToTEXT(eta_minutes1m21),xsd:integer), crewName/RDF(name8m25,xsd:string), partName/RDF(name8m38,xsd:string), toBusName/RDF(name8m15,xsd:string), qualification/RDF(qualification1m18,xsd:string), fromBusName/RDF(name8m5,xsd:string)]\n   NATIVE [available1m49, eta_minutes1m21, from_bus_id1m7, is_closed1m47, is_tie_switch1m50, line_id1m50, name8m15, name8m25, name8m35, name8m38, name8m5, on_duty1m34, qualification1m18, stock_qty1m23, to_bus_id1m2]\nSELECT v5.\"available\" AS \"available1m49\", v5.\"eta_minutes\" AS \"eta_minutes1m21\", v1.\"from_bus_id\" AS \"from_bus_id1m7\", v2.\"is_closed\" AS \"is_closed1m47\", v1.\"is_tie_switch\" AS \"is_tie_switch1m50\", v1.\"line_id\" AS \"line_id1m50\", v4.\"name\" AS \"name8m15\", v5.\"name\" AS \"name8m25\", v1.\"name\" AS \"name8m35\", v6.\"name\" AS \"name8m38\", v3.\"name\" AS \"name8m5\", v5.\"on_duty\" AS \"on_duty1m34\", v5.\"qualification\" AS \"qualification1m18\", v6.\"stock_qty\" AS \"stock_qty1m23\", v1.\"to_bus_id\" AS \"to_bus_id1m2\"\nFROM \"pms\".\"lines\" v1, \"scada\".\"line_telemetry\" v2, \"pms\".\"buses\" v3, \"pms\".\"buses\" v4, \"erp\".\"crews\" v5, \"erp\".\"spare_parts\" v6\nWHERE ((v6.\"stock_qty\" > 0) AND CASE     WHEN v1.\"is_tie_switch\" = TRUE THEN 'true'\n    WHEN v1.\"is_tie_switch\" = FALSE THEN 'false'\n    ELSE NULL \nEND = 'true' AND CASE     WHEN v2.\"is_closed\" = TRUE THEN 'true'\n    WHEN v2.\"is_closed\" = FALSE THEN 'false'\n    ELSE NULL \nEND = 'false' AND CASE     WHEN v5.\"on_duty\" = TRUE THEN 'true'\n    WHEN v5.\"on_duty\" = FALSE THEN 'false'\n    ELSE NULL \nEND = 'true' AND CASE     WHEN v5.\"available\" = TRUE THEN 'true'\n    WHEN v5.\"available\" = FALSE THEN 'false'\n    ELSE NULL \nEND = 'true' AND v1.\"line_id\" = v2.\"line_id\" AND v1.\"from_bus_id\" = v3.\"bus_id\" AND v1.\"to_bus_id\" = v4.\"bus_id\")\nORDER BY v1.\"name\" NULLS FIRST, v5.\"eta_minutes\" NULLS FIRST\nLIMIT 24",
    "columns": [
      "tieName",
      "fromBusName",
      "toBusName",
      "crewName",
      "qualification",
      "etaMin",
      "partName",
      "stockQty"
    ],
    "columnBindings": [
      {
        "variable": "tieName",
        "sqlAlias": "name8m35",
        "datatype": "xsd:string"
      },
      {
        "variable": "fromBusName",
        "sqlAlias": "name8m5",
        "datatype": "xsd:string"
      },
      {
        "variable": "toBusName",
        "sqlAlias": "name8m15",
        "datatype": "xsd:string"
      },
      {
        "variable": "crewName",
        "sqlAlias": "name8m25",
        "datatype": "xsd:string"
      },
      {
        "variable": "qualification",
        "sqlAlias": "qualification1m18",
        "datatype": "xsd:string"
      },
      {
        "variable": "etaMin",
        "sqlAlias": "eta_minutes1m21",
        "datatype": "xsd:integer"
      },
      {
        "variable": "partName",
        "sqlAlias": "name8m38",
        "datatype": "xsd:string"
      },
      {
        "variable": "stockQty",
        "sqlAlias": "stock_qty1m23",
        "datatype": "xsd:integer"
      }
    ],
    "schemasTouched": [
      "pms",
      "scada",
      "erp"
    ],
    "tablesTouched": [
      "pms.lines",
      "scada.line_telemetry",
      "pms.buses",
      "erp.crews",
      "erp.spare_parts"
    ],
    "capturedBy": "ontop-5.5.0-cli",
    "capturedAt": "2026-12-02T06:14:18.264232+00:00",
    "ontologySha256": "3ac1737019a4e3eaa2e13305fb820d6720d58790beeee6cdee89255f0cf75599",
    "mappingSha256": "8b51cc0870b0b861e197f473e4ae27906aa8d91daa4dc70b8074233071b9d445",
    "shapesSha256": "549f4d74babd4da562396f5cf2e6df9541223a9747204c578ede141f78429706"
  },
  {
    "id": "voltage_risk_ranking",
    "title": "高风险电压越限与可中断负荷母线排行",
    "description": "跨 Schema 虚拟查询：pms.buses × scada.bus_telemetry",
    "minVersion": "v1.0",
    "act": 1,
    "version": "v1.0",
    "sparql": "PREFIX cim: <http://iec.ch/TC57/CIM100#>\nPREFIX grid: <http://vkg.demo/grid#>\n\nSELECT ?busName ?feederZone ?customer ?loadTier ?vmPu ?voltageStatus ?activeMw ?curtailableMw\nWHERE {\n  ?bus a cim:ConnectivityNode ;\n       cim:IdentifiedObject.name ?busName ;\n       grid:feederZone ?feederZone ;\n       grid:customerName ?customer ;\n       grid:loadTier ?loadTier ;\n       grid:voltagePu ?vmPu ;\n       grid:voltageStatus ?voltageStatus ;\n       grid:activePowerMw ?activeMw ;\n       grid:curtailableMw ?curtailableMw .\n  FILTER (?loadTier > 0)\n}\nORDER BY ?vmPu DESC(?curtailableMw)\nLIMIT 15",
    "isEmptyPlan": false,
    "ontopSql": "SELECT v1.\"bus_id\" AS \"bus_id1m70\", v1.\"curtailable_mw\" AS \"curtailable_mw1m33\", v1.\"customer_name\" AS \"customer_name1m51\", v1.\"feeder_zone\" AS \"feeder_zone1m54\", v1.\"load_tier\" AS \"load_tier1m40\", v1.\"name\" AS \"name8m35\", v2.\"p_mw\" AS \"p_mw1m11\", v2.\"vm_pu\" AS \"vm_pu1m26\", v2.\"voltage_status\" AS \"voltage_status1m31\"\nFROM \"pms\".\"buses\" v1, \"scada\".\"bus_telemetry\" v2\nWHERE ((v1.\"load_tier\" > 0) AND v1.\"bus_id\" = v2.\"bus_id\")\nORDER BY v2.\"vm_pu\" NULLS FIRST, v1.\"curtailable_mw\" DESC NULLS LAST\nLIMIT 15",
    "iqPlan": "ans1(busName, feederZone, customer, loadTier, vmPu, voltageStatus, activeMw, curtailableMw)\nCONSTRUCT [busName, feederZone, customer, loadTier, vmPu, voltageStatus, activeMw, curtailableMw] [feederZone/RDF(feeder_zone1m54,xsd:string), curtailableMw/RDF(DOUBLE PRECISIONToTEXT(curtailable_mw1m33),xsd:double), busName/RDF(name8m35,xsd:string), loadTier/RDF(INTEGERToTEXT(load_tier1m40),xsd:integer), vmPu/RDF(DOUBLE PRECISIONToTEXT(vm_pu1m26),xsd:double), activeMw/RDF(DOUBLE PRECISIONToTEXT(p_mw1m11),xsd:double), voltageStatus/RDF(voltage_status1m31,xsd:string), customer/RDF(customer_name1m51,xsd:string)]\n   NATIVE [bus_id1m70, curtailable_mw1m33, customer_name1m51, feeder_zone1m54, load_tier1m40, name8m35, p_mw1m11, vm_pu1m26, voltage_status1m31]\nSELECT v1.\"bus_id\" AS \"bus_id1m70\", v1.\"curtailable_mw\" AS \"curtailable_mw1m33\", v1.\"customer_name\" AS \"customer_name1m51\", v1.\"feeder_zone\" AS \"feeder_zone1m54\", v1.\"load_tier\" AS \"load_tier1m40\", v1.\"name\" AS \"name8m35\", v2.\"p_mw\" AS \"p_mw1m11\", v2.\"vm_pu\" AS \"vm_pu1m26\", v2.\"voltage_status\" AS \"voltage_status1m31\"\nFROM \"pms\".\"buses\" v1, \"scada\".\"bus_telemetry\" v2\nWHERE ((v1.\"load_tier\" > 0) AND v1.\"bus_id\" = v2.\"bus_id\")\nORDER BY v2.\"vm_pu\" NULLS FIRST, v1.\"curtailable_mw\" DESC NULLS LAST\nLIMIT 15",
    "columns": [
      "busName",
      "feederZone",
      "customer",
      "loadTier",
      "vmPu",
      "voltageStatus",
      "activeMw",
      "curtailableMw"
    ],
    "columnBindings": [
      {
        "variable": "busName",
        "sqlAlias": "name8m35",
        "datatype": "xsd:string"
      },
      {
        "variable": "feederZone",
        "sqlAlias": "feeder_zone1m54",
        "datatype": "xsd:string"
      },
      {
        "variable": "customer",
        "sqlAlias": "customer_name1m51",
        "datatype": "xsd:string"
      },
      {
        "variable": "loadTier",
        "sqlAlias": "load_tier1m40",
        "datatype": "xsd:integer"
      },
      {
        "variable": "vmPu",
        "sqlAlias": "vm_pu1m26",
        "datatype": "xsd:double"
      },
      {
        "variable": "voltageStatus",
        "sqlAlias": "voltage_status1m31",
        "datatype": "xsd:string"
      },
      {
        "variable": "activeMw",
        "sqlAlias": "p_mw1m11",
        "datatype": "xsd:double"
      },
      {
        "variable": "curtailableMw",
        "sqlAlias": "curtailable_mw1m33",
        "datatype": "xsd:double"
      }
    ],
    "schemasTouched": [
      "pms",
      "scada"
    ],
    "tablesTouched": [
      "pms.buses",
      "scada.bus_telemetry"
    ],
    "capturedBy": "ontop-5.5.0-cli",
    "capturedAt": "2026-12-02T06:14:18.264232+00:00",
    "ontologySha256": "3ac1737019a4e3eaa2e13305fb820d6720d58790beeee6cdee89255f0cf75599",
    "mappingSha256": "8b51cc0870b0b861e197f473e4ae27906aa8d91daa4dc70b8074233071b9d445",
    "shapesSha256": "549f4d74babd4da562396f5cf2e6df9541223a9747204c578ede141f78429706"
  },
  {
    "id": "workorder_and_grid_status",
    "title": "运维工单、班组资质与目标线路实时负载联合视图",
    "description": "跨 Schema 虚拟查询：erp.work_orders × erp.crews × erp.spare_parts × pms.lines × scada.line_telemetry",
    "minVersion": "v1.0",
    "act": 2,
    "version": "v1.0",
    "sparql": "PREFIX cim: <http://iec.ch/TC57/CIM100#>\nPREFIX grid: <http://vkg.demo/grid#>\n\nSELECT ?orderId ?priority ?orderStatus ?lineName ?lineStatus ?loading ?crewName ?partName ?partQty\nWHERE {\n  ?wo a cim:Work ;\n      cim:IdentifiedObject.mRID ?orderId ;\n      grid:priority ?priority ;\n      grid:orderStatus ?orderStatus ;\n      grid:targetsLine ?line ;\n      grid:assignedCrew ?crew ;\n      grid:usesSparePart ?part ;\n      grid:partQty ?partQty .\n  ?line cim:IdentifiedObject.name ?lineName ;\n        grid:lineStatus ?lineStatus ;\n        grid:loadingPercent ?loading .\n  ?crew cim:IdentifiedObject.name ?crewName .\n  ?part cim:IdentifiedObject.name ?partName .\n}\nORDER BY ?priority ?orderId",
    "isEmptyPlan": false,
    "ontopSql": "SELECT v1.\"order_id\" AS \"cim_mrid10m17\", v1.\"crew_id\" AS \"crew_id1m3\", v3.\"line_status\" AS \"line_status1m61\", v3.\"loading_percent\" AS \"loading_percent1m36\", v5.\"name\" AS \"name8m15\", v2.\"name\" AS \"name8m35\", v4.\"name\" AS \"name8m4\", v1.\"part_id\" AS \"part_id1m5\", v1.\"part_qty\" AS \"part_qty1m30\", v1.\"priority\" AS \"priority1m15\", v1.\"status\" AS \"status1m10\", v1.\"target_line_id\" AS \"target_line_id1m6\"\nFROM \"erp\".\"work_orders\" v1, \"pms\".\"lines\" v2, \"scada\".\"line_telemetry\" v3, \"erp\".\"crews\" v4, \"erp\".\"spare_parts\" v5\nWHERE (v1.\"target_line_id\" = v2.\"line_id\" AND v1.\"target_line_id\" = v3.\"line_id\" AND v1.\"crew_id\" = v4.\"crew_id\" AND v1.\"part_id\" = v5.\"part_id\")\nORDER BY v1.\"priority\" NULLS FIRST, v1.\"order_id\" NULLS FIRST",
    "iqPlan": "ans1(orderId, priority, orderStatus, lineName, lineStatus, loading, crewName, partName, partQty)\nCONSTRUCT [orderId, priority, orderStatus, lineName, lineStatus, loading, crewName, partName, partQty] [orderId/RDF(cim_mrid10m17,xsd:string), orderStatus/RDF(status1m10,xsd:string), lineName/RDF(name8m35,xsd:string), crewName/RDF(name8m4,xsd:string), priority/RDF(priority1m15,xsd:string), loading/RDF(DOUBLE PRECISIONToTEXT(loading_percent1m36),xsd:double), partName/RDF(name8m15,xsd:string), lineStatus/RDF(line_status1m61,xsd:string), partQty/RDF(INTEGERToTEXT(part_qty1m30),xsd:integer)]\n   NATIVE [cim_mrid10m17, crew_id1m3, line_status1m61, loading_percent1m36, name8m15, name8m35, name8m4, part_id1m5, part_qty1m30, priority1m15, status1m10, target_line_id1m6]\nSELECT v1.\"order_id\" AS \"cim_mrid10m17\", v1.\"crew_id\" AS \"crew_id1m3\", v3.\"line_status\" AS \"line_status1m61\", v3.\"loading_percent\" AS \"loading_percent1m36\", v5.\"name\" AS \"name8m15\", v2.\"name\" AS \"name8m35\", v4.\"name\" AS \"name8m4\", v1.\"part_id\" AS \"part_id1m5\", v1.\"part_qty\" AS \"part_qty1m30\", v1.\"priority\" AS \"priority1m15\", v1.\"status\" AS \"status1m10\", v1.\"target_line_id\" AS \"target_line_id1m6\"\nFROM \"erp\".\"work_orders\" v1, \"pms\".\"lines\" v2, \"scada\".\"line_telemetry\" v3, \"erp\".\"crews\" v4, \"erp\".\"spare_parts\" v5\nWHERE (v1.\"target_line_id\" = v2.\"line_id\" AND v1.\"target_line_id\" = v3.\"line_id\" AND v1.\"crew_id\" = v4.\"crew_id\" AND v1.\"part_id\" = v5.\"part_id\")\nORDER BY v1.\"priority\" NULLS FIRST, v1.\"order_id\" NULLS FIRST",
    "columns": [
      "orderId",
      "priority",
      "orderStatus",
      "lineName",
      "lineStatus",
      "loading",
      "crewName",
      "partName",
      "partQty"
    ],
    "columnBindings": [
      {
        "variable": "orderId",
        "sqlAlias": "cim_mrid10m17",
        "datatype": "xsd:string"
      },
      {
        "variable": "priority",
        "sqlAlias": "priority1m15",
        "datatype": "xsd:string"
      },
      {
        "variable": "orderStatus",
        "sqlAlias": "status1m10",
        "datatype": "xsd:string"
      },
      {
        "variable": "lineName",
        "sqlAlias": "name8m35",
        "datatype": "xsd:string"
      },
      {
        "variable": "lineStatus",
        "sqlAlias": "line_status1m61",
        "datatype": "xsd:string"
      },
      {
        "variable": "loading",
        "sqlAlias": "loading_percent1m36",
        "datatype": "xsd:double"
      },
      {
        "variable": "crewName",
        "sqlAlias": "name8m4",
        "datatype": "xsd:string"
      },
      {
        "variable": "partName",
        "sqlAlias": "name8m15",
        "datatype": "xsd:string"
      },
      {
        "variable": "partQty",
        "sqlAlias": "part_qty1m30",
        "datatype": "xsd:integer"
      }
    ],
    "schemasTouched": [
      "erp",
      "pms",
      "scada"
    ],
    "tablesTouched": [
      "erp.work_orders",
      "pms.lines",
      "scada.line_telemetry",
      "erp.crews",
      "erp.spare_parts"
    ],
    "capturedBy": "ontop-5.5.0-cli",
    "capturedAt": "2026-12-02T06:14:18.264232+00:00",
    "ontologySha256": "3ac1737019a4e3eaa2e13305fb820d6720d58790beeee6cdee89255f0cf75599",
    "mappingSha256": "8b51cc0870b0b861e197f473e4ae27906aa8d91daa4dc70b8074233071b9d445",
    "shapesSha256": "549f4d74babd4da562396f5cf2e6df9541223a9747204c578ede141f78429706"
  },
  {
    "id": "v2g_charging_hubs_v11",
    "title": "[v1.1 演化] V2G 光储充站点与并网母线电压联合查询",
    "description": "跨 Schema 虚拟查询：der.v2g_charging_hubs × pms.buses × scada.bus_telemetry（需 v1.1 本体）",
    "minVersion": "v1.1",
    "act": 3,
    "version": "v1.0",
    "sparql": "PREFIX cim: <http://iec.ch/TC57/CIM100#>\nPREFIX grid: <http://vkg.demo/grid#>\n\nSELECT ?hubId ?hubName ?socPct ?maxDischargeMw ?currentDischargeMw ?hubStatus ?busName ?customer ?vmPu\nWHERE {\n  ?hub a cim:V2GChargingHub ;\n       cim:IdentifiedObject.mRID ?hubId ;\n       cim:IdentifiedObject.name ?hubName ;\n       grid:socPercent ?socPct ;\n       grid:maxDischargeMw ?maxDischargeMw ;\n       grid:currentDischargeMw ?currentDischargeMw ;\n       grid:hubStatus ?hubStatus ;\n       grid:connectedBus ?bus .\n  ?bus cim:IdentifiedObject.name ?busName ;\n       grid:customerName ?customer ;\n       grid:voltagePu ?vmPu .\n}\nORDER BY DESC(?socPct)",
    "isEmptyPlan": true,
    "ontopSql": "ans1(hubId, hubName, socPct, maxDischargeMw, currentDischargeMw, hubStatus, busName, customer, vmPu)\nEMPTY [hubId, hubName, socPct, maxDischargeMw, currentDischargeMw, hubStatus, busName, customer, vmPu]",
    "iqPlan": "ans1(hubId, hubName, socPct, maxDischargeMw, currentDischargeMw, hubStatus, busName, customer, vmPu)\nEMPTY [hubId, hubName, socPct, maxDischargeMw, currentDischargeMw, hubStatus, busName, customer, vmPu]",
    "columns": [
      "hubId",
      "hubName",
      "socPct",
      "maxDischargeMw",
      "currentDischargeMw",
      "hubStatus",
      "busName",
      "customer",
      "vmPu"
    ],
    "columnBindings": [],
    "schemasTouched": [],
    "tablesTouched": [],
    "capturedBy": "ontop-5.5.0-cli",
    "capturedAt": "2026-12-02T06:14:18.264232+00:00",
    "ontologySha256": "3ac1737019a4e3eaa2e13305fb820d6720d58790beeee6cdee89255f0cf75599",
    "mappingSha256": "8b51cc0870b0b861e197f473e4ae27906aa8d91daa4dc70b8074233071b9d445",
    "shapesSha256": "549f4d74babd4da562396f5cf2e6df9541223a9747204c578ede141f78429706"
  },
  {
    "id": "critical_line_impact",
    "title": "过载/跳闸线路与下游一级负荷影响追踪",
    "description": "跨 Schema 虚拟查询：pms.lines × scada.line_telemetry × pms.buses × scada.bus_telemetry",
    "minVersion": "v1.0",
    "act": 1,
    "version": "v1.1",
    "sparql": "PREFIX cim: <http://iec.ch/TC57/CIM100#>\nPREFIX grid: <http://vkg.demo/grid#>\n\nSELECT ?lineName ?lineStatus ?loading ?toBusName ?customer ?loadTier ?vmPu ?energized\nWHERE {\n  ?line a cim:ACLineSegment ;\n        cim:IdentifiedObject.name ?lineName ;\n        grid:loadingPercent ?loading ;\n        grid:lineStatus ?lineStatus ;\n        grid:toBus ?bus .\n  ?bus cim:IdentifiedObject.name ?toBusName ;\n       grid:customerName ?customer ;\n       grid:loadTier ?loadTier ;\n       grid:voltagePu ?vmPu ;\n       grid:isEnergized ?energized .\n  FILTER (?loadTier = 1 || ?loading >= 70.0 || ?lineStatus = \"FAULT_TRIP\" || ?energized = false)\n}\nORDER BY ?energized DESC(?loading) ?vmPu\nLIMIT 20",
    "isEmptyPlan": false,
    "ontopSql": "SELECT v3.\"customer_name\" AS \"customer_name1m56\", v4.\"is_energized\" AS \"is_energized1m64\", v1.\"line_id\" AS \"line_id1m40\", v2.\"line_status\" AS \"line_status1m68\", v3.\"load_tier\" AS \"load_tier1m45\", v2.\"loading_percent\" AS \"loading_percent1m40\", v1.\"name\" AS \"name10m39\", v3.\"name\" AS \"name10m5\", v1.\"to_bus_id\" AS \"to_bus_id1m2\", v4.\"vm_pu\" AS \"vm_pu1m28\"\nFROM \"pms\".\"lines\" v1, \"scada\".\"line_telemetry\" v2, \"pms\".\"buses\" v3, \"scada\".\"bus_telemetry\" v4\nWHERE ((v4.\"is_energized\" = FALSE OR (v3.\"load_tier\" = 1) OR (v2.\"loading_percent\" >= 70.0::DOUBLE PRECISION) OR (v2.\"line_status\" = 'FAULT_TRIP')) AND v1.\"line_id\" = v2.\"line_id\" AND v1.\"to_bus_id\" = v3.\"bus_id\" AND v1.\"to_bus_id\" = v4.\"bus_id\")\nORDER BY v4.\"is_energized\" NULLS FIRST, v2.\"loading_percent\" DESC NULLS LAST, v4.\"vm_pu\" NULLS FIRST\nLIMIT 20",
    "iqPlan": "ans1(lineName, lineStatus, loading, toBusName, customer, loadTier, vmPu, energized)\nCONSTRUCT [lineName, lineStatus, loading, toBusName, customer, loadTier, vmPu, energized] [lineStatus/RDF(line_status1m68,xsd:string), toBusName/RDF(name10m5,xsd:string), loadTier/RDF(INTEGERToTEXT(load_tier1m45),xsd:integer), lineName/RDF(name10m39,xsd:string), energized/RDF(booleanLexicalNorm(is_energized1m64),xsd:boolean), vmPu/RDF(DOUBLE PRECISIONToTEXT(vm_pu1m28),xsd:double), loading/RDF(DOUBLE PRECISIONToTEXT(loading_percent1m40),xsd:double), customer/RDF(customer_name1m56,xsd:string)]\n   NATIVE [customer_name1m56, is_energized1m64, line_id1m40, line_status1m68, load_tier1m45, loading_percent1m40, name10m39, name10m5, to_bus_id1m2, vm_pu1m28]\nSELECT v3.\"customer_name\" AS \"customer_name1m56\", v4.\"is_energized\" AS \"is_energized1m64\", v1.\"line_id\" AS \"line_id1m40\", v2.\"line_status\" AS \"line_status1m68\", v3.\"load_tier\" AS \"load_tier1m45\", v2.\"loading_percent\" AS \"loading_percent1m40\", v1.\"name\" AS \"name10m39\", v3.\"name\" AS \"name10m5\", v1.\"to_bus_id\" AS \"to_bus_id1m2\", v4.\"vm_pu\" AS \"vm_pu1m28\"\nFROM \"pms\".\"lines\" v1, \"scada\".\"line_telemetry\" v2, \"pms\".\"buses\" v3, \"scada\".\"bus_telemetry\" v4\nWHERE ((v4.\"is_energized\" = FALSE OR (v3.\"load_tier\" = 1) OR (v2.\"loading_percent\" >= 70.0::DOUBLE PRECISION) OR (v2.\"line_status\" = 'FAULT_TRIP')) AND v1.\"line_id\" = v2.\"line_id\" AND v1.\"to_bus_id\" = v3.\"bus_id\" AND v1.\"to_bus_id\" = v4.\"bus_id\")\nORDER BY v4.\"is_energized\" NULLS FIRST, v2.\"loading_percent\" DESC NULLS LAST, v4.\"vm_pu\" NULLS FIRST\nLIMIT 20",
    "columns": [
      "lineName",
      "lineStatus",
      "loading",
      "toBusName",
      "customer",
      "loadTier",
      "vmPu",
      "energized"
    ],
    "columnBindings": [
      {
        "variable": "lineName",
        "sqlAlias": "name10m39",
        "datatype": "xsd:string"
      },
      {
        "variable": "lineStatus",
        "sqlAlias": "line_status1m68",
        "datatype": "xsd:string"
      },
      {
        "variable": "loading",
        "sqlAlias": "loading_percent1m40",
        "datatype": "xsd:double"
      },
      {
        "variable": "toBusName",
        "sqlAlias": "name10m5",
        "datatype": "xsd:string"
      },
      {
        "variable": "customer",
        "sqlAlias": "customer_name1m56",
        "datatype": "xsd:string"
      },
      {
        "variable": "loadTier",
        "sqlAlias": "load_tier1m45",
        "datatype": "xsd:integer"
      },
      {
        "variable": "vmPu",
        "sqlAlias": "vm_pu1m28",
        "datatype": "xsd:double"
      },
      {
        "variable": "energized",
        "sqlAlias": "is_energized1m64",
        "datatype": "xsd:boolean"
      }
    ],
    "schemasTouched": [
      "pms",
      "scada"
    ],
    "tablesTouched": [
      "pms.lines",
      "scada.line_telemetry",
      "pms.buses",
      "scada.bus_telemetry"
    ],
    "capturedBy": "ontop-5.5.0-cli",
    "capturedAt": "2026-12-02T06:14:18.264232+00:00",
    "ontologySha256": "3baa2817dfe5734a83071186f7d1d86c75857f9b43475987fd8bc85810437237",
    "mappingSha256": "8f9fc963e99956244a63a7249920263cf236e8662d56fd3cfd7cdf95a95ce652",
    "shapesSha256": "80ff0f667b38b6b8caa722ba2c916efe8028cff2aeb72d1fdbdc63dd84b9acc6"
  },
  {
    "id": "tie_transfer_erp_check",
    "title": "可用联络转供开关与 ERP 班组/备件联合核查",
    "description": "跨 Schema 虚拟查询：pms.lines × scada.line_telemetry × pms.buses × erp.crews × erp.spare_parts",
    "minVersion": "v1.0",
    "act": 1,
    "version": "v1.1",
    "sparql": "PREFIX cim: <http://iec.ch/TC57/CIM100#>\nPREFIX grid: <http://vkg.demo/grid#>\n\nSELECT ?tieName ?fromBusName ?toBusName ?crewName ?qualification ?etaMin ?partName ?stockQty\nWHERE {\n  ?tie a cim:ACLineSegment ;\n       cim:IdentifiedObject.name ?tieName ;\n       grid:isTieSwitch true ;\n       grid:isClosed false ;\n       grid:fromBus ?fb ;\n       grid:toBus ?tb .\n  ?fb cim:IdentifiedObject.name ?fromBusName .\n  ?tb cim:IdentifiedObject.name ?toBusName .\n  ?crew a cim:Crew ;\n        cim:IdentifiedObject.name ?crewName ;\n        grid:qualification ?qualification ;\n        grid:onDuty true ;\n        grid:available true ;\n        grid:etaMinutes ?etaMin .\n  ?part a grid:SparePart ;\n        cim:IdentifiedObject.name ?partName ;\n        grid:stockQty ?stockQty .\n  FILTER (?stockQty > 0)\n}\nORDER BY ?tieName ?etaMin\nLIMIT 24",
    "isEmptyPlan": false,
    "ontopSql": "SELECT v5.\"available\" AS \"available1m54\", v5.\"eta_minutes\" AS \"eta_minutes1m23\", v1.\"from_bus_id\" AS \"from_bus_id1m7\", v2.\"is_closed\" AS \"is_closed1m52\", v1.\"is_tie_switch\" AS \"is_tie_switch1m55\", v1.\"line_id\" AS \"line_id1m55\", v4.\"name\" AS \"name10m16\", v5.\"name\" AS \"name10m27\", v1.\"name\" AS \"name10m39\", v6.\"name\" AS \"name10m40\", v3.\"name\" AS \"name10m5\", v5.\"on_duty\" AS \"on_duty1m38\", v5.\"qualification\" AS \"qualification1m20\", v6.\"stock_qty\" AS \"stock_qty1m25\", v1.\"to_bus_id\" AS \"to_bus_id1m2\"\nFROM \"pms\".\"lines\" v1, \"scada\".\"line_telemetry\" v2, \"pms\".\"buses\" v3, \"pms\".\"buses\" v4, \"erp\".\"crews\" v5, \"erp\".\"spare_parts\" v6\nWHERE ((v6.\"stock_qty\" > 0) AND CASE     WHEN v1.\"is_tie_switch\" = TRUE THEN 'true'\n    WHEN v1.\"is_tie_switch\" = FALSE THEN 'false'\n    ELSE NULL \nEND = 'true' AND CASE     WHEN v2.\"is_closed\" = TRUE THEN 'true'\n    WHEN v2.\"is_closed\" = FALSE THEN 'false'\n    ELSE NULL \nEND = 'false' AND CASE     WHEN v5.\"on_duty\" = TRUE THEN 'true'\n    WHEN v5.\"on_duty\" = FALSE THEN 'false'\n    ELSE NULL \nEND = 'true' AND CASE     WHEN v5.\"available\" = TRUE THEN 'true'\n    WHEN v5.\"available\" = FALSE THEN 'false'\n    ELSE NULL \nEND = 'true' AND v1.\"line_id\" = v2.\"line_id\" AND v1.\"from_bus_id\" = v3.\"bus_id\" AND v1.\"to_bus_id\" = v4.\"bus_id\")\nORDER BY v1.\"name\" NULLS FIRST, v5.\"eta_minutes\" NULLS FIRST\nLIMIT 24",
    "iqPlan": "ans1(tieName, fromBusName, toBusName, crewName, qualification, etaMin, partName, stockQty)\nCONSTRUCT [tieName, fromBusName, toBusName, crewName, qualification, etaMin, partName, stockQty] [stockQty/RDF(INTEGERToTEXT(stock_qty1m25),xsd:integer), tieName/RDF(name10m39,xsd:string), etaMin/RDF(INTEGERToTEXT(eta_minutes1m23),xsd:integer), crewName/RDF(name10m27,xsd:string), partName/RDF(name10m40,xsd:string), toBusName/RDF(name10m16,xsd:string), qualification/RDF(qualification1m20,xsd:string), fromBusName/RDF(name10m5,xsd:string)]\n   NATIVE [available1m54, eta_minutes1m23, from_bus_id1m7, is_closed1m52, is_tie_switch1m55, line_id1m55, name10m16, name10m27, name10m39, name10m40, name10m5, on_duty1m38, qualification1m20, stock_qty1m25, to_bus_id1m2]\nSELECT v5.\"available\" AS \"available1m54\", v5.\"eta_minutes\" AS \"eta_minutes1m23\", v1.\"from_bus_id\" AS \"from_bus_id1m7\", v2.\"is_closed\" AS \"is_closed1m52\", v1.\"is_tie_switch\" AS \"is_tie_switch1m55\", v1.\"line_id\" AS \"line_id1m55\", v4.\"name\" AS \"name10m16\", v5.\"name\" AS \"name10m27\", v1.\"name\" AS \"name10m39\", v6.\"name\" AS \"name10m40\", v3.\"name\" AS \"name10m5\", v5.\"on_duty\" AS \"on_duty1m38\", v5.\"qualification\" AS \"qualification1m20\", v6.\"stock_qty\" AS \"stock_qty1m25\", v1.\"to_bus_id\" AS \"to_bus_id1m2\"\nFROM \"pms\".\"lines\" v1, \"scada\".\"line_telemetry\" v2, \"pms\".\"buses\" v3, \"pms\".\"buses\" v4, \"erp\".\"crews\" v5, \"erp\".\"spare_parts\" v6\nWHERE ((v6.\"stock_qty\" > 0) AND CASE     WHEN v1.\"is_tie_switch\" = TRUE THEN 'true'\n    WHEN v1.\"is_tie_switch\" = FALSE THEN 'false'\n    ELSE NULL \nEND = 'true' AND CASE     WHEN v2.\"is_closed\" = TRUE THEN 'true'\n    WHEN v2.\"is_closed\" = FALSE THEN 'false'\n    ELSE NULL \nEND = 'false' AND CASE     WHEN v5.\"on_duty\" = TRUE THEN 'true'\n    WHEN v5.\"on_duty\" = FALSE THEN 'false'\n    ELSE NULL \nEND = 'true' AND CASE     WHEN v5.\"available\" = TRUE THEN 'true'\n    WHEN v5.\"available\" = FALSE THEN 'false'\n    ELSE NULL \nEND = 'true' AND v1.\"line_id\" = v2.\"line_id\" AND v1.\"from_bus_id\" = v3.\"bus_id\" AND v1.\"to_bus_id\" = v4.\"bus_id\")\nORDER BY v1.\"name\" NULLS FIRST, v5.\"eta_minutes\" NULLS FIRST\nLIMIT 24",
    "columns": [
      "tieName",
      "fromBusName",
      "toBusName",
      "crewName",
      "qualification",
      "etaMin",
      "partName",
      "stockQty"
    ],
    "columnBindings": [
      {
        "variable": "tieName",
        "sqlAlias": "name10m39",
        "datatype": "xsd:string"
      },
      {
        "variable": "fromBusName",
        "sqlAlias": "name10m5",
        "datatype": "xsd:string"
      },
      {
        "variable": "toBusName",
        "sqlAlias": "name10m16",
        "datatype": "xsd:string"
      },
      {
        "variable": "crewName",
        "sqlAlias": "name10m27",
        "datatype": "xsd:string"
      },
      {
        "variable": "qualification",
        "sqlAlias": "qualification1m20",
        "datatype": "xsd:string"
      },
      {
        "variable": "etaMin",
        "sqlAlias": "eta_minutes1m23",
        "datatype": "xsd:integer"
      },
      {
        "variable": "partName",
        "sqlAlias": "name10m40",
        "datatype": "xsd:string"
      },
      {
        "variable": "stockQty",
        "sqlAlias": "stock_qty1m25",
        "datatype": "xsd:integer"
      }
    ],
    "schemasTouched": [
      "pms",
      "scada",
      "erp"
    ],
    "tablesTouched": [
      "pms.lines",
      "scada.line_telemetry",
      "pms.buses",
      "erp.crews",
      "erp.spare_parts"
    ],
    "capturedBy": "ontop-5.5.0-cli",
    "capturedAt": "2026-12-02T06:14:18.264232+00:00",
    "ontologySha256": "3baa2817dfe5734a83071186f7d1d86c75857f9b43475987fd8bc85810437237",
    "mappingSha256": "8f9fc963e99956244a63a7249920263cf236e8662d56fd3cfd7cdf95a95ce652",
    "shapesSha256": "80ff0f667b38b6b8caa722ba2c916efe8028cff2aeb72d1fdbdc63dd84b9acc6"
  },
  {
    "id": "voltage_risk_ranking",
    "title": "高风险电压越限与可中断负荷母线排行",
    "description": "跨 Schema 虚拟查询：pms.buses × scada.bus_telemetry",
    "minVersion": "v1.0",
    "act": 1,
    "version": "v1.1",
    "sparql": "PREFIX cim: <http://iec.ch/TC57/CIM100#>\nPREFIX grid: <http://vkg.demo/grid#>\n\nSELECT ?busName ?feederZone ?customer ?loadTier ?vmPu ?voltageStatus ?activeMw ?curtailableMw\nWHERE {\n  ?bus a cim:ConnectivityNode ;\n       cim:IdentifiedObject.name ?busName ;\n       grid:feederZone ?feederZone ;\n       grid:customerName ?customer ;\n       grid:loadTier ?loadTier ;\n       grid:voltagePu ?vmPu ;\n       grid:voltageStatus ?voltageStatus ;\n       grid:activePowerMw ?activeMw ;\n       grid:curtailableMw ?curtailableMw .\n  FILTER (?loadTier > 0)\n}\nORDER BY ?vmPu DESC(?curtailableMw)\nLIMIT 15",
    "isEmptyPlan": false,
    "ontopSql": "SELECT v1.\"bus_id\" AS \"bus_id1m78\", v1.\"curtailable_mw\" AS \"curtailable_mw1m37\", v1.\"customer_name\" AS \"customer_name1m56\", v1.\"feeder_zone\" AS \"feeder_zone1m60\", v1.\"load_tier\" AS \"load_tier1m45\", v1.\"name\" AS \"name10m39\", v2.\"p_mw\" AS \"p_mw1m13\", v2.\"vm_pu\" AS \"vm_pu1m28\", v2.\"voltage_status\" AS \"voltage_status1m34\"\nFROM \"pms\".\"buses\" v1, \"scada\".\"bus_telemetry\" v2\nWHERE ((v1.\"load_tier\" > 0) AND v1.\"bus_id\" = v2.\"bus_id\")\nORDER BY v2.\"vm_pu\" NULLS FIRST, v1.\"curtailable_mw\" DESC NULLS LAST\nLIMIT 15",
    "iqPlan": "ans1(busName, feederZone, customer, loadTier, vmPu, voltageStatus, activeMw, curtailableMw)\nCONSTRUCT [busName, feederZone, customer, loadTier, vmPu, voltageStatus, activeMw, curtailableMw] [feederZone/RDF(feeder_zone1m60,xsd:string), curtailableMw/RDF(DOUBLE PRECISIONToTEXT(curtailable_mw1m37),xsd:double), busName/RDF(name10m39,xsd:string), loadTier/RDF(INTEGERToTEXT(load_tier1m45),xsd:integer), vmPu/RDF(DOUBLE PRECISIONToTEXT(vm_pu1m28),xsd:double), activeMw/RDF(DOUBLE PRECISIONToTEXT(p_mw1m13),xsd:double), voltageStatus/RDF(voltage_status1m34,xsd:string), customer/RDF(customer_name1m56,xsd:string)]\n   NATIVE [bus_id1m78, curtailable_mw1m37, customer_name1m56, feeder_zone1m60, load_tier1m45, name10m39, p_mw1m13, vm_pu1m28, voltage_status1m34]\nSELECT v1.\"bus_id\" AS \"bus_id1m78\", v1.\"curtailable_mw\" AS \"curtailable_mw1m37\", v1.\"customer_name\" AS \"customer_name1m56\", v1.\"feeder_zone\" AS \"feeder_zone1m60\", v1.\"load_tier\" AS \"load_tier1m45\", v1.\"name\" AS \"name10m39\", v2.\"p_mw\" AS \"p_mw1m13\", v2.\"vm_pu\" AS \"vm_pu1m28\", v2.\"voltage_status\" AS \"voltage_status1m34\"\nFROM \"pms\".\"buses\" v1, \"scada\".\"bus_telemetry\" v2\nWHERE ((v1.\"load_tier\" > 0) AND v1.\"bus_id\" = v2.\"bus_id\")\nORDER BY v2.\"vm_pu\" NULLS FIRST, v1.\"curtailable_mw\" DESC NULLS LAST\nLIMIT 15",
    "columns": [
      "busName",
      "feederZone",
      "customer",
      "loadTier",
      "vmPu",
      "voltageStatus",
      "activeMw",
      "curtailableMw"
    ],
    "columnBindings": [
      {
        "variable": "busName",
        "sqlAlias": "name10m39",
        "datatype": "xsd:string"
      },
      {
        "variable": "feederZone",
        "sqlAlias": "feeder_zone1m60",
        "datatype": "xsd:string"
      },
      {
        "variable": "customer",
        "sqlAlias": "customer_name1m56",
        "datatype": "xsd:string"
      },
      {
        "variable": "loadTier",
        "sqlAlias": "load_tier1m45",
        "datatype": "xsd:integer"
      },
      {
        "variable": "vmPu",
        "sqlAlias": "vm_pu1m28",
        "datatype": "xsd:double"
      },
      {
        "variable": "voltageStatus",
        "sqlAlias": "voltage_status1m34",
        "datatype": "xsd:string"
      },
      {
        "variable": "activeMw",
        "sqlAlias": "p_mw1m13",
        "datatype": "xsd:double"
      },
      {
        "variable": "curtailableMw",
        "sqlAlias": "curtailable_mw1m37",
        "datatype": "xsd:double"
      }
    ],
    "schemasTouched": [
      "pms",
      "scada"
    ],
    "tablesTouched": [
      "pms.buses",
      "scada.bus_telemetry"
    ],
    "capturedBy": "ontop-5.5.0-cli",
    "capturedAt": "2026-12-02T06:14:18.264232+00:00",
    "ontologySha256": "3baa2817dfe5734a83071186f7d1d86c75857f9b43475987fd8bc85810437237",
    "mappingSha256": "8f9fc963e99956244a63a7249920263cf236e8662d56fd3cfd7cdf95a95ce652",
    "shapesSha256": "80ff0f667b38b6b8caa722ba2c916efe8028cff2aeb72d1fdbdc63dd84b9acc6"
  },
  {
    "id": "workorder_and_grid_status",
    "title": "运维工单、班组资质与目标线路实时负载联合视图",
    "description": "跨 Schema 虚拟查询：erp.work_orders × erp.crews × erp.spare_parts × pms.lines × scada.line_telemetry",
    "minVersion": "v1.0",
    "act": 2,
    "version": "v1.1",
    "sparql": "PREFIX cim: <http://iec.ch/TC57/CIM100#>\nPREFIX grid: <http://vkg.demo/grid#>\n\nSELECT ?orderId ?priority ?orderStatus ?lineName ?lineStatus ?loading ?crewName ?partName ?partQty\nWHERE {\n  ?wo a cim:Work ;\n      cim:IdentifiedObject.mRID ?orderId ;\n      grid:priority ?priority ;\n      grid:orderStatus ?orderStatus ;\n      grid:targetsLine ?line ;\n      grid:assignedCrew ?crew ;\n      grid:usesSparePart ?part ;\n      grid:partQty ?partQty .\n  ?line cim:IdentifiedObject.name ?lineName ;\n        grid:lineStatus ?lineStatus ;\n        grid:loadingPercent ?loading .\n  ?crew cim:IdentifiedObject.name ?crewName .\n  ?part cim:IdentifiedObject.name ?partName .\n}\nORDER BY ?priority ?orderId",
    "isEmptyPlan": false,
    "ontopSql": "SELECT v1.\"order_id\" AS \"cim_mrid12m19\", v1.\"crew_id\" AS \"crew_id1m3\", v3.\"line_status\" AS \"line_status1m68\", v3.\"loading_percent\" AS \"loading_percent1m40\", v5.\"name\" AS \"name10m16\", v2.\"name\" AS \"name10m39\", v4.\"name\" AS \"name10m4\", v1.\"part_id\" AS \"part_id1m5\", v1.\"part_qty\" AS \"part_qty1m33\", v1.\"priority\" AS \"priority1m17\", v1.\"status\" AS \"status1m12\", v1.\"target_line_id\" AS \"target_line_id1m6\"\nFROM \"erp\".\"work_orders\" v1, \"pms\".\"lines\" v2, \"scada\".\"line_telemetry\" v3, \"erp\".\"crews\" v4, \"erp\".\"spare_parts\" v5\nWHERE (v1.\"target_line_id\" = v2.\"line_id\" AND v1.\"target_line_id\" = v3.\"line_id\" AND v1.\"crew_id\" = v4.\"crew_id\" AND v1.\"part_id\" = v5.\"part_id\")\nORDER BY v1.\"priority\" NULLS FIRST, v1.\"order_id\" NULLS FIRST",
    "iqPlan": "ans1(orderId, priority, orderStatus, lineName, lineStatus, loading, crewName, partName, partQty)\nCONSTRUCT [orderId, priority, orderStatus, lineName, lineStatus, loading, crewName, partName, partQty] [orderId/RDF(cim_mrid12m19,xsd:string), orderStatus/RDF(status1m12,xsd:string), lineName/RDF(name10m39,xsd:string), crewName/RDF(name10m4,xsd:string), priority/RDF(priority1m17,xsd:string), loading/RDF(DOUBLE PRECISIONToTEXT(loading_percent1m40),xsd:double), partName/RDF(name10m16,xsd:string), lineStatus/RDF(line_status1m68,xsd:string), partQty/RDF(INTEGERToTEXT(part_qty1m33),xsd:integer)]\n   NATIVE [cim_mrid12m19, crew_id1m3, line_status1m68, loading_percent1m40, name10m16, name10m39, name10m4, part_id1m5, part_qty1m33, priority1m17, status1m12, target_line_id1m6]\nSELECT v1.\"order_id\" AS \"cim_mrid12m19\", v1.\"crew_id\" AS \"crew_id1m3\", v3.\"line_status\" AS \"line_status1m68\", v3.\"loading_percent\" AS \"loading_percent1m40\", v5.\"name\" AS \"name10m16\", v2.\"name\" AS \"name10m39\", v4.\"name\" AS \"name10m4\", v1.\"part_id\" AS \"part_id1m5\", v1.\"part_qty\" AS \"part_qty1m33\", v1.\"priority\" AS \"priority1m17\", v1.\"status\" AS \"status1m12\", v1.\"target_line_id\" AS \"target_line_id1m6\"\nFROM \"erp\".\"work_orders\" v1, \"pms\".\"lines\" v2, \"scada\".\"line_telemetry\" v3, \"erp\".\"crews\" v4, \"erp\".\"spare_parts\" v5\nWHERE (v1.\"target_line_id\" = v2.\"line_id\" AND v1.\"target_line_id\" = v3.\"line_id\" AND v1.\"crew_id\" = v4.\"crew_id\" AND v1.\"part_id\" = v5.\"part_id\")\nORDER BY v1.\"priority\" NULLS FIRST, v1.\"order_id\" NULLS FIRST",
    "columns": [
      "orderId",
      "priority",
      "orderStatus",
      "lineName",
      "lineStatus",
      "loading",
      "crewName",
      "partName",
      "partQty"
    ],
    "columnBindings": [
      {
        "variable": "orderId",
        "sqlAlias": "cim_mrid12m19",
        "datatype": "xsd:string"
      },
      {
        "variable": "priority",
        "sqlAlias": "priority1m17",
        "datatype": "xsd:string"
      },
      {
        "variable": "orderStatus",
        "sqlAlias": "status1m12",
        "datatype": "xsd:string"
      },
      {
        "variable": "lineName",
        "sqlAlias": "name10m39",
        "datatype": "xsd:string"
      },
      {
        "variable": "lineStatus",
        "sqlAlias": "line_status1m68",
        "datatype": "xsd:string"
      },
      {
        "variable": "loading",
        "sqlAlias": "loading_percent1m40",
        "datatype": "xsd:double"
      },
      {
        "variable": "crewName",
        "sqlAlias": "name10m4",
        "datatype": "xsd:string"
      },
      {
        "variable": "partName",
        "sqlAlias": "name10m16",
        "datatype": "xsd:string"
      },
      {
        "variable": "partQty",
        "sqlAlias": "part_qty1m33",
        "datatype": "xsd:integer"
      }
    ],
    "schemasTouched": [
      "erp",
      "pms",
      "scada"
    ],
    "tablesTouched": [
      "erp.work_orders",
      "pms.lines",
      "scada.line_telemetry",
      "erp.crews",
      "erp.spare_parts"
    ],
    "capturedBy": "ontop-5.5.0-cli",
    "capturedAt": "2026-12-02T06:14:18.264232+00:00",
    "ontologySha256": "3baa2817dfe5734a83071186f7d1d86c75857f9b43475987fd8bc85810437237",
    "mappingSha256": "8f9fc963e99956244a63a7249920263cf236e8662d56fd3cfd7cdf95a95ce652",
    "shapesSha256": "80ff0f667b38b6b8caa722ba2c916efe8028cff2aeb72d1fdbdc63dd84b9acc6"
  },
  {
    "id": "v2g_charging_hubs_v11",
    "title": "[v1.1 演化] V2G 光储充站点与并网母线电压联合查询",
    "description": "跨 Schema 虚拟查询：der.v2g_charging_hubs × pms.buses × scada.bus_telemetry（需 v1.1 本体）",
    "minVersion": "v1.1",
    "act": 3,
    "version": "v1.1",
    "sparql": "PREFIX cim: <http://iec.ch/TC57/CIM100#>\nPREFIX grid: <http://vkg.demo/grid#>\n\nSELECT ?hubId ?hubName ?socPct ?maxDischargeMw ?currentDischargeMw ?hubStatus ?busName ?customer ?vmPu\nWHERE {\n  ?hub a cim:V2GChargingHub ;\n       cim:IdentifiedObject.mRID ?hubId ;\n       cim:IdentifiedObject.name ?hubName ;\n       grid:socPercent ?socPct ;\n       grid:maxDischargeMw ?maxDischargeMw ;\n       grid:currentDischargeMw ?currentDischargeMw ;\n       grid:hubStatus ?hubStatus ;\n       grid:connectedBus ?bus .\n  ?bus cim:IdentifiedObject.name ?busName ;\n       grid:customerName ?customer ;\n       grid:voltagePu ?vmPu .\n}\nORDER BY DESC(?socPct)",
    "isEmptyPlan": false,
    "ontopSql": "SELECT v1.\"hub_id\" AS \"cim_mrid12m19\", v1.\"connected_bus_id\" AS \"connected_bus_id1m8\", v1.\"current_discharge_mw\" AS \"current_discharge_mw1m61\", v2.\"customer_name\" AS \"customer_name1m56\", v1.\"hub_status\" AS \"hub_status1m35\", v1.\"max_discharge_mw\" AS \"max_discharge_mw1m43\", v1.\"name\" AS \"name10m39\", v2.\"name\" AS \"name10m4\", v1.\"soc_percent\" AS \"soc_percent1m58\", v3.\"vm_pu\" AS \"vm_pu1m28\"\nFROM \"der\".\"v2g_charging_hubs\" v1, \"pms\".\"buses\" v2, \"scada\".\"bus_telemetry\" v3\nWHERE (v1.\"connected_bus_id\" = v2.\"bus_id\" AND v1.\"connected_bus_id\" = v3.\"bus_id\")\nORDER BY v1.\"soc_percent\" DESC NULLS LAST",
    "iqPlan": "ans1(hubId, hubName, socPct, maxDischargeMw, currentDischargeMw, hubStatus, busName, customer, vmPu)\nCONSTRUCT [hubId, hubName, socPct, maxDischargeMw, currentDischargeMw, hubStatus, busName, customer, vmPu] [hubId/RDF(cim_mrid12m19,xsd:string), maxDischargeMw/RDF(DOUBLE PRECISIONToTEXT(max_discharge_mw1m43),xsd:double), busName/RDF(name10m4,xsd:string), hubName/RDF(name10m39,xsd:string), currentDischargeMw/RDF(DOUBLE PRECISIONToTEXT(current_discharge_mw1m61),xsd:double), hubStatus/RDF(hub_status1m35,xsd:string), vmPu/RDF(DOUBLE PRECISIONToTEXT(vm_pu1m28),xsd:double), socPct/RDF(DOUBLE PRECISIONToTEXT(soc_percent1m58),xsd:double), customer/RDF(customer_name1m56,xsd:string)]\n   NATIVE [cim_mrid12m19, connected_bus_id1m8, current_discharge_mw1m61, customer_name1m56, hub_status1m35, max_discharge_mw1m43, name10m39, name10m4, soc_percent1m58, vm_pu1m28]\nSELECT v1.\"hub_id\" AS \"cim_mrid12m19\", v1.\"connected_bus_id\" AS \"connected_bus_id1m8\", v1.\"current_discharge_mw\" AS \"current_discharge_mw1m61\", v2.\"customer_name\" AS \"customer_name1m56\", v1.\"hub_status\" AS \"hub_status1m35\", v1.\"max_discharge_mw\" AS \"max_discharge_mw1m43\", v1.\"name\" AS \"name10m39\", v2.\"name\" AS \"name10m4\", v1.\"soc_percent\" AS \"soc_percent1m58\", v3.\"vm_pu\" AS \"vm_pu1m28\"\nFROM \"der\".\"v2g_charging_hubs\" v1, \"pms\".\"buses\" v2, \"scada\".\"bus_telemetry\" v3\nWHERE (v1.\"connected_bus_id\" = v2.\"bus_id\" AND v1.\"connected_bus_id\" = v3.\"bus_id\")\nORDER BY v1.\"soc_percent\" DESC NULLS LAST",
    "columns": [
      "hubId",
      "hubName",
      "socPct",
      "maxDischargeMw",
      "currentDischargeMw",
      "hubStatus",
      "busName",
      "customer",
      "vmPu"
    ],
    "columnBindings": [
      {
        "variable": "hubId",
        "sqlAlias": "cim_mrid12m19",
        "datatype": "xsd:string"
      },
      {
        "variable": "hubName",
        "sqlAlias": "name10m39",
        "datatype": "xsd:string"
      },
      {
        "variable": "socPct",
        "sqlAlias": "soc_percent1m58",
        "datatype": "xsd:double"
      },
      {
        "variable": "maxDischargeMw",
        "sqlAlias": "max_discharge_mw1m43",
        "datatype": "xsd:double"
      },
      {
        "variable": "currentDischargeMw",
        "sqlAlias": "current_discharge_mw1m61",
        "datatype": "xsd:double"
      },
      {
        "variable": "hubStatus",
        "sqlAlias": "hub_status1m35",
        "datatype": "xsd:string"
      },
      {
        "variable": "busName",
        "sqlAlias": "name10m4",
        "datatype": "xsd:string"
      },
      {
        "variable": "customer",
        "sqlAlias": "customer_name1m56",
        "datatype": "xsd:string"
      },
      {
        "variable": "vmPu",
        "sqlAlias": "vm_pu1m28",
        "datatype": "xsd:double"
      }
    ],
    "schemasTouched": [
      "der",
      "pms",
      "scada"
    ],
    "tablesTouched": [
      "der.v2g_charging_hubs",
      "pms.buses",
      "scada.bus_telemetry"
    ],
    "capturedBy": "ontop-5.5.0-cli",
    "capturedAt": "2026-12-02T06:14:18.264232+00:00",
    "ontologySha256": "3baa2817dfe5734a83071186f7d1d86c75857f9b43475987fd8bc85810437237",
    "mappingSha256": "8f9fc963e99956244a63a7249920263cf236e8662d56fd3cfd7cdf95a95ce652",
    "shapesSha256": "80ff0f667b38b6b8caa722ba2c916efe8028cff2aeb72d1fdbdc63dd84b9acc6"
  }
];

export const COMPILED_QUERIES_V10: readonly CompiledOntopQuery[] = COMPILED_QUERY_CATALOG.filter(
  (q) => q.version === 'v1.0',
);

export const COMPILED_QUERIES_V11: readonly CompiledOntopQuery[] = COMPILED_QUERY_CATALOG.filter(
  (q) => q.version === 'v1.1',
);

export function getCompiledQuery(
  id: string,
  version: SemanticVersion,
): CompiledOntopQuery | undefined {
  return COMPILED_QUERY_CATALOG.find((q) => q.id === id && q.version === version);
}

function normalizeSparqlWhitespace(sparql: string): string {
  return sparql.replace(/\s+/g, ' ').trim();
}

export function findCompiledQueryBySparql(
  sparql: string,
  version: SemanticVersion,
): CompiledOntopQuery | undefined {
  const target = normalizeSparqlWhitespace(sparql);
  return COMPILED_QUERY_CATALOG.find(
    (q) => q.version === version && normalizeSparqlWhitespace(q.sparql) === target,
  );
}

/**
 * Project raw PostgreSQL / PGlite result rows produced by executing `compiled.ontopSql`
 * into the exact SPARQL SELECT variable bindings defined by Ontop's CONSTRUCT IQ plan.
 */
export function projectOntopSqlRows(
  rawRows: readonly Record<string, unknown>[],
  compiled: CompiledOntopQuery,
): Record<string, unknown>[] {
  if (compiled.isEmptyPlan) {
    return [];
  }
  return rawRows.map((raw) => {
    const out: Record<string, unknown> = {};
    for (const binding of compiled.columnBindings) {
      const val = raw[binding.sqlAlias];
      if (val === null || val === undefined) {
        out[binding.variable] = null;
      } else if (binding.datatype === 'xsd:integer') {
        const n = Number(val);
        out[binding.variable] = Number.isFinite(n) ? Math.trunc(n) : val;
      } else if (binding.datatype === 'xsd:double') {
        const n = Number(val);
        out[binding.variable] = Number.isFinite(n)
          ? Math.round((n + Number.EPSILON) * 1e5) / 1e5
          : val;
      } else if (binding.datatype === 'xsd:boolean') {
        out[binding.variable] = typeof val === 'boolean' ? val : String(val).toLowerCase() === 'true';
      } else {
        out[binding.variable] = String(val);
      }
    }
    return out;
  });
}
