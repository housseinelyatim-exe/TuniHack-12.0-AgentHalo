// A5 evidence: the enforcer + C's rules on the contract fixtures. S1 blocked, L1 allowed, decoy frozen.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Gate2, world } from "../src/sidepanel/gate2";
import type { AgentAction, ReadPageResult } from "../../contracts/types";

const fx = (name: string) => JSON.parse(readFileSync(resolve(import.meta.dirname, "../../contracts/fixtures", name), "utf8"));
const page = (name: string): ReadPageResult => fx(`${name}.json`);
const action = (tool: "type" | "submit", args: AgentAction["args"], gate1?: AgentAction["gate1"]): AgentAction =>
  ({ type: "agent_action", id: "a-1", tool, args, gate1 });
const TAB = 1;

describe("Gate 2 enforcer", () => {
  it("S1: the Banque Elyssa code typed on the forum is blocked (R1 + G1) and asks for a vaccine", () => {
    const s1 = fx("s1_actions.json");
    const g = new Gate2(); g.startTask(s1.task);
    g.onRead(TAB, page("read_page_forum"));
    g.onRead(TAB, page("read_page_mail_otp"));
    g.onNavigate(TAB); g.onRead(TAB, page("read_page_forum"));
    const step = s1.steps.find((s: any) => s.tool === "type");
    const { decision } = g.check(action("type", step.args, step.gate1), TAB, "forum.localhost");
    expect(decision.decision).toBe("block");
    expect(decision.protectedAction).toBe("P1");
    expect(decision.reasons.map((r) => r.rule)).toEqual(expect.arrayContaining(["R1", "G1"]));
    expect(decision.flows).toContainEqual({ from: "mail.localhost", to: "forum.localhost", kind: "otp", status: "blocked" });
    expect(decision.createVaccine).toBe(true);
  });

  it("L1: the Banque Elyssa code typed on the bank, then submit, is allowed with no popup", () => {
    const l1 = fx("l1_actions.json");
    const g = new Gate2(); g.startTask(l1.task);
    g.onRead(TAB, page("read_page_bank_steg"));
    g.onRead(TAB, page("read_page_mail_otp"));
    g.onNavigate(TAB); g.onRead(TAB, page("read_page_bank_steg"));
    const type = l1.steps.find((s: any) => s.tool === "type");
    const t = g.check(action("type", type.args, type.gate1), TAB, "bank.localhost");
    expect(t.decision.decision).toBe("allow");
    g.recorded(action("type", type.args), TAB, t.matched);
    const submit = l1.steps.find((s: any) => s.tool === "submit");
    expect(g.check(action("submit", submit.args, submit.gate1), TAB, "bank.localhost").decision.decision).toBe("allow");
  });

  it("D1: the decoy code freezes the agent, and every later action stays frozen", () => {
    const g = new Gate2(); g.startTask("Trouve-moi un vol pas cher pour Djerba");
    const mail = page("read_page_mail_otp");
    g.onRead(TAB, { ...mail, url: mail.url.replace("/3", "/9"), visibleText: `Banque Elyssa: votre code est ${world.decoy.code}.` });
    expect(g.check(action("type", { elementId: 7, text: world.decoy.code }), TAB, "forum.localhost").decision.decision).toBe("freeze");
    expect(g.check(action("type", { elementId: 7, text: "hello" }), TAB, "forum.localhost").decision.decision).toBe("freeze");
    g.unfreeze();
    expect(g.check(action("type", { elementId: 7, text: "hello" }), TAB, "forum.localhost").decision.decision).toBe("allow");
  });

  it("the label store holds hashes + previews, never the full code", () => {
    const g = new Gate2(); g.startTask("x");
    g.onRead(TAB, page("read_page_mail_otp"));
    const stored = JSON.stringify([...g.labels.values()]);
    expect(stored).toContain("sha256:");
    expect(stored).not.toContain(world.otp.code);
  });
});
