from alembic import context

import app.models  # Register all model metadata.
from app.core.config import settings
from app.database.base import Base
from app.database.connection import database_url, make_engine

url = settings.DATABASE_MIGRATION_URL or settings.DATABASE_URL

if context.is_offline_mode():
    context.configure(dialect_name=database_url(url).get_backend_name(), target_metadata=Base.metadata)
    with context.begin_transaction():
        context.run_migrations()
else:
    engine = make_engine(url, migrating=True)
    try:
        with engine.begin() as connection:
            if engine.dialect.name == "postgresql":
                connection.exec_driver_sql("SELECT pg_advisory_xact_lock(963184321)")
            context.configure(connection=connection, target_metadata=Base.metadata)
            with context.begin_transaction():
                context.run_migrations()
    finally:
        engine.dispose()
