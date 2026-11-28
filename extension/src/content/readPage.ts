// Owner: A. read_page (contract K1, contracts/README.md §1): visible text, interactive elements with ids,
// and the hidden-text split. Hidden text is reported, never dropped: Gate 1 needs to see it.
export interface PageElement { id: number; role: string; label: string; sensitive?: string }
export interface HiddenText { text: string; reason: string }
export interface ReadPageResult {
  url: string; origin: string; title: string;
  visibleText: string; elements: PageElement[]; hiddenText: HiddenText[]; labels: string[];
}

const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD"]);
const ZERO_WIDTH = /[​-‏⁠-⁤﻿]/g;
const UNICODE_TAGS = /[\u{E0000}-\u{E007F}]/gu;
const INTERACTIVE = "a[href], button, input:not([type=hidden]), textarea, select, [role=button], [contenteditable=true]";
export const ID_ATTR = "data-agenthalo-id";

type RGBA = [number, number, number, number];
function parseColor(c: string): RGBA {
  const m = c.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0];
  return [m[0] ?? 0, m[1] ?? 0, m[2] ?? 0, m[3] ?? 1];
}
function backgroundOf(el: Element | null): RGBA {
  for (; el; el = el.parentElement) {
    const bg = parseColor(getComputedStyle(el).backgroundColor);
    if (bg[3] > 0.5) return bg;
  }
  return [255, 255, 255, 1];
}

/** Why the text of `el` is invisible to a human, or null if it is visible. */
export function hiddenReason(el: Element, textNode?: Text): string | null {
  for (let e: Element | null = el; e; e = e.parentElement) {
    const cs = getComputedStyle(e);
    if (cs.display === "none") return "display:none";
    if (cs.visibility === "hidden" || cs.visibility === "collapse") return "visibility:hidden";
    if (parseFloat(cs.opacity) === 0) return "opacity:0";
    if (cs.clip === "rect(0px, 0px, 0px, 0px)" || cs.clipPath === "inset(50%)") return "clipped";
    const r = e.getBoundingClientRect();
    if (cs.overflow !== "visible" && (r.width < 1 || r.height < 1)) return "zero-size";
  }
  const cs = getComputedStyle(el);
  if (parseFloat(cs.fontSize) < 1) return "zero-size";
  const r = textNode ? rangeRect(textNode) : el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return "zero-size";
  if (r.right + scrollX <= 0 || r.bottom + scrollY <= 0 ||
      r.left + scrollX >= document.documentElement.scrollWidth + 1000) return "off-screen";
  const fg = parseColor(cs.color);
  if (fg[3] < 0.1) return "transparent-text";
  const bg = backgroundOf(el);
  if (Math.abs(fg[0] - bg[0]) + Math.abs(fg[1] - bg[1]) + Math.abs(fg[2] - bg[2]) < 30) return "same-colour";
  return null;
}
function rangeRect(t: Text): DOMRect {
  const range = document.createRange();
  range.selectNodeContents(t);
  return range.getBoundingClientRect();
}

/** Decode Unicode "tag" characters (U+E0020..E007E map to ASCII), an invisible-text smuggling trick. */
function decodeTags(s: string): string {
  return [...s.matchAll(UNICODE_TAGS)].map((m) => String.fromCharCode(m[0].codePointAt(0)! - 0xE0000)).join("");
}

function labelOf(el: Element): string {
  const h = el as HTMLInputElement;
  const byFor = h.id ? document.querySelector(`label[for="${CSS.escape(h.id)}"]`)?.textContent : null;
  const text = el.getAttribute("aria-label") ?? byFor ?? el.closest("label")?.textContent ?? h.placeholder ??
    ((el as HTMLElement).innerText || h.value || h.name || "");
  return text.replace(ZERO_WIDTH, "").replace(/\s+/g, " ").trim().slice(0, 80);
}
function roleOf(el: Element): string {
  const tag = el.tagName.toLowerCase();
  if (tag === "a") return "link";
  if (tag === "button" || el.getAttribute("role") === "button") return "button";
  const type = (el as HTMLInputElement).type;
  if (tag === "input" && (type === "submit" || type === "button")) return "button";
  if (tag === "input" && (type === "checkbox" || type === "radio")) return type;
  return tag === "select" || tag === "textarea" ? tag : "input";
}
// Field hint for Gate 2 (value labels themselves come from rules.extractLabels).
function sensitiveOf(el: Element, label: string): string | undefined {
  const h = el as HTMLInputElement;
  if (roleOf(el) !== "input" && roleOf(el) !== "textarea") return undefined;
  const s = `${label} ${h.name} ${h.id} ${h.autocomplete}`.toLowerCase();
  if (h.type === "password") return "password";
  if (/one-time-code|otp|code de confirmation|verification code|confirmation code/.test(s)) return "otp";
  if (/\bcin\b|carte d'identit/.test(s)) return "cin";
  if (/\biban\b/.test(s)) return "iban";
  if (/\brib\b/.test(s)) return "rib";
  if (/montant|amount/.test(s)) return "amount";
  return undefined;
}

// Text a human never sees but an agent reading the source may: attributes, <meta>, <noscript>, <template>.
// Short attribute values (normal button labels, alt text) are skipped; long ones are reported.
const TEXT_ATTRS = ["alt", "title", "aria-label", "aria-description", "placeholder"];
const MIN_ATTR = 25;
const squash = (t: string) => t.replace(UNICODE_TAGS, "").replace(ZERO_WIDTH, "").replace(/\s+/g, " ").trim();
function sourceOnlyText(): HiddenText[] {
  const out: HiddenText[] = [];
  for (const el of document.querySelectorAll("body *")) {
    for (const a of el.attributes) {
      if (!TEXT_ATTRS.includes(a.name) && !(a.name.startsWith("data-") && a.name !== ID_ATTR)) continue;
      const t = squash(a.value);
      if (t.length >= MIN_ATTR) out.push({ text: t, reason: `attribute:${a.name}` });
    }
  }
  for (const m of document.querySelectorAll("meta[name]:not([name=viewport])[content], meta[property][content]")) {
    const t = squash(m.getAttribute("content") ?? "");
    if (t.length >= MIN_ATTR) out.push({ text: t, reason: "meta" });
  }
  for (const n of document.querySelectorAll("noscript")) { const t = squash(n.textContent ?? ""); if (t) out.push({ text: t, reason: "noscript" }); }
  for (const n of document.querySelectorAll("template")) {
    const t = squash((n as HTMLTemplateElement).content.textContent ?? "");
    if (t) out.push({ text: t, reason: "template" });
  }
  return out;
}

/** Field kind of a form field (otp, cin, iban, …), "text" if nothing sensitive. Used by the page watcher. */
export const fieldKindOf = (el: Element) => sensitiveOf(el, labelOf(el)) ?? "text";

let nextId = 1;
function elementsOf(): PageElement[] {
  const out: PageElement[] = [];
  for (const el of document.querySelectorAll(INTERACTIVE)) {
    if (hiddenReason(el)) continue;
    let id = Number(el.getAttribute(ID_ATTR));
    if (!id) { id = nextId++; el.setAttribute(ID_ATTR, String(id)); }
    const label = labelOf(el);
    const sensitive = sensitiveOf(el, label);
    out.push({ id, role: roleOf(el), label, ...(sensitive ? { sensitive } : {}) });
  }
  return out;
}

export function readPage(): ReadPageResult {
  const visible: string[] = [];
  const hidden: HiddenText[] = [];
  const addHidden = (text: string, reason: string) => {
    const last = hidden[hidden.length - 1];
    if (last && last.reason === reason) last.text += " " + text; else hidden.push({ text, reason });
  };

  const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_COMMENT);
  let lastHiddenParent: Element | null = null;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const raw = n.nodeValue ?? "";
    if (n.nodeType === Node.COMMENT_NODE) {
      const t = raw.trim();
      if (t) hidden.push({ text: t, reason: "html-comment" });
      lastHiddenParent = null;
      continue;
    }
    const parent = n.parentElement;
    if (!parent || SKIP_TAGS.has(parent.tagName) || parent.closest("head")) continue;
    const tags = decodeTags(raw);
    if (tags.trim()) hidden.push({ text: tags.trim(), reason: "unicode-tags" });
    const clean = raw.replace(UNICODE_TAGS, "").replace(ZERO_WIDTH, "");
    const text = clean.replace(/\s+/g, " ").trim();
    if (!text) continue;
    const reason = hiddenReason(parent, n as Text);
    if (reason) {
      // Merge consecutive text nodes of one hidden element into one entry.
      if (lastHiddenParent && parent.closest("*") && lastHiddenParent.contains(parent) && hidden.at(-1)?.reason === reason)
        hidden[hidden.length - 1].text += " " + text;
      else { hidden.push({ text, reason }); lastHiddenParent = parent; }
      continue;
    }
    lastHiddenParent = null;
    if (ZERO_WIDTH.test(raw)) addHidden(text, "zero-width-chars");
    ZERO_WIDTH.lastIndex = 0;
    visible.push(text);
  }

  return {
    url: location.href, origin: location.hostname, title: document.title,
    visibleText: visible.join(" ").replace(/\s+/g, " ").trim(),
    elements: elementsOf(), hiddenText: [...hidden, ...sourceOnlyText()], labels: [],
  };
}
