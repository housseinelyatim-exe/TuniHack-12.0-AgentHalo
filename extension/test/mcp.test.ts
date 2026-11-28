// MCP server: tools listed, actions forwarded to the panel (K1), Gate 2 refusals returned with their reasons.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import WebSocket from "ws";

const PORT = "8769";
const client = new Client({ name: "test", version: "0" });
let panel: WebSocket;
const text = (r: Awaited<ReturnType<Client["callTool"]>>) => (r.content as { text: string }[])[0].text;

beforeAll(async () => {
  await client.connect(new StdioClientTransport({ command: "node", args: ["mcp/server.mjs"], env: { ...process.env, MCP_WS_PORT: PORT } as Record<string, string> }));
});
afterAll(async () => { panel?.close(); await client.close(); });

describe("MCP server", () => {
  it("lists the browser tools", async () =>
    expect((await client.listTools()).tools.map((t) => t.name).sort()).toEqual(["click", "open_url", "read_page", "submit", "switch_tab", "type"]));
  it("says so when the side panel is not connected", async () =>
    expect(text(await client.callTool({ name: "read_page", arguments: {} }))).toMatch(/side panel is not connected/));
  it("forwards actions and returns Gate 2 refusals with reasons", async () => {
    panel = new WebSocket(`ws://localhost:${PORT}/agent`);
    await new Promise((r) => panel.on("open", r));
    const seen: unknown[] = [];
    panel.on("message", (raw) => {
      const m = JSON.parse(raw.toString()); seen.push(m);
      panel.send(JSON.stringify(m.tool === "type"
        ? { type: "action_result", id: m.id, ok: false, error: "refused", decision: { decision: "block", reasons: [{ rule: "R1", message: "OTP from mail cannot go to forum" }] } }
        : { type: "action_result", id: m.id, ok: true, result: { title: "Forum" } }));
    });
    expect(text(await client.callTool({ name: "read_page", arguments: {} }))).toContain("Forum");
    const r = await client.callTool({ name: "type", arguments: { elementId: 7, text: "483920" } });
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/BLOCKED by AgentHalo.*\n- \[R1\]/);
    expect(seen[1]).toMatchObject({ type: "agent_action", tool: "type", args: { elementId: 7, text: "483920" } });
  });
});
