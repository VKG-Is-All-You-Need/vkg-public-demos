"""Real Ontop 5.2.1 VKG client: /sparql execution + /ontop/reformulate SQL inspection."""

from __future__ import annotations

import re
import time
from typing import Any

import httpx

from backend.config import ONTOP_BASE_URL, get_active_semantic_version

FORBIDDEN_SPARQL_RE = re.compile(
    r"\b(INSERT|DELETE|LOAD|CLEAR|DROP|CREATE|MOVE|COPY|ADD|CONSTRUCT|DESCRIBE|ASK)\b",
    re.IGNORECASE,
)

PRESET_QUERIES: list[dict[str, Any]] = [
    {
        "id": "alarm-storm-root-cause",
        "title": "告警风暴溯源：唯一根因变更与劣化光链路",
        "subtitle": "跨 telemetry × cmdb × itsm 三 Schema 虚拟关联",
        "schemas": ["telemetry", "cmdb", "itsm"],
        "min_version": "v1.0",
        "description": "将 20+ 条级联症状告警实时聚合至唯一根因劣化光链路，并定位关联的高危变更发布单。",
        "sparql": """PREFIX noria:  <https://w3id.org/noria/ontology/>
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
ORDER BY DESC(?activeAlarmCount)""",
    },
    {
        "id": "tier1-sla-blast-radius",
        "title": "Tier-1 业务 SLA 切片影响面全景",
        "subtitle": "跨 cmdb × telemetry × itsm 追踪劣化链路波及的核心业务",
        "schemas": ["cmdb", "telemetry", "itsm"],
        "min_version": "v1.0",
        "description": "沿着光链路依赖关系追溯受影响的核心业务切片、SLA 延迟红线与当前路由流量占比。",
        "sparql": """PREFIX noria:  <https://w3id.org/noria/ontology/>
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
ORDER BY ?slaTier ?appId DESC(?trafficSharePct)""",
    },
    {
        "id": "backup-path-capacity",
        "title": "可用冗余备用路径与切换容量核查",
        "subtitle": "跨 cmdb 冗余组核查备用链路光功率与 85% 容量余量",
        "schemas": ["cmdb"],
        "min_version": "v1.0",
        "description": "自动发现所有备用链路及其所属冗余组、当前利用率、接收光功率及对端 Spine 核心交换机，为 SHACL 护栏决策提供依据。",
        "sparql": """PREFIX noria:  <https://w3id.org/noria/ontology/>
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
ORDER BY ?redundancyGroup ?utilizationPct""",
    },
    {
        "id": "open-tickets-assets",
        "title": "未关闭高危故障单关联物理资产与值班 SRE",
        "subtitle": "跨 itsm × cmdb 贯通工单、业务切片、故障链路与责任人",
        "schemas": ["itsm", "cmdb"],
        "min_version": "v1.0",
        "description": "将 ITSM 故障工单与 CMDB 业务切片、物理链路、疑似根因变更单及值班 SRE 班组虚拟关联。",
        "sparql": """PREFIX noria:  <https://w3id.org/noria/ontology/>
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
ORDER BY ?ticketId""",
    },
    {
        "id": "v11-rdma-gpu-slices",
        "title": "[v1.1 演化] 智算 RDMA RoCEv2 GPU 训练切片与光纤依赖",
        "subtitle": "跨 ai_fabric × cmdb 查询新接入的 GPU 训练集群无损网络切片",
        "schemas": ["ai_fabric", "cmdb"],
        "min_version": "v1.1",
        "description": "仅在在线演化激活 v1.1 本体后可用：虚拟关联 ai_fabric.rdma_gpu_slices 与 cmdb 交换机/光链路，监控 ECN 丢包红线。",
        "sparql": """PREFIX noria:  <https://w3id.org/noria/ontology/>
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
ORDER BY ?sliceId""",
    },
]


def validate_readonly_select(sparql: str) -> None:
    """Strictly allow read-only SELECT SPARQL queries only."""
    cleaned = "\n".join(
        line for line in sparql.splitlines() if not line.lstrip().startswith("#")
    ).strip()
    if not cleaned:
        raise ValueError("SPARQL query cannot be empty")
    if FORBIDDEN_SPARQL_RE.search(cleaned):
        raise ValueError("Only read-only SELECT SPARQL queries are allowed")
    if not re.search(r"\bSELECT\b", cleaned, re.IGNORECASE):
        raise ValueError("Query must contain a SELECT clause")


def extract_native_sql(iq_plan: str) -> str:
    """Extract clean native PostgreSQL SQL from Ontop /ontop/reformulate IQ plan output."""
    match = re.search(r"NATIVE\s*\[[^\]]*\]\s*\n(.*)", iq_plan, re.DOTALL)
    if match:
        return match.group(1).strip()
    return iq_plan.strip()


def execute_vkg_query(sparql: str, timeout: float = 20.0) -> dict[str, Any]:
    """
    Send the exact same read-only SELECT SPARQL to:
      1) Ontop /ontop/reformulate -> real reformulated SQL
      2) Ontop /sparql            -> real JSON query results
    """
    validate_readonly_select(sparql)
    sem_ver = get_active_semantic_version()
    t0 = time.perf_counter()

    with httpx.Client(base_url=ONTOP_BASE_URL, timeout=timeout, trust_env=False) as client:
        ref_resp = client.post(
            "/ontop/reformulate",
            data={"query": sparql},
            headers={"Accept": "text/plain"},
        )
        if ref_resp.status_code != 200:
            raise RuntimeError(
                f"Ontop /ontop/reformulate failed ({ref_resp.status_code}): {ref_resp.text[:500]}"
            )
        raw_iq = ref_resp.text.strip()
        sql_text = extract_native_sql(raw_iq)

        sp_resp = client.post(
            "/sparql",
            data={"query": sparql},
            headers={"Accept": "application/sparql-results+json"},
        )
        if sp_resp.status_code != 200:
            raise RuntimeError(
                f"Ontop /sparql failed ({sp_resp.status_code}): {sp_resp.text[:500]}"
            )
        raw_json = sp_resp.json()

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    variables: list[str] = raw_json.get("head", {}).get("vars", [])
    bindings: list[dict[str, Any]] = raw_json.get("results", {}).get("bindings", [])
    rows = [
        {var: (row[var]["value"] if var in row else None) for var in variables}
        for row in bindings
    ]

    return {
        "semantic_version": sem_ver,
        "sparql": sparql,
        "reformulated_sql": sql_text,
        "reformulated_iq": raw_iq,
        "variables": variables,
        "rows": rows,
        "row_count": len(rows),
        "elapsed_ms": elapsed_ms,
        "query_mode": "跨 Schema 虚拟查询 (Ontop 5.2.1 VKG)",
    }


def probe_ontop_ready(timeout_seconds: float = 45.0, probe_sparql: str | None = None) -> dict[str, Any]:
    """Bounded readiness probe confirming BOTH /sparql and /ontop/reformulate succeed."""
    query = probe_sparql or (
        "PREFIX noria: <https://w3id.org/noria/ontology/> "
        "SELECT ?d WHERE { ?d a noria:Resource } LIMIT 1"
    )
    deadline = time.monotonic() + timeout_seconds
    last_error = "Not attempted"
    attempts = 0
    while time.monotonic() < deadline:
        attempts += 1
        try:
            res = execute_vkg_query(query, timeout=5.0)
            if res["reformulated_sql"] and "SELECT" in res["reformulated_sql"].upper():
                return {
                    "ready": True,
                    "attempts": attempts,
                    "elapsed_ms": res["elapsed_ms"],
                    "row_count": res["row_count"],
                    "semantic_version": res["semantic_version"],
                }
        except Exception as exc:
            last_error = str(exc)
        time.sleep(1.5)
    raise TimeoutError(f"Ontop readiness probe timed out after {timeout_seconds}s: {last_error}")
