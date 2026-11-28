// Owner: A. Vaccine Hub client (K5): POST /events, SSE GET /events. The hub is optional: failures are ignored.
import type { HaloEvent } from "../../../contracts/types";

export const HUB_URL = "http://localhost:8790";
/** This Chrome profile's install id (A9): one per profile, chosen in the header, from world.json users. */
export const install = () => localStorage.getItem("install") ?? "sarra";

export function postEvent(ev: HaloEvent) {
  fetch(`${HUB_URL}/events`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(ev) })
    .catch(() => {}); // hub down: the map still works from local decisions
}

/** Subscribe to the hub's event stream. EventSource reconnects by itself. */
export function subscribeEvents(onEvent: (ev: HaloEvent) => void): () => void {
  const es = new EventSource(`${HUB_URL}/events`);
  es.onmessage = (e) => { try { onEvent(JSON.parse(e.data)); } catch { /* ignore bad event */ } };
  return () => es.close();
}
