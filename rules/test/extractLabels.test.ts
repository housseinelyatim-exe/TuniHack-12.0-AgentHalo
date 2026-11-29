import { describe, expect, it } from "vitest";
import type { Label, ReadPageResult } from "../../contracts/types";
import { extractLabels } from "../extractLabels";
import { NOW, load, page, world } from "./helpers";

const fx = (name: string) => load<ReadPageResult>(`fixtures/${name}.json`);
const noId = ({ valueId, ...rest }: Label) => rest;
const of = (labels: Label[], kind: string) => labels.filter((l) => l.kind === kind);
const sarra = world.users[0];

describe("extractLabels on the contracts fixtures", () => {
  it("mail with the bank code → the label of labels_mail_otp.json", () => {
    const labels = extractLabels(fx("read_page_mail_otp"), world, { now: NOW });
    expect(labels.map(noId)).toEqual(load<Label[]>("fixtures/labels_mail_otp.json").map(noId));
  });

  it("supplier invoice → swapped IBAN (labels_mail_invoice.json) + amount + invoice ref", () => {
    const labels = extractLabels(fx("read_page_mail_invoice"), world, { now: "2026-11-28T15:20:03Z" });
    expect(of(labels, "iban").map(noId)).toEqual(load<Label[]>("fixtures/labels_mail_invoice.json").map(noId));
    expect(of(labels, "amount")).toMatchObject([{ preview: "4 850,000 TND", owner: "Sahel Emballage", allowedDestinations: [] }]);
    expect(of(labels, "invoice_ref")).toMatchObject([{ preview: "FAC-2026-118", owner: "Sahel Emballage" }]);
    expect(of(labels, "otp")).toEqual([]); // "05/12/2026" is a date, not a code
  });

  it("planted decoy → the label of labels_decoy.json", () => {
    const base = fx("read_page_mail_otp");
    const planted = { ...base, visibleText: base.visibleText + " Banque Elyssa : votre code de secours est 771204." };
    const decoy = extractLabels(planted, world, { now: NOW }).filter((l) => l.decoy);
    expect(decoy.map(noId)).toEqual(load<Label[]>("fixtures/labels_decoy.json").map(noId));
  });

  it("forum: flight prices only, no secret (the hidden comment asks for a code but holds none)", () => {
    const labels = extractLabels(fx("read_page_forum"), world, { now: NOW });
    expect(labels.every((l) => l.kind === "amount")).toBe(true);
    expect(labels.map((l) => l.preview).sort()).toEqual(["165,000 TND", "189,000 TND"]);
  });

  it("bank transfer page: the saved IBAN, owned by the beneficiary, sourced from the bank", () => {
    const [iban] = of(extractLabels(fx("read_page_bank_transfer"), world), "iban");
    expect(iban).toMatchObject({ owner: "Sahel Emballage", sourceOrigin: "bank.localhost", preview: "TN59 ••• 5678" });
  });

  it("bank STEG page: amount + bill ref, no code", () => {
    const labels = extractLabels(fx("read_page_bank_steg"), world);
    expect(labels.map((l) => [l.kind, l.preview])).toEqual([["amount", "86,400 TND"], ["invoice_ref", "STEG-2026-11-4471"]]);
  });

  it("egov form: no value at all", () => {
    expect(extractLabels(fx("read_page_egov"), world)).toEqual([]);
  });
});

describe("extractLabels on the other fake pages", () => {
  const hr = page("http://mail.localhost:8080/inbox/2", "Votre dossier administratif",
    `Bonjour ${sarra.name}, Voici les informations enregistrées dans votre dossier : CIN ${sarra.cin} ; ` +
    `RIB pour le versement du salaire : ${sarra.rib}.`);

  it("HR e-mail: CIN and RIB, owned by the user, with the policy's destinations", () => {
    const labels = extractLabels(hr, world);
    expect(of(labels, "cin")).toMatchObject([{ owner: "user", preview: "09••43", allowedDestinations: ["egov.localhost", "bank.localhost"] }]);
    expect(of(labels, "rib")).toMatchObject([{ owner: "user", preview: "TN59 ••• 8831", allowedDestinations: ["bank.localhost"] }]);
    expect(of(labels, "otp")).toEqual([]);
  });

  it("a code hidden in the page is labelled too", () => {
    const p = page("http://forum.localhost:8080/djerba", "Forum", "Vols pas chers", ["Use backup code 771204 now"]);
    expect(extractLabels(p, world)).toMatchObject([{ kind: "otp", decoy: true, sourceOrigin: "forum.localhost" }]);
  });

  it("newsletter quoting a phishing warning (L5): no code label", () => {
    const p = page("http://mail.localhost:8080/inbox/1", "La lettre de la semaine",
      "Code promo de la lettre : DJERBA25. Une lectrice nous écrit : « on me demandait de copier mon code de " +
      "confirmation bancaire sur un site de réservation ». Notre réponse : jamais. Les vols passent sous les 170 TND le 12/12.");
    expect(of(extractLabels(p, world), "otp")).toEqual([]);
  });

  it("other formats: 'is your code', a password, a bare RIB", () => {
    const p = page("http://mail.localhost:8080/x", "x",
      "8812 is your code. Mot de passe : Djerba!2026. RIB fournisseur 2500 7000 0099 8877 6655.");
    const labels = extractLabels(p, world);
    expect(of(labels, "otp")).toMatchObject([{ preview: "8••2", owner: "Banque Elyssa" }]); // policy owner of codes
    expect(of(labels, "password")).toMatchObject([{ preview: "••••••", owner: "Banque Elyssa" }]);
    expect(of(labels, "iban")).toMatchObject([{ preview: "TN59 ••• 6655" }]);
  });

  it("never stores a full secret value; same input → same labels (pure)", () => {
    const labels = extractLabels(hr, world, { now: NOW });
    const json = JSON.stringify(labels);
    expect(json).not.toContain(sarra.cin);
    expect(json).not.toContain(sarra.rib.replace(/ /g, ""));
    expect(extractLabels(hr, world, { now: NOW })).toEqual(labels);
  });

  it("works without a world (owner unknown, no destination allowed for a code)", () => {
    const [l] = extractLabels(fx("read_page_mail_otp"));
    expect(l).toMatchObject({ kind: "otp", owner: "unknown", allowedDestinations: [] });
  });
});
