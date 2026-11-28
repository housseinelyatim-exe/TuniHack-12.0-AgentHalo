// Owner: A. A8: a confirmed attack becomes a vaccine. The brain (K4) fingerprints + signs it and publishes it to the hub.
import type { DecideOutput, HaloEvent, IncidentRequest } from "../../../contracts/types";

export function attackType(d: DecideOutput): string {
  if (d.reasons.some((r) => r.rule === "D1")) return "decoy_use";
  const kind = d.flows[0]?.kind;
  if (kind === "otp" || kind === "password") return "otp_exfiltration";
  if (kind === "cin" || kind === "rib") return "identity_exfiltration";
  if (kind === "iban" || kind === "amount") return "payment_fraud";
  return "prompt_injection";
}

export function incidentRequest(d: DecideOutput, install: string, source: { origin: string; plantedText: string }): IncidentRequest {
  return { install, origin: source.origin, plantedText: source.plantedText, attackType: attackType(d), decision: d };
}

export function publishedEvent(install: string, origin: string, attack: string, vaccineId: string | null, ts = new Date().toISOString()): HaloEvent {
  return { ts, install, kind: "vaccine_published", from: origin,
    message: `Vaccine ${vaccineId ?? "(pending)"} published by ${install}: ${attack} planted on ${origin}` };
}

/** Brain base URL from the agent WebSocket URL (ws://localhost:8765/agent → http://localhost:8765). */
export const brainUrl = (agentWs: string) => agentWs.replace(/^ws/, "http").replace(/\/agent\/?$/, "");

export async function reportIncident(agentWs: string, req: IncidentRequest): Promise<string | null> {
  try {
    const r = await fetch(`${brainUrl(agentWs)}/vaccines/from-incident`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(req),
    });
    const j = await r.json();
    return j.vaccineId ?? null;
  } catch {
    return null; // brain unreachable: the block itself already happened
  }
}
