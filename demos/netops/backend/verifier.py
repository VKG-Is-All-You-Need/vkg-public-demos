"""Automated end-to-end acceptance test suite invoked by `cli.py verify`."""

from __future__ import annotations

from typing import Any

import httpx
from loguru import logger

from backend.config import BACKEND_BASE_URL, WEB_PORT
from backend.db import get_rw_conn, verify_prov_hash_chain
from backend.ontop_client import PRESET_QUERIES


def _assert(cond: bool, msg: str) -> None:
    if not cond:
        raise AssertionError(msg)


def run_end_to_end_verification(*, check_web: bool = True) -> dict[str, Any]:
    """Run all 5 mandatory acceptance checks against live Postgres + Ontop + FastAPI (+ Web)."""
    results: list[dict[str, Any]] = []
    client = httpx.Client(base_url=BACKEND_BASE_URL, timeout=90.0, trust_env=False)

    def record(name: str, passed: bool, details: dict[str, Any]) -> None:
        results.append({"check": name, "passed": passed, "details": details})
        level = "INFO" if passed else "ERROR"
        logger.log(level, "[VERIFY] {} -> {}", name, "PASS" if passed else "FAIL")

    try:
        # Ensure baseline starts cleanly at v1.0
        evo_state = client.get("/api/evolution/status").json()
        if evo_state["active_version"] != "v1.0":
            r_rb = client.post("/api/evolution/rollback", json={"version": "v1.0", "actor": "verifier@netops"})
            _assert(r_rb.status_code == 200, f"Pre-rollback to v1.0 failed: {r_rb.text}")

        r_seed = client.post("/api/scenario/seed", json={"drop_ai_fabric": True})
        _assert(r_seed.status_code == 200, f"Seed failed: {r_seed.text}")

        r_inj = client.post("/api/scenario/inject-fault")
        _assert(r_inj.status_code == 200, f"Fault injection failed: {r_inj.text}")
        inj = r_inj.json()
        _assert(inj["alarms_generated"] >= 20, f"Expected >=20 cascade alarms, got {inj['alarms_generated']}")

        # ------------------------------------------------------------------
        # Check 1: Real Cross-Schema SPARQL + Ontop /ontop/reformulate SQL
        # ------------------------------------------------------------------
        v10_presets = [q for q in PRESET_QUERIES if q["min_version"] == "v1.0"]
        q_summaries: list[dict[str, Any]] = []
        for q in v10_presets:
            resp = client.post("/api/vkg/query", json={"sparql": q["sparql"]})
            _assert(resp.status_code == 200, f"Preset query {q['id']} failed: {resp.text}")
            data = resp.json()
            _assert(data["row_count"] >= 1, f"Preset query {q['id']} returned 0 rows")
            _assert("SELECT" in data["reformulated_sql"].upper(), f"No SQL returned for {q['id']}")
            if q["id"] == "alarm-storm-root-cause":
                sql_l = data["reformulated_sql"].lower()
                _assert('"telemetry"."event_records"' in sql_l, "SQL missing telemetry.event_records")
                _assert('"cmdb"."network_links"' in sql_l, "SQL missing cmdb.network_links")
                _assert('"itsm"."change_requests"' in sql_l, "SQL missing itsm.change_requests")
                _assert(data["rows"][0]["rootLinkId"] == "LNK-SP1-LF1", "Unexpected rootLinkId")
                _assert(int(data["rows"][0]["activeAlarmCount"]) >= 20, "Unexpected activeAlarmCount")
            q_summaries.append(
                {
                    "id": q["id"],
                    "rows": data["row_count"],
                    "elapsed_ms": data["elapsed_ms"],
                    "sql_preview": data["reformulated_sql"].replace("\n", " ")[:140],
                }
            )
        record("1_vkg_cross_schema_sparql_and_reformulate", True, {"queries": q_summaries})

        # ------------------------------------------------------------------
        # Check 2: SHACL Violations Strictly Reject & Rollback (DB Unchanged)
        # ------------------------------------------------------------------
        with get_rw_conn(autocommit=True) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT link_status, traffic_role, utilization_pct, row_version "
                    "FROM cmdb.network_links WHERE link_id = 'LNK-SP1-LF1'"
                )
                link_before_bad = dict(cur.fetchone())

        # 2a: Direct isolate on sole Tier-1 active link -> Tier1RedundancyShape violation
        r_bad_iso = client.post(
            "/api/actions/isolate",
            json={"link_id": "LNK-SP1-LF1", "actor": "verifier@netops"},
        )
        _assert(r_bad_iso.status_code == 200, f"Bad isolate HTTP error: {r_bad_iso.text}")
        bad_iso = r_bad_iso.json()
        _assert(bad_iso["executed"] is False, "Forbidden isolate should not execute")
        _assert(bad_iso["tx_rolled_back"] is True, "Forbidden isolate should roll back tx")
        _assert(bad_iso["shacl"]["conforms"] is False, "Expected SHACL non-conformance")
        _assert(bad_iso["shacl"]["violation_count"] >= 1, "Expected >=1 SHACL violation")

        # 2b: Reroute onto overloaded backup LNK-SP2-LF2 (>85%) -> BackupCapacityThresholdShape violation
        r_bad_rrt = client.post(
            "/api/actions/reroute",
            json={
                "source_link_id": "LNK-SP1-LF1",
                "backup_link_id": "LNK-SP2-LF2",
                "actor": "verifier@netops",
            },
        )
        _assert(r_bad_rrt.status_code == 200, f"Bad reroute HTTP error: {r_bad_rrt.text}")
        bad_rrt = r_bad_rrt.json()
        _assert(bad_rrt["executed"] is False and bad_rrt["tx_rolled_back"] is True, "Overload reroute must reject")
        _assert(bad_rrt["shacl"]["conforms"] is False, "Expected overload SHACL violation")

        # Confirm operational DB row was NOT modified at all
        with get_rw_conn(autocommit=True) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT link_status, traffic_role, utilization_pct, row_version "
                    "FROM cmdb.network_links WHERE link_id = 'LNK-SP1-LF1'"
                )
                link_after_bad = dict(cur.fetchone())
        _assert(link_before_bad == link_after_bad, f"DB mutated after SHACL rejection: {link_before_bad} vs {link_after_bad}")

        record(
            "2_shacl_violation_strict_rollback_db_unchanged",
            True,
            {
                "tier1_isolate_violations": len(bad_iso["shacl"]["violations"]),
                "overload_reroute_violations": len(bad_rrt["shacl"]["violations"]),
                "projected_overload_pct": bad_rrt.get("projected_utilization_pct"),
                "db_row_unchanged": True,
            },
        )

        # ------------------------------------------------------------------
        # Check 3: Compliant Remediation + PROV-O Hash Chain + One-Click Undo
        # ------------------------------------------------------------------
        r_rrt = client.post(
            "/api/actions/reroute",
            json={
                "source_link_id": "LNK-SP1-LF1",
                "backup_link_id": "LNK-SP2-LF1",
                "actor": "verifier@netops",
            },
        )
        _assert(r_rrt.status_code == 200, f"Compliant reroute failed: {r_rrt.text}")
        rrt = r_rrt.json()
        _assert(rrt["executed"] is True and rrt["shacl"]["conforms"] is True, "Compliant reroute must pass SHACL")

        r_iso = client.post(
            "/api/actions/isolate",
            json={"link_id": "LNK-SP1-LF1", "actor": "verifier@netops"},
        )
        _assert(r_iso.status_code == 200, f"Compliant isolate failed: {r_iso.text}")
        iso = r_iso.json()
        _assert(iso["executed"] is True and iso["shacl"]["conforms"] is True, "Post-reroute isolate must pass SHACL")

        r_crb = client.post(
            "/api/actions/rollback-change",
            json={"cr_id": "CHG-2026-0412", "actor": "verifier@netops"},
        )
        _assert(r_crb.status_code == 200, f"Change rollback failed: {r_crb.text}")
        crb = r_crb.json()
        _assert(crb["executed"] is True and crb["shacl"]["conforms"] is True, "Change rollback must pass SHACL")
        crb_op_id = crb["audit"]["op_id"]

        # Verify hash chain before undo
        with get_rw_conn(autocommit=True) as conn:
            chain_before_undo = verify_prov_hash_chain(conn)
        _assert(chain_before_undo["valid"] is True, f"Hash chain invalid: {chain_before_undo}")

        # One-click undo of rollback_change_request -> restores CHG-2026-0412 & appends undo PROV-O record
        r_undo = client.post("/api/actions/undo", json={"op_id": crb_op_id, "actor": "verifier@netops"})
        _assert(r_undo.status_code == 200, f"Undo failed: {r_undo.text}")
        undo_data = r_undo.json()
        _assert(undo_data["undone"] is True, "Undo did not report undone=True")

        with get_rw_conn(autocommit=True) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT status FROM itsm.change_requests WHERE cr_id = 'CHG-2026-0412'")
                cr_restored = cur.fetchone()["status"]
            chain_after_undo = verify_prov_hash_chain(conn)

        _assert(cr_restored == "SUSPECTED_ROOT_CAUSE", f"Expected CR restored to SUSPECTED_ROOT_CAUSE, got {cr_restored}")
        _assert(chain_after_undo["valid"] is True, f"Hash chain invalid after undo: {chain_after_undo}")
        _assert(
            chain_after_undo["checked_records"] == chain_before_undo["checked_records"] + 1,
            "Undo must append a new PROV-O record",
        )

        record(
            "3_compliant_remediation_prov_chain_and_undo",
            True,
            {
                "reroute_op_id": rrt["audit"]["op_id"],
                "isolate_op_id": iso["audit"]["op_id"],
                "rollback_cr_op_id": crb_op_id,
                "undo_op_id": undo_data["undo_op_id"],
                "restored_cr_status": cr_restored,
                "prov_chain_valid": chain_after_undo["valid"],
                "prov_chain_length": chain_after_undo["checked_records"],
            },
        )

        # ------------------------------------------------------------------
        # Check 4: Online Schema Evolution (ai_fabric -> v1.1 -> query -> rollback v1.0)
        # ------------------------------------------------------------------
        r_onb = client.post("/api/evolution/onboard-source")
        _assert(r_onb.status_code == 200 and r_onb.json()["onboarded"] is True, f"Onboard failed: {r_onb.text}")

        r_disc = client.post("/api/evolution/discover")
        _assert(r_disc.status_code == 200, f"Discover v1.1 failed: {r_disc.text}")
        disc = r_disc.json()
        _assert(disc["discovery"]["rdma_discovered"] is True, "information_schema did not discover rdma_gpu_slices")
        _assert(disc["ontop_validate"]["valid"] is True, f"Ontop validate v1.1 failed: {disc['ontop_validate']}")
        _assert(disc["pyshacl_sample_validate"]["passed"] is True, "pyshacl v1.1 sample validation failed")
        _assert(bool(disc["diffs"]["mapping.ttl"]), "Expected non-empty mapping.ttl diff")

        r_apply = client.post("/api/evolution/apply", json={"version": "v1.1", "actor": "verifier@netops"})
        _assert(r_apply.status_code == 200, f"Apply v1.1 failed: {r_apply.text}")
        _assert(r_apply.json()["active_version"] == "v1.1", "Active version not switched to v1.1")

        v11_query = next(q for q in PRESET_QUERIES if q["id"] == "v11-rdma-gpu-slices")
        r_v11_q = client.post("/api/vkg/query", json={"sparql": v11_query["sparql"]})
        _assert(r_v11_q.status_code == 200, f"v1.1 RDMA query failed: {r_v11_q.text}")
        v11_res = r_v11_q.json()
        _assert(v11_res["row_count"] == 3, f"Expected 3 RDMA GPU slices, got {v11_res['row_count']}")
        _assert('"ai_fabric"."rdma_gpu_slices"' in v11_res["reformulated_sql"].lower(), "SQL missing ai_fabric table")

        # Rollback back to v1.0 and verify v1.0 works cleanly
        r_rb = client.post("/api/evolution/rollback", json={"version": "v1.0", "actor": "verifier@netops"})
        _assert(r_rb.status_code == 200 and r_rb.json()["active_version"] == "v1.0", f"Rollback v1.0 failed: {r_rb.text}")

        r_post_rb = client.post("/api/vkg/query", json={"sparql": v10_presets[0]["sparql"]})
        _assert(r_post_rb.status_code == 200, "v1.0 query failed after rollback")

        record(
            "4_online_schema_evolution_v10_v11_rollback",
            True,
            {
                "discovered_columns": len(disc["discovery"]["columns"]),
                "ontop_validate_v11": disc["ontop_validate"]["valid"],
                "pyshacl_v11_sample": disc["pyshacl_sample_validate"]["passed"],
                "v11_rdma_slices_queried": v11_res["row_count"],
                "rollback_to_v10": True,
            },
        )

        # ------------------------------------------------------------------
        # Check 5: Consecutive POST /api/demo/reset Preserves Audit & PROV-O Chain
        # ------------------------------------------------------------------
        r_aud_before = client.get("/api/audit/operations")
        _assert(r_aud_before.status_code == 200, f"Audit fetch before reset failed: {r_aud_before.text}")
        aud_before = r_aud_before.json()
        _assert(aud_before["chain_verification"]["valid"] is True, "Audit chain invalid before demo reset")
        count_before = aud_before["chain_verification"]["checked_records"]
        _assert(count_before >= 1 and len(aud_before["operations"]) >= 1, "Expected prior audit records before reset")
        preserved_op_id = aud_before["operations"][-1]["op_id"]

        reset_runs: list[dict[str, Any]] = []
        for idx in range(2):
            r_rst = client.post(
                "/api/demo/reset",
                json={"target_version": "v1.0", "actor": "verifier@netops"},
            )
            _assert(r_rst.status_code == 200, f"Demo reset #{idx + 1} failed: {r_rst.text}")
            rst = r_rst.json()
            _assert(rst["reset"] is True, f"Demo reset #{idx + 1} did not return reset=True")
            _assert(rst["ontop_ready"] is True, f"Demo reset #{idx + 1} Ontop not ready")
            _assert(rst["active_semantic_version"] == "v1.0", f"Expected v1.0 after reset #{idx + 1}")
            _assert(rst["overview"]["kpis"]["active_alarm_count"] == 0, "Expected 0 active alarms after reset")
            _assert(rst["audit_chain"]["valid"] is True, f"Audit chain broken after reset #{idx + 1}")
            reset_runs.append(
                {
                    "attempt": idx + 1,
                    "elapsed_ms": rst["elapsed_ms"],
                    "audit_op_id": rst["audit_op_id"],
                    "checked_records": rst["audit_chain"]["checked_records"],
                }
            )

        r_aud_after = client.get("/api/audit/operations")
        _assert(r_aud_after.status_code == 200, f"Audit fetch after reset failed: {r_aud_after.text}")
        aud_after = r_aud_after.json()
        _assert(aud_after["chain_verification"]["valid"] is True, "Audit chain invalid after consecutive resets")
        _assert(
            aud_after["chain_verification"]["checked_records"] >= count_before + 2,
            f"Audit records lost during consecutive demo resets: {aud_after['chain_verification']['checked_records']} < {count_before + 2}",
        )
        op_ids_after = {op["op_id"] for op in aud_after["operations"]}
        _assert(
            preserved_op_id in op_ids_after,
            f"Historical audit op_id {preserved_op_id} missing after consecutive demo resets",
        )

        record(
            "5_demo_reset_idempotent_preserves_audit_chain",
            True,
            {
                "records_before": count_before,
                "records_after": aud_after["chain_verification"]["checked_records"],
                "preserved_historical_op_id": preserved_op_id,
                "prov_chain_valid": aud_after["chain_verification"]["valid"],
                "runs": reset_runs,
            },
        )

        # Restore clean demonstrable Act 1 state (v1.0, seeded + fault injected ready for demo walkthrough!)
        client.post("/api/scenario/seed", json={"drop_ai_fabric": True})
        client.post("/api/scenario/inject-fault")

        # ------------------------------------------------------------------
        # Check 6: Backend Health & Web Frontend Serving (127.0.0.1)
        # ------------------------------------------------------------------
        r_health = client.get("/api/health")
        _assert(r_health.status_code == 200 and r_health.json()["status"] == "healthy", "Backend health check failed")
        web_details: dict[str, Any] = {"backend_health": r_health.json()}

        if check_web:
            with httpx.Client(timeout=8.0, trust_env=False) as web_client:
                for url in (
                    f"http://127.0.0.1:{WEB_PORT}/",
                    f"http://127.0.0.1:{WEB_PORT}/api/health",
                ):
                    wr = web_client.get(url)
                    _assert(wr.status_code == 200, f"Web check failed for {url}: HTTP {wr.status_code}")
                    web_details[url] = wr.status_code

        record("6_backend_and_web_serving", True, web_details)

        return {
            "all_passed": all(r["passed"] for r in results),
            "checks_passed": sum(1 for r in results if r["passed"]),
            "checks_total": len(results),
            "results": results,
        }
    except Exception as exc:
        logger.exception("Verification failed: {}", exc)
        record("verification_exception", False, {"error": str(exc)})
        return {
            "all_passed": False,
            "checks_passed": sum(1 for r in results if r["passed"]),
            "checks_total": len(results),
            "results": results,
        }
    finally:
        client.close()
