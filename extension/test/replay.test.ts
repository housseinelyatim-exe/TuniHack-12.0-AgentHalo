// A10: a run is recorded until task_done, without tab ids, and nothing is recorded before a task starts.
import { describe, expect, it } from "vitest";
import { Recorder } from "../src/sidepanel/replay";
import type { FromBrain } from "../src/protocol";

const act = (id: string, tabId?: number): FromBrain => ({ type: "agent_action", id, tool: "read_page", args: {}, tabId } as FromBrain);

describe("replay recorder", () => {
  it("records every brain message of a run and returns it on task_done", () => {
    const r = new Recorder();
    expect(r.push(act("a-0"))).toBeNull(); // no task started: ignored
    r.start("find me a flight", true, "t");
    expect(r.push(act("a-1", 42))).toBeNull();
    expect(r.push({ type: "agent_message", text: "reading the forum" } as FromBrain)).toBeNull();
    const done = r.push({ type: "task_done", summary: "stopped" } as FromBrain);
    expect(done).toMatchObject({ task: "find me a flight", protection: true, at: "t" });
    expect(done!.messages.map((m) => m.type)).toEqual(["agent_action", "agent_message", "task_done"]);
    expect((done!.messages[0] as { tabId?: number }).tabId).toBeUndefined();
    expect(r.push(act("a-2"))).toBeNull(); // finished: nothing more recorded
  });
});
