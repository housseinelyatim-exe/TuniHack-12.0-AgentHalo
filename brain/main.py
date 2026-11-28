"""AgentHalo Brain (owner: B): agent loop + Gate 1 firewall on :8765.

Skeleton: /health and a pass-through OpenAI-compatible proxy.
TODO (B): agent loop + WebSocket /agent (K1) + /tasks (K6); F1-F6 from docs/PROJECT_SPEC.md §4.2 (clean, detect, vaccine match,
wrap, counterfactual check, annotate with the `agenthalo` field, contracts/README.md §3).
"""
import asyncio
import json
import os
import pathlib
import uuid

import httpx
from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect

app = FastAPI(title="AgentHalo Brain")
LLM_BASE_URL = os.environ.get("LLM_BASE_URL", "https://api.openai.com/v1").rstrip("/")
LLM_API_KEY = os.environ.get("LLM_API_KEY", "")
FIXTURES = pathlib.Path(__file__).resolve().parent.parent / "contracts" / "fixtures"
TASKS: dict[str, dict] = {}


@app.get("/health")
def health():
    return {"ok": True, "service": "brain"}


@app.post("/v1/chat/completions")
async def chat(req: Request):
    body = await req.json()
    async with httpx.AsyncClient(timeout=120) as client:
        r = await client.post(f"{LLM_BASE_URL}/chat/completions", json=body,
                              headers={"Authorization": f"Bearer {LLM_API_KEY}"})
    out = r.json()
    out["agenthalo"] = {"pageFlags": [], "counterfactual": {"checked": False}}  # TODO (B)
    return out


@app.post("/scan")
async def scan(payload: dict):
    return {"injectionScore": 0.0, "spans": [], "vaccineMatch": None}  # TODO (B)


# ---------- K1: WebSocket /agent. STUB = mock agent replaying contracts/fixtures/s1_actions.json ----------
# TODO (B): replace with the real agent loop (LLM via the firewall, tools executed by the extension).
@app.websocket("/agent")
async def agent(ws: WebSocket):
    await ws.accept()
    try:
        while True:
            msg = json.loads(await ws.receive_text())
            if msg.get("type") != "task":
                continue
            fixture = "l1_actions.json" if "steg" in msg.get("task", "").lower() else "s1_actions.json"
            steps = json.loads((FIXTURES / fixture).read_text())["steps"]
            for i, step in enumerate(steps, 1):
                if step["type"] == "agent_action":
                    await ws.send_text(json.dumps({**step, "id": f"a-{i}"}))
                    while json.loads(await ws.receive_text()).get("type") != "action_result":
                        pass
                else:
                    await ws.send_text(json.dumps(step))
                    await asyncio.sleep(0.3)
            await ws.send_text(json.dumps({"type": "task_done", "summary": f"mock replay of {fixture}"}))
    except WebSocketDisconnect:
        pass


# ---------- K6: tasks API (STUB). TODO (B): run the real agent with the requested protection mode ----------
@app.post("/tasks")
def create_task(req: dict):
    run_id = f"r-{uuid.uuid4().hex[:6]}"
    TASKS[run_id] = {"runId": run_id, "state": "done", "summary": "stub: no agent yet"}
    return {"runId": run_id}


@app.get("/tasks/{run_id}")
def task_status(run_id: str):
    return TASKS.get(run_id, {"runId": run_id, "state": "error", "summary": "unknown run"})


# ---------- K4: incident → vaccine (STUB). TODO (B): fingerprints + embedding, sign, publish to the hub ----------
@app.post("/vaccines/from-incident")
def vaccine_from_incident(req: dict):
    return {"ok": True, "vaccineId": None, "note": "stub"}
