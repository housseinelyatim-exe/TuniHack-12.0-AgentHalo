// WebSocket client to B's agent. Reconnects every 2 s while the panel is open.
import { type FromBrain, type ToBrain } from "../protocol";

export type Status = "connecting" | "open" | "closed";

export function connectAgent(url: string, onMessage: (m: FromBrain) => void, onStatus: (s: Status) => void) {
  let ws: WebSocket | null = null;
  let stopped = false;

  const open = () => {
    onStatus("connecting");
    ws = new WebSocket(url);
    ws.onopen = () => onStatus("open");
    ws.onmessage = (e) => {
      try { onMessage(JSON.parse(e.data)); } catch { console.warn("[AgentHalo] bad message from agent"); }
    };
    ws.onclose = () => {
      onStatus("closed");
      if (!stopped) setTimeout(open, 2000);
    };
  };
  open();

  return {
    send(m: ToBrain) {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
    },
    close() { stopped = true; ws?.close(); },
  };
}
