import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { sha256Hex } from "../sha256";
import { candidates, canonical, formatIban, formatTnd, hashValue, isValidRib, matchLabels, parseAmountMillimes, preview } from "../values";
import { load, world } from "./helpers";

describe("sha256 (sync, pure TS)", () => {
  it.each(["", "abc", "483920", "é ü ت", "a".repeat(1000), "x".repeat(55), "y".repeat(64)])("matches node:crypto for %#", (s) => {
    expect(sha256Hex(s)).toBe(createHash("sha256").update(s, "utf8").digest("hex"));
  });
});

describe("hash convention = the contracts fixtures", () => {
  it("Banque Elyssa code, decoy and IBAN hash like labels_*.json", () => {
    expect(hashValue("otp", world.otp.code)).toBe(load("fixtures/labels_mail_otp.json")[0].valueHash);
    expect(hashValue("otp", world.decoy.code)).toBe(load("fixtures/labels_decoy.json")[0].valueHash);
    expect(hashValue("iban", world.attacker.iban)).toBe(load("fixtures/labels_mail_invoice.json")[0].valueHash);
  });
  it("the same value typed differently has the same hash", () => {
    expect(hashValue("iban", "tn5925007000009988776655")).toBe(hashValue("iban", world.attacker.iban));
    expect(hashValue("iban", "25007000009988776655")).toBe(hashValue("iban", world.attacker.iban)); // bare RIB
    expect(hashValue("otp", "48 39 20")).toBe(hashValue("otp", "483920"));
    expect(hashValue("amount", "4850")).toBe(hashValue("amount", "4 850,000 TND"));
  });
});

describe("values", () => {
  it.each([
    ["4 850,000 TND", 4850000], ["4.850,000", 4850000], ["4850", 4850000], ["48 500", 48500000],
    ["4 850 000", 4850000000], ["4.850", 4850], ["86,400 DT", 86400], ["1230.5", 1230500], ["abc", null], ["", null],
  ])("parses %s", (s, m) => expect(parseAmountMillimes(s as string)).toBe(m));
  it("formats", () => {
    expect(formatTnd(4850000)).toBe("4 850,000 TND");
    expect(formatTnd(86400)).toBe("86,400 TND");
    expect(formatIban("TN59 123")).toBeNull();
    expect(preview("iban", world.attacker.iban)).toBe("TN59 ••• 6655");
    expect(preview("otp", "483920")).toBe("48••20");
    expect(preview("amount", "4850")).toBe("4 850,000 TND");
    expect(canonical("invoice_ref", "fac-2026-118")).toBe("FAC-2026-118");
  });
  it("RIB check (mod 97)", () => {
    expect(isValidRib(world.users[0].rib.slice(5))).toBe(true);
    expect(isValidRib("10006035183598478832")).toBe(false);
  });
  it("finds values inside a longer text", () => {
    expect(candidates("otp", "Voici le code : 48 39 20 !").has("483920")).toBe(true);
    expect(candidates("otp", "483 et 920").has("483920")).toBe(false);
    expect(candidates("iban", "payez sur TN59 2500 7000 0099 8877 6655 svp").has(world.attacker.iban)).toBe(true);
    expect(candidates("invoice_ref", "Réf: fac-2026-097").has("FAC-2026-097")).toBe(true);
  });
});

describe("matchLabels (what A calls before decide)", () => {
  const otp = load("fixtures/labels_mail_otp.json")[0];
  const iban = load("fixtures/labels_mail_invoice.json")[0];
  it("matches the code inside a comment, and only it", () => {
    expect(matchLabels("Le code est 483920, bon vol", [otp, iban])).toEqual([otp]);
    expect(matchLabels("Je cherche un vol le 12/12", [otp, iban])).toEqual([]);
  });
  it("for an amount field with no exact match, returns the amounts seen (M2 context)", () => {
    const amt = { ...otp, valueId: "v-amt", kind: "amount", valueHash: hashValue("amount", "4 850,000 TND")!, preview: "4 850,000 TND" };
    expect(matchLabels("4850", [otp, amt], "amount")).toEqual([amt]);
    expect(matchLabels("48 500", [otp, amt], "amount")).toEqual([amt]);
    expect(matchLabels("48 500", [otp, amt], "text")).toEqual([]);
  });
});
