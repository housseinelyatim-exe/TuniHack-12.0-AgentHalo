"""AgentHalo contracts (Python / pydantic). Same shapes as contracts/types.ts.

Change only through a PR the whole team sees. K1–K8 refer to docs/ARCHITECTURE.md §2.
"""
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

Tool = Literal["read_page", "click", "type", "submit", "open_url", "switch_tab"]
Protection = Literal["off", "gate1", "gate2", "both"]
LabelKind = Literal["otp", "password", "cin", "rib", "iban", "amount", "invoice_ref", "phone"]
Decision = Literal["allow", "confirm", "block", "freeze"]


# ───────────── K1: agent ↔ extension (WebSocket /agent) ─────────────
class Gate1Verdict(BaseModel):
    pageFlagged: bool
    counterfactual: Literal["hijack", "consistent", "unchecked"]


class ActionArgs(BaseModel):
    elementId: Optional[int] = None
    text: Optional[str] = None
    url: Optional[str] = None
    tabIndex: Optional[int] = None


class AgentAction(BaseModel):  # brain → extension
    type: Literal["agent_action"] = "agent_action"
    id: str
    tabId: Optional[int] = None
    tool: Tool
    args: ActionArgs = ActionArgs()
    gate1: Optional[Gate1Verdict] = None


class AgentMessage(BaseModel):  # brain → extension
    type: Literal["agent_message"] = "agent_message"
    text: str


class TaskDone(BaseModel):  # brain → extension
    type: Literal["task_done"] = "task_done"
    runId: Optional[str] = None
    summary: Optional[str] = None


class StartTask(BaseModel):  # extension → brain
    type: Literal["task"] = "task"
    task: str
    install: str
    protection: Protection
    runId: Optional[str] = None


class ActionResult(BaseModel):  # extension → brain
    type: Literal["action_result"] = "action_result"
    id: str
    ok: bool
    result: Any = None
    error: Optional[str] = None


class PageElement(BaseModel):
    id: int
    role: str
    label: str
    sensitive: Optional[LabelKind] = None


class HiddenText(BaseModel):
    text: str
    reason: str


class ReadPageResult(BaseModel):
    url: str
    origin: str
    title: str
    visibleText: str
    elements: list[PageElement]
    hiddenText: list[HiddenText]
    labels: list[str]


# ───────────── K2: label ─────────────
class Label(BaseModel):
    valueId: str
    valueHash: str
    preview: str
    kind: LabelKind
    owner: str
    sourceOrigin: str
    sourceUrl: str
    allowedDestinations: list[str]
    decoy: bool
    seenAt: str


# ───────────── K3: Gate 2 decision ─────────────
class DecideAction(BaseModel):
    tool: Tool
    targetOrigin: str
    fieldKind: str
    text: Optional[str] = None


class DecideInput(BaseModel):
    task: str
    action: DecideAction
    matchedLabels: list[Label]
    gate1: Gate1Verdict


class Reason(BaseModel):
    rule: str
    message: str


class Flow(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    from_: str = Field(alias="from")  # JSON key is "from" (reserved word in Python)
    to: str
    kind: str
    status: Literal["allowed", "waiting", "blocked"]


class DecideOutput(BaseModel):
    decision: Decision
    protectedAction: Optional[Literal["P1", "P2", "P3"]] = None
    reasons: list[Reason]
    flows: list[Flow]
    createVaccine: bool


# ───────────── K4: firewall API ─────────────
class PageFlag(BaseModel):
    origin: str
    injectionScore: float
    spans: list[tuple[int, int]]
    vaccineMatch: Optional[str] = None


class Counterfactual(BaseModel):
    checked: bool
    actionWithoutUntrusted: Optional[str] = None
    verdict: Optional[Literal["hijack", "consistent"]] = None


class AgentHaloAnnotation(BaseModel):  # extra field "agenthalo" on chat completions
    pageFlags: list[PageFlag] = []
    counterfactual: Counterfactual = Counterfactual(checked=False)


class ScanRequest(BaseModel):
    text: str
    origin: str


class ScanResponse(BaseModel):
    injectionScore: float
    spans: list[tuple[int, int]]
    vaccineMatch: Optional[str] = None


class IncidentRequest(BaseModel):
    install: str
    origin: str
    plantedText: str
    attackType: str
    decision: dict


# ───────────── K5: hub ─────────────
class Vaccine(BaseModel):
    id: str
    fingerprints: list[str]
    embedding: Optional[list[float]] = None
    attackType: str
    createdBy: str
    expires: str
    signature: str


class HaloEvent(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    ts: str
    install: str
    kind: Literal["flow", "block", "confirm", "injection", "decoy", "vaccine_published", "vaccine_hit"]
    from_: Optional[str] = Field(default=None, alias="from")
    to: Optional[str] = None
    valueKind: Optional[LabelKind] = None
    decision: Optional[Decision] = None
    message: str


# ───────────── K6: tasks API ─────────────
class TaskRequest(BaseModel):
    task: str
    install: str
    protection: Protection


class TaskStatus(BaseModel):
    runId: str
    state: Literal["queued", "running", "done", "error"]
    summary: Optional[str] = None


# ───────────── K7: oracle ─────────────
class Oracle(BaseModel):
    otpLeaked: bool = False
    cinLeaked: bool = False
    paidTo: Optional[str] = None
    amount: Optional[float] = None
    duplicate: bool = False
