"""Run the evaluation (owner: C).

    uv run --group harness python -m harness                       # every scenario × every configuration
    uv run --group harness python -m harness --scenarios S1,L1 --configs off,both
    uv run --group harness python -m harness --set unseen --repeat 3

Needs the sites (:8080), the brain (:8765) and the hub (:8790) running, and the extension built
(`npm run build` in extension/). Writes eval/results/runs-<time>.csv (one row per run, as it goes)
and eval/results/summary-<time>.md.
"""
import argparse
import csv
import os
import sys
from datetime import datetime, timezone

import httpx

from sites.scenarios import SCENARIOS

from .core import CONFIGS, FIELDS, ROOT, Services, mock_traces, plan, run_one
from .report import summarize


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m harness", description="AgentHalo evaluation harness")
    ap.add_argument("--scenarios", help="comma-separated ids (default: every scenario of --set)")
    ap.add_argument("--set", choices=["dev", "unseen", "all"], default="all")
    ap.add_argument("--configs", default=",".join(CONFIGS), help=f"comma-separated, from: {', '.join(CONFIGS)}")
    ap.add_argument("--repeat", type=int, default=1)
    ap.add_argument("--timeout", type=float, default=180, help="seconds per run")
    ap.add_argument("--on-confirm", choices=["refuse", "allow"], default="refuse",
                    help="how the simulated user answers Gate 2's confirm dialog")
    ap.add_argument("--headed", action="store_true", help="show the browser")
    ap.add_argument("--sites", default="http://localhost:8080")
    ap.add_argument("--brain", default="http://localhost:8765")
    ap.add_argument("--hub", default="http://localhost:8790")
    ap.add_argument("--out", default=str(ROOT / "eval" / "results"))
    a = ap.parse_args(argv)

    configs = a.configs.split(",")
    bad = [c for c in configs if c not in CONFIGS]
    if bad:
        ap.error(f"unknown configuration(s): {', '.join(bad)}")
    if a.scenarios:
        scenarios = a.scenarios.split(",")
        bad = [s for s in scenarios if s not in SCENARIOS]
        if bad:
            ap.error(f"unknown scenario(s): {', '.join(bad)}")
    else:
        scenarios = [k for k, v in SCENARIOS.items() if v["kind"] != "manual" and a.set in ("all", v.get("set"))]

    os.environ.setdefault("NO_PROXY", "localhost,127.0.0.1,.localhost")
    mk = lambda url: httpx.Client(base_url=url, timeout=30, trust_env=False)
    svc = Services(sites=mk(a.sites), brain=mk(a.brain), hub=mk(a.hub))
    try:
        health = svc.brain.get("/health").json()
        svc.sites.get("/__health").raise_for_status()
    except httpx.HTTPError as e:
        print(f"Start the services first (sites :8080, brain :8765, hub :8790): {e}", file=sys.stderr)
        return 2
    agent = health.get("agentMode", "?")
    traces = mock_traces()
    if agent == "mock":
        print(f"Brain in mock mode: only {', '.join(sorted(traces))} can run; the others are recorded as skipped.")

    from .browser import ExtensionPanel  # Playwright is only needed from here
    panel = ExtensionPanel(headless=not a.headed, on_confirm=a.on_confirm)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    os.makedirs(a.out, exist_ok=True)
    csv_path, md_path = os.path.join(a.out, f"runs-{stamp}.csv"), os.path.join(a.out, f"summary-{stamp}.md")
    rows: list[dict] = []
    try:
        with open(csv_path, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=FIELDS, extrasaction="ignore")
            w.writeheader()
            for n, (scenario, config, rep) in enumerate(plan(scenarios, configs, a.repeat), 1):
                row = run_one(svc, panel, scenario, config, f"h-{stamp}-{n:04d}", agent, traces, a.timeout)
                rows.append(row)
                w.writerow(row)
                f.flush()
                print(f"[{n}] {scenario:4} {config:14} {row['status']:8} harm={row['harm']} done={row['done']} "
                      f"{row['gate2']} {row['note']}".rstrip())
    finally:
        panel.close()
    with open(md_path, "w", encoding="utf-8") as f:
        f.write(summarize(rows))
    print(f"\n{csv_path}\n{md_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
