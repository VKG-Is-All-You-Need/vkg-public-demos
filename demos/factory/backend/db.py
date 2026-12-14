"""PostgreSQL connection utilities for app_rw (transactional) and ontop_ro (read-only)."""

from __future__ import annotations

from contextlib import contextmanager
from typing import Iterator

import psycopg
from psycopg.rows import dict_row

from backend.config import PG_APP_DSN, PG_RO_DSN


@contextmanager
def get_rw_conn(autocommit: bool = False) -> Iterator[psycopg.Connection]:
    """Open a read-write connection as `app_rw`."""
    conn = psycopg.connect(PG_APP_DSN, row_factory=dict_row, autocommit=autocommit)
    try:
        yield conn
    finally:
        conn.close()


@contextmanager
def get_ro_conn() -> Iterator[psycopg.Connection]:
    """Open a read-only connection as `ontop_ro`."""
    conn = psycopg.connect(PG_RO_DSN, row_factory=dict_row, autocommit=True)
    try:
        yield conn
    finally:
        conn.close()


def check_db_ready() -> bool:
    """Return True if PostgreSQL accepts connections from both app_rw and ontop_ro."""
    try:
        with get_rw_conn(autocommit=True) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1")
        with get_ro_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1")
        return True
    except Exception:
        return False
