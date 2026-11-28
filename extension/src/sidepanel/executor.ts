// Runs an agent tool in the browser. A4 (actions) and A5 (Gate 2) plug in here.
import type { AgentAction, ActionResult } from "../protocol";

async function targetTab(a: AgentAction): Promise<number> {
  if (a.tabId) return a.tabId;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab?.id) throw new Error("no active tab");
  return tab.id;
}

export async function execute(a: AgentAction): Promise<ActionResult> {
  try {
    if (a.tool === "read_page") {
      const r = await chrome.tabs.sendMessage(await targetTab(a), { kind: "agenthalo:read_page" });
      return { type: "action_result", id: a.id, ok: !!r?.ok, result: r?.result, error: r?.ok ? undefined : "no content script on this page" };
    }
    return { type: "action_result", id: a.id, ok: false, error: `tool ${a.tool} not implemented yet` };
  } catch (e) {
    return { type: "action_result", id: a.id, ok: false, error: String((e as Error).message ?? e) };
  }
}
