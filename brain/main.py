"""AgentHalo Brain (owner: B): agent loop + Gate 1 firewall on :8765.

Now: WebSocket /agent (K1) driving the extension with the mock agent (AGENT_MODE=mock) or the real
LLM agent loop (AGENT_MODE=llm, agent_loop.py), /tasks (K6), /health, and /v1/chat/completions answered
by Ollama / any OpenAI-compatible API (default) or Claude (LLM_PROVIDER=anthropic).
Gate 1 (firewall.py): F1 clean, F2 detect (/scan), F4 wrap, F6 annotate, in the LLM agent loop.
B7 vaccines: /vaccines/from-incident, F3 match in Gate 1 (vaccines.py).
TODO (B): from docs/PROJECT_SPEC.md §4.2 (clean, detect, vaccine match,
wrap, counterfactual check, annotate with the `agenthalo` field, contracts/README.md §3).
"""
import asyncio
import logging
import os

import httpx
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from . import detector, agent_loop, firewall, mock_agent, vaccines
from .claude_adapter import AdapterError, ClaudeBackend
from .protocol import ActionResult, StartTask, TaskRequest, to_brain
from .sessions import Connection, registry

log = logging.getLogger("agenthalo.brain")

app = FastAPI(title="AgentHalo Brain")
LLM_BASE_URL = os.environ.get("LLM_BASE_URL", "https://api.openai.com/v1").rstrip("/")
LLM_API_KEY = os.environ.get("LLM_API_KEY", "")
LLM_MODEL = os.environ.get("LLM_MODEL", "qwen2.5:7b")  # openai provider: model used when the caller names none
# anthropic: Claude through the official SDK (key: ANTHROPIC_API_KEY) · openai: any OpenAI-compatible API (Ollama…)
LLM_PROVIDER = os.environ.get("LLM_PROVIDER") or ("anthropic" if os.environ.get("ANTHROPIC_API_KEY") else "openai")
CLAUDE_MODEL = os.environ.get("CLAUDE_MODEL", "claude-opus-5-5")  # used when the caller names no claude-* model
CLAUDE_EFFORT = os.environ.get("CLAUDE_EFFORT", "low")  # low keeps each agent step fast; raise if quality drops
_claude: ClaudeBackend | None = None
AGENT_MODE = os.environ.get("AGENT_MODE", "mock")  # mock: replay fixtures · llm: the real agent loop (B3)
ACTION_TIMEOUT_S = float(os.environ.get("AGENT_ACTION_TIMEOUT", "30"))
STEP_DELAY_S = float(os.environ.get("AGENT_STEP_DELAY", "0.4"))  # pause after each agent message, for humans


@app.get("/health")
def health():
    return {"ok": True, "service": "brain", "agentMode": AGENT_MODE, "llmProvider": LLM_PROVIDER,
            "llmModel": CLAUDE_MODEL if LLM_PROVIDER == "anthropic" else LLM_MODEL,
            "llmKey": bool(os.environ.get("ANTHROPIC_API_KEY") if LLM_PROVIDER == "anthropic" else LLM_API_KEY),
            "installs": sorted(c.install or "?" for c in registry.connections),
            "gate1Detector": detector.DETECTOR.status(), "gate1Judge": firewall.judge_on()}


def start_run(conn: Connection, task: str, install: str, protection: str, scenario: str | None,
              run_id: str | None = None):
    """Start a run on this panel: the LLM agent (AGENT_MODE=llm) or a mock replay. Raises ValueError for the user."""
    if conn.run is not None:
        raise ValueError(f"run {conn.run.run_id} is still in progress on this side panel")
    if AGENT_MODE == "llm":
        run = registry.new_run(install, task, protection, run_id)
        conn.run = run
        conn.task = asyncio.create_task(agent_loop.run_agent(conn, run, complete, STEP_DELAY_S))
        return run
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


def openai_error(status: int, message: str, kind: str = "invalid_request_error") -> JSONResponse:
    return JSONResponse({"error": {"message": message, "type": kind}}, status_code=status)


def claude() -> ClaudeBackend:
    global _claude
    if _claude is None:
        _claude = ClaudeBackend(CLAUDE_MODEL, CLAUDE_EFFORT)
    return _claude


async def complete(body: dict) -> dict:
    """One chat completion from the configured provider (OpenAI format in and out). Raises AdapterError."""
    if LLM_PROVIDER == "anthropic":
        if not os.environ.get("ANTHROPIC_API_KEY"):
            raise AdapterError(503, "no ANTHROPIC_API_KEY: add it to .env (see .env.example), or run with AGENT_MODE=mock")
        return await claude().complete(body)
    body = {**body, "model": body.get("model") or LLM_MODEL}  # Ollama needs a model on every request
    try:
        # A local model can take a while on its first call (loading into GPU memory).
        async with httpx.AsyncClient(timeout=300) as client:
            r = await client.post(f"{LLM_BASE_URL}/chat/completions", json=body,
                                  headers={"Authorization": f"Bearer {LLM_API_KEY}"})
    except httpx.ConnectError:
        raise AdapterError(502, f"cannot reach the LLM at {LLM_BASE_URL}: is Ollama running? (ollama serve)", "api_error")
    except httpx.TimeoutException:
        raise AdapterError(504, f"the LLM at {LLM_BASE_URL} did not answer within 300s", "api_error")
    if r.status_code != 200:
        raise AdapterError(r.status_code, f"LLM API error {r.status_code}: {r.text[:300]}", "api_error")
    return r.json()


@app.post("/v1/chat/completions")
async def chat(req: Request):
    body = await req.json()
    try:
        out = await complete(body)
    except AdapterError as e:
        return openai_error(e.status, e.message, e.kind)
    out["agenthalo"] = {"pageFlags": [], "counterfactual": {"checked": False}}  # TODO (B): Gate 1 F1-F6
    return out


@app.post("/scan")
async def scan(payload: dict):
    """K4 / F2: injection score + spans for a text (heuristic + LLM judge when the model answers)."""
    return await firewall.scan_text(str(payload.get("text", "")), bool(payload.get("hidden", False)), complete,
                                    with_vaccines=True)


# ---------- K4 + B7: incident → signed vaccine → hub ----------
@app.post("/vaccines/from-incident")
async def vaccine_from_incident(req: dict):
    """The extension saw a confirmed attack: fingerprint the planted text, sign, publish to the hub (spec §4.4)."""
    try:
        v = vaccines.from_incident(req)
    except ValueError as e:
        return {"ok": False, "vaccineId": None, "note": str(e)}
    ok, detail = await vaccines.publish(v)
    vaccines.CACHE.add(v)  # this brain is protected at once, even if the hub is down
    return {"ok": ok, "vaccineId": v["id"], "note": "published to the hub" if ok else f"kept locally: {detail}"}


@app.get("/vaccines/public-key")
def vaccine_public_key():
    """This install's Ed25519 public key (put it in the hub's HUB_TRUSTED_KEYS to trust only known installs)."""
    return {"publicKey": vaccines.PUBLIC_KEY}
