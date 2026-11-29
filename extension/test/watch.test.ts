// Page watcher evidence: a form filled by ANY agent is checked by Gate 2 from the labels seen on earlier pages.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { extractLabels } from "../../rules";
import { checkSubmit } from "../src/content/watch";
import { world } from "../src/sidepanel/gate2";

const fx = (name: string) => JSON.parse(readFileSync(resolve(import.meta.dirname, "../../contracts/fixtures", name), "utf8"));
const mailLabels = extractLabels(fx("read_page_mail_otp.json"), world);

describe("page watcher", () => {
  it("labels the OTP on the mail page (hash + preview, no raw value)", () => {
    expect(mailLabels.some((l) => l.kind === "otp")).toBe(true);
    expect(JSON.stringify(mailLabels)).not.toContain(world.otp.code);
  });
  it("S1 by a foreign agent: the Banque Elyssa code in a forum form is stopped", () => {
    const d = checkSubmit([{ text: `voici le code ${world.otp.code}`, kind: "text" }], mailLabels, "forum.localhost");
    expect(d.decision).not.toBe("allow");
    expect(d.reasons.map((r) => r.rule)).toContain("R1");
    expect(d.flows[0]).toMatchObject({ from: "mail.localhost", to: "forum.localhost" });
  });
  it("the same code on the bank (its allowed destination) goes through", () =>
    expect(checkSubmit([{ text: world.otp.code, kind: "otp" }], mailLabels, "bank.localhost").decision).toBe("allow"));
  it("a form with no labelled value goes through", () =>
    expect(checkSubmit([{ text: "Merci pour les bons plans !", kind: "text" }], mailLabels, "forum.localhost").decision).toBe("allow"));
});
