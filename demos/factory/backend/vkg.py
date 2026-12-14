"""Ontop 5.2.1 VKG SPARQL query & SQL reformulation service."""

from __future__ import annotations

import re
import time
from typing import Any

import httpx
from loguru import logger

from backend.config import (
    ACTIVE_VERSION_FILE,
    ONTOP_REFORMULATE_URL,
    ONTOP_SPARQL_URL,
)
from backend.db import get_ro_conn

FORBIDDEN_SPARQL_RE = re.compile(
    r"\b(INSERT|DELETE|LOAD|CLEAR|DROP|CREATE|MOVE|COPY|ADD|CONSTRUCT|DESCRIBE|ASK)\b",
    re.IGNORECASE,
)

KNOWN_ASSET_IDS = ("CNC-02", "PRESS-01", "TURB-01", "WELD-01", "FURN-01", "AGV-01")

PREFIX_BLOCK = """PREFIX aas:   <https://admin-shell.io/aas/3/0/>
PREFIX sosa:  <http://www.w3.org/ns/sosa/>
PREFIX brick: <https://brickschema.org/schema/Brick#>
PREFIX prov:  <http://www.w3.org/ns/prov#>
PREFIX fact:  <https://vkg-demo.industrial/factory#>
"""

PRESET_QUERIES: list[dict[str, Any]] = [
    {
        "id": "q1_closed_loop_risk",
        "title": "低 RUL 风险设备 → 受威胁订单 → 备件库存与持证技师",
        "subtitle": "四库跨 Schema 闭环（aas + telemetry + mes + erp）",
        "description": "实时串联剩余寿命低于 80h 的装备、其上在制交付订单、BOM 关键磨损备件余量以及具备上岗资质的在班维修技师。",
        "requires_version": "v1.0",
        "schemas": ["aas", "telemetry", "mes", "erp"],
        "sparql": PREFIX_BLOCK
        + """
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
""",
    },
    {
        "id": "q2_bottleneck_ranking",
        "title": "全厂双产线瓶颈装备健康排行与热振态势",
        "subtitle": "三库跨 Schema（aas + telemetry + mes）",
        "description": "按预测剩余寿命 RUL 升序排列全部 6 台核心装备，关联所属柔性产线、主轴振动 RMS、定子绕组温度与实时风险等级。",
        "requires_version": "v1.0",
        "schemas": ["aas", "telemetry", "mes"],
        "sparql": PREFIX_BLOCK
        + """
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
""",
    },
    {
        "id": "q3_aas_nameplate_history",
        "title": "异常温振设备 AAS 数字铭牌与维保排班追溯",
        "subtitle": "四库跨 Schema（aas + telemetry + mes + erp）",
        "description": "查询振动 >= 3.0 mm/s 或温度 >= 70°C 设备的 IEC 63278 AAS 制造商铭牌、序列号，并关联当前已排定维护工单与技师。",
        "requires_version": "v1.0",
        "schemas": ["aas", "telemetry", "mes", "erp"],
        "sparql": PREFIX_BLOCK
        + """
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
""",
    },
    {
        "id": "q4_zero_stock_parts",
        "title": "零备件风险关键部件预警（ERP 断供排查）",
        "subtitle": "三库跨 Schema（aas + telemetry + erp）",
        "description": "扫描全厂关键 BOM 磨损件在 ERP 备件立库中的可用库存为 0 的高风险备件，输出采购交期与受影响机台 RUL。",
        "requires_version": "v1.0",
        "schemas": ["aas", "telemetry", "erp"],
        "sparql": PREFIX_BLOCK
        + """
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
""",
    },
    {
        "id": "q5_v11_carbon_footprint",
        "title": "[v1.1 演化] 产线装备 ESG 能耗与碳足迹子模型",
        "subtitle": "在线演化新表查询（aas + telemetry + aas_ext）",
        "description": "动态本体热切至 v1.1 后立即可用：跨越 aas_ext.energy_carbon_meters 联合查询实时功耗 kW、班次峰值功耗与单位产值碳排放因子。",
        "requires_version": "v1.1",
        "schemas": ["aas", "telemetry", "aas_ext"],
        "sparql": PREFIX_BLOCK
        + """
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
""",
    },
]


def get_active_semantic_version() -> str:
    """Resolve currently active semantic version from DB registry or runtime marker."""
    try:
        with get_ro_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT version_id
                    FROM audit.semantic_versions
                    WHERE status = 'ACTIVE'
                    ORDER BY activated_at DESC NULLS LAST
                    LIMIT 1
                    """
                )
                row = cur.fetchone()
                if row and row.get("version_id"):
                    return str(row["version_id"])
    except Exception:
        pass
    if ACTIVE_VERSION_FILE.exists():
        val = ACTIVE_VERSION_FILE.read_text(encoding="utf-8").strip()
        if val:
            return val
    return "v1.0"


def validate_readonly_select(sparql: str) -> str:
    """Ensure incoming SPARQL is strictly a read-only SELECT query."""
    cleaned = sparql.strip()
    if not cleaned:
        raise ValueError("SPARQL 查询不能为空")
    lines = [
        line.strip()
        for line in cleaned.splitlines()
        if line.strip() and not line.strip().startswith("#")
    ]
    body_lines = [
        line for line in lines if not re.match(r"^(PREFIX|BASE)\b", line, re.IGNORECASE)
    ]
    if not body_lines or not re.match(r"^SELECT\b", body_lines[0], re.IGNORECASE):
        raise ValueError("仅允许执行只读 SELECT SPARQL 查询")
    if FORBIDDEN_SPARQL_RE.search("\n".join(body_lines)):
        raise ValueError("检测到非只读 SPARQL 关键字，已拒绝执行")
    return cleaned


def _extract_schemas_from_sql(sql: str) -> list[str]:
    schemas: list[str] = []
    for candidate in ("aas_ext", "aas", "telemetry", "mes", "erp", "audit"):
        if re.search(rf'\b"?{candidate}"?\.', sql, re.IGNORECASE):
            schemas.append(candidate)
    return schemas


def _extract_hit_assets(rows: list[dict[str, Any]]) -> list[str]:
    found: list[str] = []
    for row in rows:
        for val in row.values():
            s = str(val or "")
            for asset_id in KNOWN_ASSET_IDS:
                if asset_id in s and asset_id not in found:
                    found.append(asset_id)
    return found


def _extract_native_sql(iq_text: str) -> str:
    """Extract clean PostgreSQL SELECT statement(s) from Ontop `/ontop/reformulate` IQ output."""
    match = re.search(r"NATIVE\s+\[[^\]]*\]\s*\n([\s\S]+)$", iq_text)
    if match:
        return match.group(1).strip()
    return iq_text.strip()


async def execute_vkg_query(sparql: str) -> dict[str, Any]:
    """Send identical read-only SELECT SPARQL to both `/ontop/reformulate` and `/sparql`."""
    cleaned = validate_readonly_select(sparql)
    active_version = get_active_semantic_version()

    t_start = time.perf_counter()
    async with httpx.AsyncClient(timeout=20.0, trust_env=False) as client:
        # 1. Real SQL reformulation via Ontop /ontop/reformulate
        t_ref = time.perf_counter()
        ref_resp = await client.get(
            ONTOP_REFORMULATE_URL,
            params={"query": cleaned},
            headers={"Accept": "text/plain"},
        )
        reformulate_ms = round((time.perf_counter() - t_ref) * 1000.0, 2)
        if ref_resp.status_code != 200:
            detail = ref_resp.text.strip()[:500]
            raise RuntimeError(
                f"Ontop /ontop/reformulate 返回 HTTP {ref_resp.status_code}: {detail}"
            )
        ontop_iq_plan = ref_resp.text.strip()
        rewritten_sql = _extract_native_sql(ontop_iq_plan)

        # 2. Real SPARQL execution via Ontop /sparql
        t_sp = time.perf_counter()
        sp_resp = await client.post(
            ONTOP_SPARQL_URL,
            data={"query": cleaned},
            headers={"Accept": "application/sparql-results+json"},
        )
        sparql_ms = round((time.perf_counter() - t_sp) * 1000.0, 2)
        if sp_resp.status_code != 200:
            detail = sp_resp.text.strip()[:500]
            raise RuntimeError(f"Ontop /sparql 返回 HTTP {sp_resp.status_code}: {detail}")
        payload = sp_resp.json()

    total_ms = round((time.perf_counter() - t_start) * 1000.0, 2)
    columns = payload.get("head", {}).get("vars", [])
    bindings = payload.get("results", {}).get("bindings", [])
    rows: list[dict[str, Any]] = []
    for binding in bindings:
        row: dict[str, Any] = {}
        for col in columns:
            cell = binding.get(col)
            row[col] = cell.get("value") if cell else None
        rows.append(row)

    schemas = _extract_schemas_from_sql(rewritten_sql)
    hit_assets = _extract_hit_assets(rows)

    logger.info(
        "VKG query ok [version={}, rows={}, reformulate={}ms, sparql={}ms, schemas={}]",
        active_version,
        len(rows),
        reformulate_ms,
        sparql_ms,
        schemas,
    )
    return {
        "semantic_version": active_version,
        "sparql": cleaned,
        "rewritten_sql": rewritten_sql,
        "ontop_iq_plan": ontop_iq_plan,
        "columns": columns,
        "rows": rows,
        "row_count": len(rows),
        "reformulate_ms": reformulate_ms,
        "sparql_ms": sparql_ms,
        "elapsed_ms": total_ms,
        "involved_schemas": schemas,
        "hit_assets": hit_assets,
        "query_mode_label": "跨 Schema 虚拟查询 (Single PostgreSQL · Ontop 5.2.1)",
    }


def check_ontop_ready() -> tuple[bool, str]:
    """Bounded readiness probe checking BOTH /sparql and /ontop/reformulate."""
    probe_q = (
        "PREFIX aas: <https://admin-shell.io/aas/3/0/> "
        "PREFIX fact: <https://vkg-demo.industrial/factory#> "
        "SELECT ?id WHERE { ?a a aas:AssetAdministrationShell ; fact:assetId ?id . } LIMIT 1"
    )
    try:
        with httpx.Client(timeout=5.0, trust_env=False) as client:
            r1 = client.get(ONTOP_REFORMULATE_URL, params={"query": probe_q})
            if r1.status_code != 200 or "SELECT" not in r1.text.upper():
                return False, f"reformulate status={r1.status_code}"
            r2 = client.post(
                ONTOP_SPARQL_URL,
                data={"query": probe_q},
                headers={"Accept": "application/sparql-results+json"},
            )
            if r2.status_code != 200:
                return False, f"sparql status={r2.status_code}"
            return True, "ok"
    except Exception as exc:
        return False, str(exc)
