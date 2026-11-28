// Owner: A. AgentHalo Browser as an MCP server: any MCP agent (Claude Code, Claude Desktop, Cursor…) drives Chrome
// through the extension, so every read gets the hidden-text split and every type/submit goes through Gate 2.
// MCP side: stdio. Extension side: same K1 WebSocket as B's brain, on its own port (default 8767):
// set the side panel's agent URL to ws://localhost:8767/agent.
// stdout is the MCP channel: log to stderr only.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { WebSocketServer } from "ws";
import { z } from "zod";

const port = Number(process.env.MCP_WS_PORT ?? 8767);
const TIMEOUT_MS = 60_000; // a "confirm" decision waits for the user's click
const log = (...a) => console.error("[agenthalo-mcp]", ...a);

let panel = null;
const waiting = new Map(); // action id → resolve
let seq = 0;

const wss = new WebSocketServer({ port, path: "/agent" });
wss.on("listening", () => log(`waiting for the side panel on ws://localhost:${port}/agent`));
wss.on("connection", (ws) => {
  panel = ws;
  log("side panel connected");
  ws.on("message", (raw) => {
    let m; try { m = JSON.parse(raw.toString()); } catch { return; }
    if (m.type === "action_result") waiting.get(m.id)?.(m);
  });
  ws.on("close", () => { if (panel === ws) panel = null; log("side panel disconnected"); });
});

function send(msg) { panel?.send(JSON.stringify(msg)); }

/** Send one K1 agent_action to the extension and wait for its action_result. */
function act(tool, args) {
  if (!panel) return Promise.resolve({ ok: false, error: `AgentHalo side panel is not connected: open it and set the agent URL to ws://localhost:${port}/agent` });
  const id = `mcp-${++seq}`;
  return new Promise((resolve) => {
    const timer = setTimeout(() => { waiting.delete(id); resolve({ ok: false, error: "no answer from the extension (timeout)" }); }, TIMEOUT_MS);
    waiting.set(id, (m) => { clearTimeout(timer); waiting.delete(id); resolve(m); });
    send({ type: "agent_action", id, tool, args });
  });
}

/** Turn an action_result into MCP tool output. A Gate 2 refusal is shown with its plain-language reasons. */
function toOutput(r) {
  if (r.ok) return { content: [{ type: "text", text: typeof r.result === "string" ? r.result : JSON.stringify(r.result ?? "ok", null, 1) }] };
  const d = r.decision;
  const lines = d
    ? [`BLOCKED by AgentHalo (Gate 2): decision = ${d.decision}`, ...d.reasons.map((x) => `- [${x.rule}] ${x.message}`)]
    : [`Action failed: ${r.error}`];
  return { isError: true, content: [{ type: "text", text: lines.join("\n") }] };
}

const server = new McpServer({ name: "agenthalo-browser", version: "0.1.0" });
const id = z.number().int().describe("data-agenthalo-id of the element, from read_page");
const tools = [
  ["read_page", "Read the current tab: visible text, interactive elements with ids, and hidden text (reported separately).", {}],
  ["open_url", "Open a URL in the current tab (only http://*.localhost test sites).", { url: z.string() }],
  ["click", "Click an element by id.", { elementId: id }],
  ["type", "Type text into a field by id. Checked by AgentHalo Gate 2 (codes, identity data, payments).", { elementId: id, text: z.string() }],
  ["submit", "Submit the form of an element (button) by id. Checked by AgentHalo Gate 2.", { elementId: id }],
  ["switch_tab", "Switch to an open tab by URL.", { url: z.string() }],
];
for (const [name, description, shape] of tools)
  server.registerTool(name, { description, inputSchema: shape }, async (args) => toOutput(await act(name, args ?? {})));

await server.connect(new StdioServerTransport());
log("MCP server ready (stdio)");
