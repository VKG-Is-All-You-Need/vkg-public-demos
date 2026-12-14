"""Ontop 5.2.1 VKG HTTP client for real SPARQL execution and SQL reformulation."""

from __future__ import annotations

import re
import time
from typing import Any

import httpx
from loguru import logger

from backend.config import ONTOP_REFORMULATE_URL, ONTOP_SPARQL_URL

_FORBIDDEN_SPARQL = re.compile(
    r"\b(INSERT|DELETE|LOAD|CLEAR|DROP|CREATE|COPY|MOVE|ADD|WITH|SILENT)\b",
    re.IGNORECASE,
)
_SCHEMA_MENTION = re.compile(r'"(pms|scada|erp|audit|der)"\."([a-zA-Z0-9_]+)"')


def validate_readonly_select(sparql: str) -> str:
    """Strictly verify that a SPARQL query is a read-only SELECT query."""
    cleaned = sparql.strip()
    if not cleaned:
        raise ValueError("SPARQL 查询不能为空。")

    # Replace IRIs (<...>) and string literals FIRST so '#' inside URIs is never treated as a comment
    def _mask_tokens(match: re.Match[str]) -> str:
        tok = match.group(0)
        if tok.startswith("<"):
            return "<IRI>"
        if tok.startswith("#"):
            return ""
        return '""'

    sanitized = re.sub(
        r'<[^>\s]*>|"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'|#[^\n]*',
        _mask_tokens,
        cleaned,
    )

    if _FORBIDDEN_SPARQL.search(sanitized):
        raise ValueError("仅允许执行只读 SPARQL SELECT 查询，已拦截写操作关键字。")

    # Strip PREFIX and BASE declarations from the head
    head = sanitized.strip()
    while True:
        m = re.match(
            r"^(?:PREFIX\s+[A-Za-z0-9_-]*:\s*<IRI>|BASE\s+<IRI>)\s*",
            head,
            re.IGNORECASE,
        )
        if not m:
            break
        head = head[m.end():].lstrip()

    if not re.match(r"^SELECT\b", head, re.IGNORECASE):
        raise ValueError("仅支持只读 SPARQL SELECT 查询。")

    return cleaned


def extract_native_sql(reformulate_text: str) -> tuple[str, str]:
    """Split Ontop /ontop/reformulate output into clean native SQL and full IQ plan."""
    iq_plan = reformulate_text.strip()
    lines = iq_plan.splitlines()
    sql_start = None
    for idx, line in enumerate(lines):
        stripped = line.lstrip().upper()
        if stripped.startswith("SELECT ") or stripped.startswith("WITH ") or stripped == "SELECT":
            sql_start = idx
            break
    if sql_start is not None:
        native_sql = "\n".join(lines[sql_start:]).strip()
    else:
        native_sql = iq_plan
    return native_sql, iq_plan


def extract_referenced_tables(sql: str) -> tuple[list[str], list[str]]:
    """Extract referenced PostgreSQL schemas and schema.table identifiers from rewritten SQL."""
    schemas: list[str] = []
    tables: list[str] = []
    for schema, table in _SCHEMA_MENTION.findall(sql):
        if schema not in schemas:
            schemas.append(schema)
        fq = f"{schema}.{table}"
        if fq not in tables:
            tables.append(fq)
    return schemas, tables


def execute_vkg_query(sparql: str, semantic_version: str) -> dict[str, Any]:
    """Send identical read-only SELECT SPARQL to Ontop /ontop/reformulate and /sparql."""
    query = validate_readonly_select(sparql)
    t0 = time.perf_counter()

    with httpx.Client(timeout=25.0, trust_env=False) as client:
        r_sql = client.get(
            ONTOP_REFORMULATE_URL,
            params={"query": query},
            headers={"Accept": "text/plain"},
        )
        if r_sql.status_code != 200:
            logger.warning(f"Ontop reformulate error {r_sql.status_code}: {r_sql.text[:400]}")
            raise RuntimeError(f"Ontop SQL 改写失败 ({r_sql.status_code}): {r_sql.text[:300]}")

        r_res = client.get(
            ONTOP_SPARQL_URL,
            params={"query": query},
            headers={"Accept": "application/sparql-results+json"},
        )
        if r_res.status_code != 200:
            logger.warning(f"Ontop SPARQL error {r_res.status_code}: {r_res.text[:400]}")
            raise RuntimeError(f"Ontop SPARQL 执行失败 ({r_res.status_code}): {r_res.text[:300]}")

    duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    native_sql, iq_plan = extract_native_sql(r_sql.text)
    schemas, tables = extract_referenced_tables(native_sql)

    payload = r_res.json()
    columns: list[str] = payload.get("head", {}).get("vars", [])
    rows: list[dict[str, Any]] = []
    for binding in payload.get("results", {}).get("bindings", []):
        row: dict[str, Any] = {}
        for col in columns:
            cell = binding.get(col)
            if cell is None:
                row[col] = None
            else:
                val = cell.get("value")
                dt = cell.get("datatype", "")
                if dt.endswith("#integer") or dt.endswith("#int"):
                    try:
                        row[col] = int(val)
                    except (ValueError, TypeError):
                        row[col] = val
                elif dt.endswith("#double") or dt.endswith("#decimal") or dt.endswith("#float"):
                    try:
                        row[col] = round(float(val), 5)
                    except (ValueError, TypeError):
                        row[col] = val
                elif dt.endswith("#boolean"):
                    row[col] = str(val).lower() == "true"
                else:
                    row[col] = val
        rows.append(row)

    return {
        "sparql": query,
        "sql": native_sql,
        "iq_plan": iq_plan,
        "columns": columns,
        "rows": rows,
        "row_count": len(rows),
        "duration_ms": duration_ms,
        "semantic_version": semantic_version,
        "schemas_touched": schemas,
        "tables_touched": tables,
        "cross_schema": len(schemas) > 1,
    }
