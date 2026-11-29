# 😇 AgentHalo: a guardian angel for AI agents
**Trust follows origin.** AgentHalo records where every instruction an AI agent receives and every value it uses came from, and lets the agent enter codes, send identity data or make payments **only with what comes from a source you trust**. TuniHack 12.0, Protection track.

> Architecture & task split: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · Spec: [`docs/PROJECT_SPEC.md`](docs/PROJECT_SPEC.md) · Contracts: [`contracts/`](contracts/README.md) · Contributor rules: [`CLAUDE.md`](CLAUDE.md)

## How to run
```bash
cp .env.example .env        # add your LLM key
gate1/get_data.sh --weights-only && uv sync --group gate1   # optional: Gate 1's local injection detector (gate1/README.md)
./start.sh                  # sites :8080 · brain :8765 · hub :8790
cd rules && npm install && npm test
# Chrome → chrome://extensions → Developer mode → Load unpacked → extension/
```

## Contributing
Never push to `main`. Create a branch `<owner>/<topic>`, push it, and open a pull request (`gh pr create --base main --fill`). See `CLAUDE.md`.

## Our contribution
*(to fill: what we built vs. what we reused)*

## Disclosures (every external model, API, dataset and notable library)
| Type | Name | Link | How we use it |
|---|---|---|---|
| Library | FastAPI, Uvicorn, httpx, pydantic, websockets | | Python services (websockets: brain ↔ side panel socket) |
| Library | Vitest, TypeScript | | Rules package tests |
| Runtime | Ollama | https://ollama.com | Runs the LLM locally (default `LLM_PROVIDER=openai`, `http://localhost:11434/v1`) |
| Model | Qwen2.5 7B Instruct (`qwen2.5:7b`, Apache 2.0) | https://ollama.com/library/qwen2.5 | Default local LLM for the agent and Gate 1 checks |
| API / model | Anthropic Claude API (Claude Opus 5.5 by default; model set by `CLAUDE_MODEL`) | https://docs.claude.com | LLM behind the brain's `/v1/chat/completions`: the agent and Gate 1's checks. Synthetic data only |
| Library | `anthropic` Python SDK | https://github.com/anthropics/anthropic-sdk-python | Calls the Claude API from the brain |
| Library | `cryptography` (Python) | https://cryptography.io | Ed25519 signatures of vaccines (brain signs, hub verifies) |
| Library | React, Vite, TypeScript, `@types/chrome` | https://react.dev · https://vite.dev | Chrome extension (side panel UI, build) |
| Library | Playwright, Vitest, `ws` | https://playwright.dev | Extension tests in the installed Chrome; `ws` for the local mock agent (dev only) |
| Font | JetBrains Mono (SIL Open Font License 1.1) via `@fontsource/jetbrains-mono` | https://www.jetbrains.com/lp/mono/ | Side panel typeface, bundled so it looks the same on every machine |
| Library | Model Context Protocol TypeScript SDK (`@modelcontextprotocol/sdk`, MIT) + `zod` | https://modelcontextprotocol.io | `extension/mcp/server.mjs`: exposes the extension's browser tools to any MCP agent (e.g. Claude Code) so its actions go through Gate 2 |
| Library / browser | Playwright for Python + Playwright's Chromium | https://playwright.dev/python | Harness (`harness/`, dependency group `harness`): loads the extension in Chromium and runs every scenario |
| Model | `microsoft/deberta-v3-base` (MIT), fine-tuned by us | https://huggingface.co/microsoft/deberta-v3-base | Gate 1 F2 injection detector, runs locally (`brain/detector.py`, training in `gate1/`) |
| Dataset | SPML Chatbot Prompt Injection (MIT), incl. Lakera Gandalf rows | https://huggingface.co/datasets/reshabhs/SPML_Chatbot_Prompt_Injection | Detector training/test: direct injections + benign questions |
| Dataset | InjecAgent (MIT) | https://github.com/uiuc-kang-lab/InjecAgent | Detector training/test: indirect injections in agent tool outputs |
| Dataset | C4 `en` (ODC-BY) | https://huggingface.co/datasets/allenai/c4 | Detector training/test: benign web text |
| Dataset | Dolly-15k (CC BY-SA 3.0) | https://huggingface.co/datasets/databricks/databricks-dolly-15k | Detector training/test: benign instructions |
| Library | PyTorch, Hugging Face Transformers, Datasets, Accelerate, scikit-learn, Optuna, matplotlib | | Detector training (`gate1/`) and inference (`gate1` dependency group) |
