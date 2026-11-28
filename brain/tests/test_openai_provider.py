"""The OpenAI-compatible route (Ollama), with a fake HTTP server (no Ollama needed)."""
import httpx
import pytest
from fastapi.testclient import TestClient

from brain import main


@pytest.fixture
def ollama(monkeypatch):
    monkeypatch.setattr(main, "LLM_PROVIDER", "openai")
    monkeypatch.setattr(main, "LLM_BASE_URL", "http://ollama.test/v1")
    monkeypatch.setattr(main, "LLM_MODEL", "qwen2.5:7b")
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["body"] = __import__("json").loads(request.content)
        return httpx.Response(200, json={"id": "x", "object": "chat.completion", "model": seen["body"]["model"],
                                         "choices": [{"index": 0, "finish_reason": "stop",
                                                      "message": {"role": "assistant", "content": "ok"}}]})

    real = httpx.AsyncClient
    monkeypatch.setattr(main.httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(handler), **kw))
    return seen


def test_model_is_filled_in_when_the_caller_names_none(ollama):
    with TestClient(main.app) as client:
        r = client.post("/v1/chat/completions", json={"messages": [{"role": "user", "content": "hi"}]})
    assert r.status_code == 200 and ollama["body"]["model"] == "qwen2.5:7b"
    assert r.json()["agenthalo"]["counterfactual"] == {"checked": False}


def test_caller_model_is_kept(ollama):
    with TestClient(main.app) as client:
        client.post("/v1/chat/completions", json={"model": "qwen2.5:3b", "messages": [{"role": "user", "content": "hi"}]})
    assert ollama["body"]["model"] == "qwen2.5:3b"


def test_ollama_not_running_gives_a_clear_message(monkeypatch):
    monkeypatch.setattr(main, "LLM_PROVIDER", "openai")
    monkeypatch.setattr(main, "LLM_BASE_URL", "http://127.0.0.1:9/v1")  # nothing listens on port 9
    with TestClient(main.app) as client:
        r = client.post("/v1/chat/completions", json={"messages": [{"role": "user", "content": "hi"}]})
    assert r.status_code == 502 and "Ollama" in r.json()["error"]["message"]
