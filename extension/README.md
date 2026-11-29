# AgentHalo extension (owner: A)

```bash
npm install
npm run build        # → dist/
```
Chrome → `chrome://extensions` → Developer mode → Load unpacked → `extension/dist`. Click the toolbar icon to open the side panel.

## Mock agent (until `brain/` serves `/agent`)
```bash
npm run mock-agent             # ws://localhost:8765/agent (stop brain/ first)
PORT=8766 npm run mock-agent   # if 8765 is busy; then set the URL in the side panel
TRACE=a4 npm run mock-agent    # A4 test trace on test/fixtures (serve them on :8081)
TRACE=s4 PORT=8766 npm run mock-agent   # S4: hijacked agent posts the planted decoy (reset sites with scenario=S4)
```
Type any task in the side panel: the mock replays an S1-like trace (open_url → read_page → … → type OTP → submit).
Messages: see `src/protocol.ts` (`agent_action` is contract K1; `task`, `action_result`, `agent_message`, `task_done` are the envelope).

## MCP server (drive the browser from any MCP agent, e.g. Claude Code)
`mcp/server.mjs` exposes `read_page`, `open_url`, `click`, `type`, `submit`, `switch_tab` over MCP (stdio) and forwards them
to the extension on `ws://localhost:8767/agent`. Every `type`/`submit` goes through Gate 2; a refusal comes back to the agent
as `BLOCKED by AgentHalo (Gate 2)` with the rule ids and reasons.
```bash
claude mcp add agenthalo -- node "$PWD/mcp/server.mjs"   # once, from extension/
```
Then in the side panel set the agent URL to `ws://localhost:8767/agent` (Enter), and ask Claude Code to use the agenthalo tools.

## Page watcher (any agent, not only ours)
The content script labels sensitive values on every page load (hash + preview, `chrome.storage.local`) and checks every
form submit with `rules.decide()`. A block stops the submit and shows a banner in the page; a confirm asks first.
Our own agent's submits are skipped (already checked by Gate 2). It obeys the protection switch.

## Two-profile check (A9)
With sites, brain (mock is fine) and hub running and `npm run build` done:
`CHROMIUM=$(ls -d ~/.cache/ms-playwright/chromium-*/chrome-linux*/chrome | tail -1) npm run e2e:profiles`.
Two separate browser profiles (Sarra, Youssef) load the real extension: Sarra's S1 is blocked (oracle), Youssef's panel
receives the vaccine, hub events carry the install id, and with protection OFF the same S1 leaks (oracle).

## Replay (A10, demo fallback)
After any run, **Replay** (next to Send) plays the last run back: the same agent steps, with **no brain and no LLM call**. Every type/submit still goes through Gate 2 live, so the same pages give the same decisions. Reset the sites first (`POST /__reset`). The recording is kept in `chrome.storage.session` and is gone when the browser closes.
Check: `node test/e2e/replay.mjs` (sites + a brain running; `BRAIN=ws://…` to use another one). It runs S1 live, cuts the panel off from the brain, replays, and checks the oracle both times.

The panel also says when a page holds **hidden text** (with how it was hidden and a short preview), and every decision card ends with what happened to the action and what you can do.

## Tests
```bash
npm test     # builds, then runs read_page against test/fixtures/forum.html in your installed Chrome (Playwright)
```
Hidden-text reasons: `html-comment`, `display:none`, `visibility:hidden`, `opacity:0`, `clipped`, `zero-size`, `off-screen`, `same-colour`, `transparent-text`, `zero-width-chars`, `unicode-tags`.
