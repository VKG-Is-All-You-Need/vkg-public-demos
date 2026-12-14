"""PostgreSQL / PostGIS connection management using psycopg3 (app_rw role)."""

from __future__ import annotations

from contextlib import contextmanager
from typing import Iterator

import psycopg
from psycopg.rows import dict_row

from .config import DB_DSN


@contextmanager
def get_conn(autocommit: bool = False) -> Iterator[psycopg.Connection]:
    """Open a psycopg connection with dict_row factory using app_rw role."""
    conn = psycopg.connect(DB_DSN, row_factory=dict_row, autocommit=autocommit)
    try:
        yield conn
    finally:
        conn.close()


def check_db_health() -> dict:
    """Verify PostGIS connectivity and return server & PostGIS version info."""
    with get_conn(autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT current_user, current_database(), postgis_version() AS postgis")
            row = cur.fetchone()
            cur.execute("SELECT active_version, candidate_version, approved_version FROM audit.semantic_state WHERE id = 1")
            sem = cur.fetchone()
    return {
        "ok": True,
        "user": row["current_user"],
        "database": row["current_database"],
        "postgis": row["postgis"],
        "active_version": sem["active_version"] if sem else "v1.0",
    }
