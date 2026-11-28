# CLAUDE.md: AgentHalo (TuniHack 12.0, Protection track)

Read this file fully before doing anything. Full spec: `docs/PROJECT_SPEC.md`. Interfaces: `docs/contracts.md`.

## 🚨 Git rules (mandatory, no exceptions)
1. **Never push to `main`. Never commit directly on `main`.** Not even "small fixes".
2. **Always work on a new branch** named `<owner>/<topic>`, e.g. `a/sidepanel-map`, `b/core-counterfactual`, `c/rules-iban`.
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
**AgentHalo (a guardian-angel halo over your AI agent) is one guardian for AI agents in the browser. Rule: _trust follows origin_.** The **Origin Engine** records where every **instruction** the AI receives and every **value** it uses (codes, passwords, CIN, RIB/IBAN, amounts) came from. **Checkpoint 1 (Reading, `core/`)** stops instructions coming from web pages; **Checkpoint 2 (Acting, `extension/`)** lets the AI do the 3 protected actions only with values from trusted origins:
- **P1** entering a secret (OTP, password) · **P2** sending identity data (CIN, RIB, CNSS) · **P3** paying / changing a beneficiary.

**Shared memory (`network/`)** shares signed "vaccines" between AgentHalo installs (herd immunity). **Jury Mode (`lab/harness/`)** lets judges attack it live.

## Scope (don't drift)
- Protect **only P1, P2, P3**. Reading, searching and browsing are never blocked.
- Everything runs against **our own fake sites** on `*.localhost`. **Never** target or call real banks, real sites or real accounts. **No real personal data**: everything synthetic.
- Defensive only. Attack payloads exist only in `lab/` scenarios.
- Build **the minimal version that passes the scenario** in `docs/PROJECT_SPEC.md` §7. No extra features, no speculative abstractions.

## Folders and owners (edit only your own folder; ask before touching others)
| Folder | Owner | Content |
|---|---|---|
| `extension/` | **A** | Chrome MV3 extension: side panel (chat, timeline, origin map, decision cards), content scripts (page reader, actions, hidden-text extraction, label capture) |
| `extension/rules/` | **C** | Checkpoint 2 rules as **pure TypeScript functions** + unit tests (R1–R3, M1–M3, D1) |
| `agent/` | **B** | Agent loop, tool definitions, LLM client, replay mode (imported by the side panel) |
| `core/` | **B** | AgentHalo Core (FastAPI :8765): Origin Engine service + Checkpoint 1 (OpenAI-compatible proxy, injection detector, counterfactual check, vaccine matching) |
| `network/` | **B** | AgentHalo Network (FastAPI :8790): signed vaccines hub |
| `lab/sites/` | **C** | Fake sites on :8080 routed by hostname (`mail.`, `bank.`, `forum.`, `egov.localhost`) |
| `lab/harness/` | **C** | Playwright runner, evaluation, Jury Mode + scoreboard (:8800) |
| `docs/` | everyone | Spec and contracts. **Changing `docs/contracts.md` needs a PR the whole team sees** |

## Stack
- Extension: Manifest V3, TypeScript, Vite, React. Agent loop runs **in the side panel page** (the MV3 service worker sleeps).
- Python 3.11+, FastAPI, pydantic. Run Python services with `uv run`.
- LLM: OpenAI-compatible API (key in `.env`) or Ollama; the agent always calls the LLM **through `core/`** (`base_url=http://localhost:8765/v1`).
- Tests: `vitest` for TypeScript, `pytest` for Python.

## Run
```bash
cp .env.example .env    # add your keys
./start.sh              # sites :8080 · core :8765 · network :8790 · harness :8800
# Chrome → chrome://extensions → Developer mode → Load unpacked → extension/dist
```

## Conventions
- Follow the schemas in `docs/contracts.md` exactly (field names, enums). If one is missing, propose it in a PR to `docs/contracts.md` first.
- Every decision shown to the user must have a **plain-language reason** (what · from where · to where · why).
- Labels store **hashes + previews**, never full secret values; no page contents in logs.
- Keep functions small and pure where possible (especially `extension/rules/`): they are our evidence.
- Add every external model, API, dataset or notable library to **README.md → Disclosures** in the same PR that introduces it.
- No new dependency without saying so in the PR description.

## Definition of done (for any PR)
- [ ] The scenario(s) it targets pass (spec §7), with a test where possible
- [ ] Follows `docs/contracts.md`
- [ ] No secrets, no real data, no real sites
- [ ] README disclosures updated if a model/API/dataset was added
- [ ] No Claude co-author/contributor lines anywhere

## Timeline (28→29/11)
17:00 skeletons · **20:00 end-to-end 🚦** (L1 works, S1 hijack OFF, blocked ON) + test set frozen · 00:00 S2–S5, M1–M3, vaccines · 02:00 Jury Mode · **03:00 feature freeze 🧊** · 08:00 report + README · **09:30 submit**
