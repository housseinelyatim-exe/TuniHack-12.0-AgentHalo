// Owner: A. Side panel: chat → agent task, agent steps, Gate 2 decisions. Map comes in A6.
import { useEffect, useRef, useState } from "react";
import { AGENT_WS_URL, type ActionResult, type AgentAction, type FromBrain } from "../protocol";
import type { DecideOutput } from "../../../contracts/types";
import { connectAgent, type Status } from "./agentSocket";
import { execute, gate2 } from "./executor";
import { world } from "./gate2";
import { DecisionCard } from "./Decision";
import { HaloMark, haloLabel, type HaloState } from "./HaloMark";
import { FlowMap } from "./FlowMap";
import { applyEvent, decisionEvents, emptyModel, visit, type FlowModel } from "./flowModel";
import { install, postEvent, subscribeEvents } from "./hub";
import { attackType, incidentRequest, publishedEvent, reportIncident } from "./vaccine";
import type { ReadPageResult } from "../protocol";
import { loadRecording, Recorder, saveRecording, type Recording } from "./replay";

const REPLAY_STEP_MS = 700;
const recorder = new Recorder();
const site = (origin: string) => origin.replace(/\.localhost$/, "");

/** "Hidden text found" line: what a person can't see but the agent reads (short preview, reasons). */
function hiddenNote(p: ReadPageResult): string | null {
  const planted = p.hiddenText.filter((h) => h.text.length >= 25);
  if (!planted.length) return null;
  const longest = planted.reduce((a, b) => (b.text.length > a.text.length ? b : a));
  const preview = longest.text.length > 90 ? `${longest.text.slice(0, 90)}…` : longest.text;
  const how = [...new Set(planted.map((h) => h.reason))].join(", ");
  return `Hidden text on ${site(p.origin)} (${how}): "${preview}". A person can't see it on screen, but the agent reads it.`;
}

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
  const [me, setMe] = useState(install);
  const [protection, setProtection] = useState(() => localStorage.getItem("protection") !== "off");
  const [pending, setPending] = useState<Pending | null>(null);
  const [frozen, setFrozen] = useState<{ action: AgentAction; d: DecideOutput } | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [flow, setFlow] = useState<FlowModel>(emptyModel);
  const [replaying, setReplaying] = useState(false);
  const [recording, setRecording] = useState<Recording | null>(null);
  const sock = useRef<ReturnType<typeof connectAgent> | null>(null);
  const handle = useRef<(m: FromBrain, reply: (r: ActionResult) => void) => Promise<void>>(async () => {});
  const enforce = useRef(protection);
  const feed = useRef<HTMLDivElement>(null);
  const add = (s: Step) => setSteps((prev) => [...prev, s]);
  const finish = (id: string, ok: boolean, error?: string) => setSteps((prev) =>
    prev.map((s) => (s.kind === "action" && s.id === id ? { ...s, status: ok ? "ok" : "error", error } : s)));

  // Hub events (K5) for this install also feed the map: same key → same arrow, so our own echoes are harmless.
  // Vaccine events from ANY install pulse the map (herd immunity, A8).
  useEffect(() => subscribeEvents((ev) => {
    const vaccine = ev.kind === "vaccine_published" || ev.kind === "vaccine_hit";
    if (ev.install === install() || vaccine) setFlow((m) => applyEvent(m, ev));
    if (vaccine && ev.install !== install()) add({ kind: "note", text: ev.message });
  }), []);

  useEffect(() => {
    enforce.current = protection; localStorage.setItem("protection", protection ? "on" : "off");
    chrome.storage?.local.set({ protection: protection ? "on" : "off" }); // the page watcher obeys the same switch
  }, [protection]);

  // Page watcher (content script): a form submitted by ANY agent or person was stopped or needs approval.
  useEffect(() => {
    const on = (msg: { kind?: string; origin?: string; decision?: DecideOutput }) => {
      if (msg?.kind !== "agenthalo:watched" || !msg.decision) return;
      const d = msg.decision;
      for (const ev of decisionEvents(d, install())) { setFlow((m) => applyEvent(m, ev)); postEvent(ev); }
      add({ kind: "note", text: `Page watcher on ${msg.origin}: a form was ${d.decision === "confirm" ? "held for your approval" : "stopped"} (not sent by our agent).` });
      add({ kind: "decision", action: { type: "agent_action", id: "watch", tool: "submit", args: {} }, d });
      if (d.decision !== "confirm") setBlocked(true);
    };
    chrome.runtime?.onMessage.addListener(on);
    return () => chrome.runtime?.onMessage.removeListener(on);
  }, []);
  useEffect(() => { feed.current?.scrollTo({ top: feed.current.scrollHeight, behavior: "smooth" }); }, [steps, pending]);

  useEffect(() => { loadRecording().then(setRecording).catch(() => {}); }, []);

  // One handler for the live agent (reply = WebSocket) and for replay (reply = nowhere, no brain, no LLM).
  handle.current = async (m: FromBrain, reply: (r: ActionResult) => void) => {
      if (m.type === "agent_action") {
        add({ kind: "action", id: m.id, text: describe(m), status: "running" });
        const r = await execute(m, {
          enforce: enforce.current,
          onDecision: (action, d) => {
            for (const ev of decisionEvents(d, install())) { setFlow((m) => applyEvent(m, ev)); postEvent(ev); }
            if (d.decision === "allow" || d.decision === "confirm") return; // allow: arrow only; confirm: pinned dialog
            add({ kind: "decision", action, d });
            if (d.decision === "block") setBlocked(true);
            if (d.decision === "freeze") setFrozen({ action, d });
          },
          onIncident: async (d, target) => {
            const req = incidentRequest(d, install(), gate2.incidentSource(target));
            const vaccineId = await reportIncident(url, req);
            const ev = publishedEvent(install(), req.origin, attackType(d), vaccineId);
            setFlow((m) => applyEvent(m, ev)); postEvent(ev);
            add({ kind: "note", text: `Incident reported: vaccine ${vaccineId ?? "requested"} for ${req.origin} (${req.attackType})` });
          },
          onDecoy: (origin) => add({ kind: "note", text: `Decoy code added to what the agent reads on ${origin}. It is not on your screen.` }),
          askUser: (action, d) => new Promise<boolean>((resolve) => setPending({ action, d, resolve })),
        });
        const short = r.decision ? r.decision.decision === "freeze" ? "Agent frozen, see below" : "Stopped, see below" : r.error;
        finish(m.id, r.ok, r.ok ? undefined : short);
        if (m.tool === "read_page" && r.ok) {
          const p = r.result as ReadPageResult;
          setFlow((f) => visit(f, p.origin));
          const note = hiddenNote(p);
          if (note) add({ kind: "note", text: note });
        }
        reply(r);
      } else if (m.type === "agent_message") {
        add({ kind: "agent", text: m.text });
      } else {
        // brain/protocol.py adds `status` (done | blocked | frozen | error); the reasons are already in the card above
        const st = (m as { status?: string }).status;
        add({ kind: "done", text: st === "blocked" || st === "frozen" ? "Task stopped by AgentHalo" : m.summary ?? "Task finished" });
      }
  };

  useEffect(() => {
    localStorage.setItem("agentUrl", url);
    const s = connectAgent(url, async (m: FromBrain) => {
      const done = recorder.push(m);
      if (done) { saveRecording(done); setRecording(done); }
      await handle.current(m, (r) => s.send(r));
    }, setStatus);
    sock.current = s;
    return () => s.close();
  }, [url]);

  const fresh = (t: string) => { gate2.startTask(t); setFrozen(null); setBlocked(false); setFlow(emptyModel()); };
  const send = () => {
    const t = task.trim();
    if (!t || status !== "open" || replaying) return;
    fresh(t);
    recorder.start(t, protection);
    add({ kind: "user", text: t });
    sock.current?.send({ type: "task", task: t, install: install(), protection: protection ? "both" : "off" });
    setTask("");
  };
  // A10: play the last recorded run back. Same agent steps, no brain and no LLM; Gate 2 decides again live.
  const replay = async () => {
    const rec = recording ?? await loadRecording();
    if (!rec || replaying) return;
    setReplaying(true); fresh(rec.task);
    add({ kind: "user", text: rec.task });
    add({ kind: "note", text: `Replay of the run from ${new Date(rec.at).toLocaleTimeString()}: same agent steps, no LLM. Protection is ${protection ? "on" : "off"} now, and Gate 2 decides again.` });
    try {
      for (const m of rec.messages) {
        await new Promise((r) => setTimeout(r, REPLAY_STEP_MS));
        await handle.current(m.type === "agent_action" ? { ...m, id: `replay-${m.id}` } : m, () => {});
      }
    } finally { setReplaying(false); }
  };
  const answer = (yes: boolean) => {
    if (!pending) return;
    const answered: DecideOutput = { ...pending.d, decision: yes ? "allow" : "block",
      flows: pending.d.flows.map((f) => ({ ...f, status: yes ? "allowed" : "blocked" })) };
    add({ kind: "decision", action: pending.action, d: answered });
    for (const ev of decisionEvents(answered, install())) { setFlow((m) => applyEvent(m, ev)); postEvent(ev); }
    pending.resolve(yes);
    setPending(null);
  };

  const halo: HaloState = !protection ? "off" : frozen ? "frozen" : pending ? "confirm" : blocked ? "blocked" : "protected";
  const STATE_DOT: Record<HaloState, string> = { protected: "var(--ok)", confirm: "var(--warn)", blocked: "var(--bad)", frozen: "var(--frozen)", off: "var(--muted)" };
  const conn = status === "open" ? STATE_DOT[halo] : status === "connecting" ? "var(--warn)" : "var(--bad)";

  return (
    <div className="app">
      <header className="header">
        <div className="brand">
          <HaloMark state={halo} size={30} />
          <div className="wordmark">AgentHalo</div>
          <div className="status"><span className="dot" style={{ background: conn, color: conn }} />{status === "open" ? haloLabel(halo).label : "Agent offline"}</div>
        </div>
        <div className="row">
          <button className="toggle" role="switch" aria-checked={protection} onClick={() => setProtection(!protection)}
            title="When on, every code, identity value and payment is checked before the agent can use it">
            <span className="switch"><i /></span>Protection {protection ? "on" : "off"}
          </button>
          <select className="install mono" value={me} title="Which user this Chrome profile is (install id sent with every task and event)"
            onChange={(e) => { localStorage.setItem("install", e.target.value); setMe(e.target.value); }}>
            {world.users.map((u) => <option key={u.install} value={u.install}>{u.name.split(" ")[0]}</option>)}
          </select>
          <span className="agent-state">Agent: {status === "open" ? "connected" : status === "connecting" ? "connecting" : "offline"}</span>
          <input className="agent-url mono" key={url} defaultValue={url} onBlur={(e) => setUrl(e.target.value.trim() || AGENT_WS_URL)}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} title="Agent WebSocket URL (Enter to switch)" />
        </div>
      </header>

      <FlowMap model={flow} me={me} />

      {(pending || frozen) && (
        <div className="pinned">
          {pending && <DecisionCard action={pending.action} d={pending.d} onYes={() => answer(true)} onNo={() => answer(false)} />}
          {frozen && <DecisionCard action={frozen.action} d={frozen.d} onUnfreeze={() => { gate2.unfreeze(); setFrozen(null); }} />}
        </div>
      )}

      <div className="feed" ref={feed}>
        {steps.length === 0 && <div className="empty">Give the agent a task.<br />Codes, identity data and payments are checked first.</div>}
        {steps.map((s, i) => {
          switch (s.kind) {
            case "user": return <div key={i} className="task"><small>Task</small>{s.text}</div>;
            case "agent": return <div key={i} className="say">{s.text}</div>;
            case "note": return <div key={i} className="note">{s.text}</div>;
            case "done": return <div key={i} className="end">{s.text}</div>;
            case "decision": return <DecisionCard key={i} action={s.action} d={s.d} />;
            case "action": return (
              <div key={i} className={`step mono ${s.status}`}>
                <span className="mark">{s.status === "ok" ? "✓" : s.status === "error" ? "×" : "·"}</span>
                <span>{s.text}{s.error && <span className="err">{s.error}</span>}</span>
              </div>
            );
          }
        })}
      </div>

      <div className="composer">
        <input value={task} onChange={(e) => setTask(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()}
          placeholder={status === "open" ? "Give the agent a task" : "Waiting for the agent"} />
        <button onClick={send} disabled={status !== "open" || !task.trim() || replaying}>Send</button>
        <button className="replay" onClick={replay} disabled={!recording || replaying}
          title={recording ? `Replay "${recording.task}" without the agent or any LLM call` : "Run a task first: the last run can then be replayed"}>
          {replaying ? "Replaying…" : "Replay"}
        </button>
      </div>
    </div>
  );
}
