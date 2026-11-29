"""AgentHalo Hub (owner: B) on :8790: live events for the side panel's data-flow map and the harness. Contract K5.

POST /events publishes an event; GET /events streams them (Server-Sent Events). Events are live only, never
stored, and carry previews only (no secret values, no page contents).
Shared vaccines (herd immunity) were dropped on 29/11; see docs/PROJECT_SPEC.md §4.4.
"""
import asyncio
import json

from fastapi import FastAPI
from fastapi.responses import StreamingResponse

app = FastAPI(title="AgentHalo Hub")
SUBSCRIBERS: list[asyncio.Queue] = []


@app.get("/health")
def health():
    return {"ok": True, "service": "hub", "subscribers": len(SUBSCRIBERS)}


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
