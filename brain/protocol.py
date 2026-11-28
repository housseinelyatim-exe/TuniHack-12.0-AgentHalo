"""K1 messages on ws://localhost:8765/agent, mirroring extension/src/protocol.ts.

extension -> brain: `task`, `action_result`
brain -> extension: `agent_action`, `agent_message`, `task_done`
"""
from typing import Annotated, Any, Literal, Union

from pydantic import BaseModel, Field, TypeAdapter

Protection = Literal["off", "gate1", "gate2", "both"]
Tool = Literal["read_page", "click", "type", "submit", "open_url", "switch_tab"]

# Protection modes in which Gate 1 runs, so its verdict is attached to actions.
GATE1_ON: tuple[str, ...] = ("gate1", "both")


class StartTask(BaseModel):
    type: Literal["task"]
    task: str
    install: str
    protection: Protection = "both"
    runId: str | None = None  # contracts StartTask: the panel may name the run
    scenario: str | None = None  # mock mode only: force "S1" / "L1"


class ActionResult(BaseModel):
    type: Literal["action_result"]
    id: str
    ok: bool
    result: Any = None
    error: str | None = None
    decision: dict[str, Any] | None = None  # Gate 2 decision (contracts §4) when the extension refused


ToBrain = Annotated[Union[StartTask, ActionResult], Field(discriminator="type")]
to_brain: TypeAdapter[ToBrain] = TypeAdapter(ToBrain)


class TaskRequest(BaseModel):
    """POST /tasks body (contract K6)."""

    task: str
    install: str
    protection: Protection = "both"
    scenario: str | None = None
