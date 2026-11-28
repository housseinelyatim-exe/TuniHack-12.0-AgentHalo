// K1 transport over ws://localhost:8765/agent: shapes come from contracts/types.ts (source of truth).
import type { ActionResult as K1ActionResult, DecideOutput, StartTask } from "../../contracts/types";
export { AGENT_WS_URL } from "../../contracts/types";
export type { AgentAction, AgentMessage, FromBrain, Gate1Verdict, Protection, ReadPageResult, StartTask, TaskDone, Tool } from "../../contracts/types";

// brain/protocol.py also accepts the Gate 2 decision when the extension refused an action.
export interface ActionResult extends K1ActionResult { decision?: DecideOutput }
export type ToBrain = StartTask | ActionResult;
