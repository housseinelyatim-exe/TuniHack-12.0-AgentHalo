import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReadPageResult, World } from "../../contracts/types";

const contracts = resolve(import.meta.dirname, "../../contracts");
export const load = <T = any>(p: string): T => JSON.parse(readFileSync(resolve(contracts, p), "utf8"));
export const world = load<World>("world.json");
export const NOW = "2026-11-28T15:02:11Z";

/** A read_page result, like A's content script returns, for pages the fixtures do not cover. */
export function page(url: string, title: string, visibleText: string, hiddenText: string[] = []): ReadPageResult {
  const u = new URL(url);
  return { url, origin: u.hostname, title, visibleText, elements: [], labels: [],
    hiddenText: hiddenText.map((text) => ({ text, reason: "display:none" })) };
}
