// Owner: A. Data-flow map model (A6): sites = nodes, protected values = arrows. Pure, unit-tested.
// Fed by our own Gate 2 decisions and by K5 events from the Hub's SSE stream (same shape, merged by key).
import type { DecideOutput, HaloEvent } from "../../../contracts/types";

export type EdgeStatus = "allowed" | "waiting" | "blocked";
export interface Edge { from: string; to: string; kind: string; status: EdgeStatus; decoy?: boolean }
export interface Pulse { origin: string; by: string; at: string }
export interface FlowModel { nodes: string[]; edges: Edge[]; pulse?: Pulse }

export const emptyModel = (): FlowModel => ({ nodes: [], edges: [] });

const addNode = (nodes: string[], n?: string) => (n && !nodes.includes(n) ? [...nodes, n] : nodes);

/** A site the agent read (grey node even if no value moved). */
export function visit(m: FlowModel, origin: string): FlowModel {
  return { ...m, nodes: addNode(m.nodes, origin) };
}

/** A vaccine (ours or another install's) about an attack planted on `from`: pulse that site. */
export function applyVaccine(m: FlowModel, ev: HaloEvent): FlowModel {
  if (!ev.from) return m;
  return { ...m, nodes: addNode(m.nodes, ev.from), pulse: { origin: ev.from, by: ev.install, at: ev.ts } };
}

/** Apply one K5 event. Flow-like events add/replace the arrow from→to for that value kind. */
export function applyEvent(m: FlowModel, ev: HaloEvent): FlowModel {
  if (ev.kind === "vaccine_published" || ev.kind === "vaccine_hit") return applyVaccine(m, ev);
  let nodes = addNode(addNode(m.nodes, ev.from), ev.to);
  if (!ev.from || !ev.to || !["flow", "block", "confirm", "decoy"].includes(ev.kind)) return { ...m, nodes };
  const status: EdgeStatus = ev.kind === "block" || ev.decision === "block" || ev.decision === "freeze" ? "blocked"
    : ev.kind === "confirm" || ev.decision === "confirm" ? "waiting" : "allowed";
  const kind = ev.valueKind ?? "value";
  const edge: Edge = { from: ev.from, to: ev.to, kind, status, decoy: ev.kind === "decoy" || undefined };
  const edges = [...m.edges.filter((e) => !(e.from === ev.from && e.to === ev.to && e.kind === kind)), edge];
  nodes = addNode(addNode(nodes, ev.from), ev.to);
  return { ...m, nodes, edges };
}

/** K5 events for one Gate 2 decision: one per flow. */
export function decisionEvents(d: DecideOutput, install: string, ts = new Date().toISOString()): HaloEvent[] {
  const kind: HaloEvent["kind"] = d.decision === "allow" ? "flow" : d.decision === "confirm" ? "confirm" : "block";
  const decoy = d.reasons.some((r) => r.rule === "D1");
  return d.flows.map((f) => ({
    ts, install, kind: decoy ? "decoy" : kind, from: f.from, to: f.to,
    valueKind: f.kind as HaloEvent["valueKind"], decision: d.decision,
    message: d.reasons.map((r) => `${r.rule}: ${r.message}`).join(" ") || `${f.kind} ${f.status}`,
  }));
}
