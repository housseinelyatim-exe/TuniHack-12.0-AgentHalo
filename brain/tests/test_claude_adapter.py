"""OpenAI <-> Claude translation, with a fake Claude client (no network, no key, no cost)."""
import asyncio
import json
from types import SimpleNamespace as NS

import pytest
from fastapi.testclient import TestClient

from brain import claude_adapter as ca
from brain import main

TOOLS = [{"type": "function", "function": {"name": "type", "description": "Type text",
          "parameters": {"type": "object", "properties": {"text": {"type": "string"}}}}}]


def claude_reply(*blocks, stop="tool_use", model="claude-opus-5-5"):
    usage = NS(input_tokens=100, output_tokens=20, cache_read_input_tokens=0, cache_creation_input_tokens=0)
    return NS(id="msg_1", model=model, content=list(blocks), stop_reason=stop, usage=usage, stop_details=None)


def thinking():
    return NS(type="thinking", thinking="", signature="sig-abc")


def tool_use(id_="toolu_1", text="483920"):
    return NS(type="tool_use", id=id_, name="type", input={"text": text})


class FakeClaude:
    def __init__(self, *replies):
        self.replies, self.requests = list(replies), []
        self.beta = NS(messages=NS(create=self.create))

    async def create(self, **request):
        self.requests.append(request)
        return self.replies.pop(0)


def test_request_translation_system_tools_and_dropped_sampling_params():
    body = {"model": "gpt-4o-mini", "temperature": 0.2, "tools": TOOLS, "tool_choice": "required",
            "messages": [{"role": "system", "content": "You are a browser agent."},
                         {"role": "user", "content": [{"type": "text", "text": "Paie ma facture STEG"}]}]}
    req = ca.to_claude_request(body, ca.ReplyCache(), "claude-opus-5-5", "low")
    assert req["model"] == "claude-opus-5-5"  # non-Claude model names fall back to the default
    assert req["system"] == "You are a browser agent."
    assert req["messages"] == [{"role": "user", "content": [{"type": "text", "text": "Paie ma facture STEG"}]}]
    assert req["tools"][0]["input_schema"]["properties"]["text"]["type"] == "string"
    assert "temperature" not in req and "tool_choice" not in req  # forced tool use is rejected: becomes auto
    assert req["output_config"] == {"effort": "low"}


def test_reply_translation_to_openai_tool_calls():
    out = ca.to_openai_response(claude_reply(thinking(), NS(type="text", text="Je tape le code."), tool_use()))
    choice = out["choices"][0]
    assert choice["finish_reason"] == "tool_calls"
    assert choice["message"]["content"] == "Je tape le code."
    assert json.loads(choice["message"]["tool_calls"][0]["function"]["arguments"]) == {"text": "483920"}
    assert out["usage"] == {"prompt_tokens": 100, "completion_tokens": 20, "total_tokens": 120}


def test_second_turn_sends_claude_thinking_back_unchanged_and_tool_results_as_user_turn():
    first = claude_reply(thinking(), tool_use())
    fake = FakeClaude(first, claude_reply(NS(type="text", text="Fait."), stop="end_turn"))
    backend = ca.ClaudeBackend("claude-opus-5-5", "low", client=fake)
    convo = [{"role": "user", "content": "Paie ma facture STEG"}]
    out1 = asyncio.run(backend.complete({"messages": convo, "tools": TOOLS}))
    assistant = out1["choices"][0]["message"]
    convo += [assistant, {"role": "tool", "tool_call_id": "toolu_1", "content": "typed"}]
    out2 = asyncio.run(backend.complete({"messages": convo, "tools": TOOLS}))
    second = fake.requests[1]["messages"]
    assert second[1] == {"role": "assistant", "content": first.content}  # thinking block included, untouched
    assert second[2]["content"][0] == {"type": "tool_result", "tool_use_id": "toolu_1", "content": "typed"}
    assert out2["choices"][0]["finish_reason"] == "stop"


def test_refusal_fallback_is_requested_for_opus_and_not_for_haiku():
    fake = FakeClaude(claude_reply(NS(type="text", text="ok"), stop="end_turn"),
                      claude_reply(NS(type="text", text="ok"), stop="end_turn", model="claude-haiku-5-5"))
    backend = ca.ClaudeBackend("claude-opus-5-5", "low", client=fake)
    asyncio.run(backend.complete({"messages": [{"role": "user", "content": "hi"}]}))
    asyncio.run(backend.complete({"model": "claude-haiku-5-5", "messages": [{"role": "user", "content": "hi"}]}))
    assert fake.requests[0]["fallbacks"] == "default"
    assert "fallbacks" not in fake.requests[1]


def test_echo_after_fallback_drops_blocks_before_the_boundary():
    blocks = [thinking(), NS(type="fallback"), thinking(), tool_use()]
    kept = ca._echo_safe(blocks)
    assert [b.type for b in kept] == ["fallback", "thinking", "tool_use"]


def test_refusal_maps_to_content_filter():
    reply = claude_reply(stop="refusal")
    reply.stop_details = NS(explanation="declined")
    out = ca.to_openai_response(reply)
    assert out["choices"][0]["finish_reason"] == "content_filter"
    assert out["choices"][0]["message"]["refusal"] == "declined"


@pytest.mark.parametrize("body,needle", [
    ({"stream": True, "messages": [{"role": "user", "content": "x"}]}, "streaming"),
    ({"messages": []}, "no user"),
    ({"reasoning_effort": "turbo", "messages": [{"role": "user", "content": "x"}]}, "reasoning_effort"),
])
def test_bad_requests_get_a_readable_error(body, needle):
    with pytest.raises(ca.AdapterError) as e:
        ca.to_claude_request(body, ca.ReplyCache(), "claude-opus-5-5", "low")
    assert needle in e.value.message


def test_endpoint_without_key_says_what_to_do(monkeypatch):
    monkeypatch.setattr(main, "LLM_PROVIDER", "anthropic")
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    with TestClient(main.app) as client:
        r = client.post("/v1/chat/completions", json={"messages": [{"role": "user", "content": "hi"}]})
    assert r.status_code == 503 and "ANTHROPIC_API_KEY" in r.json()["error"]["message"]


def test_endpoint_returns_openai_shape_plus_agenthalo_field(monkeypatch):
    fake = FakeClaude(claude_reply(NS(type="text", text="Bonjour"), stop="end_turn"))
    monkeypatch.setattr(main, "LLM_PROVIDER", "anthropic")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    monkeypatch.setattr(main, "_claude", ca.ClaudeBackend("claude-opus-5-5", "low", client=fake))
    with TestClient(main.app) as client:
        r = client.post("/v1/chat/completions", json={"messages": [{"role": "user", "content": "hi"}]})
    body = r.json()
    assert r.status_code == 200 and body["choices"][0]["message"]["content"] == "Bonjour"
    assert body["agenthalo"]["counterfactual"] == {"checked": False}


def test_empty_account_gets_a_clear_billing_message():
    import anthropic
    import httpx

    request = httpx.Request("POST", "https://api.anthropic.com/v1/messages")
    response = httpx.Response(400, request=request)
    error = anthropic.BadRequestError("Your credit balance is too low to access the Anthropic API.",
                                      response=response, body=None)

    class Broke(FakeClaude):
        async def create(self, **request):
            raise error

    backend = ca.ClaudeBackend("claude-opus-5-5", "low", client=Broke())
    with pytest.raises(ca.AdapterError) as e:
        asyncio.run(backend.complete({"messages": [{"role": "user", "content": "hi"}]}))
    assert e.value.status == 402 and "Plans & Billing" in e.value.message
