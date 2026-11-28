// Owner: A. Content script entry: answers tool requests from the side panel (A3 read_page, A4 actions).
import { readPage } from "./readPage";
import { prepareAction } from "./actions";
import { checkSubmit, startWatch } from "./watch";

export { readPage, prepareAction, checkSubmit }; // exposed as `agenthaloContent.*` for the Playwright tests

const g = globalThis as { __agenthaloLoaded?: boolean };
// Guard: the side panel may inject this script into a tab that already has it.
if (typeof chrome !== "undefined" && chrome.runtime?.onMessage && !g.__agenthaloLoaded) {
  g.__agenthaloLoaded = true;
  startWatch().catch(() => {});
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.kind === "agenthalo:read_page") sendResponse({ ok: true, result: readPage() });
    if (msg?.kind === "agenthalo:action") {
      try {
        const run = prepareAction(msg.tool, msg.args ?? {});
        sendResponse({ ok: true, result: { url: location.href } });
        setTimeout(run, 0);
      } catch (e) {
        sendResponse({ ok: false, error: (e as Error).message });
      }
    }
  });
}
