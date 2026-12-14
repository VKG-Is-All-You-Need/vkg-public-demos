"""In-transaction SHACL guardrail validation using rdflib + pyshacl.

NEVER opens a separate Ontop HTTP session during write validation: all candidate
state is assembled directly from locked DB rows + WNTR hydraulic pre-simulation
into a small temporary rdflib Graph and validated locally via pyshacl.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from loguru import logger
from pyshacl import validate
from rdflib import Graph, Literal, Namespace, RDF, RDFS, URIRef
from rdflib.namespace import SH, XSD

from .config import SEMANTIC_DIR
from .sim import HydraulicSimResult

WATER = Namespace("https://vkg.city/water#")
S4WATR = Namespace("https://saref.etsi.org/saref4watr/")


def load_shapes_graph(version: str = "v1.0") -> tuple[Graph, Path]:
    """Load the immutable SHACL shapes file for the active semantic version."""
    shapes_path = SEMANTIC_DIR / version / "shapes.ttl"
    if not shapes_path.exists():
        shapes_path = SEMANTIC_DIR / "v1.0" / "shapes.ttl"
    g = Graph()
    g.parse(str(shapes_path), format="turtle")
    return g, shapes_path


def validate_proposed_action(
    *,
    active_version: str,
    sim_result: HydraulicSimResult,
    facilities: list[dict[str, Any]],
    pumps: list[dict[str, Any]],
    candidate_crews: list[dict[str, Any]] | None = None,
    stormwater_drains: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Assemble temporary RDF graph of proposed post-action state and validate with pyshacl."""
    data_graph = Graph()
    data_graph.bind("water", WATER)
    data_graph.bind("s4watr", S4WATR)

    entity_labels: dict[str, tuple[str, str]] = {}

    # 1. Critical facilities (Hospitals, Fire Hydrants, Water Plant) with simulated pressures
    for fac in facilities:
        if not fac["is_critical"]:
            continue
        fid = fac["facility_id"]
        uri = URIRef(f"https://vkg.city/water/facility/{fid}")
        entity_labels[str(uri)] = (fid, fac["name"])
        data_graph.add((uri, RDF.type, WATER.CriticalFacility))
        if fac["facility_type"] == "hospital":
            data_graph.add((uri, RDF.type, WATER.Hospital))
        elif fac["facility_type"] == "fire_hydrant":
            data_graph.add((uri, RDF.type, WATER.FireHydrant))
        data_graph.add((uri, WATER.entityId, Literal(fid, datatype=XSD.string)))
        data_graph.add((uri, WATER.name, Literal(fac["name"], datatype=XSD.string)))
        node_state = sim_result.nodes.get(fac["served_by_node_id"])
        sim_p = float(node_state.pressure_m) if node_state else 0.0
        data_graph.add((uri, WATER.simulatedPressureM, Literal(sim_p, datatype=XSD.double)))

    # 2. Monitored junctions (siphon / negative pressure guardrail)
    for node_id, nstate in sim_result.nodes.items():
        if node_id in ("N-9", "N-2"):  # skip reservoir & elevated tank
            continue
        uri = URIRef(f"https://vkg.city/water/node/{node_id}")
        entity_labels[str(uri)] = (node_id, f"管网节点 {node_id}")
        data_graph.add((uri, RDF.type, WATER.MonitoredJunction))
        data_graph.add((uri, WATER.entityId, Literal(node_id, datatype=XSD.string)))
        data_graph.add((uri, WATER.simulatedPressureM, Literal(float(nstate.pressure_m), datatype=XSD.double)))

    # 3. Proposed Pump speeds
    for pump in pumps:
        pid = pump["pump_id"]
        uri = URIRef(f"https://vkg.city/water/pump/{pid}")
        entity_labels[str(uri)] = (pid, pump["name"])
        data_graph.add((uri, RDF.type, S4WATR.Pump))
        data_graph.add((uri, WATER.entityId, Literal(pid, datatype=XSD.string)))
        data_graph.add(
            (uri, WATER.speedMultiplier, Literal(float(pump["speed_multiplier"]), datatype=XSD.double))
        )

    # 4. Candidate repair crews being dispatched
    for crew in candidate_crews or []:
        cid = crew["crew_id"]
        uri = URIRef(f"https://vkg.city/water/crew/{cid}")
        entity_labels[str(uri)] = (cid, crew["name"])
        data_graph.add((uri, RDF.type, WATER.DispatchCandidateCrew))
        data_graph.add((uri, WATER.entityId, Literal(cid, datatype=XSD.string)))
        data_graph.add((uri, WATER.priorStatus, Literal(str(crew["status"]))))

    # 5. Optional stormwater drains (v1.1 joint flood-risk check if explicitly passed)
    for drain in stormwater_drains or []:
        did = drain["drain_id"]
        uri = URIRef(f"https://vkg.city/water/drain/{did}")
        entity_labels[str(uri)] = (did, drain["name"])
        data_graph.add((uri, RDF.type, S4WATR.StormwaterDrain))
        data_graph.add((uri, WATER.entityId, Literal(did, datatype=XSD.string)))
        data_graph.add((uri, WATER.waterLevelCm, Literal(float(drain["water_level_cm"]), datatype=XSD.double)))

    shapes_graph, shapes_path = load_shapes_graph(active_version)
    conforms, results_graph, results_text = validate(
        data_graph,
        shacl_graph=shapes_graph,
        inference="none",
        abort_on_first=False,
        meta_shacl=False,
        advanced=False,
    )

    violations: list[dict[str, Any]] = []
    for result_node in results_graph.subjects(RDF.type, SH.ValidationResult):
        focus = results_graph.value(result_node, SH.focusNode)
        path = results_graph.value(result_node, SH.resultPath)
        val = results_graph.value(result_node, SH.value)
        msg = results_graph.value(result_node, SH.resultMessage)
        sev = results_graph.value(result_node, SH.resultSeverity)
        shape = results_graph.value(result_node, SH.sourceShape)
        focus_str = str(focus) if focus else ""
        eid, ename = entity_labels.get(focus_str, (focus_str.rsplit("/", 1)[-1], focus_str))
        violations.append(
            {
                "focus_node": focus_str,
                "entity_id": eid,
                "entity_name": ename,
                "result_path": str(path).rsplit("#", 1)[-1] if path else "",
                "value": round(float(val), 3) if val and str(val).replace(".", "", 1).replace("-", "", 1).isdigit() else (str(val) if val is not None else None),
                "severity": str(sev).rsplit("#", 1)[-1] if sev else "Violation",
                "message": str(msg) if msg else "SHACL constraint violated",
                "source_shape": str(shape).rsplit("#", 1)[-1] if shape else "",
            }
        )

    violations.sort(key=lambda v: (v["entity_id"], v["result_path"]))
    logger.info(
        "In-transaction pyshacl validation version={} triples={} conforms={} violations={}",
        active_version,
        len(data_graph),
        conforms,
        len(violations),
    )
    return {
        "conforms": bool(conforms),
        "violations": violations,
        "summary_text": results_text.strip(),
        "graph_triples": len(data_graph),
        "shapes_file": str(shapes_path.relative_to(SEMANTIC_DIR.parent)),
        "active_version": active_version,
    }


def validate_v11_stormwater_samples(v11_shapes_path: Path) -> dict[str, Any]:
    """Run pyshacl unit verification on v1.1 shapes (both conforming and flood-violation cases)."""
    shapes_graph = Graph()
    shapes_graph.parse(str(v11_shapes_path), format="turtle")

    # Sample A: Normal drain (water level 68.5 cm < 120.0 cm) -> MUST conform
    g_ok = Graph()
    u_ok = URIRef("https://vkg.city/water/drain/SAMPLE-OK")
    g_ok.add((u_ok, RDF.type, S4WATR.StormwaterDrain))
    g_ok.add((u_ok, WATER.waterLevelCm, Literal(68.5, datatype=XSD.double)))
    ok_conforms, _, _ = validate(g_ok, shacl_graph=shapes_graph, inference="none")

    # Sample B: Flood-risk drain (water level 142.0 cm >= 120.0 cm) -> MUST violate
    g_bad = Graph()
    u_bad = URIRef("https://vkg.city/water/drain/SAMPLE-FLOOD")
    g_bad.add((u_bad, RDF.type, S4WATR.StormwaterDrain))
    g_bad.add((u_bad, WATER.waterLevelCm, Literal(142.0, datatype=XSD.double)))
    bad_conforms, bad_res_graph, _ = validate(g_bad, shacl_graph=shapes_graph, inference="none")
    bad_msgs = [
        str(bad_res_graph.value(n, SH.resultMessage))
        for n in bad_res_graph.subjects(RDF.type, SH.ValidationResult)
    ]

    passed = bool(ok_conforms) and (not bool(bad_conforms)) and len(bad_msgs) >= 1
    return {
        "passed": passed,
        "normal_sample_conforms": bool(ok_conforms),
        "flood_sample_rejected": not bool(bad_conforms),
        "flood_violation_messages": bad_msgs,
    }
