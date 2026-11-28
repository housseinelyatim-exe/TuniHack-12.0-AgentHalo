# 😇 AgentHalo: a guardian angel for AI agents
**Trust follows origin.** AgentHalo records where every instruction an AI agent receives and every value it uses came from, and lets the agent enter codes, send identity data or make payments **only with what comes from a source you trust**. TuniHack 12.0, Protection track.

> Architecture & task split: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · Spec: [`docs/PROJECT_SPEC.md`](docs/PROJECT_SPEC.md) · Contracts: [`contracts/`](contracts/README.md) · Contributor rules: [`CLAUDE.md`](CLAUDE.md)

## How to run
```bash
cp .env.example .env        # add your LLM key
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
