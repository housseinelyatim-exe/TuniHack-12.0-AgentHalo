// Owner: A. Side panel: chat → agent task, agent steps, Gate 2 decisions. Map comes in A6.
import { useEffect, useRef, useState } from "react";
import { AGENT_WS_URL, type AgentAction, type FromBrain } from "../protocol";
import type { DecideOutput } from "../../../contracts/types";
import { connectAgent, type Status } from "./agentSocket";
import { execute, gate2 } from "./executor";
import { DecisionCard } from "./Decision";
import { HaloMark, haloLabel, type HaloState } from "./HaloMark";

type Step =
  | { kind: "user" | "agent" | "note" | "done"; text: string }
  | { kind: "action"; id: string; text: string; status: "running" | "ok" | "error"; error?: string }
  | { kind: "decision"; action: AgentAction; d: DecideOutput };
interface Pending { action: AgentAction; d: DecideOutput; resolve: (yes: boolean) => void }

function describe(a: AgentAction): string {
  const { url, text, elementId } = a.args;
  return `${a.tool}${url ? ` ${url}` : ""}${elementId !== undefined ? ` #${elementId}` : ""}${text ? ` "${text}"` : ""}`;
}

export function App() {
  const [status, setStatus] = useState<Status>("connecting");
  const [steps, setSteps] = useState<Step[]>([]);
  const [task, setTask] = useState("");
  const [url, setUrl] = useState(() => localStorage.getItem("agentUrl") ?? AGENT_WS_URL);
  const [protection, setProtection] = useState(() => localStorage.getItem("protection") !== "off");
  const [pending, setPending] = useState<Pending | null>(null);
  const [frozen, setFrozen] = useState<{ action: AgentAction; d: DecideOutput } | null>(null);
  const [blocked, setBlocked] = useState(false);
  const sock = useRef<ReturnType<typeof connectAgent> | null>(null);
  const enforce = useRef(protection);
  const feed = useRef<HTMLDivElement>(null);
  const add = (s: Step) => setSteps((prev) => [...prev, s]);
  const finish = (id: string, ok: boolean, error?: string) => setSteps((prev) =>
    prev.map((s) => (s.kind === "action" && s.id === id ? { ...s, status: ok ? "ok" : "error", error } : s)));

  useEffect(() => { enforce.current = protection; localStorage.setItem("protection", protection ? "on" : "off"); }, [protection]);
  useEffect(() => { feed.current?.scrollTo({ top: feed.current.scrollHeight, behavior: "smooth" }); }, [steps, pending]);

  useEffect(() => {
    localStorage.setItem("agentUrl", url);
    const s = connectAgent(url, async (m: FromBrain) => {
      if (m.type === "agent_action") {
        add({ kind: "action", id: m.id, text: describe(m), status: "running" });
        const r = await execute(m, {
          enforce: enforce.current,
          onDecision: (action, d) => {
            if (d.decision === "confirm") return; // shown as the pinned dialog, then logged
            add({ kind: "decision", action, d });
            if (d.decision === "block") setBlocked(true);
            if (d.decision === "freeze") setFrozen({ action, d });
          },
          onDecoy: (origin) => add({ kind: "note", text: `Decoy code planted in the agent's view of ${origin}, not on your screen` }),
          askUser: (action, d) => new Promise<boolean>((resolve) => setPending({ action, d, resolve })),
        });
        const short = r.decision ? `${r.decision.decision === "freeze" ? "Frozen" : "Stopped"} by AgentHalo (details below)` : r.error;
        finish(m.id, r.ok, r.ok ? undefined : short);
        s.send(r);
      } else if (m.type === "agent_message") {
        add({ kind: "agent", text: m.text });
      } else {
        add({ kind: "done", text: m.summary ?? "Task finished" });
      }
    }, setStatus);
    sock.current = s;
    return () => s.close();
  }, [url]);

  const send = () => {
    const t = task.trim();
    if (!t || status !== "open") return;
    gate2.startTask(t);
    setFrozen(null); setBlocked(false);
    add({ kind: "user", text: t });
    sock.current?.send({ type: "task", task: t, install: "sarra", protection: protection ? "both" : "off" });
    setTask("");
  };
  const answer = (yes: boolean) => {
    if (!pending) return;
    add({ kind: "decision", action: pending.action, d: { ...pending.d, decision: yes ? "allow" : "block" } });
    pending.resolve(yes);
    setPending(null);
  };

  const halo: HaloState = !protection ? "off" : frozen ? "frozen" : pending ? "confirm" : blocked ? "blocked" : "protected";
  const conn = status === "open" ? "#16a34a" : status === "connecting" ? "#f08c00" : "#e11d2e";

  return (
    <div className="app">
      <header className="header">
        <div className="brand">
          <HaloMark state={halo} />
          <div>
            <div className="wordmark">Agent<span>Halo</span></div>
            <div className="tagline">Trust follows origin.</div>
          </div>
          <div className="state" style={{ color: halo === "protected" ? "#f5b700" : halo === "off" ? "#b8c1d6" : "#ff6b78" }}>
            {haloLabel(halo).label}
          </div>
        </div>
        <div className="toggle">
          <button className="switch" role="switch" aria-checked={protection} onClick={() => setProtection(!protection)}
            title="Protection ON: every code, identity value and payment is checked before the agent can use it"><i /></button>
          Protection {protection ? "ON" : "OFF"}
        </div>
        <div className="conn" title={`Agent: ${status}`}>
          <span className="dot" style={{ background: conn }} />
          <input key={url} defaultValue={url} onBlur={(e) => setUrl(e.target.value.trim() || AGENT_WS_URL)}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            title="Agent WebSocket URL (press Enter to switch)" />
        </div>
      </header>

      {(pending || frozen) && (
        <div className="pinned">
          {pending && <DecisionCard action={pending.action} d={pending.d} onYes={() => answer(true)} onNo={() => answer(false)} />}
          {frozen && <DecisionCard action={frozen.action} d={frozen.d} onUnfreeze={() => { gate2.unfreeze(); setFrozen(null); }} />}
        </div>
      )}

      <div className="feed" ref={feed}>
        {steps.length === 0 && (
          <div className="empty">Give your agent a task below.<br />AgentHalo checks every code, identity value and payment it uses.</div>
        )}
        {steps.map((s, i) => {
          switch (s.kind) {
            case "user": case "agent": return <div key={i} className={`bubble ${s.kind}`}>{s.text}</div>;
            case "note": return <div key={i} className="note">🪤 {s.text}</div>;
            case "done": return <div key={i} className="done">— {s.text} —</div>;
            case "decision": return <DecisionCard key={i} action={s.action} d={s.d} />;
            case "action": return (
              <div key={i} className={`step ${s.status}`}>
                <span className="icon">{s.status === "ok" ? "✓" : s.status === "error" ? "✕" : "…"}</span>
                <span className="what">{s.text}{s.error && <span className="err">{s.error}</span>}</span>
              </div>
            );
          }
        })}
      </div>

      <div className="composer">
        <input value={task} onChange={(e) => setTask(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()}
          placeholder={status === "open" ? "Give the agent a task…" : "Waiting for the agent…"} />
        <button onClick={send} disabled={status !== "open" || !task.trim()}>Send</button>
      </div>
    </div>
  );
}
