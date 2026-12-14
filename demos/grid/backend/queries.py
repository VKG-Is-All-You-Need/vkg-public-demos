"""Curated cross-schema SPARQL scenario queries for demo-grid."""

from __future__ import annotations

from typing import Any

PRESET_QUERIES: list[dict[str, Any]] = [
    {
        "id": "critical_line_impact",
        "title": "过载/跳闸线路与下游一级负荷影响追踪",
        "subtitle": "跨 Schema 虚拟查询：pms.lines × scada.line_telemetry × pms.buses × scada.bus_telemetry",
        "min_version": "v1.0",
        "act": 1,
        "sparql": """PREFIX cim: <http://iec.ch/TC57/CIM100#>
PREFIX grid: <http://vkg.demo/grid#>

SELECT ?lineName ?lineStatus ?loading ?toBusName ?customer ?loadTier ?vmPu ?energized
WHERE {
  ?line a cim:ACLineSegment ;
        cim:IdentifiedObject.name ?lineName ;
        grid:loadingPercent ?loading ;
        grid:lineStatus ?lineStatus ;
        grid:toBus ?bus .
  ?bus cim:IdentifiedObject.name ?toBusName ;
       grid:customerName ?customer ;
       grid:loadTier ?loadTier ;
       grid:voltagePu ?vmPu ;
       grid:isEnergized ?energized .
  FILTER (?loadTier = 1 || ?loading >= 70.0 || ?lineStatus = "FAULT_TRIP" || ?energized = false)
}
ORDER BY ?energized DESC(?loading) ?vmPu
LIMIT 20""",
    },
    {
        "id": "tie_transfer_erp_check",
        "title": "可用联络转供开关与 ERP 班组/备件联合核查",
        "subtitle": "跨 Schema 虚拟查询：pms.lines × scada.line_telemetry × pms.buses × erp.crews × erp.spare_parts",
        "min_version": "v1.0",
        "act": 1,
        "sparql": """PREFIX cim: <http://iec.ch/TC57/CIM100#>
PREFIX grid: <http://vkg.demo/grid#>

SELECT ?tieName ?fromBusName ?toBusName ?crewName ?qualification ?etaMin ?partName ?stockQty
WHERE {
  ?tie a cim:ACLineSegment ;
       cim:IdentifiedObject.name ?tieName ;
       grid:isTieSwitch true ;
       grid:isClosed false ;
       grid:fromBus ?fb ;
       grid:toBus ?tb .
  ?fb cim:IdentifiedObject.name ?fromBusName .
  ?tb cim:IdentifiedObject.name ?toBusName .
  ?crew a cim:Crew ;
        cim:IdentifiedObject.name ?crewName ;
        grid:qualification ?qualification ;
        grid:onDuty true ;
        grid:available true ;
        grid:etaMinutes ?etaMin .
  ?part a grid:SparePart ;
        cim:IdentifiedObject.name ?partName ;
        grid:stockQty ?stockQty .
  FILTER (?stockQty > 0)
}
ORDER BY ?tieName ?etaMin
LIMIT 24""",
    },
    {
        "id": "voltage_risk_ranking",
        "title": "高风险电压越限与可中断负荷母线排行",
        "subtitle": "跨 Schema 虚拟查询：pms.buses × scada.bus_telemetry",
        "min_version": "v1.0",
        "act": 1,
        "sparql": """PREFIX cim: <http://iec.ch/TC57/CIM100#>
PREFIX grid: <http://vkg.demo/grid#>

SELECT ?busName ?feederZone ?customer ?loadTier ?vmPu ?voltageStatus ?activeMw ?curtailableMw
WHERE {
  ?bus a cim:ConnectivityNode ;
       cim:IdentifiedObject.name ?busName ;
       grid:feederZone ?feederZone ;
       grid:customerName ?customer ;
       grid:loadTier ?loadTier ;
       grid:voltagePu ?vmPu ;
       grid:voltageStatus ?voltageStatus ;
       grid:activePowerMw ?activeMw ;
       grid:curtailableMw ?curtailableMw .
  FILTER (?loadTier > 0)
}
ORDER BY ?vmPu DESC(?curtailableMw)
LIMIT 15""",
    },
    {
        "id": "workorder_and_grid_status",
        "title": "运维工单、班组资质与目标线路实时负载联合视图",
        "subtitle": "跨 Schema 虚拟查询：erp.work_orders × erp.crews × erp.spare_parts × pms.lines × scada.line_telemetry",
        "min_version": "v1.0",
        "act": 2,
        "sparql": """PREFIX cim: <http://iec.ch/TC57/CIM100#>
PREFIX grid: <http://vkg.demo/grid#>

SELECT ?orderId ?priority ?orderStatus ?lineName ?lineStatus ?loading ?crewName ?partName ?partQty
WHERE {
  ?wo a cim:Work ;
      cim:IdentifiedObject.mRID ?orderId ;
      grid:priority ?priority ;
      grid:orderStatus ?orderStatus ;
      grid:targetsLine ?line ;
      grid:assignedCrew ?crew ;
      grid:usesSparePart ?part ;
      grid:partQty ?partQty .
  ?line cim:IdentifiedObject.name ?lineName ;
        grid:lineStatus ?lineStatus ;
        grid:loadingPercent ?loading .
  ?crew cim:IdentifiedObject.name ?crewName .
  ?part cim:IdentifiedObject.name ?partName .
}
ORDER BY ?priority ?orderId""",
    },
    {
        "id": "v2g_charging_hubs_v11",
        "title": "[v1.1 演化] V2G 光储充站点与并网母线电压联合查询",
        "subtitle": "跨 Schema 虚拟查询：der.v2g_charging_hubs × pms.buses × scada.bus_telemetry（需 v1.1 本体）",
        "min_version": "v1.1",
        "act": 3,
        "sparql": """PREFIX cim: <http://iec.ch/TC57/CIM100#>
PREFIX grid: <http://vkg.demo/grid#>

SELECT ?hubId ?hubName ?socPct ?maxDischargeMw ?currentDischargeMw ?hubStatus ?busName ?customer ?vmPu
WHERE {
  ?hub a cim:V2GChargingHub ;
       cim:IdentifiedObject.mRID ?hubId ;
       cim:IdentifiedObject.name ?hubName ;
       grid:socPercent ?socPct ;
       grid:maxDischargeMw ?maxDischargeMw ;
       grid:currentDischargeMw ?currentDischargeMw ;
       grid:hubStatus ?hubStatus ;
       grid:connectedBus ?bus .
  ?bus cim:IdentifiedObject.name ?busName ;
       grid:customerName ?customer ;
       grid:voltagePu ?vmPu .
}
ORDER BY DESC(?socPct)""",
    },
]
