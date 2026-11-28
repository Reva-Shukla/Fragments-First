from sqlalchemy import create_engine, event
from sqlalchemy.engine import make_url
from sqlalchemy.pool import NullPool


def database_url(value):
    url = make_url(value)
    if url.drivername in {"postgres", "postgresql", "postgresql+psycopg"}:
        return url.set(drivername="postgresql+psycopg")
    if url.drivername in {"sqlite", "sqlite+pysqlite"}:
        return url
    raise ValueError("DATABASE_URL must select SQLite or PostgreSQL with psycopg.")


def make_engine(value, *, migrating=False):
    url = database_url(value)
    if url.get_backend_name() == "sqlite":
        engine = create_engine(url, connect_args={"check_same_thread": False}, pool_pre_ping=True, hide_parameters=True)

        @event.listens_for(engine, "connect")
        def enforce_foreign_keys(connection, _record):
            connection.execute("PRAGMA foreign_keys=ON")

        return engine

    pooled = "-pooler" in (url.host or "")
    if migrating and pooled:
        raise ValueError("Use the direct PostgreSQL endpoint for migrations.")
    args = {"connect_timeout": 10, "prepare_threshold": None}
    engine_options = {"poolclass": NullPool} if pooled or migrating else {
        "pool_size": 5, "max_overflow": 2, "pool_timeout": 10, "pool_recycle": 300,
    }
    engine = create_engine(url, connect_args=args, pool_pre_ping=True, hide_parameters=True, **engine_options)

    @event.listens_for(engine, "begin")
    def use_utc(connection):
        connection.exec_driver_sql("SET LOCAL TIME ZONE 'UTC'")

    return engine
