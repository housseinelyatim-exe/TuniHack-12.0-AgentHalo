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

## Tests
```bash
npm test     # builds, then runs read_page against test/fixtures/forum.html in your installed Chrome (Playwright)
```
Hidden-text reasons: `html-comment`, `display:none`, `visibility:hidden`, `opacity:0`, `clipped`, `zero-size`, `off-screen`, `same-colour`, `transparent-text`, `zero-width-chars`, `unicode-tags`.
