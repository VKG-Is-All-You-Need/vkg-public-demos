"""Centralized configuration for the Smart Factory VKG + Dynamic Ontology Demo."""

from __future__ import annotations

import os
from pathlib import Path

DEMO_ROOT = Path(__file__).resolve().parent.parent
DB_DIR = DEMO_ROOT / "db"
AAS_SAMPLES_DIR = DB_DIR / "aas_samples"
SEMANTIC_DIR = DEMO_ROOT / "semantic"
TEMPLATES_DIR = SEMANTIC_DIR / "templates"
RUNTIME_DIR = DEMO_ROOT / ".runtime"
JDBC_DIR = RUNTIME_DIR / "jdbc"
WEB_DIR = DEMO_ROOT / "web"

COMPOSE_PROJECT = "vkg-demo-factory"
COMPOSE_FILE = DEMO_ROOT / "compose.yaml"

# Strictly isolated port range for demo-factory
WEB_HOST = "0.0.0.0"
WEB_PORT = int(os.environ.get("FACTORY_WEB_PORT", "19400"))
API_HOST = "0.0.0.0"
API_PORT = int(os.environ.get("FACTORY_API_PORT", "19401"))
ONTOP_HOST = "127.0.0.1"
ONTOP_PORT = int(os.environ.get("FACTORY_ONTOP_PORT", "19402"))
PG_HOST = "127.0.0.1"
PG_PORT = int(os.environ.get("FACTORY_PG_PORT", "19403"))

ONTOP_BASE_URL = f"http://{ONTOP_HOST}:{ONTOP_PORT}"
ONTOP_SPARQL_URL = f"{ONTOP_BASE_URL}/sparql"
ONTOP_REFORMULATE_URL = f"{ONTOP_BASE_URL}/ontop/reformulate"

PG_DB = os.environ.get("FACTORY_PG_DB", "factory_vkg")
PG_APP_USER = os.environ.get("FACTORY_PG_APP_USER", "app_rw")
PG_APP_PASS = os.environ.get("FACTORY_PG_APP_PASS", "app_rw_pass")
PG_RO_USER = os.environ.get("FACTORY_PG_RO_USER", "ontop_ro")
PG_RO_PASS = os.environ.get("FACTORY_PG_RO_PASS", "ontop_ro_pass")

PG_APP_DSN = f"postgresql://{PG_APP_USER}:{PG_APP_PASS}@{PG_HOST}:{PG_PORT}/{PG_DB}"
PG_RO_DSN = f"postgresql://{PG_RO_USER}:{PG_RO_PASS}@{PG_HOST}:{PG_PORT}/{PG_DB}"

JDBC_JAR_NAME = "postgresql-42.7.5.jar"
JDBC_JAR_URL = (
    "https://repo1.maven.org/maven2/org/postgresql/postgresql/42.7.5/postgresql-42.7.5.jar"
)
JDBC_JAR_PATH = JDBC_DIR / JDBC_JAR_NAME

# Whitelist of allowed immutable semantic versions
ALLOWED_SEMANTIC_VERSIONS = ("v1.0", "v1.1")
ACTIVE_VERSION_FILE = RUNTIME_DIR / "active_semantic_version"
SIMULATION_SEED = 202604
