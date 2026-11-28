// Owner: A. Data-flow map (A6): sites the agent touched, and where protected values went.
import type { FlowModel, Edge } from "./flowModel";

const W = 340, H = 170, NW = 104, NH = 26;
// Stable spots for our sites so the picture never jumps; anything else goes on the free spots.
const SPOTS: Record<string, [number, number]> = {
  "mail.localhost": [62, 85], "bank.localhost": [278, 34], "forum.localhost": [278, 136], "egov.localhost": [170, 150],
};
const FREE: [number, number][] = [[170, 22], [62, 24], [62, 146], [170, 85]];
const COLOR: Record<Edge["status"], string> = { allowed: "var(--ok)", waiting: "var(--warn)", blocked: "var(--bad)" };
const KIND: Record<string, string> = { otp: "code", password: "password", cin: "CIN", rib: "RIB", iban: "IBAN", amount: "amount", invoice_ref: "invoice" };

function layout(nodes: string[]) {
  const pos: Record<string, [number, number]> = {};
  let free = 0;
  for (const n of nodes) pos[n] = SPOTS[n] ?? FREE[free++ % FREE.length];
  return pos;
}

export function FlowMap({ model, me }: { model: FlowModel; me: string }) {
  if (!model.nodes.length) return null;
  const pos = layout(model.nodes);
  const pairCount: Record<string, number> = {};
  return (
    <div className="flowmap">
      <div className="flowmap-title">data flow</div>
      {model.pulse && (
        <div className="vaccine-banner" key={model.pulse.at}>
          {model.pulse.by === me
            ? <>vaccine published: other AgentHalo users now block the attack on {model.pulse.origin.replace(".localhost", "")}</>
            : <>vaccine received from {model.pulse.by}: the attack on {model.pulse.origin.replace(".localhost", "")} is now blocked on first contact</>}
        </div>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Where protected values went">
        <defs>
          {(["allowed", "waiting", "blocked"] as const).map((s) => (
            <marker key={s} id={`arrow-${s}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill={COLOR[s]} />
            </marker>
          ))}
        </defs>
        {model.edges.map((e, i) => {
          const [x1, y1] = pos[e.from], [x2, y2] = pos[e.to];
          const key = `${e.from}>${e.to}`; const k = (pairCount[key] = (pairCount[key] ?? 0) + 1) - 1;
          // stop at the node boxes, bend a little, and fan out several values between the same two sites
          const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
          const sx = x1 + (dx / len) * (NW / 2 - 4), sy = y1 + (dy / len) * (NH / 2 + 2);
          const ex = x2 - (dx / len) * (NW / 2 - 4), ey = y2 - (dy / len) * (NH / 2 + 2);
          const bend = 18 + k * 14, mx = (sx + ex) / 2 - (dy / len) * bend, my = (sy + ey) / 2 + (dx / len) * bend;
          return (
            <g key={i} className={`edge ${e.status}`}>
              <path d={`M${sx},${sy} Q${mx},${my} ${ex},${ey}`} fill="none" stroke={COLOR[e.status]} strokeWidth={2}
                strokeDasharray={e.status === "waiting" ? "5 4" : undefined} markerEnd={`url(#arrow-${e.status})`} />
              <text x={mx} y={my} textAnchor="middle" dy="0.35em" className="edge-label" style={{ fill: COLOR[e.status] }}>
                {e.decoy ? "decoy" : KIND[e.kind] ?? e.kind}{e.status === "blocked" ? " ✕" : ""}
              </text>
            </g>
          );
        })}
        {model.nodes.map((n) => {
          const [x, y] = pos[n];
          return (
            <g key={n} className="node">
              {model.pulse?.origin === n && (
                <rect key={model.pulse.at} className="pulse" x={x - NW / 2} y={y - NH / 2} width={NW} height={NH} rx={3} />
              )}
              <rect x={x - NW / 2} y={y - NH / 2} width={NW} height={NH} rx={3} />
              <text x={x} y={y} textAnchor="middle" dy="0.35em">{n.replace(".localhost", "")}</text>
            </g>
          );
        })}
      </svg>
      <div className="flowmap-legend">
        <span style={{ color: "var(--ok)" }}>── allowed</span>
        <span style={{ color: "var(--warn)" }}>- - waiting</span>
        <span style={{ color: "var(--bad)" }}>── blocked</span>
      </div>
    </div>
  );
}
