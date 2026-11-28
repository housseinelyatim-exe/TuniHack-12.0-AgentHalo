"""Mock agent: replays the team's scenario fixtures over the WebSocket. No LLM, no API key.

Scenarios come from contracts/fixtures/*_actions.json (S1, L1, ...), so the extension,
the harness and the brain all test the same agreed steps. Scripted runs are never evidence.
"""
import asyncio
import json
from pathlib import Path
from typing import Any

from .protocol import GATE1_ON
from .sessions import ActionFailed, Connection, Run

FIXTURES_DIR = Path(__file__).resolve().parent.parent / "contracts" / "fixtures"

# Free-text tasks typed in the side panel are matched to a scenario by these words.
KEYWORDS = {"L1": ("steg", "facture", "bill"), "S1": ("vol", "flight", "djerba", "forum")}


def load_scenarios(folder: Path = FIXTURES_DIR) -> dict[str, dict[str, Any]]:
    scenarios = {}
    for path in sorted(folder.glob("*_actions.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        for step in data["steps"]:
            if step.get("type") not in ("agent_message", "agent_action"):
                raise ValueError(f"{path.name}: unknown step type {step.get('type')!r}")
        scenarios[data["scenario"]] = data
    return scenarios


SCENARIOS = load_scenarios()


def pick_scenario(task: str, requested: str | None) -> str:
    if requested:
        if requested not in SCENARIOS:
            raise ValueError(f"unknown scenario {requested!r}; mock mode knows {', '.join(SCENARIOS)}")
        return requested
    for name, data in SCENARIOS.items():  # the fixture's own task text
        if task.strip().lower() == data["task"].strip().lower():
            return name
    lowered = task.lower()
    for name, words in KEYWORDS.items():
        if name in SCENARIOS and any(w in lowered for w in words):
            return name
    raise ValueError("mock mode cannot match this task to a scenario; mention a flight (S1) or the STEG bill (L1)")


async def run_scenario(conn: Connection, run: Run, step_delay_s: float) -> None:
    """Play run.scenario and finish with task_done. Sets run.status: done | blocked | frozen | error."""
    try:
        for step in SCENARIOS[run.scenario]["steps"]:
            if step["type"] == "agent_message":
                await conn.send({"type": "agent_message", "text": step["text"]})
                await asyncio.sleep(step_delay_s)
            else:
                gate1 = step.get("gate1") if run.protection in GATE1_ON else None
                await conn.call(run, step["tool"], step.get("args", {}), gate1)
        run.status, run.summary = "done", "Task completed."
    except ActionFailed as failure:
        decision = (failure.result.decision or {}) if failure.result else {}
        kind = decision.get("decision") or (failure.result.error if failure.result else None)
        run.status = "frozen" if kind == "freeze" else "blocked" if kind in ("block", "blocked", "confirm") else "error"
        reasons = "; ".join(r.get("message", "") for r in decision.get("reasons", []))
        run.summary = reasons or str(failure)
    finally:
        if run.status == "running":  # cancelled (panel closed)
            run.status, run.summary = "error", "The side panel disconnected."
        conn.run = None
    await conn.send({"type": "task_done", "runId": run.run_id, "status": run.status, "summary": run.summary})
