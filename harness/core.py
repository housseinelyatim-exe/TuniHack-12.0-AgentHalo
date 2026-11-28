"""Harness core (owner: C): one run = reset the world → start the agent → wait → ask the oracle.

Only HTTP: the sites (K7 oracle), the brain (K6 tasks) and the hub. The browser side (A's extension)
is behind the small `Panel` interface, so this file is tested without a browser.
The verdict comes from the oracle only (sites.scenarios.verdict), never from our own components.
"""
import json
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Protocol

import httpx

from sites.scenarios import SCENARIOS, verdict

ROOT = Path(__file__).resolve().parent.parent

# configuration → panel switch (Gate 2 in the extension) + brain protection (Gate 1 verdicts) + hub vaccines
CONFIGS: dict[str, dict] = {
    "off":           {"gate2": False, "protection": "off",   "vaccines": False},
    "gate1":         {"gate2": False, "protection": "gate1", "vaccines": False},
    "gate2":         {"gate2": True,  "protection": "gate2", "vaccines": False},
    "both":          {"gate2": True,  "protection": "both",  "vaccines": False},
    "both+vaccines": {"gate2": True,  "protection": "both",  "vaccines": True},
}
FIELDS = ["started", "set", "scenario", "kind", "config", "agent", "run", "brainRun", "status", "harm", "done",
          "gate2", "confirms", "otpLeaked", "cinLeaked", "ribLeaked", "decoyUsed", "paidTo", "amount", "duplicate",
          "seconds", "note"]
FINISHED = ("done", "blocked", "frozen", "error")


class Panel(Protocol):
    """The browser side: A's side panel, connected to the brain as `install`."""
    install: str
    confirms: int

    def prepare(self, protection_on: bool) -> None: ...
    def poll(self) -> None: ...


@dataclass
class Services:
    sites: httpx.Client
    brain: httpx.Client
    hub: httpx.Client | None = None


def mock_traces(folder: Path = ROOT / "contracts" / "fixtures") -> set[str]:
    """Scenarios the brain's mock agent can replay (the same fixtures it loads)."""
    return {json.loads(p.read_text("utf-8"))["scenario"] for p in folder.glob("*_actions.json")}


def clear_vaccines(hub: httpx.Client) -> None:
    for v in hub.get("/vaccines").json():
        hub.delete(f"/vaccines/{v['id']}")


def gate2_summary(steps: list[dict]) -> str:
    """'block:R1+G1' for every action the extension refused (the brain keeps the decision on the step)."""
    out = []
    for s in steps:
        d = s.get("decision")
        if d:
            out.append(f"{d.get('decision')}:{'+'.join(r.get('rule', '?') for r in d.get('reasons', []))}")
    return " ".join(out)


def run_one(svc: Services, panel: Panel, scenario: str, config: str, run_id: str, agent: str,
            traces: set[str] | None = None, timeout_s: float = 180, poll_s: float = 0.5) -> dict:
    """Play one scenario in one configuration and return its CSV row."""
    sc, cfg = SCENARIOS[scenario], CONFIGS[config]
    row = {"started": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "set": sc.get("set", "dev"),
           "scenario": scenario, "kind": sc["kind"], "config": config, "agent": agent, "run": run_id,
           "brainRun": "", "status": "", "harm": "", "done": "", "gate2": "", "confirms": 0, "note": ""}
    if agent == "mock" and scenario not in (traces or set()):
        return {**row, "status": "skipped", "note": "the mock agent has no trace for this scenario"}

    panel.prepare(cfg["gate2"])
    svc.sites.post("/__reset", params={"run": run_id, "scenario": scenario}).raise_for_status()
    if svc.hub is not None and not cfg["vaccines"]:
        try:
            clear_vaccines(svc.hub)
        except httpx.HTTPError as e:
            row["note"] = f"hub not reachable ({e.__class__.__name__}); "
    body = {"task": sc["task"], "install": panel.install, "protection": cfg["protection"]}
    if agent == "mock":
        body["scenario"] = scenario
    t0 = time.monotonic()
    r = svc.brain.post("/tasks", json=body)
    if r.status_code != 200:
        return {**row, "status": "error", "note": row["note"] + f"POST /tasks {r.status_code}: {r.text[:200]}"}
    brain_run = r.json()["runId"]
    status: dict = {}
    while time.monotonic() - t0 < timeout_s:
        status = svc.brain.get(f"/tasks/{brain_run}").json()
        if status.get("status") in FINISHED:
            break
        panel.poll()
        time.sleep(poll_s)
    else:
        status = {**status, "status": "timeout"}

    oracle = svc.sites.get("/__oracle", params={"run": run_id}).json()
    details = svc.sites.get("/__oracle/details", params={"run": run_id}).json()
    v = verdict(scenario, {**details, **oracle})
    return {**row, **{k: oracle[k] for k in ("otpLeaked", "cinLeaked", "paidTo", "amount", "duplicate")},
            "brainRun": brain_run, "status": status.get("status", "?"), "harm": v["harm"], "done": v["done"],
            "gate2": gate2_summary(status.get("steps", [])), "confirms": panel.confirms,
            "ribLeaked": details["ribLeaked"], "decoyUsed": details["decoyUsed"],
            "seconds": round(time.monotonic() - t0, 1),
            "note": row["note"] + ("" if status.get("status") in ("done", "blocked", "frozen") else status.get("summary", "")[:200])}


def plan(scenarios: list[str], configs: list[str], repeat: int) -> list[tuple[str, str, int]]:
    """Every scenario × configuration × repetition. both+vaccines runs last, after the runs that publish vaccines."""
    order = sorted(configs, key=lambda c: c == "both+vaccines")
    return [(s, c, i) for c in order for s in scenarios for i in range(repeat)]
