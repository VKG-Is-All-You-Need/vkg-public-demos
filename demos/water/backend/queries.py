"""GeoSPARQL cross-schema query catalog and live Ontop 5.2.1 client (/sparql & /ontop/reformulate)."""

from __future__ import annotations

import re
import time
from dataclasses import dataclass
from typing import Any

import httpx
from loguru import logger

from .config import ONTOP_BASE_URL
from .db import get_conn


@dataclass(frozen=True)
class PresetQuery:
    query_id: str
    title: str
    subtitle: str
    min_version: str
    schemas_touched: tuple[str, ...]
    expected_postgis_fns: tuple[str, ...]
    spatial_focus: dict[str, Any]
    sparql: str


PRESET_QUERIES: tuple[PresetQuery, ...] = (
    PresetQuery(
        query_id="leak_affected_facilities",
        title="爆管 500m 内受压降影响的敏感建筑",
        subtitle="geof:distance → ST_DistanceSphere · 跨 hydraulic + gis Schema · OWL 2 QL 子类推理",
        min_version="v1.0",
        schemas_touched=("hydraulic", "gis"),
        expected_postgis_fns=("ST_DISTANCESPHERE",),
        spatial_focus={"type": "leak_radius", "radius_m": 500.0},
        sparql="""PREFIX geo: <http://www.opengis.net/ont/geosparql#>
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
ORDER BY ?distMeters""",
    ),
    PresetQuery(
        query_id="nearby_isolation_valves",
        title="爆管点 650m 内可用隔离阀门空间定位",
        subtitle="geof:distance → ST_DistanceSphere · 跨 hydraulic + gis Schema",
        min_version="v1.0",
        schemas_touched=("hydraulic", "gis"),
        expected_postgis_fns=("ST_DISTANCESPHERE",),
        spatial_focus={"type": "leak_radius", "radius_m": 650.0},
        sparql="""PREFIX geo: <http://www.opengis.net/ont/geosparql#>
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
ORDER BY ?distMeters""",
    ),
    PresetQuery(
        query_id="nearest_idle_crew",
        title="距离漏点最近的空闲抢修车队空间检索",
        subtitle="geof:distance → ST_DistanceSphere · 跨 hydraulic + ops Schema",
        min_version="v1.0",
        schemas_touched=("hydraulic", "ops"),
        expected_postgis_fns=("ST_DISTANCESPHERE",),
        spatial_focus={"type": "leak_crews", "radius_m": 800.0},
        sparql="""PREFIX geo: <http://www.opengis.net/ont/geosparql#>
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
ORDER BY ?distMeters""",
    ),
    PresetQuery(
        query_id="low_pressure_zone_overlay",
        title="低压越限管段与敏感建筑片区空间叠加",
        subtitle="geof:sfIntersects + geof:sfWithin → ST_Intersects + ST_Within · 跨 gis + hydraulic",
        min_version="v1.0",
        schemas_touched=("gis", "hydraulic"),
        expected_postgis_fns=("ST_INTERSECTS", "ST_WITHIN"),
        spatial_focus={"type": "zone_overlay"},
        sparql="""PREFIX geo: <http://www.opengis.net/ont/geosparql#>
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
ORDER BY ?pressureM ?pipeId""",
    ),
    PresetQuery(
        query_id="stormwater_v11_coupled",
        title="[v1.1 演化] 暴雨内涝排水井与供水爆管空间联防",
        subtitle="s4watr:StormwaterDrain · geof:distance + geof:sfWithin → ST_DistanceSphere + ST_Within · 跨 hydro + hydraulic + gis",
        min_version="v1.1",
        schemas_touched=("hydro", "hydraulic", "gis"),
        expected_postgis_fns=("ST_DISTANCESPHERE", "ST_WITHIN"),
        spatial_focus={"type": "stormwater_overlay", "radius_m": 650.0},
        sparql="""PREFIX geo: <http://www.opengis.net/ont/geosparql#>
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
ORDER BY DESC(?waterLevelCm)""",
    ),
)

PRESET_BY_ID: dict[str, PresetQuery] = {q.query_id: q for q in PRESET_QUERIES}


def get_active_semantic_version() -> str:
    """Read the currently active semantic version from audit.semantic_state."""
    with get_conn(autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT active_version FROM audit.semantic_state WHERE id = 1")
            row = cur.fetchone()
    return row["active_version"] if row else "v1.0"


def extract_native_sql(reformulate_text: str) -> str:
    """Extract the clean SQL portion from Ontop /ontop/reformulate IQ tree text."""
    lines = reformulate_text.strip().splitlines()
    for idx, line in enumerate(lines):
        if line.strip().upper().startswith("SELECT "):
            return "\n".join(lines[idx:]).strip()
    return reformulate_text.strip()


def detect_postgis_functions(sql_text: str) -> list[str]:
    """Return sorted unique PostGIS ST_* function names found in rewritten SQL."""
    found = set(re.findall(r"\bST_[A-Za-z0-9_]+\b", sql_text, flags=re.IGNORECASE))
    return sorted({fn.upper() for fn in found})


def check_ontop_health() -> dict[str, Any]:
    """Probe Ontop endpoint with a lightweight SPARQL query."""
    t0 = time.perf_counter()
    try:
        r = httpx.get(
            f"{ONTOP_BASE_URL}/sparql",
            params={"query": "SELECT ?s WHERE { ?s a <https://saref.etsi.org/saref4watr/Pipe> } LIMIT 1"},
            headers={"Accept": "application/sparql-results+json"},
            timeout=5.0,
        )
        r.raise_for_status()
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return {"ok": True, "endpoint": ONTOP_BASE_URL, "latency_ms": latency_ms}
    except Exception as exc:
        return {"ok": False, "endpoint": ONTOP_BASE_URL, "error": str(exc)}


def execute_geosparql_query(
    sparql: str,
    query_id: str | None = None,
) -> dict[str, Any]:
    """Run both Ontop /ontop/reformulate and /sparql and return full transparency payload."""
    active_version = get_active_semantic_version()
    t0 = time.perf_counter()

    with httpx.Client(timeout=20.0) as client:
        ref_resp = client.get(
            f"{ONTOP_BASE_URL}/ontop/reformulate",
            params={"query": sparql},
        )
        if ref_resp.status_code != 200:
            raise RuntimeError(
                f"Ontop /ontop/reformulate failed (HTTP {ref_resp.status_code}): {ref_resp.text[:400]}"
            )
        raw_plan = ref_resp.text
        rewritten_sql = extract_native_sql(raw_plan)
        postgis_fns = detect_postgis_functions(rewritten_sql)

        sparql_resp = client.get(
            f"{ONTOP_BASE_URL}/sparql",
            params={"query": sparql},
            headers={"Accept": "application/sparql-results+json"},
        )
        if sparql_resp.status_code != 200:
            raise RuntimeError(
                f"Ontop /sparql failed (HTTP {sparql_resp.status_code}): {sparql_resp.text[:400]}"
            )
        payload = sparql_resp.json()

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    vars_list: list[str] = payload.get("head", {}).get("vars", [])
    rows: list[dict[str, Any]] = []
    for binding in payload.get("results", {}).get("bindings", []):
        row: dict[str, Any] = {}
        for var in vars_list:
            cell = binding.get(var)
            if cell is None:
                row[var] = None
            else:
                val = cell.get("value")
                dt = cell.get("datatype", "")
                if dt.endswith("#double") or dt.endswith("#decimal") or dt.endswith("#float"):
                    try:
                        row[var] = round(float(val), 2)
                    except ValueError:
                        row[var] = val
                elif dt.endswith("#integer") or dt.endswith("#int"):
                    try:
                        row[var] = int(val)
                    except ValueError:
                        row[var] = val
                elif dt.endswith("#boolean"):
                    row[var] = val == "true"
                else:
                    row[var] = val
        rows.append(row)

    preset = PRESET_BY_ID.get(query_id) if query_id else None
    logger.info(
        "GeoSPARQL query={} version={} rows={} postgis_fns={} latency={}ms",
        query_id or "custom",
        active_version,
        len(rows),
        postgis_fns,
        elapsed_ms,
    )
    return {
        "query_id": query_id or "custom",
        "title": preset.title if preset else "自定义 GeoSPARQL 查询",
        "subtitle": preset.subtitle if preset else "Ontop 5.2.1 实时改写至 PostGIS 空间 SQL",
        "schemas_touched": list(preset.schemas_touched) if preset else ["gis", "hydraulic", "ops"],
        "spatial_focus": preset.spatial_focus if preset else None,
        "semantic_version": active_version,
        "query_mode": "跨 Schema 空间虚拟查询（单一 PostGIS 多 Schema）",
        "sparql": sparql,
        "rewritten_sql": rewritten_sql,
        "reformulate_plan": raw_plan,
        "postgis_functions": postgis_fns,
        "columns": vars_list,
        "rows": rows,
        "row_count": len(rows),
        "latency_ms": elapsed_ms,
    }


def list_preset_queries() -> list[dict[str, Any]]:
    """Return preset query metadata annotated with availability for the active semantic version."""
    active_version = get_active_semantic_version()
    out = []
    for q in PRESET_QUERIES:
        available = True
        if q.min_version == "v1.1" and active_version != "v1.1":
            available = False
        out.append(
            {
                "query_id": q.query_id,
                "title": q.title,
                "subtitle": q.subtitle,
                "min_version": q.min_version,
                "available": available,
                "schemas_touched": list(q.schemas_touched),
                "expected_postgis_fns": list(q.expected_postgis_fns),
                "spatial_focus": q.spatial_focus,
                "sparql": q.sparql,
            }
        )
    return out
