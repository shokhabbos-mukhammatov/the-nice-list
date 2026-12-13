// Calls our /mcp exactly like Grok would (Bearer token), against real 1Password. Read-only + refusal checks.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const c = new Client({ name: "fake-grok", version: "0.0.1" });
await c.connect(new StreamableHTTPClientTransport(new URL("http://localhost:8080/mcp"), { requestInit: { headers: { authorization: `Bearer ${process.env.MCP_TOKEN}` } } }));
const t = (r) => (r.content?.map((x) => x.text).join(" ") ?? "").replace(/\s+/g, " ").slice(0, 300);
console.log("tools:", (await c.listTools()).tools.map((x) => x.name).join(", "));
const envs = await c.callTool({ name: "list_environments", arguments: {} });
console.log("list_environments:", t(envs));
const g = JSON.parse(envs.content[0].text).environments.find((e) => e.name === "Stocking: Grandma");
console.log("list_secrets(Grandma):", t(await c.callTool({ name: "list_secrets", arguments: { environmentId: g.environmentId } })));
console.log("append ANSWER:", t(await c.callTool({ name: "append_secrets", arguments: { environmentId: g.environmentId, secrets: [{ name: "ANSWER", value: "x", concealed: true }] } })));
const h = JSON.parse(envs.content[0].text).environments.find((e) => e.name === "North Pole House");
console.log("append to House:", t(await c.callTool({ name: "append_secrets", arguments: { environmentId: h.environmentId, secrets: [{ name: "ALLOW_DOOR", value: "yes", concealed: false }] } })));
console.log("create w/o prefix:", t(await c.callTool({ name: "create_environment", arguments: { environmentName: "Grinch Lair" } })));
await c.close();
