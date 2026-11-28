"""OpenAI chat-completions <-> Claude Messages API, for the brain's /v1/chat/completions.

The agent loop and Gate 1 speak the OpenAI format (contracts §3); this module answers
them with Claude through the official Anthropic SDK.

Claude's own reply blocks (thinking, tool_use) must be sent back unchanged in multi-step
tool use, and the OpenAI format has nowhere to carry them. So every reply is cached under
its tool-call ids (or its text) and restored when the caller sends that assistant turn back.
"""
import hashlib
import json
import time
import uuid
from collections import OrderedDict
from typing import Any

import anthropic

DEFAULT_MAX_TOKENS = 16000
EFFORTS = ("low", "medium", "high", "xhigh", "max")
# Models that accept server-side refusal fallbacks ("default" routes by refusal category).
FALLBACK_MODELS = ("claude-opus-5-5", "claude-sonnet-5-5", "claude-fable-5-2", "claude-fable-5-1", "claude-opus-5")
FINISH_REASONS = {"end_turn": "stop", "stop_sequence": "stop", "pause_turn": "stop",
                  "tool_use": "tool_calls", "max_tokens": "length", "refusal": "content_filter"}


class AdapterError(Exception):
    """A request the adapter cannot serve; status and message go back to the caller."""

    def __init__(self, status: int, message: str, kind: str = "invalid_request_error") -> None:
        super().__init__(message)
        self.status, self.message, self.kind = status, message, kind


class ReplyCache:
    """Claude's original content blocks, keyed by tool-call id or by reply text."""

    def __init__(self, size: int = 5000) -> None:
        self._items: OrderedDict[str, list[Any]] = OrderedDict()
        self._size = size

    @staticmethod
    def text_key(text: str) -> str:
        return "text:" + hashlib.sha256(text.encode()).hexdigest()

    def put(self, content: list[Any]) -> None:
        tool_ids = [b.id for b in content if getattr(b, "type", None) == "tool_use"]
        text = "".join(b.text for b in content if getattr(b, "type", None) == "text")
        keys = tool_ids or ([self.text_key(text)] if text else [])
        for key in keys:
            self._items[key] = content
            self._items.move_to_end(key)
        while len(self._items) > self._size:
            self._items.popitem(last=False)

    def get(self, key: str) -> list[Any] | None:
        return self._items.get(key)


def _text_of(content: Any) -> str:
    """OpenAI content is a string or a list of parts; keep the text parts."""
    if content is None:
        return ""
    if isinstance(content, str):
        return content
    parts = []
    for part in content:
        if part.get("type") != "text":
            raise AdapterError(400, f"content part type {part.get('type')!r} is not supported by the AgentHalo proxy")
        parts.append(part["text"])
    return "\n".join(parts)


def _echo_safe(content: list[Any]) -> list[Any]:
    """After a refusal fallback, drop thinking/tool_use blocks before the last `fallback` block
    (Anthropic's echo rule); everything else is sent back exactly as received."""
    types = [getattr(b, "type", None) for b in content]
    if "fallback" not in types:
        return content
    boundary = len(types) - 1 - types[::-1].index("fallback")
    return [b for i, b in enumerate(content)
            if i >= boundary or types[i] not in ("thinking", "redacted_thinking", "tool_use")]


def _assistant_blocks(msg: dict[str, Any], cache: ReplyCache) -> list[Any]:
    tool_calls = msg.get("tool_calls") or []
    text = _text_of(msg.get("content"))
    cached = cache.get(tool_calls[0]["id"]) if tool_calls else (cache.get(ReplyCache.text_key(text)) if text else None)
    if cached is not None:
        return _echo_safe(cached)
    blocks: list[Any] = [{"type": "text", "text": text}] if text else []
    for call in tool_calls:
        try:
            args = json.loads(call["function"].get("arguments") or "{}")
        except json.JSONDecodeError:
            raise AdapterError(400, f"tool call {call['id']} has arguments that are not valid JSON")
        blocks.append({"type": "tool_use", "id": call["id"], "name": call["function"]["name"], "input": args})
    return blocks


def to_claude_request(body: dict[str, Any], cache: ReplyCache, default_model: str, default_effort: str) -> dict[str, Any]:
    """OpenAI request body -> keyword arguments for messages.create."""
    if body.get("stream"):
        raise AdapterError(400, "streaming is not supported by the AgentHalo proxy; send stream=false")
    system: list[str] = []
    messages: list[dict[str, Any]] = []

    def add(role: str, blocks: list[Any]) -> None:
        if not blocks:
            return
        if messages and messages[-1]["role"] == role:  # Claude wants roles to alternate
            messages[-1]["content"].extend(blocks)
        else:
            messages.append({"role": role, "content": list(blocks)})

    for msg in body.get("messages", []):
        role = msg.get("role")
        if role in ("system", "developer"):
            system.append(_text_of(msg.get("content")))
        elif role == "user":
            add("user", [{"type": "text", "text": _text_of(msg.get("content"))}])
        elif role == "assistant":
            add("assistant", _assistant_blocks(msg, cache))
        elif role == "tool":
            add("user", [{"type": "tool_result", "tool_use_id": msg["tool_call_id"],
                          "content": _text_of(msg.get("content")) or "(empty)"}])
        else:
            raise AdapterError(400, f"message role {role!r} is not supported")
    if not messages:
        raise AdapterError(400, "the request has no user or assistant messages")

    model = body.get("model", "")
    effort = body.get("reasoning_effort") or default_effort
    if effort not in EFFORTS:
        raise AdapterError(400, f"reasoning_effort must be one of {', '.join(EFFORTS)}")
    request: dict[str, Any] = {
        "model": model if model.startswith("claude-") else default_model,
        "max_tokens": body.get("max_completion_tokens") or body.get("max_tokens") or DEFAULT_MAX_TOKENS,
        "messages": messages,
        "output_config": {"effort": effort},
    }
    if system:
        request["system"] = "\n\n".join(system)
    tools = body.get("tools") or []
    if tools:
        request["tools"] = [{"name": t["function"]["name"],
                             "description": t["function"].get("description", ""),
                             "input_schema": t["function"].get("parameters") or {"type": "object", "properties": {}}}
                            for t in tools]
        # Forced tool use is rejected by current Claude models: "required"/named choices become auto.
        if body.get("tool_choice") == "none":
            request["tool_choice"] = {"type": "none"}
    return request


def to_openai_response(message: Any) -> dict[str, Any]:
    """Claude message -> OpenAI chat.completion (without the agenthalo field)."""
    text = "".join(b.text for b in message.content if b.type == "text")
    tool_calls = [{"id": b.id, "type": "function",
                   "function": {"name": b.name, "arguments": json.dumps(b.input, ensure_ascii=False)}}
                  for b in message.content if b.type == "tool_use"]
    out_msg: dict[str, Any] = {"role": "assistant", "content": text or None}
    if tool_calls:
        out_msg["tool_calls"] = tool_calls
    if message.stop_reason == "refusal":
        details = getattr(message, "stop_details", None)
        out_msg["refusal"] = getattr(details, "explanation", None) or "The model declined this request."
    usage = message.usage
    prompt = usage.input_tokens + (usage.cache_read_input_tokens or 0) + (usage.cache_creation_input_tokens or 0)
    return {
        "id": f"chatcmpl-{message.id or uuid.uuid4().hex}",
        "object": "chat.completion",
        "created": int(time.time()),
        "model": message.model,
        "choices": [{"index": 0, "message": out_msg,
                     "finish_reason": FINISH_REASONS.get(message.stop_reason, "stop")}],
        "usage": {"prompt_tokens": prompt, "completion_tokens": usage.output_tokens,
                  "total_tokens": prompt + usage.output_tokens},
    }


class ClaudeBackend:
    def __init__(self, default_model: str, default_effort: str, client: anthropic.AsyncAnthropic | None = None) -> None:
        self.default_model = default_model
        self.default_effort = default_effort
        self.client = client or anthropic.AsyncAnthropic()
        self.cache = ReplyCache()

    async def complete(self, body: dict[str, Any]) -> dict[str, Any]:
        request = to_claude_request(body, self.cache, self.default_model, self.default_effort)
        if request["model"] in FALLBACK_MODELS:
            request["betas"] = ["server-side-fallback-2026-07-01"]
            request["fallbacks"] = "default"
        try:
            message = await self.client.beta.messages.create(**request)
        except anthropic.AuthenticationError:
            raise AdapterError(401, "Claude rejected the API key: check ANTHROPIC_API_KEY in .env", "authentication_error")
        except anthropic.PermissionDeniedError as e:
            raise AdapterError(403, f"Claude refused access: {e.message}", "permission_error")
        except anthropic.NotFoundError:
            raise AdapterError(404, f"unknown Claude model {request['model']!r}", "not_found_error")
        except anthropic.RateLimitError:
            raise AdapterError(429, "Claude rate limit reached; retry in a few seconds", "rate_limit_error")
        except anthropic.BadRequestError as e:
            if "credit balance" in str(e.message).lower():
                raise AdapterError(402, "the Anthropic account behind ANTHROPIC_API_KEY has no credit: add credit at "
                                        "console.anthropic.com → Plans & Billing, or run with AGENT_MODE=mock", "insufficient_quota")
            raise AdapterError(400, f"Claude rejected the request: {e.message}")
        except anthropic.APIStatusError as e:
            raise AdapterError(502, f"Claude API error {e.status_code}: {e.message}", "api_error")
        except anthropic.APIConnectionError:
            raise AdapterError(502, "cannot reach the Claude API: check the internet connection", "api_error")
        self.cache.put(message.content)
        return to_openai_response(message)
