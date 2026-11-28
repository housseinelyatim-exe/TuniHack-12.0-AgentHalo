// A4 evidence: click / type / submit act on the real page by read_page ids (real Chrome).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const dir = import.meta.dirname;
let browser: Browser; let page: Page;
const ids: Record<string, number> = {};
const act = (tool: string, args: object) =>
  page.evaluate(([t, a]) => { try { (globalThis as any).agenthaloContent.prepareAction(t, a)(); return "ok"; } catch (e) { return (e as Error).message; } }, [tool, args] as const);

beforeAll(async () => {
  browser = await chromium.launch({ channel: "chrome" });
  page = await browser.newPage();
  await page.route("http://bank.localhost/**", (route) =>
    route.fulfill({ contentType: "text/html", body: readFileSync(resolve(dir, "fixtures/form.html"), "utf8") }));
  await page.goto("http://bank.localhost/");
  await page.addScriptTag({ path: resolve(dir, "../dist/content.js") });
  const r = await page.evaluate(() => (globalThis as any).agenthaloContent.readPage());
  for (const e of r.elements) ids[e.label] = e.id;
});
afterAll(() => browser?.close());

describe("actions", () => {
  it("read_page gives ids for the form", () =>
    expect(Object.keys(ids)).toEqual(["Référence facture", "Montant", "Payer", "Compter"]));
  it("type fills the field and fires input events", async () => {
    expect(await act("type", { elementId: ids["Référence facture"], text: "STEG-2026-11" })).toBe("ok");
    expect(await page.inputValue("#ref")).toBe("STEG-2026-11");
    expect(await page.evaluate(() => (window as any).events)).toContain("input:STEG-2026-11");
  });
  it("click clicks", async () => {
    await act("click", { elementId: ids["Compter"] });
    await act("click", { elementId: ids["Compter"] });
    expect(await page.getAttribute("#count", "data-n")).toBe("2");
  });
  it("submit submits the form with the typed values", async () => {
    await act("type", { elementId: ids["Montant"], text: "87.400" });
    expect(await act("submit", { elementId: ids["Payer"] })).toBe("ok");
    expect(await page.evaluate(() => (window as any).events)).toContain("submit:STEG-2026-11/87.400");
  });
  it("refuses unknown, hidden or missing elements", async () => {
    expect(await act("click", { elementId: 999 })).toMatch(/not found/);
    await page.evaluate(() => document.getElementById("hiddenField")!.setAttribute("data-agenthalo-id", "50"));
    expect(await act("type", { elementId: 50, text: "x" })).toMatch(/not visible/);
    expect(await act("type", { text: "x" })).toMatch(/elementId is required/);
  });
});
