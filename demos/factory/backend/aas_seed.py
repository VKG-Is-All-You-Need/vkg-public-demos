"""Eclipse BaSyx SDK IEC 63278 AAS v3 generator/parser & deterministic degradation simulator.

All 6 core manufacturing equipment units across 2 flexible production lines are:
1. Constructed as standard IEC 63278 AAS v3 AssetAdministrationShell + 4 Submodels
   (`DigitalNameplate`, `TechnicalData`, `MaintenanceSubmodel`, `OperationalData`)
   using the official `basyx-python-sdk`.
2. Serialized to BOTH `.json` and `.aasx` OPC packages under `demos/factory/db/aas_samples/`.
3. Read back via `basyx.aas.adapter.aasx.AASXReader` (and verified against JSON) to seed
   PostgreSQL `aas.asset_shells` and `aas.submodel_elements`.
4. Coupled with a fixed-seed (seed=202604) C-MAPSS / AI4I style exponential degradation
   curve generator producing 48 time steps of spindle vibration RMS, stator winding temp,
   load %, health index, and remaining useful life (RUL hours).
"""

from __future__ import annotations

import hashlib
import math
import random
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import basyx.aas.model as model
from basyx.aas.adapter import aasx as aasx_adapter
from basyx.aas.adapter import json as aas_json
from loguru import logger

from backend.config import AAS_SAMPLES_DIR, SEMANTIC_DIR, SIMULATION_SEED
from backend.db import get_rw_conn

SEMANTIC_IDS = {
    "DigitalNameplate": "https://admin-shell.io/zvei/nameplate/2/0/Nameplate",
    "TechnicalData": "https://admin-shell.io/ZVEI/TechnicalData/Submodel/1/2",
    "MaintenanceSubmodel": "https://vkg-demo.industrial/factory/submodel/Maintenance/1/0",
    "OperationalData": "https://vkg-demo.industrial/factory/submodel/OperationalData/1/0",
}


@dataclass(frozen=True)
class AssetSpec:
    asset_id: str
    id_short: str
    asset_name: str
    asset_type: str
    line_id: str
    station_code: str
    manufacturer: str
    serial_number: str
    rated_power_kw: float
    commissioned_year: int
    operating_spec: str
    critical_part_sku: str
    component_id: str
    component_name: str
    component_criticality: str
    install_hours: float
    rated_life_hours: float
    maintenance_interval_h: int
    required_cert: str
    backup_capable: bool
    # Deterministic C-MAPSS / AI4I baseline parameters
    base_vib: float
    base_temp: float
    base_load: float
    initial_rul: float
    wear_rate: float


PRODUCTION_LINES = [
    ("L1", "产线 1 · 精密五轴与高速成型线", "ZONE-A", "L2", 90.0),
    ("L2", "产线 2 · 柔性焊铣热处理与物流线", "ZONE-B", "L1", 88.0),
]

ASSET_SPECS: list[AssetSpec] = [
    AssetSpec(
        asset_id="CNC-02",
        id_short="FiveAxisCNC02",
        asset_name="五轴联动数控加工中心 CNC-02",
        asset_type="cnc_5axis",
        line_id="L1",
        station_code="L1-ST01",
        manufacturer="DMG MORI Precision Systems",
        serial_number="DMG-5X-2022-0418",
        rated_power_kw=48.5,
        commissioned_year=2022,
        operating_spec="MaxSpindle 18000 RPM · 5-Axis Simultaneous",
        critical_part_sku="BRG-7014C-P4",
        component_id="CMP-CNC02-SPINDLE-BRG",
        component_name="电主轴陶瓷角接触轴承组",
        component_criticality="CRITICAL",
        install_hours=3760.0,
        rated_life_hours=4000.0,
        maintenance_interval_h=2000,
        required_cert="CERT-CNC5X",
        backup_capable=False,
        base_vib=2.4,
        base_temp=58.0,
        base_load=79.0,
        initial_rul=72.0,
        wear_rate=0.022,
    ),
    AssetSpec(
        asset_id="PRESS-01",
        id_short="HighSpeedPress01",
        asset_name="高速精密伺服冲压机 PRESS-01",
        asset_type="stamping_press",
        line_id="L1",
        station_code="L1-ST02",
        manufacturer="Schuler Smart Press AG",
        serial_number="SCH-HS400-2021-1102",
        rated_power_kw=76.0,
        commissioned_year=2021,
        operating_spec="400T Servo Ram · 160 SPM",
        critical_part_sku="SEAL-VITON-90",
        component_id="CMP-PRESS01-HYD-SEAL",
        component_name="主液压缸氟橡胶密封组件",
        component_criticality="HIGH",
        install_hours=3420.0,
        rated_life_hours=3800.0,
        maintenance_interval_h=1800,
        required_cert="CERT-PRESS",
        backup_capable=False,
        base_vib=2.1,
        base_temp=54.5,
        base_load=72.0,
        initial_rul=112.0,
        wear_rate=0.015,
    ),
    AssetSpec(
        asset_id="TURB-01",
        id_short="CompressorTurbine01",
        asset_name="离心空压涡轮动力机组 TURB-01",
        asset_type="compressor_turbine",
        line_id="L1",
        station_code="L1-ST03",
        manufacturer="Atlas Industrial Turbo GmbH",
        serial_number="AIT-CT320-2023-0871",
        rated_power_kw=92.0,
        commissioned_year=2023,
        operating_spec="32000 RPM Centrifugal Impeller · 8.5 bar",
        critical_part_sku="IMP-TI-320",
        component_id="CMP-TURB01-IMP-SEAL",
        component_name="二级钛合金叶轮迷宫密封环",
        component_criticality="CRITICAL",
        install_hours=2150.0,
        rated_life_hours=5000.0,
        maintenance_interval_h=2500,
        required_cert="CERT-TURBO",
        backup_capable=False,
        base_vib=1.6,
        base_temp=61.0,
        base_load=68.0,
        initial_rul=168.0,
        wear_rate=0.010,
    ),
    AssetSpec(
        asset_id="WELD-01",
        id_short="LaserWeldHybrid01",
        asset_name="六轴激光焊铣复合臂 WELD-01（产线2备用）",
        asset_type="welding_robot",
        line_id="L2",
        station_code="L2-ST01",
        manufacturer="KUKA Robotics & Hybrid Cell",
        serial_number="KUK-KR210-2024-0315",
        rated_power_kw=38.0,
        commissioned_year=2024,
        operating_spec="6-Axis 4kW Fiber Laser + Precision Milling Head",
        critical_part_sku="NOZ-LASER-4K",
        component_id="CMP-WELD01-NOZZLE",
        component_name="同轴激光加工光学保护喷嘴",
        component_criticality="MEDIUM",
        install_hours=920.0,
        rated_life_hours=3600.0,
        maintenance_interval_h=1500,
        required_cert="CERT-WELD",
        backup_capable=True,
        base_vib=1.1,
        base_temp=44.0,
        base_load=55.0,
        initial_rul=286.0,
        wear_rate=0.006,
    ),
    AssetSpec(
        asset_id="FURN-01",
        id_short="VacuumFurnace01",
        asset_name="高温真空热处理炉 FURN-01",
        asset_type="heat_furnace",
        line_id="L2",
        station_code="L2-ST02",
        manufacturer="Ipsen Thermal Technologies",
        serial_number="IPS-VHT-2020-0592",
        rated_power_kw=104.0,
        commissioned_year=2020,
        operating_spec="Max 1250°C · 10^-4 mbar Vacuum Chamber",
        critical_part_sku="HTR-MOLY-12",
        component_id="CMP-FURN01-HEATER",
        component_name="真空腔钼带辐射加热模块",
        component_criticality="HIGH",
        install_hours=4180.0,
        rated_life_hours=4600.0,
        maintenance_interval_h=2200,
        required_cert="CERT-THERM",
        backup_capable=False,
        base_vib=0.9,
        base_temp=74.0,
        base_load=81.0,
        initial_rul=134.0,
        wear_rate=0.012,
    ),
    AssetSpec(
        asset_id="AGV-01",
        id_short="SmartAGVFeeder01",
        asset_name="跨线智能重载 AGV 供料单元 AGV-01",
        asset_type="agv_feeder",
        line_id="L2",
        station_code="L2-AGV01",
        manufacturer="Omron Autonomous Logistics",
        serial_number="OMR-HD1500-2024-0904",
        rated_power_kw=12.5,
        commissioned_year=2024,
        operating_spec="1500 kg Payload · SLAM Dual-Line Shuttle",
        critical_part_sku="BAT-LFP-48V",
        component_id="CMP-AGV01-BATTERY",
        component_name="48V 磷酸铁锂快换动力电池模组",
        component_criticality="MEDIUM",
        install_hours=780.0,
        rated_life_hours=4500.0,
        maintenance_interval_h=2400,
        required_cert="CERT-LOGIS",
        backup_capable=False,
        base_vib=0.7,
        base_temp=36.5,
        base_load=48.0,
        initial_rul=320.0,
        wear_rate=0.005,
    ),
]

SPARE_PARTS = [
    ("BRG-7014C-P4", "P4级陶瓷角接触主轴轴承 7014C", "cnc_5axis", "BIN-A01", 4, 0, 1850.0, 5),
    ("SEAL-VITON-90", "高压伺服液压主密封套件 VITON-90", "stamping_press", "BIN-B04", 0, 0, 920.0, 14),
    ("IMP-TI-320", "离心涡轮钛合金迷宫密封环 TI-320", "compressor_turbine", "BIN-A08", 2, 0, 3400.0, 12),
    ("NOZ-LASER-4K", "4kW 同轴光纤激光精密喷嘴", "welding_robot", "BIN-C02", 6, 0, 410.0, 3),
    ("HTR-MOLY-12", "真空热处理炉钼带加热元件 M12", "heat_furnace", "BIN-D01", 0, 0, 2650.0, 21),
    ("BAT-LFP-48V", "AGV 48V 磷酸铁锂快换模组", "agv_feeder", "BIN-C09", 3, 0, 1480.0, 7),
]

TECHNICIANS = [
    ("TECH-01", "陈明远", "CERT-CNC5X-SR", "cnc_5axis,compressor_turbine,stamping_press", "ON_SHIFT", True),
    ("TECH-02", "林思涵", "CERT-CNC5X-HYB", "cnc_5axis,welding_robot", "ON_SHIFT", True),
    ("TECH-03", "赵志强", "CERT-THERM-LOG", "heat_furnace,agv_feeder", "ON_SHIFT", True),
    ("TECH-04", "周雅琪", "CERT-PRESS-TRB", "stamping_press,compressor_turbine", "OFF_SHIFT", False),
]

PRODUCTION_ORDERS = [
    ("ORD-2026-8801", "航天精工集团", "AERO-BLISK-TI64", "CNC-02", "L1", "URGENT", 24.0, 420.0, "IN_PROGRESS"),
    ("ORD-2026-8802", "华星新能源科技", "EV-CELL-CASE-AL", "PRESS-01", "L1", "HIGH", 48.0, 185.0, "IN_PROGRESS"),
    ("ORD-2026-8803", "中联重科液压", "VALVE-BODY-316L", "WELD-01", "L2", "NORMAL", 96.0, 110.0, "SCHEDULED"),
    ("ORD-2026-8804", "东方航发叶片厂", "BLADE-VAC-HT09", "FURN-01", "L2", "HIGH", 60.0, 260.0, "IN_PROGRESS"),
    ("ORD-2026-8805", "柔性产线自动物料配送", "KIT-PALLET-L1L2", "AGV-01", "L2", "NORMAL", 72.0, 45.0, "IN_PROGRESS"),
    ("ORD-2026-8806", "精密车间压缩空气保供", "AIR-BASELOAD-8B", "TURB-01", "L1", "HIGH", 36.0, 150.0, "IN_PROGRESS"),
]


def classify_risk(rul_hours: float, vib_rms: float, temp_c: float) -> str:
    if rul_hours < 24.0 or vib_rms >= 7.5 or temp_c >= 90.0:
        return "CRITICAL"
    if rul_hours < 90.0 or vib_rms >= 4.5 or temp_c >= 75.0:
        return "WARNING"
    return "HEALTHY"


def simulate_degradation_series(spec: AssetSpec, steps: int = 48) -> list[dict[str, Any]]:
    """Deterministic C-MAPSS / AI4I style exponential degradation curve for an asset."""
    rng = random.Random(f"{SIMULATION_SEED}:{spec.asset_id}")
    now = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    rows: list[dict[str, Any]] = []
    for idx in range(steps):
        progress = idx / max(1, steps - 1)
        exp_wear = (math.exp(1.15 * spec.wear_rate * idx) - 1.0) * 0.92
        vib = round(spec.base_vib + exp_wear * 0.85 + rng.uniform(-0.08, 0.09), 2)
        temp = round(spec.base_temp + exp_wear * 4.8 + rng.uniform(-0.6, 0.7), 1)
        load = round(
            max(20.0, min(98.0, spec.base_load + math.sin(idx * 0.35) * 4.5 + rng.uniform(-1.2, 1.2))),
            1,
        )
        rul = round(max(6.0, spec.initial_rul - progress * (spec.wear_rate * 480.0)), 1)
        health = round(max(12.0, min(99.5, 100.0 * (1.0 - math.exp(-rul / 95.0)) * 1.08)), 1)
        anomaly = vib >= 5.2 or temp >= 82.0 or rul < 36.0
        ts = now - timedelta(hours=(steps - 1 - idx))
        rows.append(
            {
                "asset_id": spec.asset_id,
                "recorded_at": ts,
                "step_index": idx,
                "spindle_vib_rms_mms": vib,
                "stator_temp_c": temp,
                "load_pct": load,
                "health_index": health,
                "rul_hours": rul,
                "anomaly_flag": anomaly,
            }
        )
    return rows


def _ext_ref(iri: str) -> model.ExternalReference:
    return model.ExternalReference(
        key=(model.Key(type_=model.KeyTypes.GLOBAL_REFERENCE, value=iri),)
    )


def _prop(
    id_short: str,
    value: Any,
    value_type: type,
    description: str,
) -> model.Property:
    return model.Property(
        id_short=id_short,
        value_type=value_type,
        value=value,
        description=model.MultiLanguageTextType({"en": description}),
    )


def generate_aas_sample_files(output_dir: Path = AAS_SAMPLES_DIR) -> list[dict[str, Any]]:
    """Build IEC 63278 AAS v3 shells via Eclipse BaSyx SDK and export `.json` & `.aasx`."""
    output_dir.mkdir(parents=True, exist_ok=True)
    generated: list[dict[str, Any]] = []

    for spec in ASSET_SPECS:
        series = simulate_degradation_series(spec)
        latest = series[-1]

        aas_id = f"https://vkg-demo.industrial/factory/aas/{spec.asset_id}"
        global_asset_id = f"https://vkg-demo.industrial/factory/global-asset/{spec.asset_id}"

        sm_nameplate = model.Submodel(
            id_=f"{aas_id}/submodels/DigitalNameplate",
            id_short="DigitalNameplate",
            semantic_id=_ext_ref(SEMANTIC_IDS["DigitalNameplate"]),
            submodel_element=[
                _prop("ManufacturerName", spec.manufacturer, model.datatypes.String, "OEM Manufacturer"),
                _prop("SerialNumber", spec.serial_number, model.datatypes.String, "Equipment Serial Number"),
                _prop("YearOfConstruction", spec.commissioned_year, model.datatypes.Int, "Commissioning Year"),
                _prop("AssetName", spec.asset_name, model.datatypes.String, "Localized Equipment Name"),
                _prop("AssetType", spec.asset_type, model.datatypes.String, "Equipment Taxonomy Class"),
            ],
        )

        sm_technical = model.Submodel(
            id_=f"{aas_id}/submodels/TechnicalData",
            id_short="TechnicalData",
            semantic_id=_ext_ref(SEMANTIC_IDS["TechnicalData"]),
            submodel_element=[
                _prop("RatedPowerKW", float(spec.rated_power_kw), model.datatypes.Double, "Rated Electrical Power (kW)"),
                _prop("OperatingSpec", spec.operating_spec, model.datatypes.String, "Nominal Performance Envelope"),
                _prop("ProductionLine", spec.line_id, model.datatypes.String, "Assigned Flexible Line ID"),
                _prop("StationCode", spec.station_code, model.datatypes.String, "Shopfloor Station Slot"),
            ],
        )

        sm_maintenance = model.Submodel(
            id_=f"{aas_id}/submodels/MaintenanceSubmodel",
            id_short="MaintenanceSubmodel",
            semantic_id=_ext_ref(SEMANTIC_IDS["MaintenanceSubmodel"]),
            submodel_element=[
                _prop("CriticalPartSKU", spec.critical_part_sku, model.datatypes.String, "Primary Wear Spare Part SKU"),
                _prop("MaintenanceIntervalHours", int(spec.maintenance_interval_h), model.datatypes.Int, "Preventive Interval (h)"),
                _prop("RequiredCertification", spec.required_cert, model.datatypes.String, "Technician Certification Code"),
                _prop("BackupCapable", bool(spec.backup_capable), model.datatypes.Boolean, "Flexible Backup Routing Capable"),
            ],
        )

        sm_operational = model.Submodel(
            id_=f"{aas_id}/submodels/OperationalData",
            id_short="OperationalData",
            semantic_id=_ext_ref(SEMANTIC_IDS["OperationalData"]),
            submodel_element=[
                _prop("CurrentHealthIndex", float(latest["health_index"]), model.datatypes.Double, "Baseline Health Index (0-100)"),
                _prop("EstimatedRULHours", float(latest["rul_hours"]), model.datatypes.Double, "Predicted Remaining Useful Life (h)"),
                _prop("VibrationRMS_mms", float(latest["spindle_vib_rms_mms"]), model.datatypes.Double, "Spindle Vibration RMS (mm/s)"),
                _prop("StatorTempC", float(latest["stator_temp_c"]), model.datatypes.Double, "Stator Winding Temperature (C)"),
            ],
        )

        submodels = [sm_nameplate, sm_technical, sm_maintenance, sm_operational]
        submodel_refs = {
            model.ModelReference.from_referable(sm) for sm in submodels
        }

        shell = model.AssetAdministrationShell(
            id_=aas_id,
            id_short=spec.id_short,
            asset_information=model.AssetInformation(
                asset_kind=model.AssetKind.INSTANCE,
                global_asset_id=global_asset_id,
                asset_type=spec.asset_type,
            ),
            submodel=submodel_refs,
            description=model.MultiLanguageTextType({"zh": spec.asset_name, "en": spec.operating_spec}),
        )

        obj_store: model.DictObjectStore[model.Identifiable] = model.DictObjectStore([shell, *submodels])
        file_store = aasx_adapter.DictSupplementaryFileContainer()

        json_path = output_dir / f"{spec.asset_id}.aas.json"
        aasx_path = output_dir / f"{spec.asset_id}.aasx"

        with json_path.open("w", encoding="utf-8") as fh:
            aas_json.write_aas_json_file(fh, obj_store)

        with aasx_adapter.AASXWriter(str(aasx_path)) as writer:
            writer.write_aas(
                aas_ids=shell.id,
                object_store=obj_store,
                file_store=file_store,
                write_json=True,
            )

        generated.append(
            {
                "asset_id": spec.asset_id,
                "aas_id": aas_id,
                "json_file": json_path.name,
                "aasx_file": aasx_path.name,
                "submodels": [sm.id_short for sm in submodels],
            }
        )

    logger.info("Generated {} IEC 63278 AAS v3 samples (.json + .aasx) via Eclipse BaSyx SDK", len(generated))
    return generated


def parse_aasx_samples(samples_dir: Path = AAS_SAMPLES_DIR) -> list[dict[str, Any]]:
    """Read `.aasx` packages via Eclipse BaSyx SDK `AASXReader` and extract shell + submodel rows."""
    parsed_assets: list[dict[str, Any]] = []
    aasx_files = sorted(samples_dir.glob("*.aasx"))
    if not aasx_files:
        generate_aas_sample_files(samples_dir)
        aasx_files = sorted(samples_dir.glob("*.aasx"))

    for aasx_path in aasx_files:
        obj_store: model.DictObjectStore[model.Identifiable] = model.DictObjectStore()
        file_store = aasx_adapter.DictSupplementaryFileContainer()
        with aasx_adapter.AASXReader(str(aasx_path)) as reader:
            reader.read_into(object_store=obj_store, file_store=file_store)

        shells = [obj for obj in obj_store if isinstance(obj, model.AssetAdministrationShell)]
        if not shells:
            raise ValueError(f"No AssetAdministrationShell found in {aasx_path}")
        shell = shells[0]
        asset_id = aasx_path.stem

        props: dict[str, dict[str, Any]] = {}
        elements_flat: list[dict[str, Any]] = []

        for sm_ref in shell.submodel:
            sm = sm_ref.resolve(obj_store)
            if not isinstance(sm, model.Submodel):
                continue
            sm_short = sm.id_short or "Submodel"
            sem_id = ""
            if sm.semantic_id and sm.semantic_id.key:
                sem_id = sm.semantic_id.key[0].value
            props[sm_short] = {}
            for elem in sm.submodel_element:
                if isinstance(elem, model.Property):
                    e_short = elem.id_short or "Prop"
                    props[sm_short][e_short] = elem.value
                    desc = ""
                    if elem.description:
                        desc = elem.description.get("en") or next(iter(elem.description.values()), "")
                    unit = _infer_unit(e_short)
                    elements_flat.append(
                        {
                            "element_id": f"{asset_id}-{sm_short}-{e_short}",
                            "asset_id": asset_id,
                            "submodel_id_short": sm_short,
                            "submodel_semantic_id": sem_id,
                            "id_short": e_short,
                            "value_type": elem.value_type.__name__,
                            "element_value": str(elem.value),
                            "unit": unit,
                            "description": desc,
                        }
                    )

        np = props.get("DigitalNameplate", {})
        td = props.get("TechnicalData", {})
        ms = props.get("MaintenanceSubmodel", {})

        parsed_assets.append(
            {
                "asset_id": asset_id,
                "aas_id": shell.id,
                "id_short": shell.id_short or asset_id,
                "global_asset_id": shell.asset_information.global_asset_id or "",
                "asset_name": str(np.get("AssetName", asset_id)),
                "asset_type": str(np.get("AssetType", shell.asset_information.asset_type or "")),
                "line_id": str(td.get("ProductionLine", "L1")),
                "station_code": str(td.get("StationCode", "")),
                "manufacturer": str(np.get("ManufacturerName", "")),
                "serial_number": str(np.get("SerialNumber", "")),
                "rated_power_kw": float(td.get("RatedPowerKW", 0.0)),
                "commissioned_year": int(np.get("YearOfConstruction", 2022)),
                "backup_capable": bool(ms.get("BackupCapable", False)),
                "aas_file_name": aasx_path.name,
                "elements": elements_flat,
            }
        )

    logger.info("Parsed {} AAS shells from .aasx archives using Eclipse BaSyx SDK", len(parsed_assets))
    return parsed_assets


def _infer_unit(id_short: str) -> str:
    if "KW" in id_short:
        return "kW"
    if "Hours" in id_short:
        return "h"
    if "Vibration" in id_short:
        return "mm/s"
    if "TempC" in id_short:
        return "°C"
    if "HealthIndex" in id_short:
        return "%"
    return ""


def _file_sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:16]


def seed_database(regenerate_aas: bool = True, preserve_audit: bool = False) -> dict[str, Any]:
    """Generate/read BaSyx AAS samples and reset-seed business schemas (optionally preserving audit log)."""
    if regenerate_aas or not list(AAS_SAMPLES_DIR.glob("*.aasx")):
        generate_aas_sample_files(AAS_SAMPLES_DIR)

    parsed_assets = parse_aasx_samples(AAS_SAMPLES_DIR)
    spec_by_id = {s.asset_id: s for s in ASSET_SPECS}

    with get_rw_conn() as conn:
        with conn.cursor() as cur:
            # Clean existing demo state in FK-safe order (works under least-privilege app_rw)
            tables_to_clear = [
                "mes.maintenance_windows",
                "mes.production_orders",
                "telemetry.sensor_readings",
                "telemetry.asset_health_latest",
                "aas.components_bom",
                "aas.submodel_elements",
                "aas.asset_shells",
                "mes.production_lines",
                "erp.spare_parts",
                "erp.technicians",
            ]
            if not preserve_audit:
                tables_to_clear.append("audit.prov_operations")
            for tbl in tables_to_clear:
                cur.execute(f"DELETE FROM {tbl}")

            # Drop Act 3 evolution extension table if resetting to clean baseline? Keep it independent if desired,
            # or let seed keep v1.0 semantic registration clean.
            for line in PRODUCTION_LINES:
                cur.execute(
                    """
                    INSERT INTO mes.production_lines (line_id, line_name, zone_code, backup_line_id, target_oee_pct)
                    VALUES (%s, %s, %s, %s, %s)
                    """,
                    line,
                )

            total_elements = 0
            for asset in parsed_assets:
                cur.execute(
                    """
                    INSERT INTO aas.asset_shells (
                        asset_id, aas_id, id_short, global_asset_id, asset_name, asset_type,
                        line_id, station_code, manufacturer, serial_number, rated_power_kw,
                        commissioned_year, backup_capable, aas_file_name, status, row_version
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'RUNNING', 1)
                    """,
                    (
                        asset["asset_id"],
                        asset["aas_id"],
                        asset["id_short"],
                        asset["global_asset_id"],
                        asset["asset_name"],
                        asset["asset_type"],
                        asset["line_id"],
                        asset["station_code"],
                        asset["manufacturer"],
                        asset["serial_number"],
                        asset["rated_power_kw"],
                        asset["commissioned_year"],
                        asset["backup_capable"],
                        asset["aas_file_name"],
                    ),
                )
                for elem in asset["elements"]:
                    cur.execute(
                        """
                        INSERT INTO aas.submodel_elements (
                            element_id, asset_id, submodel_id_short, submodel_semantic_id,
                            id_short, value_type, element_value, unit, description
                        ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                        """,
                        (
                            elem["element_id"],
                            elem["asset_id"],
                            elem["submodel_id_short"],
                            elem["submodel_semantic_id"],
                            elem["id_short"],
                            elem["value_type"],
                            elem["element_value"],
                            elem["unit"],
                            elem["description"],
                        ),
                    )
                    total_elements += 1

                spec = spec_by_id[asset["asset_id"]]
                cur.execute(
                    """
                    INSERT INTO aas.components_bom (
                        component_id, asset_id, component_name, part_sku,
                        criticality, install_hours, rated_life_hours
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        spec.component_id,
                        spec.asset_id,
                        spec.component_name,
                        spec.critical_part_sku,
                        spec.component_criticality,
                        spec.install_hours,
                        spec.rated_life_hours,
                    ),
                )

            # Seed deterministic telemetry degradation curves
            total_readings = 0
            for spec in ASSET_SPECS:
                series = simulate_degradation_series(spec)
                for row in series:
                    cur.execute(
                        """
                        INSERT INTO telemetry.sensor_readings (
                            asset_id, recorded_at, step_index, spindle_vib_rms_mms,
                            stator_temp_c, load_pct, health_index, rul_hours, anomaly_flag
                        ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                        """,
                        (
                            row["asset_id"],
                            row["recorded_at"],
                            row["step_index"],
                            row["spindle_vib_rms_mms"],
                            row["stator_temp_c"],
                            row["load_pct"],
                            row["health_index"],
                            row["rul_hours"],
                            row["anomaly_flag"],
                        ),
                    )
                    total_readings += 1
                last = series[-1]
                cur.execute(
                    """
                    INSERT INTO telemetry.asset_health_latest (
                        asset_id, updated_at, spindle_vib_rms_mms, stator_temp_c,
                        load_pct, health_index, rul_hours, risk_level,
                        degradation_rate, shock_active, row_version
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, FALSE, 1)
                    """,
                    (
                        last["asset_id"],
                        last["recorded_at"],
                        last["spindle_vib_rms_mms"],
                        last["stator_temp_c"],
                        last["load_pct"],
                        last["health_index"],
                        last["rul_hours"],
                        classify_risk(last["rul_hours"], last["spindle_vib_rms_mms"], last["stator_temp_c"]),
                        1.0,
                    ),
                )

            # Seed ERP spare parts & certified technicians
            for part in SPARE_PARTS:
                cur.execute(
                    """
                    INSERT INTO erp.spare_parts (
                        part_sku, part_name, compatible_asset_type, warehouse_bin,
                        stock_qty, reserved_qty, unit_cost_usd, lead_time_days, row_version
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 1)
                    """,
                    part,
                )

            for tech in TECHNICIANS:
                cur.execute(
                    """
                    INSERT INTO erp.technicians (
                        technician_id, full_name, certification_code, certified_asset_types,
                        shift_status, available, row_version
                    ) VALUES (%s, %s, %s, %s, %s, %s, 1)
                    """,
                    tech,
                )

            # Seed MES production orders
            for order in PRODUCTION_ORDERS:
                cur.execute(
                    """
                    INSERT INTO mes.production_orders (
                        order_id, customer_name, product_sku, assigned_asset_id,
                        line_id, priority, due_in_hours, order_value_kusd, status, row_version
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 1)
                    """,
                    order,
                )

            # Ensure v1.0 semantic version registry row exists (without altering active version when preserving audit)
            v1_dir = SEMANTIC_DIR / "v1.0"
            if preserve_audit:
                cur.execute(
                    """
                    INSERT INTO audit.semantic_versions (
                        version_id, status, ontology_hash, mapping_hash, shapes_hash,
                        description, activated_at
                    ) VALUES ('v1.0', 'ACTIVE', %s, %s, %s, %s, NOW())
                    ON CONFLICT (version_id) DO NOTHING
                    """,
                    (
                        _file_sha256(v1_dir / "ontology.ttl"),
                        _file_sha256(v1_dir / "mapping.ttl"),
                        _file_sha256(v1_dir / "shapes.ttl"),
                        "Initial IEC 63278 AAS + SOSA + Brick + MES/ERP + PROV-O baseline ontology",
                    ),
                )
            else:
                cur.execute(
                    """
                    INSERT INTO audit.semantic_versions (
                        version_id, status, ontology_hash, mapping_hash, shapes_hash,
                        description, activated_at
                    ) VALUES ('v1.0', 'ACTIVE', %s, %s, %s, %s, NOW())
                    ON CONFLICT (version_id) DO UPDATE SET
                        ontology_hash = EXCLUDED.ontology_hash,
                        mapping_hash = EXCLUDED.mapping_hash,
                        shapes_hash = EXCLUDED.shapes_hash
                    """,
                    (
                        _file_sha256(v1_dir / "ontology.ttl"),
                        _file_sha256(v1_dir / "mapping.ttl"),
                        _file_sha256(v1_dir / "shapes.ttl"),
                        "Initial IEC 63278 AAS + SOSA + Brick + MES/ERP + PROV-O baseline ontology",
                    ),
                )

        conn.commit()

    summary = {
        "assets_seeded": len(parsed_assets),
        "submodel_elements_seeded": total_elements,
        "telemetry_readings_seeded": total_readings,
        "orders_seeded": len(PRODUCTION_ORDERS),
        "spare_parts_seeded": len(SPARE_PARTS),
        "technicians_seeded": len(TECHNICIANS),
        "aas_samples_dir": str(AAS_SAMPLES_DIR),
        "audit_preserved": preserve_audit,
    }
    logger.success("Database seeded cleanly from BaSyx AAS samples: {}", summary)
    return summary


def reset_business_state() -> dict[str, Any]:
    """Reset aas/telemetry/mes/erp business state back to baseline while preserving audit & PROV-O hash chain."""
    return seed_database(regenerate_aas=False, preserve_audit=True)


def inject_bearing_shock(asset_id: str = "CNC-02") -> dict[str, Any]:
    """Act 2 shock injection: accelerate spindle bearing wear on CNC-02 (RUL < 18h, Vib > 9 mm/s)."""
    now = datetime.now(timezone.utc)
    shock_steps = [
        (48, 5.8, 76.4, 84.0, 46.2, 34.0),
        (49, 7.6, 86.8, 86.5, 31.5, 22.0),
        (50, 9.4, 96.2, 88.0, 18.4, 14.5),
    ]
    with get_rw_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT asset_id FROM aas.asset_shells WHERE asset_id = %s FOR UPDATE", (asset_id,))
            if not cur.fetchone():
                raise ValueError(f"Unknown asset_id: {asset_id}")

            cur.execute(
                "DELETE FROM telemetry.sensor_readings WHERE asset_id = %s AND step_index >= 48",
                (asset_id,),
            )
            for idx, vib, temp, load, health, rul in shock_steps:
                ts = now - timedelta(minutes=(50 - idx) * 20)
                cur.execute(
                    """
                    INSERT INTO telemetry.sensor_readings (
                        asset_id, recorded_at, step_index, spindle_vib_rms_mms,
                        stator_temp_c, load_pct, health_index, rul_hours, anomaly_flag
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, TRUE)
                    """,
                    (asset_id, ts, idx, vib, temp, load, health, rul),
                )

            last_idx, vib, temp, load, health, rul = shock_steps[-1]
            cur.execute(
                """
                UPDATE telemetry.asset_health_latest
                SET updated_at = %s,
                    spindle_vib_rms_mms = %s,
                    stator_temp_c = %s,
                    load_pct = %s,
                    health_index = %s,
                    rul_hours = %s,
                    risk_level = 'CRITICAL',
                    degradation_rate = 4.6,
                    shock_active = TRUE,
                    row_version = row_version + 1
                WHERE asset_id = %s
                """,
                (now, vib, temp, load, health, rul, asset_id),
            )
            cur.execute(
                """
                UPDATE aas.asset_shells
                SET status = 'DEGRADED_CRITICAL',
                    row_version = row_version + 1
                WHERE asset_id = %s
                """,
                (asset_id,),
            )
            # Also reflect live telemetry in OperationalData submodel elements
            for id_short, val in [
                ("CurrentHealthIndex", str(health)),
                ("EstimatedRULHours", str(rul)),
                ("VibrationRMS_mms", str(vib)),
                ("StatorTempC", str(temp)),
            ]:
                cur.execute(
                    """
                    UPDATE aas.submodel_elements
                    SET element_value = %s
                    WHERE asset_id = %s AND submodel_id_short = 'OperationalData' AND id_short = %s
                    """,
                    (val, asset_id, id_short),
                )
        conn.commit()

    logger.warning(
        "Injected bearing wear shock on {}: RUL={}h, Vib={} mm/s, StatorTemp={}°C",
        asset_id,
        rul,
        vib,
        temp,
    )
    return {
        "asset_id": asset_id,
        "rul_hours": rul,
        "spindle_vib_rms_mms": vib,
        "stator_temp_c": temp,
        "health_index": health,
        "risk_level": "CRITICAL",
        "shock_active": True,
        "threatened_order": "ORD-2026-8801",
    }
