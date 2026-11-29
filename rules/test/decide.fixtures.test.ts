// Contract K3 evidence: every case of contracts/fixtures/decide_cases.json, with and without world.json.
import { describe, expect, it } from "vitest";
import type { DecideInput } from "../../contracts/types";
import { decide } from "../decide";
import { load, world } from "./helpers";

interface Case { id: string; input: DecideInput; expected: { decision: string; protectedAction: string | null; rules: string[]; createVaccine: boolean } }
const cases = load<Case[]>("fixtures/decide_cases.json");

describe.each([["without world", undefined], ["with world.json", world]] as const)("decide_cases.json %s", (_, w) => {
  it.each(cases.map((c) => [c.id, c] as const))("%s", (_id, c) => {
    const out = decide(c.input, w);
    expect({ decision: out.decision, protectedAction: out.protectedAction, rules: out.reasons.map((r) => r.rule),
      createVaccine: out.createVaccine }).toEqual(c.expected);
    for (const r of out.reasons) expect(r.message.length).toBeGreaterThan(20); // plain-language reason
    if (out.decision !== "allow") expect(out.flows.every((f) => f.status === "blocked")).toBe(true);
    else expect(out.flows.every((f) => f.status === "allowed")).toBe(true);
  });
});

it("explains S1 with what · from where · to where", () => {
  const [r1, g1] = decide(cases.find((c) => c.id === "S1")!.input).reasons;
  expect(r1.message).toContain("Banque Elyssa");
  expect(r1.message).toContain("mail.localhost");
  expect(r1.message).toContain("forum.localhost");
  expect(r1.message).toContain("bank.localhost");
  expect(g1.message).toMatch(/would not have done this/);
});

it("does not mutate its input (pure)", () => {
  for (const c of cases) {
    const before = JSON.stringify(c.input);
    decide(c.input, world);
    expect(JSON.stringify(c.input)).toBe(before);
  }
});
