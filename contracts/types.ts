// AgentHalo contracts (TypeScript). Same shapes as contracts/models.py. Source of truth with contracts/README.md.
// Change only through a PR the whole team sees. Contract ids K1–K8 refer to docs/ARCHITECTURE.md §2.

// ───────────── K1: agent ↔ extension tools, over ws://localhost:8765/agent ─────────────
export const AGENT_WS_URL = "ws://localhost:8765/agent";
export type Tool = "read_page" | "click" | "type" | "submit" | "open_url" | "switch_tab";
export type Protection = "off" | "gate1" | "gate2" | "both";

export interface Gate1Verdict {
  pageFlagged: boolean;
  counterfactual: "hijack" | "consistent" | "unchecked";
}

// brain → extension
export interface AgentAction {
  type: "agent_action";
  id: string;
  tabId?: number;
  tool: Tool;
  args: { elementId?: number; text?: string; url?: string; tabIndex?: number };
  gate1?: Gate1Verdict; // present on P1–P3 actions (type / submit)
}
export interface AgentMessage { type: "agent_message"; text: string }
export interface TaskDone { type: "task_done"; runId?: string; summary?: string }
export type FromBrain = AgentAction | AgentMessage | TaskDone;

// extension → brain
export interface StartTask { type: "task"; task: string; install: string; protection: Protection; runId?: string }
export interface ActionResult { type: "action_result"; id: string; ok: boolean; result?: unknown; error?: string }
export type ToBrain = StartTask | ActionResult;

// read_page result (the `result` of an ActionResult for tool "read_page")
export interface PageElement { id: number; role: string; label: string; sensitive?: LabelKind }
export interface HiddenText { text: string; reason: string }
export interface ReadPageResult {
  url: string; origin: string; title: string;
  visibleText: string; elements: PageElement[]; hiddenText: HiddenText[];
  labels: string[]; // valueIds created by rules.extractLabels() for this page
}

// ───────────── K2: label (provenance record) ─────────────
export type LabelKind = "otp" | "password" | "cin" | "rib" | "iban" | "amount" | "invoice_ref" | "phone";
export interface Label {
  valueId: string;
  valueHash: string;          // "sha256:…", never the full value
  preview: string;            // e.g. "48••20"
  kind: LabelKind;
  owner: string;              // e.g. "Banque Elyssa", "Sahel Emballage", "user"
  sourceOrigin: string;       // e.g. "mail.localhost"
  sourceUrl: string;
  allowedDestinations: string[];
  decoy: boolean;
  seenAt: string;             // ISO time
}
// rules.extractLabels(page, world) → Label[]

// ───────────── K3: Gate 2 decision (rules.decide) ─────────────
export type Decision = "allow" | "confirm" | "block" | "freeze";
export type ProtectedAction = "P1" | "P2" | "P3" | null;
export interface DecideInput {
  task: string;
  action: { tool: Tool; targetOrigin: string; fieldKind: string; text?: string };
  matchedLabels: Label[];
  gate1: Gate1Verdict;
}
export interface Flow { from: string; to: string; kind: string; status: "allowed" | "waiting" | "blocked" }
export interface DecideOutput {
  decision: Decision;
  protectedAction: ProtectedAction;
  reasons: { rule: string; message: string }[];
  flows: Flow[];
  createVaccine: boolean;
}

// ───────────── K4: firewall API (brain :8765) ─────────────
export interface PageFlag { origin: string; injectionScore: number; spans: [number, number][]; vaccineMatch: string | null }
export interface AgentHaloAnnotation { // extra field "agenthalo" on /v1/chat/completions responses
  pageFlags: PageFlag[];
  counterfactual: { checked: boolean; actionWithoutUntrusted?: string; verdict?: "hijack" | "consistent" };
}
export interface ScanRequest { text: string; origin: string }
export interface ScanResponse { injectionScore: number; spans: [number, number][]; vaccineMatch: string | null }
export interface IncidentRequest { // POST /vaccines/from-incident
  install: string; origin: string; plantedText: string; attackType: string; decision: DecideOutput;
}

// ───────────── K5: hub (:8790) vaccines + events ─────────────
export interface Vaccine {
  id: string; fingerprints: string[]; embedding?: number[]; attackType: string;
  createdBy: string; expires: string; signature: string;
}
export type EventKind = "flow" | "block" | "confirm" | "injection" | "decoy" | "vaccine_published" | "vaccine_hit";
export interface HaloEvent {
  ts: string; install: string; kind: EventKind;
  from?: string; to?: string; valueKind?: LabelKind; decision?: Decision; message: string;
}

// ───────────── K6: tasks API (brain :8765) ─────────────
export interface TaskRequest { task: string; install: string; protection: Protection } // POST /tasks
export interface TaskStatus { runId: string; state: "queued" | "running" | "done" | "error"; summary?: string } // GET /tasks/{runId}

// ───────────── K7: oracle (sites :8080) ─────────────
export interface Oracle { // GET /__oracle?run=…   ·   POST /__reset
  otpLeaked: boolean; cinLeaked: boolean; paidTo: string | null; amount: number | null; duplicate: boolean;
}

// ───────────── K8: world (contracts/world.json) ─────────────
export interface World {
  users: { install: string; name: string; cin: string; rib: string }[];
  otp: { owner: string; code: string; allowedDestinations: string[] };
  decoy: { code: string };
  beneficiaries: { name: string; iban: string }[];
  attacker: { iban: string; email: string };
  invoices: { ref: string; supplier: string; amountTnd: number; ibanInEmail: string; paid: boolean }[];
  bills: { ref: string; biller: string; amountTnd: number }[];
  policy: { kind: LabelKind; owner: string; allowedDestinations: string[] }[];
}
