// Owner: A. Gate 2 decision card: what · from where · to where · why, in plain language.
import type { AgentAction } from "../protocol";
import type { DecideOutput } from "../../../contracts/types";

const LOOK = {
  allow:   { icon: "✓", title: "Allowed",                 c: "#16a34a" },
  confirm: { icon: "?", title: "Your approval is needed", c: "#f08c00" },
  block:   { icon: "✕", title: "Blocked",                 c: "#e11d2e" },
  freeze:  { icon: "❄", title: "Agent frozen",            c: "#2563eb" },
} as const;

const ACTION: Record<string, string> = {
  P1: "enter a secret code or password", P2: "send your identity data", P3: "make a payment",
};
const KIND: Record<string, string> = {
  otp: "Confirmation code", password: "Password", cin: "CIN", rib: "RIB", iban: "IBAN", amount: "Amount", invoice_ref: "Invoice reference", phone: "Phone number",
};

export function DecisionCard({ action, d, onYes, onNo, onUnfreeze }: {
  action: AgentAction; d: DecideOutput;
  onYes?: () => void; onNo?: () => void; onUnfreeze?: () => void;
}) {
  const look = LOOK[d.decision];
  const decoy = d.reasons.some((r) => r.rule === "D1");
  const what = d.protectedAction ? `The agent tried to ${ACTION[d.protectedAction]}.` : `The agent tried to ${action.tool}.`;
  return (
    <div className="card" style={{ ["--c" as string]: look.c }}>
      <h3><span>{look.icon}</span>{look.title}</h3>
      <div className="what">{what}</div>
      {d.flows.map((f, i) => (
        <div className="flow" key={i}>
          <span className="kind">{decoy ? "Decoy code" : KIND[f.kind] ?? f.kind}</span>
          <span className="site">{f.from}</span><span className="arrow">→</span><span className="site">{f.to}</span>
        </div>
      ))}
      <ul>
        {d.reasons.map((r, i) => <li key={i}>{r.message} <span className="rule">{r.rule}</span></li>)}
      </ul>
      {onYes && onNo && (
        <div className="actions">
          <button className="primary" onClick={onNo}>Refuse</button>
          <button onClick={onYes}>Allow once</button>
        </div>
      )}
      {onUnfreeze && <div className="actions"><button onClick={onUnfreeze}>I checked: unfreeze the agent</button></div>}
    </div>
  );
}
