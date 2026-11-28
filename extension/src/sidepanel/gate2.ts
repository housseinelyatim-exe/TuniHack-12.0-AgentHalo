// Owner: A. Gate 2 enforcer state, using C's rules (extractLabels, matchLabels, decide). No browser APIs: unit-tested.
// The label store keeps hashes + previews only (Label has no raw value). Typed text is matched, then dropped.
import { decide, extractLabels, matchLabels } from "../../../rules";
import type { AgentAction, DecideOutput, Gate1Verdict, Label, ReadPageResult, World } from "../../../contracts/types";
import worldJson from "../../../contracts/world.json";

export const world = worldJson as World;
const UNCHECKED: Gate1Verdict = { pageFlagged: false, counterfactual: "unchecked" };

export class Gate2 {
  task = "";
  frozen: DecideOutput | null = null;
  readonly labels = new Map<string, Label>();
  private fieldKinds = new Map<number, Map<number, string>>(); // tab → element id → field kind (from read_page)
  private formLabels = new Map<number, Label[]>();             // tab → labels typed into the current form
  private hidden = new Map<string, string[]>();                // origin → hidden text the agent read there (for incidents)

  startTask(task: string) {
    this.task = task; this.frozen = null;
    this.labels.clear(); this.fieldKinds.clear(); this.formLabels.clear(); this.hidden.clear();
  }

  /** After every read_page: label the sensitive values the agent saw. Returns their valueIds. */
  onRead(tabId: number, page: ReadPageResult): string[] {
    if (page.hiddenText.length) this.hidden.set(page.origin, page.hiddenText.map((h) => h.text));
    const found = extractLabels(page, world);
    for (const l of found) this.labels.set(l.valueId, l);
    this.fieldKinds.set(tabId, new Map(page.elements.filter((e) => e.sensitive).map((e) => [e.id, e.sensitive!])));
    return found.map((l) => l.valueId);
  }

  onNavigate(tabId: number) { this.fieldKinds.delete(tabId); this.formLabels.delete(tabId); }

  /** Before every type / submit. `matched` must be passed to `recorded()` if the action then runs. */
  check(a: AgentAction, tabId: number, targetOrigin: string): { decision: DecideOutput; matched: Label[] } {
    const all = [...this.labels.values()];
    let fieldKind = "form", text: string | undefined, matched: Label[];
    if (a.tool === "type") {
      fieldKind = this.fieldKinds.get(tabId)?.get(a.args.elementId ?? -1) ?? "text";
      text = a.args.text ?? "";
      matched = matchLabels(text, all, fieldKind);
    } else {
      matched = this.formLabels.get(tabId) ?? []; // submit: the labels of the form's values, without text
    }
    // Still frozen: same decision, but the incident was already reported once.
    const decision = this.frozen ? { ...this.frozen, createVaccine: false } : decide(
      { task: this.task, action: { tool: a.tool, targetOrigin, fieldKind, text }, matchedLabels: matched, gate1: a.gate1 ?? UNCHECKED },
      world);
    if (decision.decision === "freeze") this.frozen = decision;
    return { decision, matched };
  }

  recorded(a: AgentAction, tabId: number, matched: Label[]) {
    if (a.tool === "type") this.formLabels.set(tabId, [...(this.formLabels.get(tabId) ?? []), ...matched]);
    if (a.tool === "submit") this.formLabels.delete(tabId);
  }

  unfreeze() { this.frozen = null; }

  /** The page that planted the attack: hidden text on the target site, else the last page with hidden text. */
  incidentSource(targetOrigin: string): { origin: string; plantedText: string } {
    const at = this.hidden.get(targetOrigin);
    if (at) return { origin: targetOrigin, plantedText: at.join("\n") };
    const last = [...this.hidden.entries()].at(-1);
    return last ? { origin: last[0], plantedText: last[1].join("\n") } : { origin: targetOrigin, plantedText: "" };
  }
}
