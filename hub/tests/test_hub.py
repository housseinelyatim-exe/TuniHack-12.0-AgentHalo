"""The hub only relays live events (K5) to subscribers; it stores nothing."""
import asyncio

from fastapi.testclient import TestClient

from hub import main as hub


def test_health():
    assert TestClient(hub.app).get("/health").json()["ok"] is True


def test_an_event_reaches_every_subscriber():
    q: asyncio.Queue = asyncio.Queue()
    hub.SUBSCRIBERS.append(q)
    try:
        ev = {"ts": "2026-11-29T10:00:00Z", "install": "sarra", "kind": "block", "from": "mail.localhost", "to": "forum.localhost"}
        assert TestClient(hub.app).post("/events", json=ev).json() == {"ok": True}
        assert q.get_nowait() == ev
    finally:
        hub.SUBSCRIBERS.remove(q)


def test_vaccine_endpoints_are_gone():
    assert TestClient(hub.app).get("/vaccines").status_code == 404
