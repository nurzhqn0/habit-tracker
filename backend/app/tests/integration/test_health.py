from httpx import ASGITransport, AsyncClient

from app.config import get_settings
from app.main import create_app


async def test_health_reports_the_running_commit(monkeypatch):
    monkeypatch.setenv("GIT_SHA", "a" * 40)
    get_settings.cache_clear()
    transport = ASGITransport(app=create_app())
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/health")
    get_settings.cache_clear()
    assert response.json() == {"status": "ok", "commit": "a" * 40}
