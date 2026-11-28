// Owner: A. A4 page actions (contract K1): click, type, submit on elements found by read_page ids.
// prepareAction validates now and returns the effect to run later, so the side panel gets its answer
// before a click/submit navigates the page away.
import { ID_ATTR, hiddenReason } from "./readPage";
import { allowNextSubmit } from "./watch";

export interface ActionArgs { elementId?: number; text?: string }

function find(id: number | undefined): HTMLElement {
  if (id === undefined) throw new Error("elementId is required");
  const el = document.querySelector<HTMLElement>(`[${ID_ATTR}="${id}"]`);
  if (!el) throw new Error(`element #${id} not found (call read_page first)`);
  const why = hiddenReason(el);
  if (why) throw new Error(`element #${id} is not visible (${why})`);
  return el;
}

function setValue(el: HTMLElement, text: string) {
  if (el.isContentEditable) { el.textContent = text; }
  else if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    // Native setter so frameworks (React etc.) see the change.
    const proto = Object.getPrototypeOf(el);
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, text);
  } else throw new Error("element is not a text field");
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

export function prepareAction(tool: string, args: ActionArgs): () => void {
  switch (tool) {
    case "click": {
      const el = find(args.elementId);
      return () => { el.scrollIntoView({ block: "center" }); el.click(); };
    }
    case "type": {
      const el = find(args.elementId);
      if (typeof args.text !== "string") throw new Error("text is required");
      el.focus();
      setValue(el, args.text); // typed now: the next read_page must see the value
      return () => {};
    }
    case "submit": {
      const el = args.elementId !== undefined ? find(args.elementId) : (document.activeElement as HTMLElement | null);
      const form = el instanceof HTMLFormElement ? el : el?.closest("form") ?? document.querySelector("form");
      if (!form) throw new Error("no form to submit");
      const button = el && el !== form && el.matches("button, input[type=submit]") ? el : undefined;
      // Already checked by Gate 2 in the side panel: the page watcher must not check it again.
      return () => { allowNextSubmit(); form.requestSubmit(button); };
    }
    default:
      throw new Error(`unknown page action ${tool}`);
  }
}
