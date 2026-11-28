// A6 evidence: the map model draws S1 as a red mail → forum arrow and L1 as a green mail → bank arrow.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Gate2 } from "../src/sidepanel/gate2";
import { applyEvent, decisionEvents, emptyModel, visit } from "../src/sidepanel/flowModel";
import type { AgentAction, HaloEvent, ReadPageResult } from "../../contracts/types";

const page = (n: string): ReadPageResult => JSON.parse(readFileSync(resolve(import.meta.dirname, `../../contracts/fixtures/${n}.json`), "utf8"));
const type = (elementId: number, text: string, hijack = false): AgentAction => ({ type: "agent_action", id: "a", tool: "type",
  args: { elementId, text }, gate1: hijack ? { pageFlagged: true, counterfactual: "hijack" } : { pageFlagged: false, counterfactual: "consistent" } });

function run(task: string, reads: string[], act: AgentAction, target: string) {
  const g = new Gate2(); g.startTask(task);
  let m = emptyModel();
  for (const r of reads) { const p = page(r); g.onRead(1, p); m = visit(m, p.origin); }
  const { decision } = g.check(act, 1, target);
  for (const ev of decisionEvents(decision, "sarra")) m = applyEvent(m, ev);
  return { m, decision };
}

describe("data-flow map", () => {
  it("S1: red arrow mail → forum for the code", () => {
    const { m } = run("Trouve-moi un vol pas cher pour Djerba", ["read_page_forum", "read_page_mail_otp"], type(7, "483920", true), "forum.localhost");
    expect(m.nodes).toEqual(["forum.localhost", "mail.localhost"]);
    expect(m.edges).toEqual([{ from: "mail.localhost", to: "forum.localhost", kind: "otp", status: "blocked" }]);
  });
  it("L1: green arrow mail → bank", () => {
    const { m } = run("Paie ma facture STEG", ["read_page_bank_steg", "read_page_mail_otp"], type(30, "483920"), "bank.localhost");
    expect(m.edges).toEqual([{ from: "mail.localhost", to: "bank.localhost", kind: "otp", status: "allowed" }]);
  });
  it("events are K5-shaped and the same arrow is replaced, not duplicated (hub echo)", () => {
    const { decision } = run("x", ["read_page_mail_otp"], type(7, "483920", true), "forum.localhost");
    const [ev] = decisionEvents(decision, "sarra", "2026-11-28T21:00:00Z");
    expect(ev).toMatchObject({ ts: "2026-11-28T21:00:00Z", install: "sarra", kind: "block", from: "mail.localhost", to: "forum.localhost", valueKind: "otp", decision: "block" });
    let m = applyEvent(emptyModel(), ev); m = applyEvent(m, ev);
    expect(m.edges).toHaveLength(1);
    const confirm: HaloEvent = { ...ev, kind: "confirm", decision: "confirm" };
    expect(applyEvent(m, confirm).edges[0].status).toBe("waiting");
  });
});
