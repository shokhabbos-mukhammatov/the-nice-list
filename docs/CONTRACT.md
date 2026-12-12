# The Nice List: build contract

This is the single source of truth for parallel builders. **Only touch files you own** (see §6). The product spec is `PROJECT_BRIEF_north-pole-guest-elf.md` (v4).

**Golden rule:** no secret value (password, door code, security answer) may ever be returned by an MCP tool, written to a log, or sent to Grok. Values move only between 1Password, the Node server, and a guest's own browser.

Runtime: Node 26, ESM (`"type": "module"`), plain JavaScript, no build step, `node:http` (no Express). Dependencies: `@modelcontextprotocol/sdk`, `zod`. Tests: `node --test`.

---

## 1. Data model in 1Password (Environments)

| Environment name | Secrets |
|---|---|
| `North Pole House` | `WIFI_VIP`, `WIFI_REGULAR`, `NETFLIX`, `DOOR_CODE` (all concealed). Optional: `PRESENT_CLOSET` |
| `Stocking: <Person>` (one per family member, e.g. `Stocking: Grandma`) | `QUESTION` (not concealed), `TIER` (not concealed: `family_vip` or `family`), `ALLOW_<ITEM>` (not concealed, value `yes`, e.g. `ALLOW_VIP_WIFI`, `ALLOW_NETFLIX`), `ANSWER` (**concealed**, typed by the host in the 1Password app) |

## 2. Item catalog (`lib/policy.js` exports `ITEMS`)

| key | label | house secret | needs host approval the first time | strangers |
|---|---|---|---|---|
| `VIP_WIFI` | 🛜 VIP Wi‑Fi | `WIFI_VIP` | no | never |
| `REGULAR_WIFI` | 📶 Regular Wi‑Fi | `WIFI_REGULAR` | no | allowed automatically (the cap) |
| `NETFLIX` | 📺 Netflix | `NETFLIX` | **yes** | approval only |
| `DOOR` | 🚪 Door code | `DOOR_CODE` | **always** | approval only |

Family members can only get items with an `ALLOW_<KEY>` in their stocking. Strangers get `REGULAR_WIFI` at most without approval, and anything else needs host approval.

---

## 3. HTTP API (served by `server.js`; pages live in `public/`)

Session: cookie `nl_session` (HttpOnly, SameSite=Lax), created on the first `POST`. All JSON.

| Method & path | Body | Response |
|---|---|---|
| `GET /api/family` | — | `{ people: ["Grandma","Aunt"] }` (names only) |
| `GET /api/family/question?name=Grandma` | — | `{ question: "What did Grandpa call his dog?" }` |
| `POST /api/family/claim` | `{ name, answer }` | `{ result: "ok" }` · `{ result: "wrong", triesLeft }` · `{ result: "already_claimed", attemptId }` · `{ result: "locked" }` |
| `POST /api/family/contest` | `{ attemptId }` | `{ result: "pending_host" }`. This is "That wasn't me!" from a blocked attempt. |
| `POST /api/guest/start` | `{ name? }` | `{ ok: true }`, starting a stranger session |
| `POST /api/guest/message` | `{ text }` | `{ ok: true }`. Tinsel's reply arrives later through events. |
| `GET /api/me` | — | **Me object** (below) |
| `POST /api/request` | `{ item }` | `{ status: "delivered" \| "pending_host" \| "denied", reason? }` |
| `POST /api/alerts/:id` | `{ action: "mine" \| "block" }` | `{ ok: true }`. Used for "That was me, new phone" and "Block them". |
| `GET /api/events` | — | **Server-Sent Events**: `event: me` with the Me object whenever it changes. `event: revoked` when the session is revoked. |
| `GET /api/tv` | — | `{ grinchAttempts, secretsSeenByAI: 0, router: { vip, regular }, recent: [{at, text}] }` |
| `GET /api/host?key=…` | — | `{ pending: [{id, who, item, reason, at}], audit: [...] }` |
| `POST /api/host/approve?key=…` | `{ id, approve: bool }` | `{ ok }` |
| `POST /api/host/sweep?key=…` | — | `{ ok }`, the Boxing Day sweep |

**Me object**
```json
{
  "kind": "family" | "guest" | "none",
  "person": "Grandma",
  "revoked": false,
  "swept": false,
  "items": [
    { "key": "VIP_WIFI", "label": "🛜 VIP Wi‑Fi", "status": "delivered", "value": "…" },
    { "key": "NETFLIX",  "label": "📺 Netflix",   "status": "pending_host" },
    { "key": "DOOR",     "label": "🚪 Door code", "status": "available" }
  ],
  "alerts": [ { "id": "a1", "at": "ISO", "text": "Someone tried to be you at 3:14 PM", "actions": ["mine","block"] } ],
  "chat": [ { "from": "guest" | "tinsel", "text": "…", "at": "ISO" } ]
}
```
Item `status` is one of `available`, `pending_host`, `delivered` (the `value` is present only then, and only in this guest's own response), `denied`, or `locked`.

---

## 4. Server ↔ Grok

**Outbound** (`lib/grok.js`, owned by core): `notifyTinsel(event)` POSTs JSON to `GROK_WEBHOOK_URL` with `Authorization: Bearer GROK_WEBHOOK_KEY`. If these aren't set, it does nothing and logs. Event types:
- `{ type: "stranger_message", chatId, name, text }`
- `{ type: "approval_needed", requestId, who, item, reason }`
- `{ type: "alert", text }`, for example a second claim or a contest

**Inbound:** the MCP endpoint `POST/GET/DELETE /mcp` with `Authorization: Bearer MCP_TOKEN`, implemented by `lib/mcp-gateway.js`.

### Gateway module interface
```js
// lib/mcp-gateway.js
export function createMcpGateway({ accountId, mcpToken, opMcpCommand = "1password-mcp", actions, audit }) {
  return { handle: async (req, res) => {/* handles /mcp */}, close: async () => {} };
}
```
`actions`, provided by the core server (all async, and none ever returns secret values):
- `listChats()` → `[{ chatId, name, lastText, at }]`
- `replyToGuest(chatId, text)` → `{ ok }`
- `requestGrant({ subject, item, reason })` → `{ status: "granted" | "needs_approval" | "denied", requestId?, why? }`. `subject` is a `chatId` (stranger) or a person name (family).
- `resolveApproval(requestId, approve, by)` → `{ ok, status }`
- `listPending()` → `[{ requestId, who, item, reason }]`
- `sweep()` → `{ rotated: [...names], stockingsRemoved: n }`
- `auditLog(limit)` → `[{ at, actor, action, detail }]`
- `stockingPrefix` → `"Stocking: "` (string)

`audit(entry)` is a callback the gateway calls for every tool call: `{ actor: "tinsel", action, detail }`, where `detail` is non-secret.

### Tools the gateway exposes to Grok
| Tool | Source | Rule |
|---|---|---|
| `list_environments` | passthrough to `1password-mcp` | inject `accountId`; return names and ids |
| `list_secrets` | passthrough | inject `accountId`; returns names only |
| `create_environment` | passthrough | inject `accountId`; **name must start with `Stocking: `** |
| `append_secrets` | passthrough | inject `accountId`. **Only allowed on `Stocking: ` environments**, **every secret must be `concealed: false`**, and names must match `QUESTION`, `TIER` or `ALLOW_[A-Z_]+`. Reject `ANSWER` and anything concealed. |
| `list_guest_chats` | `actions.listChats` | — |
| `reply_to_guest` | `actions.replyToGuest` | text at most 500 characters |
| `request_grant` | `actions.requestGrant` | If the result is `needs_approval`, **ask the human via MCP elicitation** (`elicitInput`, boolean `approve`) and then call `actions.resolveApproval(requestId, approve, "host-via-grok")`. If elicitation is unsupported or fails, return "pending: approve on the host page". |
| `list_pending_approvals` | `actions.listPending` | — |
| `boxing_day_sweep` | `actions.sweep` | ask for confirmation via elicitation first |
| `audit_log` | `actions.auditLog` | — |

`1password-mcp` is spawned over stdio with the MCP SDK `Client` + `StdioClientTransport`. Its tools (tested): `authenticate`, `list_environments{accountId}`, `list_secrets{accountId, environmentId}`, `create_environment{accountId, environmentName}`, `rename_environment{…}`, `append_secrets{accountId, environmentId, secrets:[{name,value,concealed}]}`. Call `authenticate` once on start. **Never expose `rename_environment` or `authenticate` to Grok.**

---

## 5. Core module interfaces (owned by core)
- `lib/onepassword.js`: `listEnvironments()`, `listSecretNames(envId)`, `getSecret(envId, name)` (server-only, returns the value), `setSecret(envId, name, value, {concealed})` (value through stdin), `deleteEnvironment(envId)`, `findEnv(name)`. Values never go into arguments or logs.
- `lib/policy.js`: `ITEMS`, `normalizeAnswer(s)`, `answersMatch(a, b)`, `canStrangerAutoGet(item)`, `needsApproval(item, alreadyApprovedBefore)`, and the claim and contest state transitions as pure functions.
- `lib/state.js`: an in-memory store persisted to `data/state.json` (gitignored). It holds sessions, claims, attempts, alerts, chats, pending requests, the audit log and the Grinch counter.

---

## 6. File ownership
| Owner | Files |
|---|---|
| **Frontend agent** | `public/**` (`index.html`, `stocking.html` or a single-page app, `tv.html`, `host.html`, CSS, JS, assets), `dev/mock-api.js` (optional mock server for UI checks) |
| **Gateway agent** | `lib/mcp-gateway.js`, `test/mcp-gateway.test.js` |
| **Core (main session)** | `package.json`, `server.js`, `lib/onepassword.js`, `lib/policy.js`, `lib/state.js`, `lib/grok.js`, `test/policy.test.js`, `test/server.test.js`, `.gitignore`, `README.md` |

Don't run `npm install`. Core sets up `package.json` and installs dependencies once.
