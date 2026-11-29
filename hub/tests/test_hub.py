"""B6: the hub keeps only valid, signed, unexpired, unrevoked vaccines, in SQLite."""
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from hub import main as hub
from hub.signing import private_key, public_key_b64, sign, verify

KEY = private_key("test-seed")


def vaccine(days: float = 7, **extra) -> dict:
    expires = (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()
    return sign({"id": extra.pop("id", "vx-test1"), "fingerprints": ["sha256:abc"], "embedding": [0.1, 0.2],
                 "attackType": "otp_exfiltration", "createdBy": "install-sarra", "expires": expires, **extra}, KEY)


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(hub, "STORE", hub.Store(str(tmp_path / "hub.db")))
    monkeypatch.delenv("HUB_TRUSTED_KEYS", raising=False)
    return TestClient(hub.app)


def test_a_signed_vaccine_is_stored_and_listed(client):
    assert client.post("/vaccines", json=vaccine()).json() == {"ok": True, "id": "vx-test1"}
    listed = client.get("/vaccines").json()
    assert [v["id"] for v in listed] == ["vx-test1"]
    assert client.get("/health").json()["vaccines"] == 1


def test_tampered_unsigned_or_incomplete_vaccines_are_refused(client):
    v = vaccine()
    assert verify(v)
    assert client.post("/vaccines", json={**v, "attackType": "harmless"}).status_code == 403  # changed after signing
    assert client.post("/vaccines", json={**v, "signature": "AAAA"}).status_code == 403
    assert client.post("/vaccines", json={k: x for k, x in v.items() if k != "signature"}).status_code == 400
    assert client.get("/vaccines").json() == []


def test_expiry_rules(client):
    assert client.post("/vaccines", json=vaccine(days=-1)).status_code == 400   # already expired
    assert client.post("/vaccines", json=vaccine(days=30)).status_code == 400   # more than 7 days
    assert client.post("/vaccines", json=vaccine(days=0.0001, id="vx-short")).status_code == 200
    import time; time.sleep(0.05)
    assert [v["id"] for v in client.get("/vaccines").json()] in ([], ["vx-short"])


def test_revoke_is_final(client):
    client.post("/vaccines", json=vaccine())
    assert client.delete("/vaccines/vx-test1").json() == {"ok": True}
    assert client.get("/vaccines").json() == []
    assert client.post("/vaccines", json=vaccine()).status_code == 409


def test_only_trusted_signers_when_configured(client, monkeypatch):
    monkeypatch.setenv("HUB_TRUSTED_KEYS", public_key_b64(private_key("someone-else")))
    assert client.post("/vaccines", json=vaccine()).status_code == 403
    monkeypatch.setenv("HUB_TRUSTED_KEYS", public_key_b64(KEY))
    assert client.post("/vaccines", json=vaccine()).status_code == 200


def test_vaccines_survive_a_restart(tmp_path):
    first = hub.Store(str(tmp_path / "hub.db"))
    first.add({**vaccine(), "receivedAt": datetime.now(timezone.utc).isoformat()})
    assert [v["id"] for v in hub.Store(str(tmp_path / "hub.db")).valid()] == ["vx-test1"]
