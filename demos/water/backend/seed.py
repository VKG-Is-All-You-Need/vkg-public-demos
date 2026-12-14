"""Deterministic PostGIS spatial seeding (WNTR Net1.inp -> Urban District) and burst injection."""

from __future__ import annotations

import hashlib
import json
import uuid
from typing import Any

from loguru import logger

from .config import city_to_wgs84, wntr_to_city
from .db import get_conn
from .sim import HydraulicSimResult, load_net1_model, run_hydraulic_simulation

# 4 municipal service zones (defined in city meters [min_x, min_y, max_x, max_y])
SERVICE_ZONES = [
    ("ZONE-NORTH", "城北水厂与科教片区", "utility_education", 40.0, 640.0, 1280.0, 1100.0),
    ("ZONE-CENTER", "城中核心医疗商业片区", "medical_commercial", 300.0, 260.0, 960.0, 640.0),
    ("ZONE-EAST", "城东滨河科创片区", "innovation_residential", 960.0, 260.0, 1280.0, 640.0),
    ("ZONE-SOUTH", "城南安居与消防保障片区", "residential_fire", 300.0, 20.0, 1020.0, 260.0),
]

NODE_METADATA: dict[str, tuple[str, str]] = {
    "9": ("西郊原水取水库", "ZONE-NORTH"),
    "2": ("北山高位调蓄水塔", "ZONE-NORTH"),
    "10": ("水厂加压出厂节点 J10", "ZONE-NORTH"),
    "11": ("城北西路节点 J11", "ZONE-NORTH"),
    "12": ("城北中轴节点 J12", "ZONE-NORTH"),
    "13": ("城北东湖节点 J13", "ZONE-NORTH"),
    "21": ("市医院中心节点 J21", "ZONE-CENTER"),
    "22": ("中环广场核心节点 J22", "ZONE-CENTER"),
    "23": ("城东科创节点 J23", "ZONE-EAST"),
    "31": ("城南消防节点 J31", "ZONE-SOUTH"),
    "32": ("南岸社区节点 J32", "ZONE-SOUTH"),
}

PIPE_METADATA: dict[str, tuple[str, str, str]] = {
    "10": ("西线输水主干管 P10", "球墨铸铁 DN450", "trunk"),
    "110": ("水塔调蓄连接管 P110", "钢管 DN450", "trunk"),
    "11": ("北环主干西段 P11", "球墨铸铁 DN350", "trunk"),
    "12": ("北环主干东段 P12", "球墨铸铁 DN250", "distribution"),
    "111": ("城西纵贯主干管 P111", "球墨铸铁 DN250", "trunk"),
    "112": ("中轴纵贯主干管 P112", "球墨铸铁 DN300", "trunk"),
    "113": ("城东环网联络管 P113", "球墨铸铁 DN200", "bypass"),
    "21": ("中环核心配水主干 P21", "球墨铸铁 DN250", "trunk"),
    "22": ("东环配水主干 P22", "球墨铸铁 DN300", "distribution"),
    "121": ("城南西线配水管 P121", "球墨铸铁 DN200", "distribution"),
    "122": ("城南东线配水管 P122", "PE100 DN150", "distribution"),
    "31": ("南环联络配水管 P31", "PE100 DN150", "bypass"),
}

# Valves positioned along their respective pipes (fraction t from start to end node)
VALVE_DEFS = [
    ("V-TRUNK-10", "西线主干总阀 V10", "P-10", "trunk_main", "水厂调度一班", "ZONE-NORTH", 0.50),
    ("V-TRUNK-110", "水塔出流总阀 V110", "P-110", "trunk_main", "水厂调度一班", "ZONE-NORTH", 0.50),
    ("V-TRUNK-111", "城西主干进水总阀 V111", "P-111", "trunk_main", "主干管网运维班", "ZONE-NORTH", 0.35),
    ("V-TRUNK-112", "中轴主干进水总阀 V112", "P-112", "trunk_main", "主干管网运维班", "ZONE-NORTH", 0.35),
    ("V-ISO-21A", "中环主干西侧隔离阀 V21A", "P-21", "isolation", "城中阀门精控班", "ZONE-CENTER", 0.22),
    ("V-ISO-21B", "中环主干东侧隔离阀 V21B", "P-21", "isolation", "城中阀门精控班", "ZONE-CENTER", 0.78),
    ("V-ISO-22", "东环联络隔离阀 V22", "P-22", "isolation", "城东阀门运维班", "ZONE-EAST", 0.50),
    ("V-BYP-113", "城东环网保压旁路阀 V113", "P-113", "bypass", "城东阀门运维班", "ZONE-EAST", 0.50),
    ("V-ISO-121", "城南西线隔离阀 V121", "P-121", "isolation", "城南应急运维班", "ZONE-SOUTH", 0.45),
    ("V-ISO-122", "城南东线隔离阀 V122", "P-122", "isolation", "城南应急运维班", "ZONE-SOUTH", 0.45),
]

# Surface sensitive facilities: (id, name, type, is_critical, min_p, height_m, pop, node_id, zone_id, x, y, w, d)
FACILITY_DEFS = [
    ("FAC-HOSP-01", "市中心三甲医院", "hospital", True, 15.0, 44.0, 3200, "N-21", "ZONE-CENTER", 530.0, 520.0, 74.0, 54.0),
    ("FAC-HYD-01", "中环广场消防栓 #01", "fire_hydrant", True, 15.0, 6.0, 0, "N-22", "ZONE-CENTER", 790.0, 495.0, 14.0, 14.0),
    ("FAC-SCH-01", "市实验第一中学", "school", False, 15.0, 24.0, 2600, "N-22", "ZONE-CENTER", 660.0, 325.0, 78.0, 48.0),
    ("FAC-RES-01", "翠湖花园小区", "residential", False, 15.0, 36.0, 4200, "N-21", "ZONE-CENTER", 430.0, 350.0, 66.0, 52.0),
    ("FAC-HYD-02", "城南大道消防栓 #02", "fire_hydrant", True, 15.0, 6.0, 0, "N-31", "ZONE-SOUTH", 500.0, 165.0, 14.0, 14.0),
    ("FAC-RES-02", "南岸安居苑", "residential", False, 15.0, 34.0, 3800, "N-32", "ZONE-SOUTH", 815.0, 155.0, 72.0, 50.0),
    ("FAC-SCH-02", "城东科创小学", "school", False, 15.0, 22.0, 1500, "N-23", "ZONE-EAST", 1110.0, 495.0, 68.0, 46.0),
    ("FAC-HYD-03", "东环园区消防栓 #03", "fire_hydrant", True, 15.0, 6.0, 0, "N-23", "ZONE-EAST", 1145.0, 395.0, 14.0, 14.0),
    ("FAC-HOSP-02", "城北妇幼保健院", "hospital", True, 15.0, 32.0, 1400, "N-12", "ZONE-NORTH", 855.0, 865.0, 64.0, 46.0),
    ("FAC-RES-03", "东湖康养社区", "residential", False, 15.0, 30.0, 2100, "N-13", "ZONE-NORTH", 1155.0, 855.0, 68.0, 52.0),
    ("FAC-RES-04", "文昌雅苑小区", "residential", False, 15.0, 28.0, 2900, "N-11", "ZONE-NORTH", 490.0, 855.0, 66.0, 48.0),
    ("FAC-PLANT-01", "西郊中心净水厂", "water_plant", True, 15.0, 20.0, 180, "N-10", "ZONE-NORTH", 215.0, 820.0, 82.0, 58.0),
]

# Municipal repair crews: (crew_id, name, team_code, status, specialty, city_x, city_y)
CREW_DEFS = [
    ("CREW-01", "城中突击抢修一队", "T-01", "IDLE", "DN300+主干爆管抢修", 610.0, 610.0),
    ("CREW-02", "城南应急保障三队", "T-03", "IDLE", "消防与医院保压", 590.0, 180.0),
    ("CREW-03", "城北管网巡检二队", "T-02", "IDLE", "主干阀门机电维护", 890.0, 790.0),
    ("CREW-04", "城东综合抢修四队", "T-04", "ON_SITE", "常规管网测漏巡检", 1130.0, 560.0),
]


def _rect_wkt_4326(min_x: float, min_y: float, max_x: float, max_y: float) -> str:
    """Build closed WGS84 Polygon WKT from local city meter rectangle."""
    p1 = city_to_wgs84(min_x, min_y)
    p2 = city_to_wgs84(max_x, min_y)
    p3 = city_to_wgs84(max_x, max_y)
    p4 = city_to_wgs84(min_x, max_y)
    return (
        f"POLYGON(({p1[0]} {p1[1]}, {p2[0]} {p2[1]}, "
        f"{p3[0]} {p3[1]}, {p4[0]} {p4[1]}, {p1[0]} {p1[1]}))"
    )


def apply_hydraulic_result_to_db(conn: Any, sim_res: HydraulicSimResult) -> None:
    """Persist WNTR hydraulic simulation results into hydraulic.node_telemetry & pipe_telemetry."""
    with conn.cursor() as cur:
        for node in sim_res.nodes.values():
            cur.execute(
                """
                INSERT INTO hydraulic.node_telemetry (
                    node_id, pressure_m, head_m, demand_lps,
                    baseline_pressure_m, pressure_drop_m, alert_level, sim_scenario, updated_at
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, NOW())
                ON CONFLICT (node_id) DO UPDATE SET
                    pressure_m = EXCLUDED.pressure_m,
                    head_m = EXCLUDED.head_m,
                    demand_lps = EXCLUDED.demand_lps,
                    baseline_pressure_m = EXCLUDED.baseline_pressure_m,
                    pressure_drop_m = EXCLUDED.pressure_drop_m,
                    alert_level = EXCLUDED.alert_level,
                    sim_scenario = EXCLUDED.sim_scenario,
                    updated_at = NOW()
                """,
                (
                    node.node_id,
                    node.pressure_m,
                    node.head_m,
                    node.demand_lps,
                    node.baseline_pressure_m,
                    node.pressure_drop_m,
                    node.alert_level,
                    sim_res.scenario,
                ),
            )
        for pipe in sim_res.pipes.values():
            cur.execute(
                """
                INSERT INTO hydraulic.pipe_telemetry (
                    pipe_id, flow_lps, velocity_ms, headloss_m,
                    pressure_gradient, is_low_pressure_risk, sim_scenario, updated_at
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, NOW())
                ON CONFLICT (pipe_id) DO UPDATE SET
                    flow_lps = EXCLUDED.flow_lps,
                    velocity_ms = EXCLUDED.velocity_ms,
                    headloss_m = EXCLUDED.headloss_m,
                    pressure_gradient = EXCLUDED.pressure_gradient,
                    is_low_pressure_risk = EXCLUDED.is_low_pressure_risk,
                    sim_scenario = EXCLUDED.sim_scenario,
                    updated_at = NOW()
                """,
                (
                    pipe.pipe_id,
                    pipe.flow_lps,
                    pipe.velocity_ms,
                    pipe.headloss_m,
                    pipe.pressure_gradient,
                    pipe.is_low_pressure_risk,
                    sim_res.scenario,
                ),
            )


def _compute_op_hash(
    prev_hash: str,
    op_id: str,
    action_type: str,
    actor: str,
    target_entities: Any,
    after_state: Any,
    shacl_conforms: bool,
) -> str:
    payload = "|".join(
        [
            prev_hash,
            op_id,
            action_type,
            actor,
            json.dumps(target_entities, sort_keys=True, ensure_ascii=False),
            json.dumps(after_state, sort_keys=True, ensure_ascii=False),
            "true" if shacl_conforms else "false",
        ]
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def seed_database(preserve_semantic_version: bool = True) -> dict[str, Any]:
    """Deterministically reset and seed GIS, WNTR baseline hydraulics, Ops, and Audit tables."""
    wn = load_net1_model()
    baseline_sim = run_hydraulic_simulation(scenario="baseline")

    with get_conn() as conn:
        with conn.cursor() as cur:
            # Clean operational & GIS tables cleanly in FK order
            cur.execute("DELETE FROM audit.prov_operations")
            cur.execute("DELETE FROM ops.work_orders")
            cur.execute("DELETE FROM ops.repair_crews")
            cur.execute("DELETE FROM hydraulic.leak_events")
            cur.execute("DELETE FROM hydraulic.pipe_telemetry")
            cur.execute("DELETE FROM hydraulic.node_telemetry")
            cur.execute("DELETE FROM gis.sensitive_facilities")
            cur.execute("DELETE FROM gis.pumps")
            cur.execute("DELETE FROM gis.valves")
            cur.execute("DELETE FROM gis.water_pipes")
            cur.execute("DELETE FROM gis.water_nodes")

            # 1. Service Zones (upsert so evolved hydro.stormwater_drain_nodes FK never breaks)
            for zone_id, name, dtype, x1, y1, x2, y2 in SERVICE_ZONES:
                wkt = _rect_wkt_4326(x1, y1, x2, y2)
                cur.execute(
                    """
                    INSERT INTO gis.service_zones (zone_id, name, district_type, geom, geom_3857)
                    VALUES (
                        %s, %s, %s,
                        ST_GeomFromText(%s, 4326),
                        ST_Transform(ST_GeomFromText(%s, 4326), 3857)
                    )
                    ON CONFLICT (zone_id) DO UPDATE SET
                        name = EXCLUDED.name,
                        district_type = EXCLUDED.district_type,
                        geom = EXCLUDED.geom,
                        geom_3857 = EXCLUDED.geom_3857
                    """,
                    (zone_id, name, dtype, wkt, wkt),
                )

            # 2. Water Nodes (exact WNTR Net1.inp nodes mapped to real WGS84 coordinates)
            node_city_coords: dict[str, tuple[float, float]] = {}
            for wntr_id in wn.node_name_list:
                node_obj = wn.get_node(wntr_id)
                node_id = f"N-{wntr_id}"
                cx, cy = wntr_to_city(node_obj.coordinates[0], node_obj.coordinates[1])
                node_city_coords[node_id] = (cx, cy)
                lon, lat = city_to_wgs84(cx, cy)
                name, zone_id = NODE_METADATA[wntr_id]
                ntype = node_obj.node_type.lower()
                elev = float(getattr(node_obj, "elevation", 210.0) or 210.0)
                cur.execute(
                    """
                    INSERT INTO gis.water_nodes (
                        node_id, wntr_id, name, node_type, elevation_m, zone_id,
                        city_x, city_y, geom, geom_3857
                    )
                    VALUES (
                        %s, %s, %s, %s, %s, %s, %s, %s,
                        ST_SetSRID(ST_MakePoint(%s, %s), 4326),
                        ST_Transform(ST_SetSRID(ST_MakePoint(%s, %s), 4326), 3857)
                    )
                    """,
                    (node_id, wntr_id, name, ntype, round(elev, 2), zone_id, cx, cy, lon, lat, lon, lat),
                )

            # 3. Water Pipes (exact WNTR Net1.inp pipes)
            pipe_endpoints: dict[str, tuple[tuple[float, float], tuple[float, float]]] = {}
            for wntr_pipe in wn.pipe_name_list:
                pipe_obj = wn.get_link(wntr_pipe)
                pipe_id = f"P-{wntr_pipe}"
                from_id = f"N-{pipe_obj.start_node_name}"
                to_id = f"N-{pipe_obj.end_node_name}"
                p1_xy = node_city_coords[from_id]
                p2_xy = node_city_coords[to_id]
                pipe_endpoints[pipe_id] = (p1_xy, p2_xy)
                lon1, lat1 = city_to_wgs84(*p1_xy)
                lon2, lat2 = city_to_wgs84(*p2_xy)
                line_wkt = f"LINESTRING({lon1} {lat1}, {lon2} {lat2})"
                name, material, pclass = PIPE_METADATA[wntr_pipe]
                cur.execute(
                    """
                    INSERT INTO gis.water_pipes (
                        pipe_id, wntr_id, name, from_node_id, to_node_id,
                        diameter_mm, length_m, material, pipe_class, status,
                        geom, geom_3857
                    )
                    VALUES (
                        %s, %s, %s, %s, %s, %s, %s, %s, %s, 'OPEN',
                        ST_GeomFromText(%s, 4326),
                        ST_Transform(ST_GeomFromText(%s, 4326), 3857)
                    )
                    """,
                    (
                        pipe_id,
                        wntr_pipe,
                        name,
                        from_id,
                        to_id,
                        round(float(pipe_obj.diameter) * 1000.0, 1),
                        round(float(pipe_obj.length), 1),
                        material,
                        pclass,
                        line_wkt,
                        line_wkt,
                    ),
                )

            # 4. Valves
            for vid, vname, pid, vrole, team, zid, frac in VALVE_DEFS:
                (x1, y1), (x2, y2) = pipe_endpoints[pid]
                vx = round(x1 + (x2 - x1) * frac, 2)
                vy = round(y1 + (y2 - y1) * frac, 2)
                lon, lat = city_to_wgs84(vx, vy)
                cur.execute(
                    """
                    INSERT INTO gis.valves (
                        valve_id, name, pipe_id, valve_role, status, crew_team,
                        zone_id, city_x, city_y, geom, geom_3857
                    )
                    VALUES (
                        %s, %s, %s, %s, 'OPEN', %s, %s, %s, %s,
                        ST_SetSRID(ST_MakePoint(%s, %s), 4326),
                        ST_Transform(ST_SetSRID(ST_MakePoint(%s, %s), 4326), 3857)
                    )
                    """,
                    (vid, vname, pid, vrole, team, zid, vx, vy, lon, lat, lon, lat),
                )

            # 5. Booster Pump (WNTR Pump '9' from N-9 -> N-10)
            p_start = node_city_coords["N-9"]
            p_end = node_city_coords["N-10"]
            px = round((p_start[0] + p_end[0]) * 0.5, 2)
            py = round((p_start[1] + p_end[1]) * 0.5, 2)
            plon, plat = city_to_wgs84(px, py)
            cur.execute(
                """
                INSERT INTO gis.pumps (
                    pump_id, wntr_id, name, from_node_id, to_node_id,
                    status, speed_multiplier, max_speed, city_x, city_y, geom, geom_3857
                )
                VALUES (
                    'PUMP-9', '9', '西郊加压主泵站 #1', 'N-9', 'N-10',
                    'RUNNING', 1.0, 1.35, %s, %s,
                    ST_SetSRID(ST_MakePoint(%s, %s), 4326),
                    ST_Transform(ST_SetSRID(ST_MakePoint(%s, %s), 4326), 3857)
                )
                """,
                (px, py, plon, plat, plon, plat),
            )

            # 6. Surface Sensitive Facilities (Points + Polygon Footprints)
            for (
                fid,
                fname,
                ftype,
                crit,
                min_p,
                height,
                pop,
                nid,
                zid,
                fx,
                fy,
                fw,
                fd,
            ) in FACILITY_DEFS:
                lon, lat = city_to_wgs84(fx, fy)
                fp_wkt = _rect_wkt_4326(fx - fw / 2, fy - fd / 2, fx + fw / 2, fy + fd / 2)
                cur.execute(
                    """
                    INSERT INTO gis.sensitive_facilities (
                        facility_id, name, facility_type, is_critical, min_pressure_m,
                        height_m, population, served_by_node_id, zone_id,
                        city_x, city_y, width_m, depth_m,
                        geom, geom_3857, footprint, footprint_3857
                    )
                    VALUES (
                        %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
                        ST_SetSRID(ST_MakePoint(%s, %s), 4326),
                        ST_Transform(ST_SetSRID(ST_MakePoint(%s, %s), 4326), 3857),
                        ST_GeomFromText(%s, 4326),
                        ST_Transform(ST_GeomFromText(%s, 4326), 3857)
                    )
                    """,
                    (
                        fid,
                        fname,
                        ftype,
                        crit,
                        min_p,
                        height,
                        pop,
                        nid,
                        zid,
                        fx,
                        fy,
                        fw,
                        fd,
                        lon,
                        lat,
                        lon,
                        lat,
                        fp_wkt,
                        fp_wkt,
                    ),
                )

            # 7. Repair Crews
            for cid, cname, tcode, status, spec, cx, cy in CREW_DEFS:
                lon, lat = city_to_wgs84(cx, cy)
                cur.execute(
                    """
                    INSERT INTO ops.repair_crews (
                        crew_id, name, team_code, status, specialty,
                        city_x, city_y, geom, geom_3857
                    )
                    VALUES (
                        %s, %s, %s, %s, %s, %s, %s,
                        ST_SetSRID(ST_MakePoint(%s, %s), 4326),
                        ST_Transform(ST_SetSRID(ST_MakePoint(%s, %s), 4326), 3857)
                    )
                    """,
                    (cid, cname, tcode, status, spec, cx, cy, lon, lat, lon, lat),
                )

            # 8. Baseline WNTR Hydraulics
            apply_hydraulic_result_to_db(conn, baseline_sim)

            # 9. Genesis PROV-O Record
            op_id = "OP-GENESIS-0001"
            prev_hash = "0" * 64
            targets = {"scenario": "baseline", "network": "EPANET Net1.inp"}
            after_state = {
                "min_junction_pressure_m": baseline_sim.min_junction_pressure_m,
                "leak_flow_lps": 0.0,
                "pump_speed": 1.0,
            }
            op_hash = _compute_op_hash(prev_hash, op_id, "seed_baseline", "system:seed", targets, after_state, True)
            cur.execute(
                """
                INSERT INTO audit.prov_operations (
                    op_id, action_type, actor, target_entities,
                    before_state, after_state, shacl_conforms, shacl_report,
                    prev_hash, op_hash
                )
                VALUES (%s, 'seed_baseline', 'system:seed', %s::jsonb, '{}'::jsonb, %s::jsonb, TRUE, %s::jsonb, %s, %s)
                """,
                (
                    op_id,
                    json.dumps(targets, ensure_ascii=False),
                    json.dumps(after_state, ensure_ascii=False),
                    json.dumps({"conforms": True, "violations": []}, ensure_ascii=False),
                    prev_hash,
                    op_hash,
                ),
            )

            if not preserve_semantic_version:
                cur.execute(
                    """
                    UPDATE audit.semantic_state
                    SET active_version = 'v1.0', candidate_version = NULL, approved_version = NULL, updated_at = NOW()
                    WHERE id = 1
                    """
                )

        conn.commit()

    logger.info("Seeded PostGIS water_vkg with WNTR Net1.inp baseline (min_junc_P={} mH2O)", baseline_sim.min_junction_pressure_m)
    return {
        "status": "seeded",
        "network": "EPANET Net1.inp",
        "nodes": len(baseline_sim.nodes),
        "pipes": len(baseline_sim.pipes),
        "valves": len(VALVE_DEFS),
        "facilities": len(FACILITY_DEFS),
        "crews": len(CREW_DEFS),
        "min_junction_pressure_m": baseline_sim.min_junction_pressure_m,
    }


def reset_business_state_preserve_audit(actor: str = "operator:demo_reset") -> dict[str, Any]:
    """Reset gis/hydraulic/ops operational state to baseline WITHOUT clearing audit.* or PROV-O hash chain."""
    with get_conn(autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) AS cnt FROM gis.water_nodes")
            node_cnt = cur.fetchone()["cnt"]
    if node_cnt == 0:
        return seed_database(preserve_semantic_version=True)

    baseline_sim = run_hydraulic_simulation(scenario="baseline")
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("UPDATE gis.valves SET status = 'OPEN', row_version = row_version + 1")
            cur.execute("UPDATE gis.water_pipes SET status = 'OPEN', row_version = row_version + 1")
            cur.execute(
                """
                UPDATE gis.pumps
                SET status = 'RUNNING', speed_multiplier = 1.0, row_version = row_version + 1
                """
            )
            cur.execute("DELETE FROM ops.work_orders")
            cur.execute(
                """
                UPDATE ops.repair_crews
                SET status = CASE WHEN crew_id = 'CREW-04' THEN 'ON_SITE' ELSE 'IDLE' END,
                    assigned_order_id = NULL,
                    row_version = row_version + 1
                """
            )
            cur.execute("DELETE FROM hydraulic.leak_events")
            apply_hydraulic_result_to_db(conn, baseline_sim)
        conn.commit()

    logger.info(
        "Reset gis/hydraulic/ops business state to baseline while preserving audit chain (actor={}, min_junc_P={} mH2O)",
        actor,
        baseline_sim.min_junction_pressure_m,
    )
    return {
        "status": "business_reset_audit_preserved",
        "actor": actor,
        "min_junction_pressure_m": baseline_sim.min_junction_pressure_m,
        "leak_flow_lps": 0.0,
    }


def inject_burst(pipe_id: str = "P-21", leak_emitter: float = 0.04, actor: str = "operator:drill") -> dict[str, Any]:
    """Inject a real pipe burst on a trunk main, recompute WNTR hydraulics, and persist leak event."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            # Verify pipe exists & get endpoints
            cur.execute(
                """
                SELECT p.pipe_id, p.name, p.from_node_id, p.to_node_id,
                       nf.city_x AS x1, nf.city_y AS y1,
                       nt.city_x AS x2, nt.city_y AS y2
                FROM gis.water_pipes p
                JOIN gis.water_nodes nf ON p.from_node_id = nf.node_id
                JOIN gis.water_nodes nt ON p.to_node_id = nt.node_id
                WHERE p.pipe_id = %s
                """,
                (pipe_id,),
            )
            pipe_row = cur.fetchone()
            if not pipe_row:
                raise ValueError(f"Unknown pipe_id: {pipe_id}")

            # Reset open valves & baseline pump speed for clean burst drill
            cur.execute("UPDATE gis.valves SET status = 'OPEN', row_version = row_version + 1")
            cur.execute("UPDATE gis.water_pipes SET status = 'OPEN', row_version = row_version + 1")
            cur.execute("UPDATE gis.water_pipes SET status = 'BURST', row_version = row_version + 1 WHERE pipe_id = %s", (pipe_id,))
            cur.execute("UPDATE gis.pumps SET status = 'RUNNING', speed_multiplier = 1.0, row_version = row_version + 1")
            cur.execute("UPDATE ops.repair_crews SET status = 'IDLE', assigned_order_id = NULL, row_version = row_version + 1 WHERE crew_id != 'CREW-04'")
            cur.execute("DELETE FROM hydraulic.leak_events")

            # Compute genuine WNTR hydraulic state under active burst
            sim_res = run_hydraulic_simulation(
                closed_valve_ids=(),
                burst_pipe_id=pipe_id,
                leak_emitter=leak_emitter,
                pump_speed=1.0,
                scenario=f"burst_{pipe_id}",
            )
            apply_hydraulic_result_to_db(conn, sim_res)

            mx = round((pipe_row["x1"] + pipe_row["x2"]) * 0.5, 2)
            my = round((pipe_row["y1"] + pipe_row["y2"]) * 0.5, 2)
            lon, lat = city_to_wgs84(mx, my)
            near_node = pipe_row["from_node_id"]
            p_drop = sim_res.nodes[near_node].pressure_drop_m
            leak_id = f"LEAK-{pipe_id.replace('-', '')}-01"

            cur.execute(
                """
                INSERT INTO hydraulic.leak_events (
                    leak_id, pipe_id, near_node_id, leak_area_m2,
                    leak_flow_lps, pressure_drop_m, status, severity,
                    city_x, city_y, detected_at, geom, geom_3857
                )
                VALUES (
                    %s, %s, %s, %s, %s, %s, 'ACTIVE', 'CRITICAL', %s, %s, NOW(),
                    ST_SetSRID(ST_MakePoint(%s, %s), 4326),
                    ST_Transform(ST_SetSRID(ST_MakePoint(%s, %s), 4326), 3857)
                )
                """,
                (
                    leak_id,
                    pipe_id,
                    near_node,
                    leak_emitter,
                    sim_res.leak_flow_lps,
                    p_drop,
                    mx,
                    my,
                    lon,
                    lat,
                    lon,
                    lat,
                ),
            )

            # Append PROV-O audit record
            cur.execute("SELECT op_hash FROM audit.prov_operations ORDER BY seq_no DESC LIMIT 1")
            prev_row = cur.fetchone()
            prev_hash = prev_row["op_hash"] if prev_row else ("0" * 64)
            op_id = f"OP-BURST-{uuid.uuid4().hex[:8].upper()}"
            targets = {"pipe_id": pipe_id, "leak_id": leak_id}
            after_state = {
                "leak_flow_lps": sim_res.leak_flow_lps,
                "max_pressure_drop_m": p_drop,
                "min_junction_pressure_m": sim_res.min_junction_pressure_m,
            }
            op_hash = _compute_op_hash(prev_hash, op_id, "inject_burst", actor, targets, after_state, True)
            cur.execute(
                """
                INSERT INTO audit.prov_operations (
                    op_id, action_type, actor, target_entities,
                    before_state, after_state, shacl_conforms, shacl_report,
                    prev_hash, op_hash
                )
                VALUES (%s, 'inject_burst', %s, %s::jsonb, '{}'::jsonb, %s::jsonb, TRUE, %s::jsonb, %s, %s)
                """,
                (
                    op_id,
                    actor,
                    json.dumps(targets, ensure_ascii=False),
                    json.dumps(after_state, ensure_ascii=False),
                    json.dumps({"conforms": True, "violations": []}, ensure_ascii=False),
                    prev_hash,
                    op_hash,
                ),
            )

        conn.commit()

    logger.warning(
        "Injected pipe burst {} on {} -> leak_flow={} L/s, pressure_drop={} mH2O",
        leak_id,
        pipe_id,
        sim_res.leak_flow_lps,
        p_drop,
    )
    return {
        "leak_id": leak_id,
        "pipe_id": pipe_id,
        "pipe_name": pipe_row["name"],
        "leak_flow_lps": sim_res.leak_flow_lps,
        "pressure_drop_m": p_drop,
        "min_junction_pressure_m": sim_res.min_junction_pressure_m,
        "op_id": op_id,
    }
