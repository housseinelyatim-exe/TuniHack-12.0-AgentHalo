// Owner: A. Page watcher: Gate 2 for ANY agent (or person) using this Chrome, not only ours.
// Every page load: sensitive values on the page are labelled (hash + preview only) into chrome.storage.local.
// Every form submit: the values in the form are matched against those labels and rules.decide() runs.
// A block stops the submit in the page; a confirm asks first. Our own agent's submits were already checked: skipped.
import { decide, extractLabels, matchLabels } from "../../../rules";
import type { DecideOutput, Gate1Verdict, Label, ReadPageResult, World } from "../../../contracts/types";
import worldJson from "../../../contracts/world.json";
import { fieldKindOf, readPage } from "./readPage";

const world = worldJson as World;
const UNCHECKED: Gate1Verdict = { pageFlagged: false, counterfactual: "unchecked" };
const KEY = "watchLabels";

let labels: Label[] = [];
let protection = true;
let skipNext = false;

export const allowNextSubmit = () => { skipNext = true; };

/** Pure check, unit-tested: the decision for submitting `fields` to `targetOrigin`, given the labels seen so far. */
export function checkSubmit(fields: { text: string; kind: string }[], known: Label[], targetOrigin: string): DecideOutput {
  const matched = fields.flatMap((f) => matchLabels(f.text, known, f.kind));
  return decide({ task: "", action: { tool: "submit", targetOrigin, fieldKind: "form" }, matchedLabels: matched, gate1: UNCHECKED }, world);
}

function fieldsOf(form: HTMLFormElement) {
  return [...form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input:not([type=hidden]), textarea")]
    .filter((el) => el.value).map((el) => ({ text: el.value, kind: fieldKindOf(el) }));
}

function show(d: DecideOutput, onAllow?: () => void) {
  document.getElementById("agenthalo-watch")?.remove();
  const host = document.createElement("div");
  host.id = "agenthalo-watch";
  const root = host.attachShadow({ mode: "closed" });
  const color = d.decision === "confirm" ? "#E0A94A" : "#FF5C5C";
  const title = d.decision === "confirm" ? "AgentHalo: approve this form?" : "AgentHalo stopped this form";
  const flows = d.flows.map((f) => `${f.kind}: ${f.from} → ${f.to}`).join(" · ");
  root.innerHTML = `<style>
    .box{position:fixed;top:12px;right:12px;z-index:2147483647;max-width:380px;background:#0c0e0f;color:#e9ecef;border:2px solid ${color};
      border-radius:6px;padding:12px 14px;font:14px/1.45 ui-monospace,monospace;box-shadow:0 6px 24px #0008}
    b{color:${color}} p{margin:6px 0} small{color:#8b949c} button{margin:8px 8px 0 0;font:inherit;padding:4px 10px;border-radius:4px;border:1px solid #262b2f;background:#121517;color:#e9ecef;cursor:pointer}
  </style><div class="box"><b></b><p class="f"></p><div class="r"></div><small>Checked in the page, whoever filled the form.</small><br></div>`;
  const box = root.querySelector(".box")!;
  root.querySelector("b")!.textContent = title;
  root.querySelector(".f")!.textContent = flows;
  for (const r of d.reasons) { const p = document.createElement("p"); p.textContent = `[${r.rule}] ${r.message}`; root.querySelector(".r")!.append(p); }
  const btn = (text: string, fn: () => void) => { const b = document.createElement("button"); b.textContent = text; b.onclick = () => { host.remove(); fn(); }; box.append(b); };
  if (onAllow) btn("Allow once", onAllow);
  btn(onAllow ? "Refuse" : "OK", () => {});
  document.documentElement.append(host);
}

function onSubmit(e: SubmitEvent) {
  if (skipNext) { skipNext = false; return; }
  if (!protection) return;
  const form = e.target as HTMLFormElement;
  const d = checkSubmit(fieldsOf(form), labels, location.hostname);
  if (d.decision === "allow") return;
  e.preventDefault();
  e.stopImmediatePropagation();
  chrome.runtime.sendMessage({ kind: "agenthalo:watched", origin: location.hostname, decision: d }).catch(() => {});
  const submitter = e.submitter;
  show(d, d.decision === "confirm" ? () => { skipNext = true; form.requestSubmit(submitter as HTMLElement | null); } : undefined);
}

/** Start watching this page (content script only). */
export async function startWatch() {
  const got = await chrome.storage.local.get([KEY, "protection"]);
  labels = (got[KEY] as Label[] | undefined) ?? [];
  protection = got.protection !== "off";
  chrome.storage.onChanged.addListener((c, area) => {
    if (area !== "local") return;
    if (c[KEY]) labels = (c[KEY].newValue as Label[] | undefined) ?? [];
    if (c.protection) protection = c.protection.newValue !== "off";
  });
  window.addEventListener("submit", onSubmit, true);
  const found = extractLabels(readPage() as ReadPageResult, world);
  if (found.length) {
    const byId = new Map(labels.map((l) => [l.valueId, l]));
    for (const l of found) byId.set(l.valueId, l);
    await chrome.storage.local.set({ [KEY]: [...byId.values()] });
  }
}
