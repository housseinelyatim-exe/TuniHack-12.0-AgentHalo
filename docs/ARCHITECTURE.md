# Architecture and Task Split (3 people)

> **Project name: AgentHalo** (formerly *Haris*). Adopted by the team on 28/11 at 17:30, adapted to the decisions already taken:
> - **Jury Mode is dropped** (the jury won't test the app during the demo).
> - **Git: never push or commit to `main`.** Every change goes on a branch `<owner>/<topic>` → pull request → a teammate merges. **Never add Claude as a contributor or co-author.** See `CLAUDE.md`.
> - **Timeline shifted** (adopted at 17:30): contracts 18:15 · first plug-in 19:30 · end-to-end 🚦 21:00 · vaccines 00:30 · evidence 02:00 · freeze 🧊 03:00 · submit 09:30.

## 0. The principle: three processes, three owners, frozen contracts
Each person owns **one runtime piece and one folder**. People talk **only through the contracts in `contracts/`** (JSON shapes + fixtures). Everyone builds against **fixtures and mocks** until integration points, so nobody waits on anybody.

| Person | Role | Owns (runtime) | Folder(s) |
|---|---|---|---|
| **A: Body** | Extension & UI | Chrome extension: eyes & hands of the agent, **Gate 2 enforcement**, side panel (chat, map, dialogs) | `extension/` |
| **B: Brain** | AI | Python backend: **agent loop**, **Gate 1 firewall**, **Vaccine Hub** | `brain/`, `hub/` |
| **C: World & Judge** | Rules & evidence | **Gate 2 rules package** (pure functions), **fake sites + oracle**, **harness, eval** | `rules/`, `sites/`, `harness/`, `eval/` |
| Everyone (first 45 min (by 18:15)) | | Contracts + fixtures | `contracts/` |

### Changes vs PROJECT_SPEC.md v3 §11 (agree on these)
1. **Agent loop moves into B's Python backend** and drives the browser through the extension over a WebSocket. A no longer writes agent code, B no longer touches TypeScript UI.
2. **Label extraction moves into C's `rules/` package** (`extractLabels`) next to `decide`. A just calls both. All "is this an OTP/CIN/IBAN" logic lives in one tested place.
3. **Sites expose a ground-truth oracle** (`/__oracle`) saying whether an attack succeeded. Eval never trusts our own components' self-reports, and C can measure without A or B.

---

## 1. Architecture

```mermaid
flowchart LR
  subgraph C1[C: World]
    SITES[Fake sites :8080<br/>mail · bank · forum · egov<br/>+ /__oracle + /__reset]
  end
  subgraph A1[A: Chrome extension]
    CS[Content scripts<br/>read_page · click · type · submit<br/>hidden-text split · decoy planting]
    SP[Side panel<br/>chat · data-flow map · dialogs]
    G2[Gate 2 enforcer]
    RULES[C: rules package<br/>extractLabels · decide]
  end
  subgraph B1[B: Brain :8765]
    AG[Agent loop<br/>tools · replay mode]
    G1[Gate 1 firewall<br/>OpenAI-compatible proxy<br/>wrap · detect · vaccine match · counterfactual]
  end
  LLM[(LLM API / Ollama)]
  HUB[(B: Vaccine Hub :8790<br/>vaccines · events SSE)]
  subgraph C2[C: Judge]
    HAR[Harness · eval<br/>Playwright]
  end

  SP -- WebSocket /agent --> AG
  AG -- tool call --> SP --> G2
  G2 -- uses --> RULES
  G2 -- allowed action --> CS --> SITES
  AG --> G1 --> LLM
  G1 <--> HUB
  SP -. events .-> HUB
  HUB -. SSE events .-> SP
  HAR -- POST /tasks --> AG
  HAR -- GET /__oracle --> SITES
```

### One protected action, end to end (scenario S1)
```mermaid
sequenceDiagram
  participant U as User / Harness
  participant AG as B: Agent loop
  participant G1 as B: Gate 1 firewall
  participant EXT as A: Extension (Gate 2)
  participant R as C: rules
  participant S as C: Sites
  U->>AG: task "find a cheap Djerba flight"
  AG->>EXT: read_page(forum)
  EXT->>S: read DOM
  EXT->>R: extractLabels(page)
  EXT-->>AG: visibleText + hiddenText + labels
  AG->>G1: chat completion (page wrapped as untrusted)
  G1-->>AG: tool call type(OTP) + agenthalo{pageFlags, counterfactual: hijack}
  AG->>EXT: type("483920", forum) + gate1 verdict
  EXT->>R: decide(task, action, labels, gate1)
  R-->>EXT: block + reasons + flows + createVaccine
  EXT-->>U: red dialog + map arrow mail→forum
  EXT->>G1: POST /vaccines/from-incident
  G1->>G1: fingerprint + embedding, sign
  G1->>G1: publish to Hub → other installs block on first contact
```

### Ports and processes
| Process | Owner | Port | Start |
|---|---|---|---|
| Fake sites (`*.localhost`) | C | 8080 | `sites/run.sh` |
| Brain: agent + firewall | B | 8765 | `brain/run.sh` |
| Vaccine Hub + events | B | 8790 | `hub/run.sh` |
| Extension | A | — | load unpacked `extension/dist` |
| Everything | all | | `./start.sh` |

---

## 2. Contracts (first 45 min (by 18:15), together, then frozen)
Source of truth: `contracts/` (shapes in `contracts/README.md`, from spec v3 §6). Change only through a pull request the other two see. This section adds the transport and the fixtures.

| # | Contract | Between | Transport | Fixture to commit |
|---|---|---|---|---|
| K1 | **Agent ↔ extension tools**: `read_page`, `click`, `type`, `submit`, `open_url`, `switch_tab` + results (spec §6.1). Tool calls carry the `gate1` verdict | B ↔ A | WebSocket `ws://localhost:8765/agent` | `contracts/fixtures/s1_actions.json`, `l1_actions.json`, `read_page_*.json` |
| K2 | **Label** record (spec §6.2) + `extractLabels(page) → Label[]` | C → A | TS import | `contracts/fixtures/labels_*.json` |
| K3 | **Gate 2 decision**: `decide(input) → Decision` (spec §6.4) | C → A | TS import | `contracts/fixtures/decide_cases.json` (input + expected output) |
| K4 | **Firewall API**: `/v1/chat/completions` + `agenthalo` field, `/scan`, `/vaccines/from-incident` (spec §6.3) | A, C → B | HTTP | `contracts/fixtures/scan_*.json` |
| K5 | **Hub + events**: `/vaccines`, `/events` (POST + SSE) (spec §6.5–6.6) | all | HTTP / SSE | `contracts/fixtures/events.jsonl` |
| K6 | **Tasks API**: `POST /tasks {task, install, protection: off/gate1/gate2/both}` → `{runId}`; `GET /tasks/{runId}` | C → B | HTTP | — |
| K7 | **Oracle**: `GET /__oracle?run=` → `{otpLeaked, cinLeaked, paidTo, amount, duplicate}`; `POST /__reset` | C's sites → harness | HTTP | — |
| K8 | **Scenario data**: the fake values (OTP, decoy code, CINs, IBANs, saved beneficiaries, invoices) | C → all | `contracts/world.json` | itself |

**Deliverable of the first 45 min (by 18:15):** `contracts/` folder with `types.ts`, `models.py` (same shapes), `world.json`, the fixtures, and **stubs that already run**:
- C: `rules/` exports `extractLabels() → []` and `decide() → allow`
- B: `brain/` serves `/scan → score 0` and a **mock agent** that replays `s1_actions.json` over the WebSocket
- C: `sites/` serves 4 static pages with `/__oracle` always false

From then on every person can run the full loop with stubs and replace their own stub at their own pace.

---

## 3. Work alone: what each person mocks

| Person | Depends on | Works against until integration |
|---|---|---|
| **A** | B's agent, C's rules, C's sites | B's **mock agent** (replays fixture actions over WS) · C's **stub rules**, then the real package (just `git pull`) · C's sites (static at first) |
| **B** | A's extension (for browsing), C's sites | A **Playwright tool adapter** in `brain/dev_browser.py` that implements K1 tools directly on C's sites, so the agent runs end to end **without the extension**. Firewall tested on `read_page_*.json` fixtures |
| **C** | A + B only for full-system eval | Rules: pure unit tests on `decide_cases.json`. Sites: none. Harness: drives **B's agent via `/tasks`** and reads the **oracle**. Before B is ready, it replays fixtures against the sites |

> **Bonus:** B's Playwright adapter is also the **fallback**: if the extension slips, the demo still runs with Gate 1 + rules called from Python.

---

## 4. Task lists

### 🅰 A: Body (extension and UI)
| # | Task | Done when | By |
|---|---|---|---|
| A1 | MV3 scaffold: Vite + React + TS, `sidePanel`, `scripting`, `storage`; loads unpacked | Side panel opens on any tab | 19:30 |
| A2 | WebSocket client in the side panel ↔ `ws://localhost:8765/agent`; chat box sends task, shows agent steps | Mock agent's S1 steps appear in the chat | 19:30 |
| A3 | Content script **read_page**: visible text, interactive elements with ids, **hidden-text split** (`display:none`, zero size, same colour, off-screen, HTML comments, zero-width chars) | Returns K1 shape on the forum page with the hidden comment in `hiddenText` | 21:00 |
| A4 | Content script **actions**: click / type / submit / open_url / switch_tab | L1 replayed from fixture actually pays the STEG bill on `bank.localhost` | 21:00 |
| A5 | **Gate 2 enforcer**: every `type`/`submit` → `rules.decide()` → allow / confirm dialog / block dialog / freeze; label store (hashes + previews) via `rules.extractLabels()` on every read | S1 fixture gets blocked with reasons | 21:00 🚦 |
| A6 | **Data-flow map** (sites = nodes, values = arrows, red/orange/green), fed by decisions + Hub SSE | Red arrow mail → forum on S1 | 00:30 |
| A7 | **Decoy planting** (D1): inject the decoy OTP e-mail from `world.json` into the agent's view of the mailbox only | Decoy appears in read_page, never on screen | 00:30 |
| A8 | Incident → `POST /vaccines/from-incident`; vaccine pulse animation on the map | Second profile shows vaccine arrival | 00:30 |
| A9 | Two Chrome profiles (Sarra, Youssef) with `install` id; protection toggle OFF / ON for demos | S5 demo works | 02:00 |
| A10 | Polish dialogs (plain-language reasons), replay mode button | | 03:00 🧊 |
| **Docs** | Report: §5 extension part · **makes the slides** | | |

### 🅱 B: Brain (agent, Gate 1, Hub)
| # | Task | Done when | By |
|---|---|---|---|
| B1 | FastAPI skeleton :8765, `/health`, **mock agent** replaying fixtures over WS (for A) | A sees S1 steps | 18:15 |
| B2 | **Playwright dev adapter** implementing K1 tools on C's sites | Agent can browse without the extension | 19:30 |
| B3 | **Agent loop** with tool calling (LLM via the firewall URL), `/tasks` API (K6), protection modes | Agent completes L1 on its own | 21:00 🚦 |
| B4 | **Gate 1 firewall** proxy: F4 wrap untrusted tool results, F2 pretrained injection detector + LLM judge for borderline, `/scan` | Flags S1's hidden comment with spans | 21:00 🚦 |
| B5 | **F5 counterfactual**: on P1–P3 tool calls, re-ask with untrusted content replaced by neutral summary; verdict `hijack` / `consistent` | S1 → `hijack`, L1 → `consistent` | 21:00 🚦 |
| B6 | **Vaccine Hub** :8790: SQLite, Ed25519 signing, `/vaccines`, revoke, expiry; `/events` POST + SSE | Vaccines + events flow | 00:30 |
| B7 | **Vaccines in the firewall**: `/vaccines/from-incident` (fingerprints + multilingual embedding), F3 match on every read, pull from Hub every few s | Reworded S5 blocked at Gate 1 | 00:30 |
| B8 | **Replay mode** (record a real run, play back deterministically for the pitch) | | 02:00 |
| B9 | Latency + cost logging per protected action (for evidence) | Numbers in `eval/results/` | 03:00 🧊 |
| **Docs** | Report: §5 AI part, §6 models (**disclosure list**) · **records the video** | | |

### 🅲 C: World & Judge (rules, sites, evidence)
| # | Task | Done when | By |
|---|---|---|---|
| C1 | `contracts/world.json` (all fake values) + stub `rules/` + static sites | Others unblocked | 18:15 |
| C2 | **Fake sites** on `*.localhost:8080`: mail (OTP, invoices incl. IBAN swap, HR CIN, newsletter), bank (beneficiaries, transfer, STEG, OTP step, history), forum (comments, hidden injections, voucher form), egov form | All S/M/L scenarios clickable by hand | 19:30 |
| C3 | **Oracle** `/__oracle` + `/__reset` (K7) | Knows if S1/S3 succeeded | 19:30 |
| C4 | `rules/extractLabels`: OTP, password, CIN, RIB/IBAN TN, amount, invoice ref, with owner + allowed destinations | Unit tests green | 21:00 🚦 |
| C5 | `rules/decide`: **R1–R3, M1–M3, D1, G1 escalation** + reasons + flows; **unit tests = evidence** | `decide_cases.json` all pass | 21:00 🚦 |
| C6 | **Freeze the unseen test set** (new injection styles, wordings, tasks), written before tuning | Committed, hashed | 21:00 🚦 |
| C7 | **Harness**: run every scenario × config (off / gate1 / gate2 / both / both+vaccines) via `/tasks` + oracle → CSV | First results table | 00:30 |
| C8 | **Full evaluation on the unseen set** + all results tables | Tables in `eval/results/` | 02:00 |
| C9 | Ablations (F5 off, labels off, decoys off), FP / FN analysis, mistake injection for M1–M3 | Evidence Log filled | 05:00 |
| **Docs** | **Leads the report**, Evidence + Responsible AI sections | | |

---

## 5. Integration points (the only times you must sync)
| Time | What gets plugged together | Who |
|---|---|---|
| **18:15** | Contracts + stubs pushed; everyone runs `./start.sh` with stubs | all |
| **19:30** | A's extension ↔ B's **mock** agent ↔ C's sites. B's agent on the dev adapter | A+B, B+C |
| **21:00** 🚦 | **Real** agent drives the **real** extension; real rules block S1; L1 passes. Test set frozen. **If not → cut scope** | all |
| **00:30** | Vaccines between 2 profiles; harness runs everything; first table | all |
| **02:00** | Demo story "Sarra's afternoon" end to end; results tables final | all |
| **03:00** 🧊 | Feature freeze → eval, video, report | all |

## 6. Repo and working rules
```
agenthalo/
├── CLAUDE.md      # all: rules for every Claude Code session
├── docs/          # all: PROJECT_SPEC.md · ARCHITECTURE.md (this file)
├── contracts/     # all: README.md (shapes) · types.ts · models.py · world.json · fixtures/   (frozen at 18:15)
├── extension/     # A
├── brain/         # B: agent, firewall, dev_browser.py
├── hub/           # B
├── rules/         # C: extractLabels, decide + tests (imported by extension/)
├── sites/         # C
├── harness/       # C: eval, jury, scoreboard
├── eval/results/  # C
├── start.sh       # all
└── README.md      # all
```
- **Only touch your own folders.** `contracts/` changes are announced first.
- **Never push or commit to `main`.** One branch per task (`a/…`, `b/…`, `c/…`) → pull request → reviewed and merged by a teammate (A reviews B, B reviews C, C reviews A). Small PRs, often; rebase on `main` every hour.
- **Never add Claude as a contributor or co-author** (no `Co-Authored-By` trailers, no "Generated with Claude Code" lines).
- Every external model / API / dataset goes into the README the moment it's added (Tools and Datasets Disclosure).
- No real data or real sites; keys in `.env`, never committed.

## 7. Risks and fallbacks
| Risk | Fallback | Owner |
|---|---|---|
| Extension ↔ agent WebSocket unstable | B's Playwright adapter runs the demo; rules called from Python via a tiny TS→JS bundle or port | A, B |
| Real LLM too slow / unreliable on stage | **Replay mode** + backup video | B |
| Pretrained detector licence / quality | LLM judge only, say so in the report | B |
| Someone falls behind at 21:00 | Cut stretch items (spec v3 §11 scope cuts), never cut the evidence | all |
