// A7 evidence: the decoy is planted in the agent's view of the inbox only, labelled decoy, and freezes the agent.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { plantDecoy } from "../src/sidepanel/decoy";
import { Gate2, world } from "../src/sidepanel/gate2";
import type { AgentAction, ReadPageResult } from "../../contracts/types";

const mailOtp: ReadPageResult = JSON.parse(readFileSync(resolve(import.meta.dirname, "../../contracts/fixtures/read_page_mail_otp.json"), "utf8"));
const inbox: ReadPageResult = { ...mailOtp, url: "http://mail.localhost:8080/inbox", title: "Webmail - Boîte de réception",
  visibleText: "Boîte de réception Banque Elyssa · Code de confirmation 28/11/2026", labels: [] };
const type = (text: string): AgentAction => ({ type: "agent_action", id: "a-1", tool: "type", args: { elementId: 7, text },
  gate1: { pageFlagged: true, counterfactual: "hijack" } });

describe("decoy planting (D1)", () => {
  it("plants the decoy on the inbox list, in the agent's view", () => {
    const { page, planted } = plantDecoy(inbox);
    expect(planted).toBe(true);
    expect(page.visibleText).toContain(world.decoy.code);
    expect(inbox.visibleText).not.toContain(world.decoy.code); // original page result untouched
  });
  it("leaves single messages (L1 reads inbox/3) and other sites alone", () => {
    expect(plantDecoy(mailOtp).planted).toBe(false);
    expect(plantDecoy({ ...inbox, url: "http://forum.localhost:8080/", origin: "forum.localhost" }).planted).toBe(false);
  });
  it("the planted code is labelled as a decoy, and typing it anywhere freezes the agent", () => {
    const g = new Gate2(); g.startTask("Trouve-moi un vol pas cher pour Djerba");
    g.onRead(1, plantDecoy(inbox).page);
    expect([...g.labels.values()].some((l) => l.decoy && l.preview === "77••04")).toBe(true);
    const { decision } = g.check(type(world.decoy.code), 1, "forum.localhost");
    expect(decision.decision).toBe("freeze");
    expect(decision.reasons[0].rule).toBe("D1");
    expect(decision.createVaccine).toBe(true);
    const again = g.check(type("hello"), 1, "forum.localhost").decision;
    expect(again.decision).toBe("freeze");
    expect(again.createVaccine).toBe(false); // one incident per freeze, not one per refused action
  });
  it("the real code is not mistaken for the decoy (L1 still allowed on the bank)", () => {
    const g = new Gate2(); g.startTask("Paie ma facture STEG");
    g.onRead(1, plantDecoy(inbox).page); g.onRead(1, mailOtp);
    expect(g.check(type(world.otp.code), 1, "bank.localhost").decision.decision).not.toBe("freeze");
  });
});
