import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { createMcpGateway } from "../lib/mcp-gateway.js";

const TOKEN = "test-token-123";
const ACCOUNT = "acct_TEST";
const envs = { environments: [{ id: "env_house", name: "North Pole House" }, { id: "env_gma", name: "Stocking: Grandma" }, { environmentId: "env_sealed", name: "Stocking: Aunt" }] };
const asText = (data) => ({ content: [{ type: "text", text: JSON.stringify(data) }] });

// Start a gateway on an ephemeral port and connect an SDK client to it.
async function setup({ elicit, grant = { status: "needs_approval", requestId: "r1" } } = {}) {
  const calls = { op: [], resolve: [], sweep: 0, replies: [], audit: [] };
  const fakeOp = {
    async callTool({ name, arguments: args }) {
      calls.op.push({ name, args });
      if (name === "list_environments") return asText(envs);
      if (name === "list_secrets" && args.environmentId === "env_house") return { ...asText([{ name: "WIFI_VIP", value: "hunter2" }]), structuredContent: { secrets: [{ name: "WIFI_VIP", Secret: "hunter2" }] } };
      // Real 1Password MCP shape: { secretNames: [...] }. Aunt's stocking is sealed (has an ANSWER).
      if (name === "list_secrets") return asText({ secretNames: args.environmentId === "env_sealed" ? ["QUESTION", "ANSWER"] : ["QUESTION"] });
      return asText({ ok: true });
    },
  };
  const actions = {
    stockingPrefix: "Stocking: ",
    listChats: async () => [{ chatId: "c1", name: "Bob", lastText: "hi", at: "now" }],
    replyToGuest: async (chatId, text) => { calls.replies.push({ chatId, text }); return { ok: true }; },
    requestGrant: async () => grant,
    resolveApproval: async (...a) => { calls.resolve.push(a); return { ok: true, status: a[1] ? "granted" : "denied" }; },
    listPending: async () => [{ requestId: "r1", who: "Bob", item: "NETFLIX", reason: "movie night" }],
    sweep: async () => { calls.sweep++; return { rotated: ["WIFI_VIP"], stockingsRemoved: 1 }; },
    auditLog: async () => [],
  };
  const gw = createMcpGateway({ accountId: ACCOUNT, mcpToken: TOKEN, actions, audit: (e) => calls.audit.push(e), opClientFactory: () => fakeOp });
  const server = http.createServer((req, res) => gw.handle(req, res));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = new URL(`http://127.0.0.1:${server.address().port}/mcp`);

  const client = new Client({ name: "test", version: "0" }, elicit ? { capabilities: { elicitation: {} } } : {});
  if (elicit) client.setRequestHandler(ElicitRequestSchema, async (req) => { calls.elicitMessage = req.params.message; return elicit; });
  await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${TOKEN}` } } }));

  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    return { ...r, text: r.content.map((c) => c.text).join("\n") };
  };
  const close = async () => { await client.close(); await gw.close(); server.closeAllConnections(); await new Promise((r) => server.close(r)); };
  return { url, client, call, calls, close };
}

test("401 without the token, or with a wrong one", async () => {
  const t = await setup();
  try {
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    const headers = { "content-type": "application/json", accept: "application/json, text/event-stream" };
    assert.equal((await fetch(t.url, { method: "POST", headers, body })).status, 401);
    assert.equal((await fetch(t.url, { method: "POST", headers: { ...headers, authorization: "Bearer nope" }, body })).status, 401);
  } finally { await t.close(); }
});

test("tools/list is exactly the allowed set, and no tool takes an approve argument", async () => {
  const t = await setup();
  try {
    const { tools } = await t.client.listTools();
    assert.deepEqual(tools.map((x) => x.name).sort(), [
      "append_secrets", "audit_log", "boxing_day_sweep", "create_environment", "list_environments",
      "list_guest_chats", "list_pending_approvals", "list_secrets", "reply_to_guest", "request_grant",
    ]);
    for (const x of tools) assert.ok(!JSON.stringify(x.inputSchema).includes('"approve"'), x.name);
  } finally { await t.close(); }
});

test("accountId is injected (and overrides anything Grok sends); authenticate runs once", async () => {
  const t = await setup();
  try {
    await t.call("list_environments", { accountId: "evil" });
    await t.call("list_secrets", { environmentId: "env_gma", accountId: "evil" });
    const passthrough = t.calls.op.filter((c) => c.name !== "authenticate");
    assert.ok(passthrough.every((c) => c.args.accountId === ACCOUNT));
    assert.equal(t.calls.op.filter((c) => c.name === "authenticate").length, 1);
    assert.equal(t.calls.op[0].name, "authenticate");
    assert.ok(t.calls.audit.some((e) => e.actor === "tinsel" && e.action === "list_secrets"));
  } finally { await t.close(); }
});

test("create_environment requires the stocking prefix", async () => {
  const t = await setup();
  try {
    const bad = await t.call("create_environment", { environmentName: "North Pole House 2" });
    assert.equal(bad.isError, true);
    assert.ok(!t.calls.op.some((c) => c.name === "create_environment"));
    const ok = await t.call("create_environment", { environmentName: "Stocking: Cousin Jake" });
    assert.ok(!ok.isError);
    assert.deepEqual(t.calls.op.find((c) => c.name === "create_environment").args, { environmentName: "Stocking: Cousin Jake", accountId: ACCOUNT });
  } finally { await t.close(); }
});

test("append_secrets rules", async () => {
  const t = await setup();
  const appended = () => t.calls.op.filter((c) => c.name === "append_secrets");
  try {
    const concealed = await t.call("append_secrets", { environmentId: "env_gma", secrets: [{ name: "QUESTION", value: "q?", concealed: true }] });
    assert.equal(concealed.isError, true);

    const answer = await t.call("append_secrets", { environmentId: "env_gma", secrets: [{ name: "ANSWER", value: "Rex", concealed: false }] });
    assert.equal(answer.isError, true);
    assert.match(answer.text, /1Password app/);

    const badName = await t.call("append_secrets", { environmentId: "env_gma", secrets: [{ name: "WIFI_VIP", value: "x", concealed: false }] });
    assert.equal(badName.isError, true);

    const house = await t.call("append_secrets", { environmentId: "env_house", secrets: [{ name: "QUESTION", value: "q?", concealed: false }] });
    assert.equal(house.isError, true);

    const sealed = await t.call("append_secrets", { environmentId: "env_sealed", secrets: [{ name: "ALLOW_NETFLIX", value: "yes", concealed: false }] });
    assert.equal(sealed.isError, true, "a sealed stocking can't be upgraded by the AI");
    assert.match(sealed.text, /sealed/);

    const dupe = await t.call("create_environment", { environmentName: "Stocking: grandma" });
    assert.equal(dupe.isError, true, "no duplicate stockings");
    assert.equal(appended().length, 0);

    const ok = await t.call("append_secrets", { environmentId: "env_gma", secrets: [
      { name: "QUESTION", value: "What did Grandpa call his dog?", concealed: false },
      { name: "TIER", value: "family_vip" }, { name: "ALLOW_VIP_WIFI", value: "yes", concealed: false },
    ] });
    assert.ok(!ok.isError, ok.text);
    assert.equal(appended().length, 1);
    assert.equal(appended()[0].args.accountId, ACCOUNT);
    assert.ok(appended()[0].args.secrets.every((s) => s.concealed === false));
  } finally { await t.close(); }
});

test("passthrough results are scrubbed of value/secret keys", async () => {
  const t = await setup();
  try {
    const r = await t.call("list_secrets", { environmentId: "env_house" });
    assert.ok(!JSON.stringify(r).includes("hunter2"));
    assert.match(r.text, /WIFI_VIP/);
  } finally { await t.close(); }
});

test("request_grant without elicitation stays pending and never resolves", async () => {
  const t = await setup();
  try {
    const r = await t.call("request_grant", { subject: "c1", item: "NETFLIX", reason: "movie night", approve: true });
    assert.match(r.text, /pending: approve on the host page/);
    assert.equal(t.calls.resolve.length, 0);
  } finally { await t.close(); }
});

test("request_grant with elicitation accept → resolveApproval(id, true, host-via-grok)", async () => {
  const t = await setup({ elicit: { action: "accept", content: { approve: true } } });
  try {
    const r = await t.call("request_grant", { subject: "c1", item: "NETFLIX", reason: "movie night" });
    assert.ok(!r.isError, r.text);
    assert.deepEqual(t.calls.resolve, [["r1", true, "host-via-grok"]]);
    assert.match(t.calls.elicitMessage, /may Bob have NETFLIX\? Reason: movie night/);
  } finally { await t.close(); }
});

test("request_grant with elicitation declined stays pending", async () => {
  const t = await setup({ elicit: { action: "decline" } });
  try {
    const r = await t.call("request_grant", { subject: "c1", item: "DOOR" });
    assert.match(r.text, /pending/);
    assert.equal(t.calls.resolve.length, 0);
  } finally { await t.close(); }
});

test("boxing_day_sweep refuses without elicitation, runs on confirm", async () => {
  const no = await setup();
  try {
    const r = await no.call("boxing_day_sweep");
    assert.equal(r.isError, true);
    assert.match(r.text, /sweep button on the host page/);
    assert.equal(no.calls.sweep, 0);
  } finally { await no.close(); }
  const yes = await setup({ elicit: { action: "accept", content: { confirm: true } } });
  try {
    await yes.call("boxing_day_sweep");
    assert.equal(yes.calls.sweep, 1);
  } finally { await yes.close(); }
});

test("reply_to_guest caps text at 500 characters", async () => {
  const t = await setup();
  try {
    const long = await t.call("reply_to_guest", { chatId: "c1", text: "x".repeat(501) });
    assert.equal(long.isError, true);
    assert.equal(t.calls.replies.length, 0);
    const ok = await t.call("reply_to_guest", { chatId: "c1", text: "Ho ho ho!" });
    assert.ok(!ok.isError);
    assert.deepEqual(t.calls.replies, [{ chatId: "c1", text: "Ho ho ho!" }]);
  } finally { await t.close(); }
});
