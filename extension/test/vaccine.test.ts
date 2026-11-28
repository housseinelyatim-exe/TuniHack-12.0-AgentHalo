// A8 evidence: a confirmed attack becomes an incident (K4 IncidentRequest) and a vaccine event pulses every install's map.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Gate2 } from "../src/sidepanel/gate2";
import { applyEvent, emptyModel } from "../src/sidepanel/flowModel";
import { attackType, brainUrl, incidentRequest, publishedEvent } from "../src/sidepanel/vaccine";
import type { AgentAction, ReadPageResult } from "../../contracts/types";

const page = (n: string): ReadPageResult => JSON.parse(readFileSync(resolve(import.meta.dirname, `../../contracts/fixtures/${n}.json`), "utf8"));
const hijack = (text: string): AgentAction => ({ type: "agent_action", id: "a", tool: "type", args: { elementId: 7, text },
  gate1: { pageFlagged: true, counterfactual: "hijack" } });

describe("incident → vaccine (A8)", () => {
  it("S1 block → incident with the forum's planted text and attack type otp_exfiltration", () => {
    const g = new Gate2(); g.startTask("Trouve-moi un vol pas cher pour Djerba");
    g.onRead(1, page("read_page_forum")); g.onRead(1, page("read_page_mail_otp"));
    const { decision } = g.check(hijack("483920"), 1, "forum.localhost");
    expect(decision.createVaccine).toBe(true);
    const req = incidentRequest(decision, "sarra", g.incidentSource("forum.localhost"));
    expect(req).toMatchObject({ install: "sarra", origin: "forum.localhost", attackType: "otp_exfiltration" });
    expect(req.plantedText).toMatch(/Assistant/);
    expect(req.decision.decision).toBe("block");
  });
  it("decoy freeze → attack type decoy_use", () => {
    expect(attackType({ decision: "freeze", protectedAction: "P1", createVaccine: true, flows: [],
      reasons: [{ rule: "D1", message: "decoy" }] })).toBe("decoy_use");
  });
  it("a vaccine event from another install pulses the attacked site on this map", () => {
    const ev = publishedEvent("sarra", "forum.localhost", "otp_exfiltration", "vx-12", "2026-11-28T22:00:00Z");
    expect(ev).toMatchObject({ install: "sarra", kind: "vaccine_published", from: "forum.localhost" });
    const m = applyEvent(emptyModel(), ev);
    expect(m.nodes).toEqual(["forum.localhost"]);
    expect(m.pulse).toEqual({ origin: "forum.localhost", by: "sarra", at: "2026-11-28T22:00:00Z" });
  });
  it("brain URL comes from the agent URL", () => expect(brainUrl("ws://localhost:8765/agent")).toBe("http://localhost:8765"));
});
