"""AgentHalo Brain (owner: B): agent loop + Gate 1 firewall on :8765.

Skeleton: /health and a pass-through OpenAI-compatible proxy.
TODO (B): agent loop + WebSocket /agent (K1) + /tasks (K6); F1-F6 from docs/PROJECT_SPEC.md §4.2 (clean, detect, vaccine match,
wrap, counterfactual check, annotate with the `agenthalo` field, contracts/README.md §3).
"""
import os

import httpx
from fastapi import FastAPI, Request

app = FastAPI(title="AgentHalo Brain")
LLM_BASE_URL = os.environ.get("LLM_BASE_URL", "https://api.openai.com/v1").rstrip("/")
LLM_API_KEY = os.environ.get("LLM_API_KEY", "")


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
