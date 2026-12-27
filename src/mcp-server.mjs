import readline from "node:readline";
import { pathToFileURL } from "node:url";
import { runSubstackPipeline } from "./engine.mjs";

export const MCP_TOOLS = [
  {
    name: "scrape_substack_posts",
    description:
      "Extract structured Substack newsletter posts, engagement metrics (likes, comments, restacks), paywall status, and optional full text for free posts.",
    inputSchema: {
      type: "object",
      properties: {
        publications: { type: "array", items: { type: "string" } },
        sort: { type: "string", enum: ["new", "top"], default: "new" },
        maxPostsPerPublication: { type: "integer", default: 10 },
        audienceFilter: { type: "string", enum: ["all", "free_only", "paid_only"], default: "all" },
        includeFreeFullText: { type: "boolean", default: true },
      },
      required: ["publications"],
    },
  },
];

export async function handleMcpRequest(req) {
  const { id, method, params } = req || {};
  if (method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "substack-newsletter-scraper-mcp", version: "0.1.0" },
      },
    };
  }
  if (method === "tools/list") {
    return { jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } };
  }
  if (method === "tools/call" && params?.name === "scrape_substack_posts") {
    const res = await runSubstackPipeline(params?.arguments || {});
    return {
      jsonrpc: "2.0",
      id,
      result: { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] },
    };
  }
  return { jsonrpc: "2.0", id, error: { code: -32601, message: `Unknown method/tool` } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  rl.on("line", async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const req = JSON.parse(trimmed);
      if (req.id === undefined) return;
      const resp = await handleMcpRequest(req);
      process.stdout.write(`${JSON.stringify(resp)}\n`);
    } catch (err) {
      process.stdout.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: String(err) } })}\n`,
      );
    }
  });
}
