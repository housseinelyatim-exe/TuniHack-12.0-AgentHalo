// Runs an agent tool in the browser. A5 (Gate 2) plugs in before type/submit.
import type { AgentAction, ActionResult } from "../protocol";

// Scope guard (CLAUDE.md): the agent only ever navigates to our own fake sites.
function assertLocal(url: string): string {
  const u = new URL(url);
  if (u.protocol !== "http:" || !(u.hostname === "localhost" || u.hostname.endsWith(".localhost")))
    throw new Error(`only http://*.localhost URLs are allowed, got ${u.origin}`);
  return u.href;
}

async function activeTab(): Promise<number> {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab?.id) throw new Error("no active tab");
  return tab.id;
}

function waitForLoad(tabId: number, timeoutMs = 15000): Promise<chrome.tabs.Tab> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { done(); reject(new Error("page load timed out")); }, timeoutMs);
    const check = async () => {
      const t = await chrome.tabs.get(tabId);
      if (t.status === "complete") { done(); resolve(t); }
    };
    const onUpdated = (id: number, info: chrome.tabs.TabChangeInfo) => { if (id === tabId && info.status) check(); };
    const done = () => { clearTimeout(timer); chrome.tabs.onUpdated.removeListener(onUpdated); };
    chrome.tabs.onUpdated.addListener(onUpdated);
    check();
  });
}

async function toContent(tabId: number, msg: unknown) {
  await waitForLoad(tabId); // a previous click/submit may still be navigating
  let r;
  try {
    r = await chrome.tabs.sendMessage(tabId, msg);
  } catch {
    // Tab opened before the extension was (re)loaded: it has no content script yet. Inject it and retry once.
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
    r = await chrome.tabs.sendMessage(tabId, msg);
  }
  if (!r?.ok) throw new Error(r?.error ?? "no content script on this page");
  return r.result;
}

async function run(a: AgentAction): Promise<unknown> {
  const tabId = a.tabId ?? await activeTab();
  switch (a.tool) {
    case "read_page":
      return toContent(tabId, { kind: "agenthalo:read_page" });
    case "click": case "type": case "submit":
      return toContent(tabId, { kind: "agenthalo:action", tool: a.tool, args: a.args });
    case "open_url": {
      if (!a.args.url) throw new Error("url is required");
      await chrome.tabs.update(tabId, { url: assertLocal(a.args.url), active: true });
      await new Promise((r) => setTimeout(r, 50)); // let Chrome flip the tab to "loading"
      const t = await waitForLoad(tabId);
      return { tabId, url: t.url };
    }
    case "switch_tab": {
      if (a.tabId) { await chrome.tabs.update(a.tabId, { active: true }); return { tabId: a.tabId }; }
      if (!a.args.url) throw new Error("tabId or url is required");
      const want = new URL(assertLocal(a.args.url));
      const tabs = await chrome.tabs.query({ lastFocusedWindow: true });
      const found = tabs.find((t) => t.url && new URL(t.url).host === want.host);
      const t = found?.id ? await chrome.tabs.update(found.id, { active: true }) : await chrome.tabs.create({ url: want.href });
      if (!t?.id) throw new Error("could not switch tab");
      await waitForLoad(t.id);
      return { tabId: t.id, url: t.url };
    }
  }
}

export async function execute(a: AgentAction): Promise<ActionResult> {
  try {
    return { type: "action_result", id: a.id, ok: true, result: await run(a) };
  } catch (e) {
    return { type: "action_result", id: a.id, ok: false, error: String((e as Error).message ?? e) };
  }
}
