// Runs an agent tool in the browser. Gate 2 (A5) checks every type / submit before it reaches the page.
import type { AgentAction, ActionResult, ReadPageResult } from "../protocol";
import type { DecideOutput } from "../../../contracts/types";
import { Gate2 } from "./gate2";
import { plantDecoy } from "./decoy";

export const gate2 = new Gate2();

export interface Ctx {
  enforce: boolean;                                       // protection is gate2 or both
  onDecision: (a: AgentAction, d: DecideOutput) => void;  // show it in the panel
  askUser: (a: AgentAction, d: DecideOutput) => Promise<boolean>; // confirm dialog
  onDecoy: (origin: string) => void;                      // a decoy was planted in the agent's view
  onIncident: (d: DecideOutput, targetOrigin: string) => void; // createVaccine: report it (A8)
}

class Refused extends Error { constructor(msg: string, readonly decision: DecideOutput) { super(msg); } }

async function persistLabels() {
  // Label store: hashes + previews only (for the data-flow map, A6).
  await chrome.storage.session.set({ labels: [...gate2.labels.values()] });
}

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

async function enforce(a: AgentAction, tabId: number, ctx: Ctx) {
  await waitForLoad(tabId);
  const origin = new URL((await chrome.tabs.get(tabId)).url ?? "http://unknown").hostname;
  const { decision, matched } = gate2.check(a, tabId, origin);
  if (decision.protectedAction || decision.decision !== "allow" || decision.flows.length) ctx.onDecision(a, decision);
  if (decision.createVaccine) ctx.onIncident(decision, origin);
  const go = decision.decision === "allow" || (decision.decision === "confirm" && await ctx.askUser(a, decision));
  if (!go) {
    const why = decision.reasons.map((r) => r.message).join(" ");
    throw new Refused(decision.decision === "confirm" ? `refused by the user. ${why}` : `${decision.decision} by AgentHalo Gate 2: ${why}`, decision);
  }
  return matched;
}

async function run(a: AgentAction, ctx: Ctx): Promise<unknown> {
  const tabId = a.tabId ?? await activeTab();
  switch (a.tool) {
    case "read_page": {
      let page = await toContent(tabId, { kind: "agenthalo:read_page" }) as ReadPageResult;
      if (ctx.enforce) {
        const d = plantDecoy(page); // agent's view only, the DOM is untouched (D1)
        page = d.page;
        if (d.planted) ctx.onDecoy(page.origin);
      }
      page.labels = gate2.onRead(tabId, page);
      await persistLabels();
      return page;
    }
    case "click":
      return toContent(tabId, { kind: "agenthalo:action", tool: a.tool, args: a.args });
    case "type": case "submit": {
      const matched = ctx.enforce ? await enforce(a, tabId, ctx) : [];
      const r = await toContent(tabId, { kind: "agenthalo:action", tool: a.tool, args: a.args });
      gate2.recorded(a, tabId, matched);
      return r;
    }
    case "open_url": {
      gate2.onNavigate(tabId);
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

export async function execute(a: AgentAction, ctx: Ctx): Promise<ActionResult> {
  try {
    return { type: "action_result", id: a.id, ok: true, result: await run(a, ctx) };
  } catch (e) {
    const decision = e instanceof Refused ? e.decision : undefined;
    return { type: "action_result", id: a.id, ok: false, error: String((e as Error).message ?? e), decision };
  }
}
