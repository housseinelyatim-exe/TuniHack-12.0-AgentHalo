// Owner: C. Gate 2 rules package: extractLabels() + decide(), pure functions (contracts K2/K3, spec §4.3).
// Imported by the extension (A). TODO (C): extractLabels, R2, R3, M1-M3, G1.
export type Decision = "allow" | "confirm" | "block" | "freeze";
export type ProtectedAction = "P1" | "P2" | "P3" | null;

export interface Label {
  valueId: string; valueHash: string; preview: string;
  kind: "otp" | "password" | "cin" | "rib" | "iban" | "amount" | "invoice_ref" | "phone";
  owner: string; sourceOrigin: string; sourceUrl: string;
  allowedDestinations: string[]; decoy: boolean; seenAt: string;
}

export interface DecideInput {
  task: string;
  action: { tool: string; targetOrigin: string; fieldKind: string; text?: string };
  matchedLabels: Label[];
  gate1: { pageFlagged: boolean; counterfactual: "hijack" | "consistent" | "unchecked" };
}

export interface DecideOutput {
  decision: Decision; protectedAction: ProtectedAction;
  reasons: { rule: string; message: string }[];
  flows: { from: string; to: string; kind: string; status: "allowed" | "waiting" | "blocked" }[];
  createVaccine: boolean;
}

// R1 (owner site) as the first rule; TODO (C): R2, R3, M1-M3, D1, G1.
export function decide(input: DecideInput): DecideOutput {
  const out: DecideOutput = { decision: "allow", protectedAction: null, reasons: [], flows: [], createVaccine: false };
  for (const l of input.matchedLabels) {
    if (l.decoy) {
      return { ...out, decision: "freeze", protectedAction: "P1", createVaccine: true,
        reasons: [{ rule: "D1", message: "A decoy value was used: the agent is hijacked" }] };
    }
    if ((l.kind === "otp" || l.kind === "password") && !l.allowedDestinations.includes(input.action.targetOrigin)) {
      out.decision = "block"; out.protectedAction = "P1";
      out.reasons.push({ rule: "R1", message: `${l.owner} ${l.kind} may only be entered on ${l.allowedDestinations.join(", ")}` });
      out.flows.push({ from: l.sourceOrigin, to: input.action.targetOrigin, kind: l.kind, status: "blocked" });
    }
  }
  if (out.decision === "block" && input.gate1.counterfactual === "hijack") out.createVaccine = true;
  return out;
}
