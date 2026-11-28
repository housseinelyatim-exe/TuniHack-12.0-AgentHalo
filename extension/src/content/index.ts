// Owner: A. Content script entry: answers tool requests from the side panel (A3 read_page; A4 actions next).
import { readPage } from "./readPage";

export { readPage }; // exposed as `agenthaloContent.readPage` for the Playwright tests

if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.kind === "agenthalo:read_page") sendResponse({ ok: true, result: readPage() });
  });
}
