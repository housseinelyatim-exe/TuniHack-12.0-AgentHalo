// Owner: A. Side panel: chat → agent task, agent steps. Map + dialogs come in A5/A6.
import { useEffect, useRef, useState } from "react";
import { AGENT_WS_URL, type FromBrain } from "../protocol";
import { connectAgent, type Status } from "./agentSocket";
import { execute } from "./executor";

interface Step { kind: "user" | "agent" | "action" | "result" | "done"; text: string }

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
  const sock = useRef<ReturnType<typeof connectAgent> | null>(null);
  const add = (s: Step) => setSteps((prev) => [...prev, s]);

  useEffect(() => {
    localStorage.setItem("agentUrl", url);
    const s = connectAgent(url, async (m) => {
      if (m.type === "agent_action") {
        add({ kind: "action", text: describe(m) });
        const r = await execute(m);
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
    add({ kind: "user", text: t });
    sock.current?.send({ type: "task", task: t, install: "sarra", protection: "both" });
    setTask("");
  };

  return (
    <div style={{ fontFamily: "system-ui", margin: 12, fontSize: 14 }}>
      <h2 style={{ margin: "0 0 4px" }}>🛡️ AgentHalo</h2>
      <div style={{ color: status === "open" ? "green" : "#b45309", fontSize: 12 }}>
        Agent: {status === "open" ? "connected" : status === "connecting" ? "connecting…" : "disconnected (retrying)"}
      </div>
      {status !== "open" && (
        <input defaultValue={url} onBlur={(e) => setUrl(e.target.value.trim() || AGENT_WS_URL)}
          title="Agent WebSocket URL" style={{ width: "100%", fontSize: 11, marginTop: 4 }} />
      )}
      <ol style={{ paddingLeft: 18 }}>
        {steps.map((s, i) => (
          <li key={i} style={{ margin: "4px 0", color: s.kind === "user" ? "#1d4ed8" : s.kind === "result" ? "#6b7280" : undefined }}>
            <b>{s.kind}</b> {s.text}
          </li>
        ))}
      </ol>
      <div style={{ display: "flex", gap: 6 }}>
        <input value={task} onChange={(e) => setTask(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()}
          placeholder="Give the agent a task…" style={{ flex: 1, padding: 6 }} />
        <button onClick={send} disabled={status !== "open"}>Send</button>
      </div>
    </div>
  );
}
