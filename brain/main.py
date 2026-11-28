"""AgentHalo Brain (owner: B): agent loop + Gate 1 firewall on :8765.

Now: WebSocket /agent (K1) driving the extension with the mock agent, /tasks (K6), /health.
Still pass-through: /v1/chat/completions and /scan.
TODO (B): real agent loop; F1-F6 from docs/PROJECT_SPEC.md §4.2 (clean, detect, vaccine match,
wrap, counterfactual check, annotate with the `agenthalo` field, contracts/README.md §3).
"""
import asyncio
import logging
import os

import httpx
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from pydantic import ValidationError

from . import mock_agent
from .protocol import ActionResult, StartTask, TaskRequest, to_brain
from .sessions import Connection, registry

log = logging.getLogger("agenthalo.brain")

app = FastAPI(title="AgentHalo Brain")
LLM_BASE_URL = os.environ.get("LLM_BASE_URL", "https://api.openai.com/v1").rstrip("/")
LLM_API_KEY = os.environ.get("LLM_API_KEY", "")
AGENT_MODE = os.environ.get("AGENT_MODE", "mock")  # only "mock" for now
ACTION_TIMEOUT_S = float(os.environ.get("AGENT_ACTION_TIMEOUT", "30"))
STEP_DELAY_S = float(os.environ.get("AGENT_STEP_DELAY", "0.4"))  # pause after each agent message, for humans


@app.get("/health")
def health():
    return {"ok": True, "service": "brain", "agentMode": AGENT_MODE,
            "installs": sorted(c.install or "?" for c in registry.connections)}


def start_run(conn: Connection, task: str, install: str, protection: str, scenario: str | None,
              run_id: str | None = None):
    """Start a mock run on this panel. Raises ValueError with a message for the user."""
    if conn.run is not None:
        raise ValueError(f"run {conn.run.run_id} is still in progress on this side panel")
    chosen = mock_agent.pick_scenario(task, scenario)
    run = registry.new_run(install, task, protection, run_id)
    run.scenario = chosen
    conn.run = run
    conn.task = asyncio.create_task(mock_agent.run_scenario(conn, run, STEP_DELAY_S))
    return run


@app.post("/tasks")
async def create_task(body: TaskRequest):
    conn = registry.find(body.install)
    if conn is None:
        raise HTTPException(404, f"no side panel connected for install {body.install!r}: open the AgentHalo side panel first")
    try:
        run = start_run(conn, body.task, body.install, body.protection, body.scenario)
    except ValueError as e:
        raise HTTPException(409, str(e))
    return {"runId": run.run_id}


@app.get("/tasks/{run_id}")
def get_task(run_id: str):
    run = registry.runs.get(run_id)
    if run is None:
        raise HTTPException(404, f"unknown run {run_id!r}")
    return run.public()


@app.websocket("/agent")
async def agent_socket(ws: WebSocket):
    await ws.accept()
    conn = Connection(ws, ACTION_TIMEOUT_S, ws.query_params.get("install"))
    registry.connections.append(conn)
    log.info("side panel connected (%d open)", len(registry.connections))
    try:
        while True:
            raw = await ws.receive_text()
            try:
                msg = to_brain.validate_json(raw)
            except ValidationError as e:
                await conn.send({"type": "agent_message", "text": f"⚠️ Brain could not read that message: {e.errors()[0]['msg']}"})
                continue
            if isinstance(msg, StartTask):
                conn.install = msg.install
                try:
                    start_run(conn, msg.task, msg.install, msg.protection, msg.scenario, msg.runId)
                except ValueError as e:
                    await conn.send({"type": "agent_message", "text": f"⚠️ {e}"})
            elif isinstance(msg, ActionResult) and not conn.resolve(msg):
                log.warning("action_result for unknown or finished action %s", msg.id)
    except WebSocketDisconnect:
        log.info("side panel disconnected")
    finally:
        conn.close()
        registry.connections.remove(conn)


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


# ---------- K4: incident → vaccine (STUB, kept from contracts PR #8). TODO (B): fingerprints + embedding, sign, publish to the hub ----------
@app.post("/vaccines/from-incident")
def vaccine_from_incident(req: dict):
    return {"ok": True, "vaccineId": None, "note": "stub"}
