"""AgentHalo Vaccine Hub (owner: B) on :8790: signed vaccines (herd immunity) + events.

Skeleton: in-memory store. TODO (B): signature check, expiry, revoke, SQLite
+ /events POST and SSE (contracts K5, spec §4.4 anti-poisoning rules).
"""
from datetime import datetime, timezone

from fastapi import FastAPI

app = FastAPI(title="AgentHalo Hub")
VACCINES: dict[str, dict] = {}


@app.get("/health")
def health():
    return {"ok": True, "service": "hub", "vaccines": len(VACCINES)}


@app.post("/vaccines")
def publish(v: dict):
    v["receivedAt"] = datetime.now(timezone.utc).isoformat()
    VACCINES[v["id"]] = v  # TODO (B): verify v["signature"] before storing
    return {"ok": True, "id": v["id"]}


@app.get("/vaccines")
def list_vaccines(since: str | None = None):
    items = list(VACCINES.values())
    if since:
        items = [v for v in items if v["receivedAt"] > since]
    return items


@app.delete("/vaccines/{vid}")
def revoke(vid: str):
    return {"ok": VACCINES.pop(vid, None) is not None}
