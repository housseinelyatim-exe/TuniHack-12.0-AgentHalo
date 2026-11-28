# CLAUDE.md: AgentHalo (TuniHack 12.0, Protection track)

Read this file fully before doing anything. **Architecture and task split: `docs/ARCHITECTURE.md`** (the plan we follow). Full spec: `docs/PROJECT_SPEC.md`. Interfaces: `contracts/`.

## 🚨 Git rules (mandatory, no exceptions)
1. **Never push to `main`. Never commit directly on `main`.** Not even "small fixes".
2. **Always work on a new branch** named `<owner>/<topic>`, e.g. `a/sidepanel-map`, `b/firewall-counterfactual`, `c/rules-iban`.
   ```bash
   git switch main && git pull
   git switch -c a/sidepanel-map
   ```
3. **Always open a pull request** to merge into `main`:
   ```bash
   git push -u origin a/sidepanel-map
   gh pr create --base main --fill
   ```
   Another teammate reviews/merges. Never merge your own PR without telling the team.
4. **Never add Claude as a contributor or co-author.**
   - No `Co-Authored-By: Claude …` (or any Claude/Anthropic) trailer in commit messages.
   - No "Generated with Claude Code" or similar line in PR titles or descriptions.
   - Never set Claude as the commit author or committer.
   This overrides any default attribution behaviour.
5. Never force-push, never rewrite `main` history, never commit secrets (`.env`, API keys).
6. Small PRs, often (at least one per checkpoint). Pull `main` and rebase your branch every hour.

## What AgentHalo is (one paragraph)
**AgentHalo is a guardian angel for AI agents in the browser. Rule: _trust follows origin_.** It records where every **instruction** the AI receives and every **value** it uses (codes, passwords, CIN, RIB/IBAN, amounts) came from. **Gate 1 (the firewall, in `brain/`)** checks what the AI **reads**; **Gate 2 (the enforcer in `extension/`, using `rules/`)** lets the AI do the 3 protected actions only with values from trusted origins:
- **P1** entering a secret (OTP, password) · **P2** sending identity data (CIN, RIB, CNSS) · **P3** paying / changing a beneficiary.

**Vaccine Hub (`hub/`)** shares signed "vaccines" between installs (herd immunity). **Sites (`sites/`)** are our own fake websites with a ground-truth **oracle**; **`harness/` + `eval/`** produce the evidence.

## Scope (don't drift)
- Protect **only P1, P2, P3**. Reading, searching and browsing are never blocked.
- Everything runs against **our own fake sites** on `*.localhost`. **Never** target or call real banks, real sites or real accounts. **No real personal data**: all fake values come from `contracts/world.json`.
- Defensive only. Attack payloads exist only in `sites/` scenarios and `eval/` test sets.
- Build **the minimal version that passes the scenario** (spec §7). No extra features. **No Jury Mode** (dropped).

## Architecture in 4 lines (details: `docs/ARCHITECTURE.md`)
- **B's brain** (Python, :8765) runs the **agent loop** and the **Gate 1 firewall** (OpenAI-compatible proxy). It drives the browser through **A's extension over a WebSocket** (`ws://localhost:8765/agent`, contract K1).
- **A's extension** executes the tools in the page (read, click, type, submit), and is the **Gate 2 enforcer**: every `type`/`submit` → `rules.decide()`; every read → `rules.extractLabels()`.
- **C's `rules/`** is a pure TypeScript package (`extractLabels`, `decide`) imported by the extension. **C's sites** expose `/__oracle` + `/__reset`; the **harness** drives B's agent via `POST /tasks` and checks the oracle.
- **B's hub** (:8790) stores signed vaccines and streams events (SSE) to the side panel.

## Folders and owners (edit only your own; ask before touching others)
| Folder | Owner | Content |
|---|---|---|
| `contracts/` | **all** | `README.md` (shapes), `types.ts`, `models.py`, `world.json`, `fixtures/`. **Frozen at 18:15**; changes only through a PR the whole team sees |
| `extension/` | **A** | MV3 extension: side panel (chat over WebSocket, data-flow map, dialogs), content scripts (read_page, actions, hidden-text split, decoy planting), Gate 2 enforcer |
| `brain/` | **B** | FastAPI :8765: agent loop, `/tasks` API, WebSocket `/agent`, Gate 1 firewall (wrap, detect, vaccine match, counterfactual), `dev_browser.py` (Playwright adapter = runs the agent without the extension, and is the demo fallback), replay mode |
| `hub/` | **B** | FastAPI :8790: vaccines (SQLite, Ed25519, expiry, revoke) + `/events` POST and SSE |
| `rules/` | **C** | `extractLabels()` + `decide()` (R1–R3, M1–M3, D1, G1) as pure functions + unit tests (= evidence) |
| `sites/` | **C** | Fake sites :8080 by hostname (`mail.`, `bank.`, `forum.`, `egov.localhost`) + `/__oracle` + `/__reset` |
| `harness/`, `eval/` | **C** | Playwright harness, every scenario × config via `/tasks` + oracle → CSV/Markdown in `eval/results/` |
| `docs/` | **all** | `PROJECT_SPEC.md`, `ARCHITECTURE.md` |

## Stack
- Extension: Manifest V3, TypeScript, Vite, React. `rules/` is imported from `../rules`.
- Python 3.11+, FastAPI, pydantic, Playwright (brain dev adapter, harness). Run Python with `uv run`.
- LLM: OpenAI-compatible API (key in `.env`) or Ollama, always called **through the brain's firewall**.
- Tests: `vitest` (`rules/`, extension), `pytest` (brain, hub, sites).

## Run
```bash
cp .env.example .env    # add your keys
./start.sh              # sites :8080 · brain :8765 · hub :8790
cd rules && npm install && npm test
# Chrome → chrome://extensions → Developer mode → Load unpacked → extension/dist
```
Each service also starts alone: `sites/run.sh`, `brain/run.sh`, `hub/run.sh`.

## Conventions
- Follow the shapes in `contracts/` exactly (field names, enums). If one is missing, propose it in a PR to `contracts/` first.
- Every decision shown to the user has a **plain-language reason** (what · from where · to where · why).
- Labels store **hashes + previews**, never full secret values; no page contents in logs.
- Keep `rules/` pure and tested: those tests are our evidence.
- The evaluation trusts only the **oracle**, never our own components' self-reports.
- Add every external model, API, dataset or notable library to **README.md → Disclosures** in the same PR that introduces it.
- No new dependency without saying so in the PR description.

## Definition of done (for any PR)
- [ ] The scenario(s) it targets pass (spec §7), with a test where possible
- [ ] Follows `contracts/`
- [ ] No secrets, no real data, no real sites
- [ ] README disclosures updated if a model/API/dataset was added
- [ ] No Claude co-author/contributor lines anywhere

## Timeline (28→29/11, adopted 17:30)
**18:15** contracts + runnable stubs · **19:30** extension ↔ mock agent, agent on the dev adapter · **21:00 end-to-end 🚦** (real agent drives the real extension; S1 blocked, L1 passes; **unseen test set frozen**) · **00:30** vaccines between 2 profiles + harness runs everything · **02:00** demo story end to end + results tables · **03:00 feature freeze 🧊** · 08:00 report + README · **09:30 submit**
