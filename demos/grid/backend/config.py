"""Centralized configuration and Loguru setup for demo-grid."""

from __future__ import annotations

import os
import sys
from pathlib import Path
from loguru import logger

GRID_ROOT = Path(__file__).resolve().parent.parent
SEMANTIC_ROOT = GRID_ROOT / "semantic"
TEMPLATES_DIR = SEMANTIC_ROOT / "templates"
RUNTIME_DIR = GRID_ROOT / ".runtime"
JDBC_DIR = RUNTIME_DIR / "jdbc"
PIDS_DIR = RUNTIME_DIR / "pids"
LOGS_DIR = RUNTIME_DIR / "logs"

COMPOSE_PROJECT = "vkg-demo-grid"
DOCKER_NETWORK = "vkg-demo-grid-net"
COMPOSE_FILE = GRID_ROOT / "compose.yaml"

PG_JDBC_VERSION = "42.7.5"
PG_JDBC_FILENAME = f"postgresql-{PG_JDBC_VERSION}.jar"
PG_JDBC_URL = (
    f"https://repo1.maven.org/maven2/org/postgresql/postgresql/"
    f"{PG_JDBC_VERSION}/{PG_JDBC_FILENAME}"
)

# Strictly isolated port range for demo-grid
WEB_HOST = os.getenv("GRID_WEB_HOST", "0.0.0.0")
WEB_PORT = int(os.getenv("GRID_WEB_PORT", "19100"))
API_HOST = os.getenv("GRID_API_HOST", "0.0.0.0")
API_PORT = int(os.getenv("GRID_API_PORT", "19101"))
ONTOP_HOST = os.getenv("GRID_ONTOP_HOST", "127.0.0.1")
ONTOP_PORT = int(os.getenv("GRID_ONTOP_PORT", "19102"))
PG_HOST = os.getenv("GRID_PG_HOST", "127.0.0.1")
PG_PORT = int(os.getenv("GRID_PG_PORT", "19103"))

ONTOP_BASE_URL = f"http://{ONTOP_HOST}:{ONTOP_PORT}"
ONTOP_SPARQL_URL = f"{ONTOP_BASE_URL}/sparql"
ONTOP_REFORMULATE_URL = f"{ONTOP_BASE_URL}/ontop/reformulate"

PG_DB = os.getenv("GRID_PG_DB", "grid_vkg")
APP_RW_DSN = os.getenv(
    "GRID_APP_RW_DSN",
    f"postgresql://app_rw:app_rw_pass@{PG_HOST}:{PG_PORT}/{PG_DB}",
)
ONTOP_RO_DSN = os.getenv(
    "GRID_ONTOP_RO_DSN",
    f"postgresql://ontop_ro:ontop_ro_pass@{PG_HOST}:{PG_PORT}/{PG_DB}",
)
ADMIN_DSN = os.getenv(
    "GRID_ADMIN_DSN",
    f"postgresql://grid_admin:grid_admin_pass@{PG_HOST}:{PG_PORT}/{PG_DB}",
)

# Whitelisted semantic versions for controlled evolution apply/rollback
ALLOWED_SEMANTIC_VERSIONS = ("v1.0", "v1.1")


def configure_logging(level: str = "INFO") -> None:
    """Configure uniform Loguru structured logging."""
    logger.remove()
    logger.add(
        sys.stderr,
        level=level,
        format=(
            "<green>{time:YYYY-MM-DD HH:mm:ss.SSS}</green> | "
            "<level>{level: <8}</level> | "
            "<cyan>{name}</cyan>:<cyan>{function}</cyan>:<cyan>{line}</cyan> - "
            "<level>{message}</level>"
        ),
        colorize=True,
    )
