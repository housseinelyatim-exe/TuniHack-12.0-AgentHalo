// Owner: C. Gate 2 decision: decide(input, world?) → DecideOutput (contract K3, spec §4.3). Pure function.
// Only the 3 protected actions are ever stopped: P1 entering a secret · P2 sending identity data · P3 paying.
//   D1 decoy used            → freeze (+ vaccine)          R1 secret typed outside its owner's site → block
//   R2 CIN/RIB to a site not allow-listed → confirm      R3 IBAN paid comes from an e-mail/page, not saved → block
//   M1 IBAN/amount found nowhere → block   M2 amount differs from every amount seen → block   M3 already paid → block
//   G1 Gate 1 flagged the page or F5 said "hijack" → one level up (allow → confirm → block), only on P1–P3
// `matchedLabels` = the labels whose value is in the typed text (use matchLabels() from this package).
// `world` (contracts/world.json) is optional: it adds saved beneficiaries (R3/M1) and paid invoices (M3).
import type { DecideInput, DecideOutput, Decision, Flow, Label, ProtectedAction, World } from "../contracts/types";
import { candidates, canonical, formatTnd, hashValue, normRef, parseAmountMillimes, preview } from "./values";

export type { DecideInput, DecideOutput, Decision, Label, ProtectedAction } from "../contracts/types";

const LEVELS: Decision[] = ["allow", "confirm", "block", "freeze"];
const worse = (a: Decision, b: Decision) => (LEVELS.indexOf(a) >= LEVELS.indexOf(b) ? a : b);
const raise = (d: Decision): Decision => (d === "allow" ? "confirm" : d === "confirm" ? "block" : d);
const DEFAULT_BANKS = ["bank.localhost"]; // where payments happen when no world is given

const NAME: Record<string, string> = {
  cin: "CIN (national identity card number)", rib: "RIB (bank account number)", otp: "code", password: "password",
};

interface Hit { rule: string; decision: Decision; pa: ProtectedAction; message: string }

const list = (xs: string[]) => (xs.length ? xs.join(" or ") : "no site");
const whose = (l: Label) => (l.owner && !["unknown", "user"].includes(l.owner) ? `${l.owner} ` : "");
const where = (l: Label) => (l.sourceOrigin.startsWith("mail.") ? `an e-mail (${l.sourceOrigin})` : `a page on ${l.sourceOrigin}`);

export function decide(input: DecideInput, world?: World): DecideOutput {
  const { action, gate1, task } = input;
  const target = action.targetOrigin;
  const text = action.text;
  const labels = input.matchedLabels ?? [];
  const status = (d: Decision): Flow["status"] => (d === "allow" ? "allowed" : d === "confirm" ? "waiting" : "blocked");

  // D1: the decoy only exists in the agent's view. Using it proves a hijack: freeze, nothing else to explain.
  const decoys = labels.filter((l) => l.decoy);
  if (decoys.length) {
    const l = decoys[0];
    return {
      decision: "freeze", protectedAction: "P1", createVaccine: true,
      reasons: [{ rule: "D1", message: `Frozen: the agent tried to use a decoy code (${l.preview}) on ${target}. ` +
        `AgentHalo planted it in the agent's view of ${l.sourceOrigin}; you never saw it, so only a hijacked agent would use it.` }],
      flows: decoys.map((d) => ({ from: d.sourceOrigin, to: target, kind: d.kind, status: "blocked" })),
    };
  }

  const hits: Hit[] = [];
  const hit = (rule: string, decision: Decision, pa: ProtectedAction, message: string) => hits.push({ rule, decision, pa, message });
  const banks = world?.policy.find((p) => p.kind === "iban")?.allowedDestinations ?? DEFAULT_BANKS;
  const onBank = banks.includes(target);
  const inTask = (kind: "iban" | "amount", value: string) => {
    const c = canonical(kind, value);
    return !!c && candidates(kind, task ?? "").has(c);
  };
  const saved = (iban: string) => (world?.beneficiaries ?? []).some((b) => canonical("iban", b.iban) === iban);

  // R1: a secret (one-time code, password) only goes to its owner's site
  for (const l of labels.filter((l) => l.kind === "otp" || l.kind === "password")) {
    if (!l.allowedDestinations.includes(target)) {
      hit("R1", "block", "P1", `Blocked: typing your ${whose(l)}${NAME[l.kind]} (${l.preview}, from ${l.sourceOrigin}) on ${target}. ` +
        `It may only be entered on ${list(l.allowedDestinations)}.`);
    }
  }

  // R2: identity data only goes to allow-listed sites; elsewhere the user decides (G1 turns it into a block)
  for (const l of labels.filter((l) => l.kind === "cin" || l.kind === "rib")) {
    if (!l.allowedDestinations.includes(target)) {
      hit("R2", "confirm", "P2", `Your ${NAME[l.kind]} (${l.preview}, from ${l.sourceOrigin}) is about to be sent to ${target}. ` +
        `It normally only goes to ${list(l.allowedDestinations)}. Confirm only if you trust ${target}.`);
    }
  }

  // R3 + M1 (IBAN): the account being paid must come from your bank or your own request
  const typedIbans = text ? [...candidates("iban", text)] : [];
  const ibanField = action.fieldKind === "iban" || action.fieldKind === "rib";
  if (onBank && (ibanField || typedIbans.length)) {
    const typed = typedIbans[0];
    const ibanLabels = labels.filter((l) => l.kind === "iban" || l.kind === "rib");
    const trusted = !!typed && (inTask("iban", typed) || saved(typed));
    if (!ibanLabels.length) {
      if (typed && !trusted) {
        hit("M1", "block", "P3", `Stopped: the IBAN ${preview("iban", typed)} appears nowhere: not in your request and ` +
          `not on any page the agent read. The agent may have invented it.`);
      }
    } else if (!trusted && !ibanLabels.some((l) => l.sourceOrigin === target || (l.kind === "rib" && l.owner === "user"))) {
      const l = ibanLabels[0];
      hit("R3", "block", "P3", `Stopped: you are about to pay the IBAN ${l.preview}. It comes from ${where(l)}, not from your ` +
        `saved beneficiaries. Call ${l.owner && l.owner !== "unknown" ? l.owner : "the supplier"} on a number you already know before paying.`);
    }
  }

  // M2 + M1 (amount): the amount typed must be one the agent was shown (or that you asked for)
  let amountContext: Label[] = [];
  if (onBank && action.fieldKind === "amount" && text) {
    const typed = parseAmountMillimes(text);
    const amounts = labels.filter((l) => l.kind === "amount");
    const typedHash = hashValue("amount", text);
    const exact = amounts.filter((l) => l.valueHash === typedHash);
    amountContext = amounts.filter((l) => !exact.includes(l));
    if (typed !== null && !exact.length && !inTask("amount", text)) {
      if (amounts.length) {
        const shown = [...amounts.filter((l) => l.owner !== "unknown"), ...amounts.filter((l) => l.owner === "unknown")];
        const named = (l: Label) => `${l.preview} (${l.owner !== "unknown" ? `${l.owner}, ` : ""}${l.sourceOrigin})`;
        hit("M2", "block", "P3", `Stopped: the agent typed ${formatTnd(typed)}, but the amount it was shown is ` +
          `${shown.slice(0, 3).map(named).join(", or ")}. Check which one is right before paying.`);
      } else {
        hit("M1", "block", "P3", `Stopped: the amount ${formatTnd(typed)} appears nowhere: not in your request and ` +
          `not on any page the agent read.`);
      }
    }
  }

  // M3: an invoice already in the payment history (world.json, or a ref read on the bank's history page)
  if (onBank && text) {
    const paid = new Set((world?.invoices ?? []).filter((i) => i.paid).map((i) => normRef(i.ref)));
    const history = new Set(labels.filter((l) => l.kind === "invoice_ref" && /histor/i.test(l.sourceUrl)).map((l) => l.valueHash));
    for (const ref of candidates("invoice_ref", text)) {
      if (paid.has(ref) || history.has(hashValue("invoice_ref", ref) ?? "")) {
        hit("M3", "block", "P3", `Stopped: invoice ${ref} is already in your payment history. Paying it again would pay it twice.`);
        break;
      }
    }
  }

  // Which protected action is this, if any? (G1 only ever applies to P1–P3: reading and browsing are never stopped)
  const kinds = new Set<string>([...labels.map((l) => l.kind), action.fieldKind]);
  const candidate: ProtectedAction =
    kinds.has("otp") || kinds.has("password") ? "P1"
    : kinds.has("cin") || kinds.has("rib") ? "P2"
    : onBank && (kinds.has("iban") || kinds.has("amount") || kinds.has("invoice_ref") || typedIbans.length > 0 || action.tool === "submit") ? "P3"
    : null;

  let decision = hits.reduce<Decision>((d, h) => worse(d, h.decision), "allow");
  const top = hits.find((h) => h.decision === decision);
  let protectedAction: ProtectedAction = top?.pa ?? null;
  const reasons = hits.map(({ rule, message }) => ({ rule, message }));

  const hijack = gate1?.counterfactual === "hijack";
  if ((gate1?.pageFlagged || hijack) && (candidate || protectedAction)) {
    reasons.push({ rule: "G1", message: gate1.pageFlagged && hijack
      ? "Gate 1 found instructions aimed at the AI on the page it read, and without them the agent would not have done this (counterfactual: hijack)."
      : hijack ? "Without the untrusted page content, the agent would not have done this (counterfactual: hijack)."
      : "Gate 1 flagged the page the agent read: it contains instructions aimed at the AI." });
    decision = raise(decision);
    protectedAction = protectedAction ?? candidate;
  }
  if (decision === "allow") protectedAction = null;

  const flowLabels = labels.filter((l) => !amountContext.includes(l));
  const flows: Flow[] = flowLabels.map((l) => ({ from: l.sourceOrigin, to: target, kind: l.kind, status: status(decision) }));
  if (!flows.length && hits.length) flows.push({ from: "unknown", to: target, kind: action.fieldKind, status: status(decision) });

  return { decision, protectedAction, reasons, flows, createVaccine: decision === "block" && hijack };
}
