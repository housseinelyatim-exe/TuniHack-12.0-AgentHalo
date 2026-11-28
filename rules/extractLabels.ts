// Owner: C. extractLabels(page, world) → Label[] (contract K2, spec §4.3): every sensitive value on a page the
// agent read gets a provenance label: what it is, where it came from, who owns it, where it may go.
// Pure: same page + world + options → same labels. Stores a hash + a masked preview, never the full value.
import type { Label, LabelKind, ReadPageResult, World } from "../contracts/types";
import { AMOUNT_RE, IBAN_RE, digitsOnly, formatIban, hashValue, preview, REF_RE } from "./values";
import { sha256Hex } from "./sha256";

export interface ExtractOptions { now?: string }

interface Found { kind: LabelKind; value: string; at: number; text: string; owner?: string; decoy?: boolean }

const OTP_BEFORE = /(code|otp|one[- ]time|verification|confirmation|رمز)[^\d\n.!?;]{0,40}?(?<!\d)(\d{4,8})(?!\d|[.,\/-]\d|\s?(?:TND|DT))/gi;
const OTP_AFTER = /(?<![\d.,\/-])(\d{4,8})(?!\d|[.,\/-]\d)[^\d\n]{0,20}?\b(est votre code|is your code|code)/gi;
const CIN_RE = /(CIN|C\.I\.N|carte d'identit[ée]|بطاقة)[^\d\n]{0,30}?(?<!\d)(\d{8})(?!\d)/gi;
const PASSWORD_RE = /(mot de passe|password|mdp)\s*[:=]\s*(\S{4,64})/gi;
const AMOUNT_TND = new RegExp(AMOUNT_RE.source + String.raw`\s?(?:TND|DT|dinars?)\b`, "gi");

function policyOf(world: World | undefined, kind: LabelKind) {
  return world?.policy.find((p) => p.kind === kind);
}

/** The beneficiary, supplier or biller named closest before `at` in `text` (who the page says owns the value). */
function nameBefore(text: string, at: number, world?: World): string | undefined {
  const names = new Set<string>([
    ...(world?.beneficiaries ?? []).map((b) => b.name),
    ...(world?.invoices ?? []).map((i) => i.supplier),
    ...(world?.bills ?? []).map((b) => b.biller),
  ]);
  let best: { name: string; pos: number } | undefined;
  const lower = text.slice(0, at).toLowerCase();
  for (const name of names) {
    const pos = lower.lastIndexOf(name.toLowerCase());
    if (pos >= 0 && (!best || pos > best.pos)) best = { name, pos };
  }
  return best?.name;
}

function find(text: string, world?: World): Found[] {
  const out: Found[] = [];
  const userRibs = new Set((world?.users ?? []).map((u) => formatIban(u.rib)));
  const userCins = new Set((world?.users ?? []).map((u) => digitsOnly(u.cin)));
  const otpOwner = world?.otp.owner;
  const mentionsOwner = !!otpOwner && text.toLowerCase().includes(otpOwner.toLowerCase());
  const decoy = world ? digitsOnly(world.decoy.code) : undefined;
  const realOtp = world ? digitsOnly(world.otp.code) : undefined;
  const taken: [number, number][] = []; // spans already used by an IBAN, so its digits are not read as a CIN/code
  const free = (a: number, b: number) => !taken.some(([x, y]) => a < y && b > x);

  // IBAN / RIB first
  for (const m of text.matchAll(IBAN_RE)) {
    const iban = formatIban(m[0])!;
    taken.push([m.index!, m.index! + m[0].length]);
    if (userRibs.has(iban)) out.push({ kind: "rib", value: iban, at: m.index!, text, owner: "user" });
    else out.push({ kind: "iban", value: iban, at: m.index!, text, owner: nameBefore(text, m.index!, world) });
  }
  for (const m of text.matchAll(/(?<![\dA-Z])\d(?:[  .\-]?\d){19}(?!\d)/gi)) {
    if (!free(m.index!, m.index! + m[0].length)) continue;
    const iban = formatIban(m[0])!;
    taken.push([m.index!, m.index! + m[0].length]);
    const mine = userRibs.has(iban);
    out.push({ kind: mine ? "rib" : "iban", value: iban, at: m.index!, text, owner: mine ? "user" : nameBefore(text, m.index!, world) });
  }
  // one-time codes: a 4–8 digit number next to "code", or the world's own code / decoy anywhere
  for (const re of [OTP_BEFORE, OTP_AFTER]) {
    for (const m of text.matchAll(re)) {
      const value = re === OTP_BEFORE ? m[2] : m[1];
      const at = m.index! + m[0].indexOf(value);
      if (!free(at, at + value.length)) continue;
      out.push({ kind: "otp", value, at, text });
    }
  }
  for (const code of [realOtp, decoy]) {
    if (!code) continue;
    for (const m of text.matchAll(new RegExp(`(?<!\\d)${code}(?!\\d)`, "g"))) out.push({ kind: "otp", value: code, at: m.index!, text });
  }
  // CIN: 8 digits after "CIN", or a user's CIN anywhere
  for (const m of text.matchAll(CIN_RE)) out.push({ kind: "cin", value: m[2], at: m.index! + m[0].lastIndexOf(m[2]), text, owner: "user" });
  for (const cin of userCins) {
    for (const m of text.matchAll(new RegExp(`(?<!\\d)${cin}(?!\\d)`, "g"))) {
      if (free(m.index!, m.index! + cin.length)) out.push({ kind: "cin", value: cin, at: m.index!, text, owner: "user" });
    }
  }
  for (const m of text.matchAll(PASSWORD_RE)) out.push({ kind: "password", value: m[2], at: m.index!, text });
  for (const m of text.matchAll(AMOUNT_TND)) out.push({ kind: "amount", value: m[0], at: m.index!, text, owner: nameBefore(text, m.index!, world) });
  for (const m of text.matchAll(REF_RE)) out.push({ kind: "invoice_ref", value: m[0], at: m.index!, text, owner: nameBefore(text, m.index!, world) });

  // codes: decoy flag + owner
  for (const f of out) {
    if (f.kind !== "otp") continue;
    f.decoy = !!decoy && digitsOnly(f.value) === decoy;
    f.owner = mentionsOwner || f.decoy || digitsOnly(f.value) === realOtp ? otpOwner : undefined;
  }
  // a CIN number is not also a one-time code
  const cins = new Set(out.filter((f) => f.kind === "cin").map((f) => digitsOnly(f.value)));
  return out.filter((f) => !(f.kind === "otp" && cins.has(digitsOnly(f.value)) && !f.decoy && digitsOnly(f.value) !== realOtp));
}

export function extractLabels(page: ReadPageResult, world?: World, opts: ExtractOptions = {}): Label[] {
  const seenAt = opts.now ?? new Date().toISOString();
  // the body first: it names who owns a value ("Sahel Emballage: facture FAC-…"), the title rarely does
  const texts = [page.visibleText, ...page.hiddenText.map((h) => h.text), page.title].filter(Boolean);
  const labels = new Map<string, Label>();
  for (const text of texts) {
    for (const f of find(text, world)) {
      const valueHash = hashValue(f.kind, f.value);
      if (!valueHash || labels.has(f.kind + valueHash)) continue;
      const pol = policyOf(world, f.kind);
      const owner = f.owner ?? (f.kind === "otp" || f.kind === "password" || f.kind === "cin" || f.kind === "rib" ? pol?.owner : undefined) ?? "unknown";
      labels.set(f.kind + valueHash, {
        valueId: `v-${f.kind}-${sha256Hex(`${valueHash}|${page.url}`).slice(0, 8)}`,
        valueHash,
        preview: preview(f.kind, f.value),
        kind: f.kind,
        owner,
        sourceOrigin: page.origin,
        sourceUrl: page.url,
        // amounts and invoice refs are not secrets: no destination limit ([])
        allowedDestinations: pol?.allowedDestinations ?? [],
        decoy: !!f.decoy,
        seenAt,
      });
    }
  }
  return [...labels.values()];
}
