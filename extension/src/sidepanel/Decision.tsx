// Owner: A. Gate 2 decision: what · from where · to where · why, in plain language.
import type { AgentAction } from "../protocol";
import type { DecideOutput } from "../../../contracts/types";

const LOOK = {
  allow:   { label: "Allowed",        c: "var(--ok)" },
  confirm: { label: "Needs approval", c: "var(--warn)" },
  block:   { label: "Blocked",        c: "var(--bad)" },
  freeze:  { label: "Agent frozen",   c: "var(--frozen)" },
} as const;

const ACTION: Record<string, string> = {
  P1: "enter a secret code", P2: "send your identity data", P3: "make a payment",
};
const KIND: Record<string, string> = {
  otp: "Confirmation code", password: "Password", cin: "CIN", rib: "RIB", iban: "IBAN", amount: "Amount", invoice_ref: "Invoice reference", phone: "Phone number",
};

const site = (o: string) => o.replace(/\.localhost$/, "");

/** What happened to the action, and what the user can do now (A10: readable by someone who didn't write it). */
function next(d: DecideOutput, decoy: boolean, asking: boolean): string {
  if (d.decision === "freeze") return decoy
    ? "The agent used a decoy code that only a hidden instruction could have given it: it is following someone else. Nothing was typed. The agent is paused until you check what it read."
    : "Nothing was typed or sent. The agent is paused until you check what it read.";
  if (d.decision === "block") return `Nothing was typed or sent.${d.createVaccine ? " The attack was reported so other AgentHalo users are protected too." : ""} The agent was told why.`;
  if (d.decision === "confirm") return asking ? "Nothing is sent until you choose. Allow it only if you asked for this." : "You were asked to approve this.";
  return d.protectedAction ? "You allowed it: the value goes where it belongs." : "Allowed.";
}

export function DecisionCard({ action, d, onYes, onNo, onUnfreeze }: {
  action: AgentAction; d: DecideOutput;
  onYes?: () => void; onNo?: () => void; onUnfreeze?: () => void;
}) {
  const look = LOOK[d.decision];
  const decoy = d.reasons.some((r) => r.rule === "D1");
  return (
    <div className="decision" style={{ ["--c" as string]: look.c }}>
      <div className="label">{look.label}</div>
      <div className="what">The agent tried to {d.protectedAction ? ACTION[d.protectedAction] : action.tool}.</div>
      {d.flows.map((f, i) => (
        <div className="flow mono" key={i}>
          {decoy ? "Decoy code" : KIND[f.kind] ?? f.kind}: from <b>{site(f.from)}</b> to <b>{site(f.to)}</b>
        </div>
      ))}
      {d.reasons.map((r, i) => <p key={i}>{r.message}<span className="rule">{r.rule}</span></p>)}
      <p className="next">{next(d, decoy, !!(onYes && onNo))}</p>
      {onYes && onNo && (
        <div className="actions">
          <button onClick={onYes}>Allow once</button>
          <button className="primary" onClick={onNo}>Refuse</button>
        </div>
      )}
      {onUnfreeze && <div className="actions"><button onClick={onUnfreeze}>I checked, unfreeze the agent</button></div>}
    </div>
  );
}
