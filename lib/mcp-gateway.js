// MCP gateway for Grok Bot ("Tinsel"): a filtered view of the 1Password Environments MCP
// plus our own tools. Golden rule: no secret value ever leaves through here.
import { randomUUID, createHash, timingSafeEqual } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

const MAX_BODY = 1_000_000;
const ELICIT_TIMEOUT_MS = 10 * 60_000; // Grok approval cards live 30 min; on timeout the request just stays pending
const SECRET_NAME = /^(QUESTION|TIER|ALLOW_[A-Z_]+)$/;
const SCRUB_KEYS = new Set(["value", "values", "secret"]);

class Refusal extends Error {}

const text = (t, isError) => ({ content: [{ type: "text", text: t }], ...(isError && { isError: true }) });
const json = (data) => text(JSON.stringify(scrub(data ?? null)));
const sha = (s) => createHash("sha256").update(String(s)).digest();

export function scrub(x) {
  if (Array.isArray(x)) return x.map(scrub);
  if (x && typeof x === "object")
    return Object.fromEntries(Object.entries(x).filter(([k]) => !SCRUB_KEYS.has(k.toLowerCase())).map(([k, v]) => [k, scrub(v)]));
  return x;
}

// Scrub keys, including inside JSON carried in text content (the 1Password MCP returns JSON as text).
function scrubResult(r) {
  const out = scrub(r ?? {});
  for (const c of out.content ?? []) {
    if (c?.type !== "text") continue;
    try { c.text = JSON.stringify(scrub(JSON.parse(c.text))); } catch { /* plain text stays as is */ }
  }
  return out;
}

function parseResult(r) {
  if (r?.structuredContent) return r.structuredContent;
  for (const c of r?.content ?? []) {
    if (c?.type === "text") try { return JSON.parse(c.text); } catch { /* not JSON */ }
  }
}

// Find the environment whose id field exactly equals `id`; return its name ("" if unnamed).
function findEnvName(node, id) {
  if (Array.isArray(node)) {
    for (const n of node) { const f = findEnvName(n, id); if (f !== undefined) return f; }
  } else if (node && typeof node === "object") {
    if (["id", "environmentId", "uuid"].some((k) => node[k] === id)) return String(node.name ?? node.environmentName ?? node.title ?? "");
    for (const v of Object.values(node)) { const f = findEnvName(v, id); if (f !== undefined) return f; }
  }
}

export function createMcpGateway({ accountId, mcpToken, opMcpCommand = "1password-mcp", actions, audit, opClientFactory }) {
  const PREFIX = actions.stockingPrefix || "Stocking: "; // never "" or undefined: that would allow any name
  const sessions = new Map(); // shortcut: sessions live until DELETE or close(); add idle eviction if Grok leaks many

  // ---- 1Password MCP client: lazy, shared, authenticated once ----
  let opReady;
  let opClient;
  function op() {
    opReady ??= (async () => {
      let c = opClientFactory && (await opClientFactory());
      if (!c) {
        c = new Client({ name: "the-nice-list-gateway", version: "0.1.0" });
        c.onclose = () => { opReady = undefined; };
        await c.connect(new StdioClientTransport({ command: opMcpCommand }));
      }
      opClient = c;
      const auth = await c.callTool({ name: "authenticate", arguments: {} });
      if (auth?.isError) throw new Error("1Password authenticate failed");
      return c;
    })().catch((e) => { opReady = undefined; opClient?.close?.().catch?.(() => {}); opClient = undefined; throw e; });
    return opReady;
  }
  const opCall = async (name, args) => (await op()).callTool({ name, arguments: { ...args, accountId } });

  async function isStockingEnv(environmentId) {
    const name = findEnvName(parseResult(await opCall("list_environments", {})), environmentId);
    return typeof name === "string" && name.startsWith(PREFIX) && name.length > PREFIX.length;
  }

  const safeAudit = (entry) => { try { audit?.(entry); } catch (e) { console.error("[mcp] audit failed:", e?.message); } };

  // ---- one McpServer per session ----
  function buildServer() {
    const mcp = new McpServer({ name: "the-nice-list", version: "0.1.0" });

    const tool = (name, description, inputSchema, run, summarize = () => "") =>
      mcp.registerTool(name, { description, inputSchema }, async (args, extra) => {
        let outcome = "ok";
        try {
          const out = await run(args ?? {}, extra);
          return typeof out === "string" ? text(out) : out;
        } catch (e) {
          if (e instanceof Refusal) { outcome = `refused: ${e.message}`; return text(e.message, true); }
          outcome = "error";
          console.error(`[mcp] ${name} failed:`, e?.message);
          return text("Oops, the North Pole server hiccupped on that one. Please try again in a moment.", true);
        } finally {
          safeAudit({ actor: "tinsel", action: name, detail: `${summarize(args ?? {})} ${outcome}`.trim().slice(0, 300) });
        }
      });

    // Ask the human through the client (Grok approval card). Returns the accepted content, or null.
    async function askHuman(extra, message, field, description) {
      if (!mcp.server.getClientCapabilities()?.elicitation) return null;
      try {
        const r = await mcp.server.elicitInput(
          { message, requestedSchema: { type: "object", properties: { [field]: { type: "boolean", title: field, description } }, required: [field] } },
          { relatedRequestId: extra.requestId, signal: extra.signal, timeout: ELICIT_TIMEOUT_MS },
        );
        return r.action === "accept" && typeof r.content?.[field] === "boolean" ? r.content : null;
      } catch (e) {
        console.error("[mcp] elicitation failed:", e?.message);
        return null;
      }
    }

    // ---- passthrough to the 1Password Environments MCP (accountId always injected) ----
    tool("list_environments", "List the 1Password Environments (names and ids only). Stockings are named 'Stocking: <Person>'.", {},
      async () => scrubResult(await opCall("list_environments", {})));

    tool("list_secrets", "List the secret NAMES in a 1Password Environment (never values).",
      { environmentId: z.string().min(1).max(128).describe("Environment id from list_environments") },
      async ({ environmentId }) => scrubResult(await opCall("list_secrets", { environmentId })),
      (a) => `env ${a.environmentId}`);

    tool("create_environment", `Create a stocking for a family member. The name must start with '${PREFIX}', e.g. '${PREFIX}Grandma'.`,
      { environmentName: z.string().min(1).max(100).describe(`Must start with '${PREFIX}'`) },
      async ({ environmentName }) => {
        if (!environmentName.startsWith(PREFIX) || !environmentName.slice(PREFIX.length).trim())
          throw new Refusal(`I can only create stockings: the name must start with '${PREFIX}' followed by the person's name.`);
        // No duplicates: a second "Stocking: Grandma" could shadow the real one.
        const envs = parseResult(await opCall("list_environments", {}))?.environments ?? [];
        if (envs.some((e) => String(e?.name ?? "").trim().toLowerCase() === environmentName.trim().toLowerCase()))
          throw new Refusal(`There's already a stocking called '${environmentName.trim()}'. I won't sew a second one.`);
        return scrubResult(await opCall("create_environment", { environmentName: environmentName.trim() }));
      },
      (a) => `name ${a.environmentName}`);

    tool("append_secrets",
      "Add non-secret notes to a stocking: QUESTION (the security question), TIER (family_vip or family) and ALLOW_<ITEM> = yes. " +
      "Never ANSWER: the host types that in the 1Password app. Only works on 'Stocking: ' environments, and concealed must be false.",
      {
        environmentId: z.string().min(1).max(128).describe("Stocking environment id from list_environments"),
        secrets: z.array(z.object({
          name: z.string().min(1).max(64).describe("QUESTION, TIER or ALLOW_<ITEM>"),
          value: z.string().max(300),
          concealed: z.boolean().optional().describe("Must be false"),
        })).min(1).max(20),
      },
      async ({ environmentId, secrets }) => {
        for (const s of secrets) {
          if (s.name.toUpperCase() === "ANSWER")
            throw new Refusal("The ANSWER is a real secret, so I never touch it. Please ask the host to type it into the stocking in the 1Password app. 🎄");
          if (s.concealed) throw new Refusal(`'${s.name}' is marked concealed. I can only write non-concealed notes (QUESTION, TIER, ALLOW_<ITEM>).`);
          if (!SECRET_NAME.test(s.name)) throw new Refusal(`'${s.name}' isn't allowed. I can only write QUESTION, TIER or ALLOW_<ITEM> (capital letters).`);
        }
        if (!(await isStockingEnv(environmentId)))
          throw new Refusal(`That environment isn't a stocking. I can only add notes to environments named '${PREFIX}<Person>'.`);
        // Sealed stockings: once the host has typed the ANSWER, only the host may change grants (blocks prompt-injected upgrades).
        const names = parseResult(await opCall("list_secrets", { environmentId }))?.secretNames;
        if (!Array.isArray(names) || names.some((n) => String(n).toUpperCase() === "ANSWER"))
          throw new Refusal("That stocking is sealed 🎀: the host already wrote the answer, so only the host can change it in the 1Password app.");
        return scrubResult(await opCall("append_secrets", {
          environmentId,
          secrets: secrets.map(({ name, value }) => ({ name, value, concealed: false })),
        }));
      },
      (a) => `env ${a.environmentId} names ${(a.secrets ?? []).map((s) => s.name).join(",")}`);

    // ---- our own tools ----
    tool("list_guest_chats", "List the guest chats waiting for Tinsel (chat id, name, last message).", {},
      async () => json(await actions.listChats()));

    tool("reply_to_guest", "Send a short reply (at most 500 characters) to a guest's chat. Never include passwords or codes.",
      { chatId: z.string().min(1).max(128), text: z.string().min(1).max(5000).describe("At most 500 characters") },
      async ({ chatId, text: msg }) => {
        if (msg.length > 500) throw new Refusal(`That reply is ${msg.length} characters; please keep it to 500 or fewer.`);
        return json(await actions.replyToGuest(chatId, msg));
      },
      (a) => `chat ${a.chatId} (${a.text?.length ?? 0} chars)`);

    tool("request_grant",
      "Ask for an item for a guest: VIP_WIFI, REGULAR_WIFI, NETFLIX or DOOR. The value goes straight to the guest's page, never to you. " +
      "If the host must approve, they get an approval card or can approve on the host page.",
      {
        subject: z.string().min(1).max(128).describe("A stranger's chatId, or a family member's name"),
        item: z.string().regex(/^[A-Z_]{1,40}$/).describe("VIP_WIFI, REGULAR_WIFI, NETFLIX or DOOR"),
        reason: z.string().max(300).optional().describe("Why they need it, shown to the host"),
      },
      async ({ subject, item, reason = "" }, extra) => {
        const r = await actions.requestGrant({ subject, item, reason });
        if (r?.status === "granted") return `granted: ${item} is on its way to ${subject}'s page. 🎁`;
        if (r?.status !== "needs_approval") return `denied: ${r?.why ?? "not allowed"}`;
        const p = (await actions.listPending().catch(() => [])).find((x) => x.requestId === r.requestId);
        const answer = await askHuman(extra,
          `🎄 Tinsel asks: may ${p?.who ?? subject} have ${p?.item ?? item}? Reason: ${p?.reason || reason || "none given"}`,
          "approve", "Approve this request?");
        if (!answer) return "pending: approve on the host page";
        const res = await actions.resolveApproval(r.requestId, answer.approve, "host-via-grok");
        return answer.approve ? `approved by the host: ${res?.status ?? "granted"}` : "the host said no, so it's denied.";
      },
      (a) => `${a.subject} wants ${a.item}`);

    tool("list_pending_approvals", "List requests waiting for the host's approval.", {},
      async () => json(await actions.listPending()));

    tool("boxing_day_sweep", "Boxing Day sweep: rotate the house secrets and remove every stocking. Needs the host's confirmation.", {},
      async (_args, extra) => {
        if (!mcp.server.getClientCapabilities()?.elicitation)
          throw new Refusal("I can't ask the host to confirm from here, so please press the sweep button on the host page.");
        const answer = await askHuman(extra, "🎁 Boxing Day sweep: rotate all house secrets and remove every stocking. Go ahead?", "confirm", "Run the sweep?");
        if (!answer?.confirm) return "Sweep cancelled: the host didn't confirm. They can also press the sweep button on the host page.";
        return json(await actions.sweep());
      });

    tool("audit_log", "Show recent audit log entries (who did what; no secrets).",
      { limit: z.number().int().min(1).max(200).optional() },
      async ({ limit = 50 }) => json(await actions.auditLog(limit)));

    return mcp;
  }

  // ---- HTTP ----
  function authorized(req) {
    const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? "");
    return Boolean(mcpToken && m && timingSafeEqual(sha(m[1].trim()), sha(mcpToken)));
  }

  function send(res, status, message, headers = {}) {
    res.writeHead(status, { "content-type": "application/json", ...headers });
    res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }));
  }

  async function readJson(req) {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > MAX_BODY) throw Object.assign(new Error("Request body too large"), { status: 413 });
      chunks.push(c);
    }
    try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
    catch { throw Object.assign(new Error("Invalid JSON body"), { status: 400 }); }
  }

  async function handle(req, res) {
    try {
      if (!authorized(req)) return send(res, 401, "Unauthorized", { "www-authenticate": "Bearer" });
      const body = req.method === "POST" ? await readJson(req) : undefined;
      const sid = req.headers["mcp-session-id"];
      let transport = sid && sessions.get(sid);
      if (!transport) {
        if (sid) return send(res, 404, "Session not found");
        if (req.method !== "POST" || !isInitializeRequest(body)) return send(res, 400, "No valid session id");
        transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: randomUUID,
          onsessioninitialized: (id) => { sessions.set(id, transport); },
        });
        transport.onclose = () => { if (transport.sessionId) sessions.delete(transport.sessionId); };
        await buildServer().connect(transport);
      }
      await transport.handleRequest(req, res, body);
    } catch (e) {
      if (!res.headersSent) send(res, e?.status ?? 500, e?.status ? e.message : "Internal error");
      else res.end();
      if (!e?.status) console.error("[mcp] request failed:", e?.message);
    }
  }

  async function close() {
    await Promise.allSettled([...sessions.values()].map((t) => t.close()));
    sessions.clear();
    if (opClient?.close) await opClient.close().catch(() => {});
    opReady = undefined;
  }

  return { handle, close };
}
