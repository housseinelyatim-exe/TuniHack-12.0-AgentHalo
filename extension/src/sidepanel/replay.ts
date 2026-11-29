// Owner: A. A10 replay: the panel records what the agent sent during a run, and can play it back without
// the brain or any LLM call. Every type/submit still goes through Gate 2 live, so the result is decided again
// (same pages → same decisions). Kept in chrome.storage.session (gone when the browser closes), synthetic data only.
import type { FromBrain } from "../protocol";

export interface Recording { task: string; protection: boolean; at: string; messages: FromBrain[] }
const KEY = "lastRun";

export class Recorder {
  private rec: Recording | null = null;
  start(task: string, protection: boolean, at = new Date().toISOString()) { this.rec = { task, protection, at, messages: [] }; }
  /** Adds one message from the brain; returns the finished recording on task_done. */
  push(m: FromBrain): Recording | null {
    if (!this.rec) return null;
    // Tab ids belong to this browser session: replay runs on whatever tab is active.
    this.rec.messages.push(m.type === "agent_action" ? { ...m, tabId: undefined } : m);
    if (m.type !== "task_done") return null;
    const done = this.rec; this.rec = null;
    return done;
  }
}

export const saveRecording = (r: Recording) => chrome.storage?.session.set({ [KEY]: r });
export async function loadRecording(): Promise<Recording | null> {
  const got = await chrome.storage?.session.get(KEY);
  return (got?.[KEY] as Recording | undefined) ?? null;
}
