"""Centralized configuration, paths, ports, and spatial projection constants."""

from __future__ import annotations

import math
import os
from pathlib import Path

WATER_ROOT = Path(__file__).resolve().parent.parent
RUNTIME_DIR = WATER_ROOT / ".runtime"
SIM_DIR = RUNTIME_DIR / "sim"
JDBC_DIR = RUNTIME_DIR / "jdbc"
PIDS_DIR = RUNTIME_DIR / "pids"
LOGS_DIR = RUNTIME_DIR / "logs"

SEMANTIC_DIR = WATER_ROOT / "semantic"
TEMPLATES_DIR = SEMANTIC_DIR / "templates"
COMPOSE_FILE = WATER_ROOT / "compose.yaml"
COMPOSE_PROJECT = "vkg-demo-water"
DOCKER_NETWORK = "vkg-demo-water-net"

# Isolated port block for demo-water
WEB_PORT = int(os.getenv("WATER_WEB_PORT", "19300"))
API_PORT = int(os.getenv("WATER_API_PORT", "19301"))
ONTOP_PORT = int(os.getenv("WATER_ONTOP_PORT", "19302"))
PG_PORT = int(os.getenv("WATER_PG_PORT", "19303"))

DB_HOST = os.getenv("WATER_DB_HOST", "127.0.0.1")
DB_NAME = os.getenv("WATER_DB_NAME", "water_vkg")
DB_APP_USER = os.getenv("WATER_DB_USER", "app_rw")
DB_APP_PASSWORD = os.getenv("WATER_DB_PASSWORD", "app_rw_pass")
DB_DSN = f"postgresql://{DB_APP_USER}:{DB_APP_PASSWORD}@{DB_HOST}:{PG_PORT}/{DB_NAME}"

ONTOP_BASE_URL = os.getenv("WATER_ONTOP_URL", f"http://127.0.0.1:{ONTOP_PORT}")

JDBC_JAR_NAME = "postgresql-42.7.5.jar"
JDBC_JAR_URL = (
    "https://repo1.maven.org/maven2/org/postgresql/postgresql/42.7.5/postgresql-42.7.5.jar"
)

ALLOWED_SEMANTIC_VERSIONS = ("v1.0", "v1.1")

# Spatial coordinate projection (East China Urban Lifeline District, centered near 120.15E, 30.25N)
ORIGIN_LON = 120.1500
ORIGIN_LAT = 30.2500
CITY_CENTER_X = 660.0
CITY_CENTER_Y = 520.0
METERS_PER_DEG_LAT = 111320.0
METERS_PER_DEG_LON = METERS_PER_DEG_LAT * math.cos(math.radians(ORIGIN_LAT))

# City world bounds in meters (for 3D stage & minimap)
CITY_WIDTH_M = 1320.0
CITY_HEIGHT_M = 1120.0

# SHACL safety thresholds
CRITICAL_MIN_PRESSURE_M = 15.0
MIN_JUNCTION_PRESSURE_M = 5.0
MAX_PUMP_SPEED = 1.35
STORMWATER_FLOOD_THRESHOLD_CM = 120.0


def city_to_wgs84(city_x: float, city_y: float) -> tuple[float, float]:
    """Convert local city meter coordinates to real WGS84 (lon, lat)."""
    lon = ORIGIN_LON + (city_x - CITY_CENTER_X) / METERS_PER_DEG_LON
    lat = ORIGIN_LAT + (city_y - CITY_CENTER_Y) / METERS_PER_DEG_LAT
    return round(lon, 7), round(lat, 7)


def wntr_to_city(wntr_x: float, wntr_y: float) -> tuple[float, float]:
    """Map WNTR Net1.inp abstract coordinates (x in [10,70], y in [10,90]) to city meters."""
    city_x = (wntr_x - 10.0) * 18.0 + 120.0
    city_y = (wntr_y - 10.0) * 12.0 + 100.0
    return round(city_x, 2), round(city_y, 2)


def ensure_runtime_dirs() -> None:
    """Create all local runtime directories strictly under demos/water/.runtime/."""
    for d in (RUNTIME_DIR, SIM_DIR, JDBC_DIR, PIDS_DIR, LOGS_DIR):
        d.mkdir(parents=True, exist_ok=True)
