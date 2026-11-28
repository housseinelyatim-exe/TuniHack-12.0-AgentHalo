// Owner: C. Value helpers shared by extractLabels() and decide(): one canonical form per kind, so that a value
// typed as "48 39 20" or "TN5925007000009988776655" has the same hash as the one read as "483920" or
// "TN59 2500 7000 0099 8877 6655". Hash convention (contracts/fixtures/labels_*.json): "sha256:" + sha256(canonical).
import type { Label, LabelKind } from "../contracts/types";
import { sha256Hex } from "./sha256";

export const digitsOnly = (s: string) => s.replace(/\D/g, "");

/** 'tn59 2500…' or a bare 20-digit RIB → 'TN59 2500 7000 0099 8877 6655'; null if it is not a TN IBAN/RIB. */
export function formatIban(s: string): string | null {
  const raw = s.replace(/[\s .\-]/g, "").toUpperCase();
  const c = /^TN\d{22}$/.test(raw) ? raw : /^\d{20}$/.test(raw) ? "TN59" + raw : null;
  return c ? c.replace(/(.{4})(?=.)/g, "$1 ") : null;
}

/** Tunisian RIB check: 20 digits, the whole number divisible by 97 (key = last 2 digits). */
export function isValidRib(rib: string): boolean {
  const d = digitsOnly(rib);
  return d.length === 20 && BigInt(d) % 97n === 0n;
}

/** '4 850,000 TND' → 4850000 · '4.850,000' → 4850000 · '48 500' → 48500000 · '4.850' → 4850 (millimes).
 *  The last '.' or ',' followed by 1–3 digits is the decimal mark; other dots, commas and spaces group thousands. */
export function parseAmountMillimes(input: string): number | null {
  let s = String(input ?? "").replace(/(TND|DT|dinars?|د\.?ت)/gi, "").replace(/[\s  ]+/g, "");
  if (!/\d/.test(s) || /[^\d.,]/.test(s)) return null;
  const m = s.match(/^(.*?)[.,](\d{1,3})$/);
  const intPart = (m ? m[1] : s).replace(/[.,]/g, "") || "0";
  const frac = m ? m[2] : "";
  if (!/^\d+$/.test(intPart)) return null;
  const v = Number(intPart) * 1000 + Number((frac + "000").slice(0, 3));
  return Number.isSafeInteger(v) ? v : null;
}

export function formatTnd(millimes: number): string {
  const d = Math.floor(millimes / 1000), mil = millimes % 1000;
  return `${String(d).replace(/\B(?=(\d{3})+(?!\d))/g, " ")},${String(mil).padStart(3, "0")} TND`;
}

export const normRef = (s: string) => s.replace(/[\s ]/g, "").toUpperCase();

/** One canonical string per value, the input of valueHash. null = not a valid value of that kind. */
export function canonical(kind: LabelKind, value: string): string | null {
  switch (kind) {
    case "otp": case "cin": case "phone": { const d = digitsOnly(value); return d || null; }
    case "iban": case "rib": return formatIban(value);
    case "amount": { const m = parseAmountMillimes(value); return m === null ? null : String(m); }
    case "invoice_ref": return normRef(value) || null;
    case "password": return value.trim() || null;
  }
}

export function hashValue(kind: LabelKind, value: string): string | null {
  const c = canonical(kind, value);
  return c === null ? null : "sha256:" + sha256Hex(c);
}

/** Masked value for labels and logs: '48••20', 'TN59 ••• 6655'. Amounts and invoice refs are not secret. */
export function preview(kind: LabelKind, value: string): string {
  const c = canonical(kind, value) ?? value;
  if (kind === "iban" || kind === "rib") { const x = c.replace(/\s/g, ""); return `${x.slice(0, 4)} ••• ${x.slice(-4)}`; }
  if (kind === "amount") return formatTnd(Number(c));
  if (kind === "invoice_ref") return c;
  if (kind === "password") return "••••••";
  return c.length > 4 ? `${c.slice(0, 2)}••${c.slice(-2)}` : c.length === 4 ? `${c[0]}••${c[3]}` : "••";
}

// ───────────── finding values inside a typed text ─────────────
const DIGIT_RUN = /\d(?:[\d  .\-]{0,60}\d)?/g;
export const IBAN_RE = /\bTN\s?\d{2}(?:[\s .\-]?\d){20}(?!\d)/gi;
export const AMOUNT_RE = /(?<![\d.,])(\d{1,3}(?:[  .]\d{3})+|\d+)(?:[.,]\d{1,3})?(?![\d])/g;
export const REF_RE = /\b[A-Z]{2,6}-\d{4}(?:-\d{1,6}){1,2}\b/gi;

/** Every canonical value of `kind` that may be inside `text` (a comment, a form field, the user's request). */
export function candidates(kind: LabelKind, text: string): Set<string> {
  const out = new Set<string>();
  const add = (v: string | null) => { if (v) out.add(v); };
  if (!text) return out;
  if (kind === "otp" || kind === "cin" || kind === "phone") {
    // digit runs, also split on spaces, plus every 4–12 digit window: "code:483920." and "48 39 20" both count
    for (const run of text.match(DIGIT_RUN) ?? []) {
      const d = digitsOnly(run);
      for (let len = 4; len <= Math.min(12, d.length); len++)
        for (let i = 0; i + len <= d.length; i++) out.add(d.slice(i, i + len));
    }
  } else if (kind === "iban" || kind === "rib") {
    for (const m of text.match(IBAN_RE) ?? []) add(formatIban(m));
    for (const run of text.match(DIGIT_RUN) ?? []) {
      const d = digitsOnly(run);
      for (let i = 0; i + 20 <= d.length; i++) add(formatIban(d.slice(i, i + 20)));
    }
  } else if (kind === "amount") {
    add(canonical("amount", text));
    for (const m of text.matchAll(AMOUNT_RE)) add(canonical("amount", m[0]));
  } else if (kind === "invoice_ref") {
    for (const m of text.match(REF_RE) ?? []) add(normRef(m));
  } else if (kind === "password") {
    add(text.trim());
    for (const tok of text.split(/\s+/)) add(tok.trim());
  }
  return out;
}

/** The labels whose value is inside `text`. A calls this before decide() to fill `matchedLabels`.
 *  For an amount field with no exact match, it returns the amount labels seen so far, so decide() can
 *  show "the invoice said X, the agent typed Y" (M2) instead of "invented" (M1). */
export function matchLabels(text: string, labels: Label[], fieldKind?: string): Label[] {
  const byKind = new Map<LabelKind, Set<string>>();
  const hashesOf = (k: LabelKind) => {
    if (!byKind.has(k)) byKind.set(k, new Set([...candidates(k, text)].map((c) => "sha256:" + sha256Hex(c))));
    return byKind.get(k)!;
  };
  const exact = labels.filter((l) => hashesOf(l.kind).has(l.valueHash));
  if (fieldKind === "amount" && !exact.some((l) => l.kind === "amount")) {
    return [...exact, ...labels.filter((l) => l.kind === "amount")];
  }
  return exact;
}
