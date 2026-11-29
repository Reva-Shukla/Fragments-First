import os
import sys
from pathlib import Path
from secrets import token_urlsafe
from unittest.mock import patch
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

# Add backend directory to sys.path
backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

# Configure test database URL
TEST_DB_FILE = "./test_fragment_first.db"
if os.path.exists(TEST_DB_FILE):
    try:
        os.remove(TEST_DB_FILE)
    except Exception:
        pass

from app.database.base import Base
import app.models  # Register all models
with patch.dict(os.environ, {
    "APP_ENV": "test",
    "DATABASE_URL": f"sqlite:///{TEST_DB_FILE}",
    "DATABASE_MIGRATION_URL": f"sqlite:///{TEST_DB_FILE}",
    "STORAGE_BACKEND": "filesystem",
    "PUBLIC_DEMO_MODE": "false",
}):
    from app.core.config import settings

# Force demo mode and test secret
settings.DATABASE_URL = f"sqlite:///{TEST_DB_FILE}"
settings.DEMO_MODE = True
settings.DEMO_VICTIM_PASSWORD = token_urlsafe(32)
settings.DEMO_INVESTIGATOR_PASSWORD = token_urlsafe(32)
settings.SECRET_KEY = "test_secret_key_for_unit_tests_32_characters"

test_engine = create_engine(
    f"sqlite:///{TEST_DB_FILE}",
    connect_args={"check_same_thread": False}
)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)

# Monkeypatch SessionLocal in session module so get_current_user also uses test db
import app.database.session as session_module
session_module.SessionLocal = TestingSessionLocal
session_module.engine = test_engine

from main import app


@pytest.fixture(autouse=True)
def isolate_request_limits(monkeypatch):
    import app.core.rate_limit as limits

    monkeypatch.setattr(limits, "auth_limit", limits.WindowLimit(60))
    monkeypatch.setattr(limits, "processing_limit", limits.WindowLimit(20))
    monkeypatch.setattr(limits, "public_demo_start_limit", limits.WindowLimit(4))
    monkeypatch.setattr(limits, "public_demo_request_limit", limits.WindowLimit(120))


@pytest.fixture(scope="session", autouse=True)
def setup_database():
    Base.metadata.drop_all(bind=test_engine)
    Base.metadata.create_all(bind=test_engine)
    yield
    Base.metadata.drop_all(bind=test_engine)
    if os.path.exists(TEST_DB_FILE):
        try:
            os.remove(TEST_DB_FILE)
        except Exception:
            pass


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture(scope="session")
def victim_token(client):
    reg_data = {
        "email": "victim_test@example.com",
        "full_name": "Jane Victim",
        "password": "Password123!",
        "role": "victim"
    }
    resp = client.post("/api/auth/register", json=reg_data)
    assert resp.status_code == 201, resp.text
    return resp.json()["access_token"]


@pytest.fixture(scope="session")
def investigator_token(client):
    from app.models.user import User
    from app.core.security import hash_password, create_access_token
    db = TestingSessionLocal()
    try:
        inv = db.query(User).filter(User.email == "investigator_test@example.com").first()
        if not inv:
            inv = User(
                email="investigator_test@example.com",
                username="det_miller",
                full_name="Detective Miller",
                hashed_password=hash_password("Password123!"),
                role="investigator",
                is_active=True
            )
            db.add(inv)
            db.commit()
            db.refresh(inv)
        return create_access_token(data={"sub": inv.email, "role": inv.role, "id": inv.id})
    finally:
        db.close()


@pytest.fixture(scope="session")
def victim_headers(victim_token):
    return {"Authorization": f"Bearer {victim_token}"}


@pytest.fixture(scope="session")
def investigator_headers(investigator_token):
    return {"Authorization": f"Bearer {investigator_token}"}


@pytest.fixture(scope="session")
def investigator_id(client, investigator_headers):
    me_resp = client.get("/api/auth/me", headers=investigator_headers)
    return me_resp.json()["id"]
