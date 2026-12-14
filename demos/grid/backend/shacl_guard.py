"""In-transaction SHACL guardrail validator powered by rdflib + pyshacl.

Strictly evaluates candidate state graphs in-process against the active immutable
version's `shapes.ttl` WITHOUT invoking Ontop over HTTP.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from pyshacl import validate as pyshacl_validate
from rdflib import Graph, Literal, Namespace, URIRef
from rdflib.namespace import RDF, SH, XSD

from backend.config import ALLOWED_SEMANTIC_VERSIONS, SEMANTIC_ROOT

GRID = Namespace("http://vkg.demo/grid#")


def load_shapes_graph(semantic_version: str) -> tuple[Graph, Path]:
    if semantic_version not in ALLOWED_SEMANTIC_VERSIONS:
        raise ValueError(f"Unsupported semantic version: {semantic_version}")
    shapes_path = SEMANTIC_ROOT / semantic_version / "shapes.ttl"
    if not shapes_path.exists():
        raise FileNotFoundError(f"SHACL shapes file not found: {shapes_path}")
    g = Graph()
    g.parse(str(shapes_path), format="turtle")
    return g, shapes_path


def validate_data_graph(data_graph: Graph, semantic_version: str) -> dict[str, Any]:
    """Run pyshacl against the active version's shapes.ttl and return structured violations."""
    shapes_graph, shapes_path = load_shapes_graph(semantic_version)
    conforms, results_graph, results_text = pyshacl_validate(
        data_graph,
        shacl_graph=shapes_graph,
        inference="none",
        abort_on_first=False,
        allow_infos=False,
        allow_warnings=False,
    )

    violations: list[dict[str, Any]] = []
    for res in results_graph.subjects(RDF.type, SH.ValidationResult):
        focus = results_graph.value(res, SH.focusNode)
        path = results_graph.value(res, SH.resultPath)
        msg = results_graph.value(res, SH.resultMessage)
        severity = results_graph.value(res, SH.resultSeverity)
        val = results_graph.value(res, SH.value)
        shape = results_graph.value(res, SH.sourceShape)
        constraint = results_graph.value(res, SH.sourceConstraintComponent)
        violations.append(
            {
                "focus_node": str(focus) if focus else "",
                "result_path": str(path).split("#")[-1] if path else "",
                "severity": str(severity).split("#")[-1] if severity else "Violation",
                "message": str(msg) if msg else "SHACL constraint violated",
                "value": str(val) if val is not None else None,
                "source_shape": str(shape).split("#")[-1] if shape else "",
                "constraint": str(constraint).split("#")[-1] if constraint else "",
            }
        )

    return {
        "conforms": bool(conforms) and len(violations) == 0,
        "semantic_version": semantic_version,
        "shapes_file": str(shapes_path.relative_to(SEMANTIC_ROOT.parent)),
        "violation_count": len(violations),
        "violations": violations,
        "report_text": results_text.strip(),
    }


def build_tie_switch_graph(
    line_id: int,
    is_tie_switch: bool,
    converged: bool,
    max_loading_percent: float,
    min_critical_vm_pu: float,
    deenergized_critical_count: int,
) -> Graph:
    g = Graph()
    g.bind("grid", GRID)
    node = URIRef(f"http://vkg.demo/grid/eval/tie-switch/{line_id}")
    g.add((node, RDF.type, GRID.TieSwitchEvaluation))
    g.add((node, GRID.isTieSwitch, Literal(bool(is_tie_switch), datatype=XSD.boolean)))
    g.add((node, GRID.powerFlowConverged, Literal(bool(converged), datatype=XSD.boolean)))
    g.add((node, GRID.simulatedMaxLoadingPercent, Literal(float(max_loading_percent), datatype=XSD.double)))
    g.add((node, GRID.simulatedMinCriticalBusVmPu, Literal(float(min_critical_vm_pu), datatype=XSD.double)))
    g.add((node, GRID.deenergizedCriticalBusCount, Literal(int(deenergized_critical_count), datatype=XSD.integer)))
    return g


def build_load_shed_graph(
    bus_id: int,
    load_tier: int,
    shed_mw: float,
    exceeds_curtailable: bool,
    converged: bool,
) -> Graph:
    g = Graph()
    g.bind("grid", GRID)
    node = URIRef(f"http://vkg.demo/grid/eval/load-shed/{bus_id}")
    g.add((node, RDF.type, GRID.LoadShedEvaluation))
    g.add((node, GRID.targetLoadTier, Literal(int(load_tier), datatype=XSD.integer)))
    g.add((node, GRID.shedMw, Literal(float(shed_mw), datatype=XSD.double)))
    g.add((node, GRID.exceedsCurtailable, Literal(bool(exceeds_curtailable), datatype=XSD.boolean)))
    g.add((node, GRID.powerFlowConverged, Literal(bool(converged), datatype=XSD.boolean)))
    return g


def build_work_order_graph(
    order_id: str,
    crew_on_duty: bool,
    crew_available: bool,
    sufficient_spare_stock: bool,
    part_qty: int,
) -> Graph:
    g = Graph()
    g.bind("grid", GRID)
    node = URIRef(f"http://vkg.demo/grid/eval/work-order/{order_id}")
    g.add((node, RDF.type, GRID.MaintenanceOrderEvaluation))
    g.add((node, GRID.crewOnDuty, Literal(bool(crew_on_duty), datatype=XSD.boolean)))
    g.add((node, GRID.crewAvailable, Literal(bool(crew_available), datatype=XSD.boolean)))
    g.add((node, GRID.sufficientSpareStock, Literal(bool(sufficient_spare_stock), datatype=XSD.boolean)))
    g.add((node, GRID.partQty, Literal(int(part_qty), datatype=XSD.integer)))
    return g


def build_v2g_discharge_graph(
    hub_id: str,
    soc_percent: float,
    exceeds_max_discharge: bool,
    hub_online: bool,
    converged: bool,
) -> Graph:
    g = Graph()
    g.bind("grid", GRID)
    node = URIRef(f"http://vkg.demo/grid/eval/v2g/{hub_id}")
    g.add((node, RDF.type, GRID.V2GDischargeEvaluation))
    g.add((node, GRID.hubSocPercent, Literal(float(soc_percent), datatype=XSD.double)))
    g.add((node, GRID.exceedsMaxDischarge, Literal(bool(exceeds_max_discharge), datatype=XSD.boolean)))
    g.add((node, GRID.hubOnline, Literal(bool(hub_online), datatype=XSD.boolean)))
    g.add((node, GRID.powerFlowConverged, Literal(bool(converged), datatype=XSD.boolean)))
    return g
