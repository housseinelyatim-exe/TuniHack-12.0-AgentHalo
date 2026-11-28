"""AgentHalo Vaccine Hub (owner: B) on :8790: signed vaccines (herd immunity) + events.

Skeleton: in-memory store. TODO (B): signature check, expiry, revoke, SQLite
+ /events POST and SSE (contracts K5, spec §4.4 anti-poisoning rules).
"""
from datetime import datetime, timezone

import asyncio
import json

from fastapi import FastAPI
from fastapi.responses import StreamingResponse

app = FastAPI(title="AgentHalo Hub")
VACCINES: dict[str, dict] = {}
SUBSCRIBERS: list[asyncio.Queue] = []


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
