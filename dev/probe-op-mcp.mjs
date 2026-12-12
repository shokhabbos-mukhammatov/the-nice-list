// One-off probe: authenticate with the 1Password MCP, list environments and one stocking's secret NAMES.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
const accountId = process.argv[2];
const client = new Client({ name: "nice-list-probe", version: "0.0.1" });
await client.connect(new StdioClientTransport({ command: "1password-mcp" }));
const show = (label, r) => console.log(label, JSON.stringify({ structured: r.structuredContent, text: r.content?.map((c) => c.text) }).slice(0, 900));
show("auth:", await client.callTool({ name: "authenticate", arguments: {} }));
const envs = await client.callTool({ name: "list_environments", arguments: { accountId } });
show("envs:", envs);
await client.close();
