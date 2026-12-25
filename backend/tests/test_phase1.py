from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_endpoint():
    resp = client.get("/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert data["supabase_configured"] is True
    assert data["gemini_configured"] is True


def test_unauthenticated_me_returns_401():
    resp = client.get("/me")
    assert resp.status_code == 401
    body = resp.json()
    assert body["error"]["code"] == "UNAUTHORIZED"


def test_gemini_smoke_returns_valid_json():
    resp = client.get("/health/gemini-test")
    assert resp.status_code == 200
    data = resp.json()
    assert data["result"]["status"] == "ok"
    assert data["result"]["model_ready"] is True
