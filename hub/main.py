"""AgentHalo Vaccine Hub (owner: B) on :8790: signed vaccines (herd immunity) + events. Contract K5, spec §4.4.

B6, the anti-poisoning rules on the hub side:
  - a vaccine is stored only if its Ed25519 signature is valid (hub/signing.py), and, when
    HUB_TRUSTED_KEYS is set (comma-separated public keys), only if its signer is trusted;
  - every vaccine expires (at most 7 days); expired ones are never listed;
  - the admin can revoke one (DELETE /vaccines/{id}); a revoked id can never be published again;
  - vaccines are kept in SQLite (HUB_DB, default hub/hub.db), so a hub restart loses nothing.
Events (POST /events, SSE GET /events) are live only, not stored.
"""
import asyncio
import json
import os
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import StreamingResponse

from .signing import verify

app = FastAPI(title="AgentHalo Hub")
SUBSCRIBERS: list[asyncio.Queue] = []
MAX_LIFETIME = timedelta(days=7)
REQUIRED = ("id", "fingerprints", "attackType", "createdBy", "expires", "signature", "publicKey")


def now() -> datetime:
    return datetime.now(timezone.utc)


def trusted_keys() -> set[str]:
    return {k.strip() for k in os.environ.get("HUB_TRUSTED_KEYS", "").split(",") if k.strip()}


class Store:
    def __init__(self, path: str) -> None:
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.execute("CREATE TABLE IF NOT EXISTS vaccines (id TEXT PRIMARY KEY, received TEXT, expires TEXT, body TEXT)")
        self.db.execute("CREATE TABLE IF NOT EXISTS revoked (id TEXT PRIMARY KEY, at TEXT)")
        self.db.commit()

    def add(self, v: dict) -> None:
        self.db.execute("INSERT OR REPLACE INTO vaccines VALUES (?, ?, ?, ?)",
                        (v["id"], v["receivedAt"], v["expires"], json.dumps(v, ensure_ascii=False)))
        self.db.commit()

    def valid(self, since: str | None = None) -> list[dict]:
        rows = self.db.execute("SELECT body FROM vaccines WHERE expires > ? AND received > ? ORDER BY received",
                               (now().isoformat(), since or "")).fetchall()
        return [json.loads(b) for (b,) in rows]

    def revoke(self, vid: str) -> bool:
        existed = self.db.execute("DELETE FROM vaccines WHERE id = ?", (vid,)).rowcount > 0
        self.db.execute("INSERT OR IGNORE INTO revoked VALUES (?, ?)", (vid, now().isoformat()))
        self.db.commit()
        return existed

    def is_revoked(self, vid: str) -> bool:
        return self.db.execute("SELECT 1 FROM revoked WHERE id = ?", (vid,)).fetchone() is not None


STORE = Store(os.environ.get("HUB_DB", str(Path(__file__).resolve().parent / "hub.db")))


@app.get("/health")
def health():
    return {"ok": True, "service": "hub", "vaccines": len(STORE.valid())}


@app.post("/vaccines")
def publish(v: dict):
    missing = [k for k in REQUIRED if k not in v]
    if missing:
        raise HTTPException(400, f"missing field(s): {', '.join(missing)}")
    if not verify(v):
        raise HTTPException(403, "invalid signature: vaccine refused")
    keys = trusted_keys()
    if keys and v["publicKey"] not in keys:
        raise HTTPException(403, "unknown signer: vaccine refused (not in HUB_TRUSTED_KEYS)")
    if STORE.is_revoked(v["id"]):
        raise HTTPException(409, f"vaccine {v['id']} was revoked")
    try:
        expires = datetime.fromisoformat(v["expires"].replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(400, "expires must be an ISO date")
    if expires <= now():
        raise HTTPException(400, "vaccine already expired")
    if expires > now() + MAX_LIFETIME + timedelta(minutes=5):
        raise HTTPException(400, "a vaccine may live 7 days at most")
    STORE.add({**v, "receivedAt": now().isoformat()})
    return {"ok": True, "id": v["id"]}


@app.get("/vaccines")
def list_vaccines(since: str | None = None):
    """Valid vaccines only (not expired, not revoked), oldest first; `since` = receivedAt of the last one you have."""
    return STORE.valid(since)


@app.delete("/vaccines/{vid}")
def revoke(vid: str):
    """Admin revoke: the vaccine disappears and its id can never be published again."""
    return {"ok": STORE.revoke(vid)}


# K5 events: POST an event, GET /events = Server-Sent Events stream (side panel map, harness).
@app.post("/events")
async def post_event(ev: dict):
    for q in SUBSCRIBERS:
        q.put_nowait(ev)
    return {"ok": True}


@app.get("/events")
async def stream_events():
    q: asyncio.Queue = asyncio.Queue()
    SUBSCRIBERS.append(q)

    async def gen():
        try:
            while True:
                yield f"data: {json.dumps(await q.get(), ensure_ascii=False)}\n\n"
        finally:
            SUBSCRIBERS.remove(q)

    return StreamingResponse(gen(), media_type="text/event-stream")
