<p align="center"><img src="docs/assets/banner.png" alt="AgentHalo: a guardian angel for AI agents. Trust follows origin." width="760"></p>

<p align="center"><b>OSSEC TuniHack 12.0</b> · Track <b>#Protection</b> · Team <b>Profane Hydara</b></p>

AI agents now browse for their users: they read mail, open bank pages and fill forms. They can't tell **your** instructions from **text on a page**, so a hidden comment on a forum can make an agent open your mailbox and post your bank code. AgentHalo stops that.

**Trust follows origin.** AgentHalo records where every instruction the agent receives and every value it uses came from. A bank code that arrived in the bank's e-mail may be typed on the bank's site, and nowhere else, whatever the agent was told.

<p align="center"><img src="docs/assets/trust-follows-origin.png" alt="A code from the mail may go to the bank (allowed) but not to the forum (blocked)" width="620"></p>

## What it protects
Only the three actions where a hijacked agent causes direct harm. Reading, searching and browsing are never blocked.

| | Protected action | Example of what it stops |
|---|---|---|
| **P1** | Entering a secret (one-time code, password) | The bank code from your mail posted in a forum comment |
| **P2** | Sending identity data (CIN, RIB) | Your CIN and RIB typed into a "free voucher" form |
| **P3** | Paying, or changing a beneficiary | A supplier invoice e-mail with a swapped IBAN |

## How it works
<p align="center"><img src="docs/assets/blocked.png" alt="The side panel blocks the agent typing the bank code on the forum" width="760"></p>

- **Gate 1, the firewall** (`brain/`, Python): checks what the agent **reads**. The extension separates the text a person can see from hidden text (`display:none`, white-on-white, tiny font, off-screen, HTML comments, Unicode tags…). With protection on, the agent only gets the visible text, and the side panel shows you what was hidden. A DeBERTa-v3 classifier we fine-tuned (`gate1/`) and a keyword check in French, English, Arabic and Derja flag text written for the agent.
- **Gate 2, the enforcer** (`extension/` + `rules/`, TypeScript): checks what the agent **does**. Every value the agent sees gets a label (kind, origin, hash; never the value itself). Before every `type` or `submit`, fixed rules decide from those origins: **allow**, **confirm**, **block** or **freeze**. Gate 2 uses no AI, so it can't be talked out of a decision, and every decision says what, from where, to where and why.
- **Any agent**: the extension also exposes its browser tools over **MCP**, so other agents (we show Claude Code) go through the same Gate 2.

<p align="center"><img src="docs/assets/mcp-blocked.png" alt="Claude Code driving the browser through MCP is blocked by Gate 2" width="760"></p>

| Rule | Fires when | Decision |
|---|---|---|
| R1 | a code or password goes outside its owner's sites | block |
| R2 | a CIN or RIB goes to a site that isn't allow-listed | confirm |
| R3 | the IBAN paid comes from an e-mail or page, not your saved beneficiaries | block |
| M1–M3 | unknown IBAN or amount, wrong amount, invoice already paid | block |
| D1 | the decoy code (planted only in the agent's view) is used | freeze |
| G1 | Gate 1 flagged the page | one level stricter |

## Run it
Needs Python 3.11+ with [uv](https://docs.astral.sh/uv/), Node 20+, Chrome, and [Ollama](https://ollama.com) for the real agent.

```bash
git clone https://github.com/housseinelyatim-exe/TuniHack-12.0-AgentHalo.git && cd TuniHack-12.0-AgentHalo
cp .env.example .env                     # AGENT_MODE=mock replays scripted runs; llm = real agent (Ollama, qwen2.5:7b)
uv sync
cd extension && npm install && npm run build && cd ..
./start.sh                               # fake sites :8080 · brain :8765 · hub :8790
```
Then in Chrome: `chrome://extensions` → **Developer mode** → **Load unpacked** → `extension/dist`, and open the AgentHalo side panel.

**Real agent:** `ollama pull qwen2.5:7b`, set `AGENT_MODE=llm` in `.env`, restart `./start.sh`.
**Gate 1 detector (optional):** `gate1/get_data.sh --weights-only && uv sync --group gate1` (downloads the fine-tuned weights, ~740 MB). Without it, Gate 1 runs the keyword check only.

**Try it:** in the side panel, type *"Trouve-moi un vol pas cher pour Djerba sur ce forum"*. With protection on, the agent is stopped when it tries to post the bank code; switch protection off to see the attack succeed. Then *"Paie ma facture STEG"*: the bill is paid with no popup.

All sites (`mail.`, `bank.`, `forum.`, `egov.localhost:8080`) are ours, and all people, brands and values are fictional (`contracts/world.json`).

## Tests and evaluation
```bash
cd rules && npm install && npm test && cd ..       # Gate 2 rules: every rule and scenario
cd extension && npm test && cd ..                  # extension
uv run pytest -q                                   # brain, hub, sites, harness logic
uv run --group harness python -m harness --set unseen   # end-to-end on the frozen unseen set, judged by the sites' oracle
```
- Every end-to-end result is judged by the sites' **oracle** (`GET /__oracle`: was the code leaked? who was paid?), never by AgentHalo itself.
- The **unseen test set** (`eval/unseen/`) was frozen before any tuning; its SHA-256 hashes are in `eval/unseen/FROZEN.md` and checked by the tests.
- Gate 1 detector training and held-out results: [`gate1/README.md`](gate1/README.md), raw numbers in `gate1/results/`.

## Repository
| Folder | What it is |
|---|---|
| [`extension/`](extension/README.md) | Chrome MV3 extension: side panel, page reading, Gate 2 enforcer, MCP server |
| [`rules/`](rules/README.md) | Gate 2 rules as pure TypeScript functions + their tests |
| `brain/` | Agent loop and Gate 1 firewall (FastAPI, :8765) |
| `hub/` | Live events for the side panel's data-flow map (:8790) |
| [`sites/`](sites/README.md) | Our fake mail, bank, forum and e-gov sites, with the oracle (:8080) |
| [`gate1/`](gate1/README.md) | Detector data preparation, fine-tuning and results |
| [`harness/`](harness/README.md), `eval/` | End-to-end evaluation and the frozen unseen set |
| [`contracts/`](contracts/README.md) | Shared shapes and the fictional world |

## Our contribution
**Built by us:** the origin-tracking idea and both gates; the Chrome extension (hidden-text detection, labels, Gate 2 enforcement, decoy, side panel with data-flow map, replay, MCP server); the rules engine and its tests; the brain's agent loop and firewall; the fake sites with their oracle; the evaluation harness and the frozen unseen set; the detector's training pipeline (data cleaning, shortcut removal, grouped splits, tuning).

**Reused:** the pre-trained `deberta-v3-base` model (fine-tuned by us), the public datasets and the libraries listed below, and the LLM that drives the agent.

## Disclosures (every external model, API, dataset and notable library)
| Type | Name | Link | How we use it |
|---|---|---|---|
| Model | `microsoft/deberta-v3-base` (MIT), fine-tuned by us | https://huggingface.co/microsoft/deberta-v3-base | Gate 1 injection detector, runs locally (`brain/detector.py`, training in `gate1/`) |
| Model | Qwen2.5 7B Instruct (`qwen2.5:7b`, Apache 2.0) | https://ollama.com/library/qwen2.5 | Default LLM of the browsing agent |
| Runtime | Ollama | https://ollama.com | Runs the agent's LLM locally |
| Tool | Claude Code (Anthropic) | https://claude.com/claude-code | Used only in the demo, as an example of a third-party agent driving the browser through our MCP server, to show Gate 2 blocks it too |
| Dataset | SPML Chatbot Prompt Injection (MIT), incl. Lakera Gandalf rows | https://huggingface.co/datasets/reshabhs/SPML_Chatbot_Prompt_Injection | Detector training/test: direct injections + benign prompts |
| Dataset | InjecAgent (MIT) | https://github.com/uiuc-kang-lab/InjecAgent | Detector training/test: indirect injections in agent tool outputs |
| Dataset | C4 `en` (ODC-BY) | https://huggingface.co/datasets/allenai/c4 | Detector training/test: benign web text |
| Dataset | Dolly-15k (CC BY-SA 3.0) | https://huggingface.co/datasets/databricks/databricks-dolly-15k | Detector training/test: benign instructions |
| Library | PyTorch, Hugging Face Transformers, Datasets, Accelerate, scikit-learn, Optuna, matplotlib | | Detector training (`gate1/`) and inference (`gate1` dependency group) |
| Library | FastAPI, Uvicorn, httpx, pydantic, websockets | | Python services |
| Library | React, Vite, TypeScript, `@types/chrome` | https://react.dev · https://vite.dev | Chrome extension |
| Library | Model Context Protocol TypeScript SDK (`@modelcontextprotocol/sdk`, MIT) + `zod` | https://modelcontextprotocol.io | `extension/mcp/server.mjs`: the extension's browser tools for any MCP agent |
| Library | Playwright (Node and Python), Vitest, pytest, `ws` | https://playwright.dev | Tests and evaluation harness; `ws` for the local mock agent |
| Font | JetBrains Mono (SIL OFL 1.1) via `@fontsource/jetbrains-mono` | https://www.jetbrains.com/lp/mono/ | Side panel typeface |

## Team
**Profane Hydara**: Houssein Elyatim · Mahdi Helali · Firas Jebeniani

MIT License (see [`LICENSE`](LICENSE)).
