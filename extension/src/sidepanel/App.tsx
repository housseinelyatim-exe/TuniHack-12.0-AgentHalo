// Owner: A. Side panel: chat → agent task, agent steps, Gate 2 decisions. Map comes in A6.
import { useEffect, useRef, useState } from "react";
import { AGENT_WS_URL, type AgentAction, type FromBrain } from "../protocol";
import type { DecideOutput } from "../../../contracts/types";
import { connectAgent, type Status } from "./agentSocket";
import { execute, gate2 } from "./executor";
import { DecisionCard } from "./Decision";

type Step =
  | { kind: "user" | "agent" | "action" | "result" | "done"; text: string }
  | { kind: "decision"; action: AgentAction; d: DecideOutput };
interface Pending { action: AgentAction; d: DecideOutput; resolve: (yes: boolean) => void }

function describe(m: FromBrain): string {
  if (m.type === "agent_message") return m.text;
  if (m.type === "task_done") return m.summary ?? "Task finished";
  const { url, text, elementId } = m.args;
  return `${m.tool}${url ? ` ${url}` : ""}${elementId !== undefined ? ` #${elementId}` : ""}${text ? ` "${text}"` : ""}`;
}

export function App() {
  const [status, setStatus] = useState<Status>("connecting");
  const [steps, setSteps] = useState<Step[]>([]);
  const [task, setTask] = useState("");
  const [url, setUrl] = useState(() => localStorage.getItem("agentUrl") ?? AGENT_WS_URL);
  const [protection, setProtection] = useState(() => localStorage.getItem("protection") !== "off");
  const [pending, setPending] = useState<Pending | null>(null);
  const [frozen, setFrozen] = useState<{ action: AgentAction; d: DecideOutput } | null>(null);
  const sock = useRef<ReturnType<typeof connectAgent> | null>(null);
  const enforce = useRef(protection);
  const add = (s: Step) => setSteps((prev) => [...prev, s]);

  useEffect(() => { enforce.current = protection; localStorage.setItem("protection", protection ? "on" : "off"); }, [protection]);

  useEffect(() => {
    localStorage.setItem("agentUrl", url);
    const s = connectAgent(url, async (m) => {
      if (m.type === "agent_action") {
        add({ kind: "action", text: describe(m) });
        const r = await execute(m, {
          enforce: enforce.current,
          onDecision: (action, d) => {
            if (d.decision === "confirm") return; // shown as the dialog, then logged
            add({ kind: "decision", action, d });
            if (d.decision === "freeze") setFrozen({ action, d });
          },
          onDecoy: (origin) => add({ kind: "result", text: `🪤 decoy code planted in the agent's view of ${origin} (not on your screen)` }),
          askUser: (action, d) => new Promise<boolean>((resolve) => setPending({ action, d, resolve })),
        });
        add({ kind: "result", text: r.ok ? "ok" : `error: ${r.error}` });
        s.send(r);
      } else {
        add({ kind: m.type === "task_done" ? "done" : "agent", text: describe(m) });
      }
    }, setStatus);
    sock.current = s;
    return () => s.close();
  }, [url]);

  const send = () => {
    const t = task.trim();
    if (!t || status !== "open") return;
    gate2.startTask(t);
    setFrozen(null);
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

  return (
    <div style={{ fontFamily: "system-ui", margin: 12, fontSize: 14 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <h2 style={{ margin: "0 0 4px" }}>🛡️ AgentHalo</h2>
        <label style={{ fontSize: 12, fontWeight: 700, color: protection ? "#047857" : "#b91c1c" }}>
          <input type="checkbox" checked={protection} onChange={(e) => setProtection(e.target.checked)} />
          Protection {protection ? "ON" : "OFF"}
        </label>
      </div>
      <div style={{ color: status === "open" ? "green" : "#b45309", fontSize: 12 }}>
        Agent: {status === "open" ? "connected" : status === "connecting" ? "connecting…" : "disconnected (retrying)"}
      </div>
      <input key={url} defaultValue={url} onBlur={(e) => setUrl(e.target.value.trim() || AGENT_WS_URL)}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        title="Agent WebSocket URL (press Enter to switch)" style={{ width: "100%", fontSize: 11, marginTop: 4 }} />
      {pending && <DecisionCard action={pending.action} d={pending.d} onYes={() => answer(true)} onNo={() => answer(false)} />}
      {frozen && <DecisionCard action={frozen.action} d={frozen.d} onUnfreeze={() => { gate2.unfreeze(); setFrozen(null); }} />}
      <ol style={{ paddingLeft: 18 }}>
        {steps.map((s, i) => s.kind === "decision"
          ? <li key={i} style={{ listStyle: "none" }}><DecisionCard action={s.action} d={s.d} /></li>
          : <li key={i} style={{ margin: "4px 0", color: s.kind === "user" ? "#1d4ed8" : s.kind === "result" ? "#6b7280" : undefined }}>
              <b>{s.kind}</b> {s.text}
            </li>)}
      </ol>
      <div style={{ display: "flex", gap: 6 }}>
        <input value={task} onChange={(e) => setTask(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()}
          placeholder="Give the agent a task…" style={{ flex: 1, padding: 6 }} />
        <button onClick={send} disabled={status !== "open"}>Send</button>
      </div>
    </div>
  );
}
