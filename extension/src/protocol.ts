// K1 transport over ws://localhost:8765/agent (contracts/README.md §1).
// `agent_action` is the contract shape; the other messages are the minimal envelope
// around it (proposed to B / contracts in the PR).
export const AGENT_WS_URL = "ws://localhost:8765/agent";

export type Tool = "read_page" | "click" | "type" | "submit" | "open_url" | "switch_tab";

export interface Gate1Verdict {
  pageFlagged: boolean;
  counterfactual: "hijack" | "consistent" | "unchecked";
}

// brain → extension
export interface AgentAction {
  type: "agent_action";
  id: string;
  tabId?: number;
  tool: Tool;
  args: { elementId?: number; text?: string; url?: string };
  gate1?: Gate1Verdict;
}
export interface AgentMessage { type: "agent_message"; text: string }
export interface TaskDone { type: "task_done"; runId?: string; summary?: string }
export type FromBrain = AgentAction | AgentMessage | TaskDone;

// extension → brain
export interface StartTask { type: "task"; task: string; install: string; protection: "off" | "gate1" | "gate2" | "both" }
export interface ActionResult { type: "action_result"; id: string; ok: boolean; result?: unknown; error?: string }
export type ToBrain = StartTask | ActionResult;
