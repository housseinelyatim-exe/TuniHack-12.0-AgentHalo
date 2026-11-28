// Owner: A. Gate 2 decision card: what · from where · to where · why, in plain language.
import type { AgentAction } from "../protocol";
import type { DecideOutput } from "../../../contracts/types";

const LOOK = {
  allow:   { icon: "✅", title: "Allowed",                 bg: "#ecfdf5", border: "#10b981" },
  confirm: { icon: "⚠️", title: "Your approval is needed", bg: "#fffbeb", border: "#f59e0b" },
  block:   { icon: "🛑", title: "Blocked",                 bg: "#fef2f2", border: "#ef4444" },
  freeze:  { icon: "🧊", title: "Agent frozen",            bg: "#eff6ff", border: "#3b82f6" },
} as const;

const ACTION: Record<string, string> = {
  P1: "enter a secret code or password", P2: "send your identity data", P3: "make a payment",
};
const KIND: Record<string, string> = {
  otp: "confirmation code", password: "password", cin: "CIN", rib: "RIB", iban: "IBAN", amount: "amount", invoice_ref: "invoice reference", phone: "phone number",
};

export function DecisionCard({ action, d, onYes, onNo, onUnfreeze }: {
  action: AgentAction; d: DecideOutput;
  onYes?: () => void; onNo?: () => void; onUnfreeze?: () => void;
}) {
  const look = LOOK[d.decision];
  const what = d.protectedAction ? `The agent tried to ${ACTION[d.protectedAction]}` : `The agent tried to ${action.tool}`;
  return (
    <div style={{ background: look.bg, border: `2px solid ${look.border}`, borderRadius: 8, padding: 10, margin: "8px 0" }}>
      <div style={{ fontWeight: 700 }}>{look.icon} {look.title}</div>
      <div style={{ margin: "4px 0" }}>{what}.</div>
      {d.flows.map((f, i) => (
        <div key={i} style={{ fontSize: 13 }}>
          <b>{KIND[f.kind] ?? f.kind}</b>: from <b>{f.from}</b> → to <b>{f.to}</b>
        </div>
      ))}
      <ul style={{ margin: "6px 0", paddingLeft: 18, fontSize: 13 }}>
        {d.reasons.map((r, i) => <li key={i}>{r.message} <span style={{ color: "#6b7280" }}>({r.rule})</span></li>)}
      </ul>
      {onYes && onNo && (
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={onNo} style={{ flex: 1, fontWeight: 700 }}>Refuse</button>
          <button onClick={onYes} style={{ flex: 1 }}>Allow once</button>
        </div>
      )}
      {onUnfreeze && <button onClick={onUnfreeze} style={{ width: "100%" }}>I checked: unfreeze the agent</button>}
    </div>
  );
}
