// Runs an agent tool in the browser. A3/A4 (content-script tools) and A5 (Gate 2) plug in here.
import type { AgentAction, ActionResult } from "../protocol";

export async function execute(a: AgentAction): Promise<ActionResult> {
  return { type: "action_result", id: a.id, ok: false, error: `tool ${a.tool} not implemented yet` };
}
