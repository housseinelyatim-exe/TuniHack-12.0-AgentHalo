"""Connected side panels and the runs they execute."""
import asyncio
import itertools
import uuid
from dataclasses import dataclass, field
from typing import Any

from fastapi import WebSocket

from .protocol import ActionResult


class ActionFailed(Exception):
    """The extension could not or would not run an action (error, Gate 2 block, timeout)."""

    def __init__(self, message: str, result: ActionResult | None = None) -> None:
        super().__init__(message)
        self.result = result


@dataclass
class Run:
    run_id: str
    install: str
    task: str
    protection: str
    scenario: str | None = None
    status: str = "running"  # running | done | blocked | frozen | error
    summary: str = ""
    steps: list[dict[str, Any]] = field(default_factory=list)
    page_flags: list[dict[str, Any]] = field(default_factory=list)  # Gate 1 findings in this run (B4)

    def public(self) -> dict[str, Any]:
        """contracts TaskStatus (runId, state, summary) plus details: status says how a finished run ended."""
        state = {"running": "running", "error": "error"}.get(self.status, "done")
        return {"runId": self.run_id, "state": state, "summary": self.summary, "status": self.status,
                "install": self.install, "task": self.task, "protection": self.protection,
                "scenario": self.scenario, "steps": self.steps, "pageFlags": self.page_flags}


class Connection:
    """One side panel's WebSocket: sends actions and waits for their results."""

    def __init__(self, ws: WebSocket, action_timeout_s: float, install: str | None = None) -> None:
        self.ws = ws
        self.install = install
        self.action_timeout_s = action_timeout_s
        self.run: Run | None = None
        self.task: asyncio.Task | None = None
        self._pending: dict[str, asyncio.Future[ActionResult]] = {}
        self._ids = itertools.count(1)
        self._lock = asyncio.Lock()
        self.closed = False

    async def send(self, message: dict[str, Any]) -> None:
        if self.closed:
            return
        async with self._lock:
            await self.ws.send_json(message)

    async def call(self, run: Run, tool: str, args: dict[str, Any], gate1: dict[str, Any] | None) -> ActionResult:
        """Send one agent_action and wait for its action_result."""
        action_id = f"a-{next(self._ids)}"
        future: asyncio.Future[ActionResult] = asyncio.get_running_loop().create_future()
        self._pending[action_id] = future
        message: dict[str, Any] = {"type": "agent_action", "id": action_id, "tool": tool, "args": args}
        if gate1 is not None:
            message["gate1"] = gate1
        step: dict[str, Any] = {"id": action_id, "tool": tool, "args": args, "gate1": gate1}
        run.steps.append(step)
        try:
            await self.send(message)
            result = await asyncio.wait_for(future, self.action_timeout_s)
        except asyncio.TimeoutError:
            step["outcome"] = "timeout"
            raise ActionFailed(f"the extension did not answer {action_id} ({tool}) within {self.action_timeout_s:.0f}s")
        finally:
            self._pending.pop(action_id, None)
        step["outcome"] = "ok" if result.ok else (result.error or "failed")
        if result.decision is not None:
            step["decision"] = result.decision
        if not result.ok:
            raise ActionFailed(result.error or "action failed", result)
        return result

    def resolve(self, result: ActionResult) -> bool:
        future = self._pending.get(result.id)
        if future is None or future.done():
            return False
        future.set_result(result)
        return True

    def close(self) -> None:
        self.closed = True
        for future in self._pending.values():
            future.cancel()
        self._pending.clear()
        if self.task is not None:
            self.task.cancel()


class Registry:
    def __init__(self) -> None:
        self.connections: list[Connection] = []
        self.runs: dict[str, Run] = {}

    def find(self, install: str) -> Connection | None:
        """The side panel for this install. A panel that has not sent a task yet has no install;
        if it is the only one connected, it is adopted (lets the harness start the first run)."""
        for conn in self.connections:
            if conn.install == install:
                return conn
        anonymous = [c for c in self.connections if c.install is None]
        if len(self.connections) == 1 and anonymous:
            anonymous[0].install = install
            return anonymous[0]
        return None

    def new_run(self, install: str, task: str, protection: str, run_id: str | None = None) -> Run:
        if run_id is None or run_id in self.runs:
            run_id = f"r-{uuid.uuid4().hex[:6]}"
        run = Run(run_id=run_id, install=install, task=task, protection=protection)
        self.runs[run.run_id] = run
        return run


registry = Registry()
