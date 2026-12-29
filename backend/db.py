"""Database connection pool helper for Neon PostgreSQL (serverless-safe)."""

import os
import threading
import time
from contextlib import contextmanager

import psycopg2
from dotenv import load_dotenv
from psycopg2.extensions import TRANSACTION_STATUS_IDLE
from psycopg2.pool import ThreadedConnectionPool

load_dotenv()

_pool_lock = threading.Lock()
_pool = None
_last_used = {}
_IDLE_CHECK_SECONDS = 25.0


def _get_pool() -> ThreadedConnectionPool:
    global _pool
    if _pool is None or _pool.closed:
        with _pool_lock:
            if _pool is None or _pool.closed:
                dsn = os.getenv("DATABASE_URL", "").strip()
                if not dsn:
                    raise RuntimeError("DATABASE_URL environment variable is not set.")
                _pool = ThreadedConnectionPool(
                    minconn=1,
                    maxconn=5,
                    dsn=dsn,
                    connect_timeout=10,
                    keepalives=1,
                    keepalives_idle=30,
                    keepalives_interval=10,
                    keepalives_count=5,
                )
    return _pool


def _acquire_healthy_conn(pool: ThreadedConnectionPool):
    for _ in range(3):
        conn = pool.getconn()
        if conn.closed:
            with _pool_lock:
                _last_used.pop(id(conn), None)
            pool.putconn(conn, close=True)
            continue
        with _pool_lock:
            last = _last_used.get(id(conn), 0.0)
        if last and (time.monotonic() - last) > _IDLE_CHECK_SECONDS:
            try:
                with conn.cursor() as cur:
                    cur.execute("SELECT 1;")
                conn.rollback()
            except (psycopg2.OperationalError, psycopg2.InterfaceError):
                with _pool_lock:
                    _last_used.pop(id(conn), None)
                pool.putconn(conn, close=True)
                continue
        return conn
    return pool.getconn()


@contextmanager
def get_conn():
    pool = _get_pool()
    conn = _acquire_healthy_conn(pool)
    broken = False
    try:
        yield conn
        if not conn.closed and conn.info.transaction_status != TRANSACTION_STATUS_IDLE:
            conn.commit()
    except (psycopg2.OperationalError, psycopg2.InterfaceError):
        broken = True
        if not conn.closed:
            try:
                conn.rollback()
            except Exception:
                pass
        raise
    except Exception:
        if not conn.closed:
            conn.rollback()
        raise
    finally:
        if broken or conn.closed:
            with _pool_lock:
                _last_used.pop(id(conn), None)
            pool.putconn(conn, close=True)
        else:
            with _pool_lock:
                _last_used[id(conn)] = time.monotonic()
            pool.putconn(conn)