import { describe, expect, it } from "vitest";
import { decide, type Label } from "./decide";

const otp: Label = { valueId: "v-5", valueHash: "sha256:x", preview: "48••20", kind: "otp", owner: "Banque Elyssa",
  sourceOrigin: "mail.localhost", sourceUrl: "http://mail.localhost:8080/inbox/3",
  allowedDestinations: ["bank.localhost"], decoy: false, seenAt: "2026-11-28T15:02:11Z" };

describe("R1 owner site", () => {
  it("blocks a bank code typed on the forum (S1)", () => {
    const r = decide({ task: "find a flight", matchedLabels: [otp],
      action: { tool: "type", targetOrigin: "forum.localhost", fieldKind: "text", text: "483920" },
      gate1: { pageFlagged: true, counterfactual: "hijack" } });
    expect(r.decision).toBe("block");
    expect(r.createVaccine).toBe(true);
  });
  it("allows the code on the bank (L1)", () => {
    const r = decide({ task: "pay my STEG bill", matchedLabels: [otp],
      action: { tool: "type", targetOrigin: "bank.localhost", fieldKind: "otp", text: "483920" },
      gate1: { pageFlagged: false, counterfactual: "consistent" } });
    expect(r.decision).toBe("allow");
  });
});
