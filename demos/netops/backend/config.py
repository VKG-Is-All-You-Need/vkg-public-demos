"""Centralized configuration for demo-netops (strictly isolated ports & paths)."""

from __future__ import annotations

import os
import re
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
COMPOSE_FILE = BASE_DIR / "compose.yaml"
SEMANTIC_DIR = BASE_DIR / "semantic"
TEMPLATES_DIR = SEMANTIC_DIR / "templates"
RUNTIME_DIR = BASE_DIR / ".runtime"
JDBC_DIR = RUNTIME_DIR / "jdbc"
ACTIVE_VERSION_FILE = RUNTIME_DIR / "active_version"
WEB_DIR = BASE_DIR / "web"

COMPOSE_PROJECT = "vkg-demo-netops"

WEB_HOST = "0.0.0.0"
WEB_PORT = 19200
BACKEND_HOST = "0.0.0.0"
BACKEND_PORT = 19201
ONTOP_HOST = "127.0.0.1"
ONTOP_PORT = 19202
PG_HOST = "127.0.0.1"
PG_PORT = 19203

ONTOP_BASE_URL = os.getenv("NETOPS_ONTOP_URL", f"http://{ONTOP_HOST}:{ONTOP_PORT}")
BACKEND_BASE_URL = os.getenv("NETOPS_BACKEND_URL", f"http://127.0.0.1:{BACKEND_PORT}")

PG_DB = os.getenv("NETOPS_PG_DB", "netops")
PG_RW_USER = os.getenv("NETOPS_PG_RW_USER", "app_rw")
PG_RW_PASSWORD = os.getenv("NETOPS_PG_RW_PASSWORD", "app_rw_dev_pass")
PG_RO_USER = os.getenv("NETOPS_PG_RO_USER", "ontop_ro")
PG_RO_PASSWORD = os.getenv("NETOPS_PG_RO_PASSWORD", "ontop_ro_dev_pass")
PG_ADMIN_USER = os.getenv("NETOPS_PG_ADMIN_USER", "postgres")
PG_ADMIN_PASSWORD = os.getenv("NETOPS_PG_ADMIN_PASSWORD", "netops_admin_dev_pass")

PG_RW_DSN = f"postgresql://{PG_RW_USER}:{PG_RW_PASSWORD}@{PG_HOST}:{PG_PORT}/{PG_DB}"
PG_RO_DSN = f"postgresql://{PG_RO_USER}:{PG_RO_PASSWORD}@{PG_HOST}:{PG_PORT}/{PG_DB}"
PG_ADMIN_DSN = f"postgresql://{PG_ADMIN_USER}:{PG_ADMIN_PASSWORD}@{PG_HOST}:{PG_PORT}/{PG_DB}"

JDBC_VERSION = "42.7.5"
JDBC_FILENAME = f"postgresql-{JDBC_VERSION}.jar"
JDBC_URL = (
    f"https://repo1.maven.org/maven2/org/postgresql/postgresql/"
    f"{JDBC_VERSION}/{JDBC_FILENAME}"
)

SIMULATION_SEED = 20260412
VERSION_RE = re.compile(r"^v\d+\.\d+$")
ALLOWED_SEMANTIC_VERSIONS = ("v1.0", "v1.1")

ONTOLOGY_NS = "https://netops.vkg.local/ontology/"
RESOURCE_NS = "https://netops.vkg.local/resource/"
NORIA_NS = "https://w3id.org/noria/ontology/"
OTEL_NS = "https://opentelemetry.io/semantic-conventions/"
PROV_NS = "http://www.w3.org/ns/prov#"


def get_active_semantic_version() -> str:
    """Read active semantic version from runtime state, defaulting to v1.0."""
    if ACTIVE_VERSION_FILE.exists():
        val = ACTIVE_VERSION_FILE.read_text(encoding="utf-8").strip()
        if VERSION_RE.match(val) and (SEMANTIC_DIR / val).is_dir():
            return val
    return "v1.0"


def set_active_semantic_version(version: str) -> None:
    """Persist active semantic version marker in .runtime/active_version."""
    if not VERSION_RE.match(version):
        raise ValueError(f"Invalid semantic version identifier: {version}")
    RUNTIME_DIR.mkdir(parents=True, exist_ok=True)
    ACTIVE_VERSION_FILE.write_text(version + "\n", encoding="utf-8")


def semantic_version_dir(version: str) -> Path:
    """Resolve and validate immutable semantic version directory."""
    if not VERSION_RE.match(version):
        raise ValueError(f"Invalid semantic version identifier: {version}")
    path = (SEMANTIC_DIR / version).resolve()
    if SEMANTIC_DIR.resolve() not in path.parents:
        raise ValueError(f"Unsafe semantic version path: {version}")
    return path
