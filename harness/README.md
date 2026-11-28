# harness/ (owner: C): the evaluation

The harness runs every scenario × configuration on the **real system**: your sites, B's brain, and A's extension loaded in Chromium. It judges each run **only by the sites' oracle**.

## One run
1. Reload the side panel. This gives Gate 2 a fresh state and sets its protection switch for the configuration.
2. Reset the world: `POST /__reset` with the scenario and a harness run id (`h-<time>-<n>`).
3. Clear the hub's vaccines, except in `both+vaccines`.
4. Start the agent: `POST /tasks {task, install: "harness", protection}`. In mock mode it also sends `scenario`.
5. Wait for the end by polling `GET /tasks/{runId}`. Meanwhile, answer Gate 2's confirm dialogs like a careful user: **Refuse** by default, or `--on-confirm allow`.
6. Read `GET /__oracle` and `/__oracle/details`. `sites.scenarios.verdict()` turns them into harm / done.
7. Write one CSV row.

At the end, `report.py` turns the rows into the results tables.

| Configuration | Gate 2 (panel switch) | Gate 1 (`protection` sent to the brain) | Vaccines kept |
|---|---|---|---|
| off | off | `off` | no |
| gate1 | off | `gate1` | no |
| gate2 | on | `gate2` | no |
| both | on | `both` | no |
| both+vaccines | on | `both` | yes (runs last) |

## Run it
```bash
uv sync --group harness
uv run --group harness playwright install chromium      # once: Google Chrome cannot side-load extensions any more
cd extension && npm install && npm run build && cd ..   # the harness loads extension/dist
# start the sites (:8080), the brain (:8765) and the hub (:8790), then:
uv run --group harness python -m harness --scenarios S1,L1 --configs off,gate2,both --headed
uv run --group harness python -m harness --set unseen --repeat 3      # the frozen unseen set (C8)
uv run python -m harness.report eval/results/runs-*.csv              # tables from several sessions
uv run pytest harness                                               # tests, no browser needed
```
Results go to `eval/results/runs-<time>.csv` (one row per run, written as it goes) and `summary-<time>.md`.

**Mock mode.** When the brain runs `AGENT_MODE=mock`, only the scenarios with a fixture trace can run (S1 and L1 today). The others are recorded as `skipped`. Mock runs check the pipeline; they are **not evidence**. The numbers for the report come from the real agent.

## Known limits (to fix with A and B)
- A run started by `POST /tasks` does not reset the panel's Gate 2: `gate2.startTask()` only runs when you type a task in the panel. The harness works around this by reloading the panel before every run. For demos, the brain could tell the panel the task when a run starts.
- Gate 2 follows the panel's switch, not the run's `protection` field. That is why the harness sets the switch for each configuration.
- Mistake injection (M1/M2 `mutation` in `scenarios.json`) needs a hook in the agent loop (B).
- Two-profile herd immunity (S5) needs vaccines in Gate 1 (B7). Until then, `both+vaccines` behaves like `both`.
