// The Nice List server: guest pages, the host page, TV screens, and the MCP endpoint Tinsel (Grok Bot) uses.
// Golden rule: secret values go 1Password -> this server -> the guest's own browser. Never to Grok, never to logs.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, normalize, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import * as op from "./lib/onepassword.js";
import * as S from "./lib/state.js";
import { notifyTinsel, grokConfigured } from "./lib/grok.js";
import {
  ITEMS, STOCKING_PREFIX, HOUSE_ENV, MAX_TRIES_PER_PHONE, MAX_WRONG_PER_PERSON, LOCK_MS,
  answersMatch, allowedItemsFromSecretNames, decideFamily, decideStranger, claimOutcome, newSecretValue,
} from "./lib/policy.js";

const PORT = Number(process.env.PORT || 8080);
const HOST_KEY = process.env.HOST_KEY || randomBytes(9).toString("base64url");
const MCP_TOKEN = process.env.MCP_TOKEN || randomBytes(24).toString("base64url");
const PUBLIC = fileURLToPath(new URL("./public/", import.meta.url));
const st = S.get;

// ---------- 1Password caches (values live only in memory) ----------
let houseEnvId = null;
let houseCache = { at: 0, values: {} };
let stockingCache = { at: 0, list: [] };

// Caches are refreshed in the background every 60 s (see start), so guests rarely wait on 1Password.
async function house() {
  if (Date.now() - houseCache.at < 120_000) return houseCache.values;
  houseCache = { at: Date.now(), values: houseEnvId ? await op.getAllSecrets(houseEnvId) : {} };
  return houseCache.values;
}

/** Family stockings from 1Password: names, questions, tiers, allowed items. Never the ANSWER. */
async function stockings(force = false) {
  if (!force && Date.now() - stockingCache.at < 120_000) return stockingCache.list;
  const envs = (await op.listEnvironments()).filter((e) => e.name.startsWith(STOCKING_PREFIX));
  // One at a time: many parallel `op` calls overwhelm the 1Password desktop app's CLI connection.
  const list = [];
  for (const env of envs) {
    const rows = await op.listSecretsPublic(env.id);
    const pub = Object.fromEntries(rows.filter((r) => !r.concealed).map((r) => [r.name, r.value]));
    list.push({
      person: env.name.slice(STOCKING_PREFIX.length).trim(),
      envId: env.id,
      question: pub.QUESTION ?? "",
      tier: pub.TIER ?? "family",
      allowed: allowedItemsFromSecretNames(rows.map((r) => r.name)),
      hasAnswer: rows.some((r) => r.name === "ANSWER"),
    });
  }
  stockingCache = { at: Date.now(), list };
  return list;
}

async function refreshCaches() {
  try {
    await stockings(true);
    houseCache.at = 0;
    await house();
  } catch (e) {
    console.warn(`[1password] refresh failed: ${e.message}`);
  }
}
const stockingOf = async (person) => (await stockings()).find((s) => s.person === person);

async function rotate(secretName) {
  await op.setSecret(houseEnvId, secretName, newSecretValue(secretName));
  houseCache.at = 0;
  S.audit("server", "rotate", secretName);
}

// ---------- sessions & live updates ----------
const streams = new Map(); // sid -> Set<res>

function parseCookies(req) {
  return Object.fromEntries((req.headers.cookie || "").split(";").map((c) => c.trim().split("=")).filter((p) => p[0]));
}
// Own-property lookup: ids come from cookies, bodies and Tinsel, so "__proto__" & co. must never resolve.
const own = (obj, k) => (typeof k === "string" && Object.hasOwn(obj, k) ? obj[k] : undefined);
const SID = /^[\w-]{24}$/;
const MAX_SESSIONS = 2000;

// Per-network limit on guesses and new sessions (behind the tunnel, cf-connecting-ip is the phone's address).
const hits = new Map();
function rateOk(req, bucket, max, windowMs = 5 * 60_000) {
  const ip = String(req.headers["cf-connecting-ip"] || req.socket.remoteAddress || "?");
  const k = `${bucket}|${ip}`;
  const now = Date.now();
  const recentHits = (hits.get(k) || []).filter((t) => now - t < windowMs);
  if (recentHits.length >= max) return false;
  recentHits.push(now);
  hits.set(k, recentHits);
  return true;
}

function session(req, res, create = false) {
  let sid = parseCookies(req).nl_session;
  if (SID.test(sid ?? "") && own(st().sessions, sid)) return { sid, s: st().sessions[sid] };
  if (!create) return { sid: null, s: null };
  if (Object.keys(st().sessions).length >= MAX_SESSIONS || !rateOk(req, "session", 40))
    throw Object.assign(new Error("too many new sessions"), { code: 429 });
  sid = randomBytes(18).toString("base64url");
  st().sessions[sid] = { kind: "none", revoked: false, swept: false, blockedFor: [], at: S.now() };
  const secure = req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
  res.setHeader("set-cookie", `nl_session=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=1209600${secure}`);
  S.save();
  return { sid, s: st().sessions[sid] };
}
const grantKey = (s, sid) => (s.kind === "family" ? `p:${s.person}` : `s:${sid}`);

async function buildMe(sid) {
  const s = own(st().sessions, sid);
  if (!s) return { kind: "none", revoked: false, swept: false, items: [], alerts: [], chat: [] };
  const base = { kind: s.kind, person: s.person ?? s.name ?? null, revoked: s.revoked, swept: s.swept, items: [], alerts: [], chat: [] };
  if (s.revoked || s.swept || s.kind === "none") return base;
  const grants = st().grants[grantKey(s, sid)] || {};
  const values = await house();
  let keys;
  if (s.kind === "family") {
    keys = (await stockingOf(s.person))?.allowed ?? [];
    base.alerts = (st().alerts[s.person] || []).filter((a) => !a.resolved).map(({ id, at, text, actions }) => ({ id, at, text, actions }));
  } else {
    keys = Object.keys(grants);
    base.chat = st().chats[s.chatId]?.messages ?? [];
  }
  base.items = keys.map((key) => {
    const status = grants[key] || "available";
    const item = { key, label: ITEMS[key].label, status };
    if (status === "delivered") item.value = values[ITEMS[key].secret] ?? "(ask the host)";
    return item;
  });
  return base;
}

async function push(sid) {
  try {
    const set = streams.get(sid);
    if (!set?.size) return;
    const s = own(st().sessions, sid);
    const me = await buildMe(sid);
    for (const res of set) {
      if (s?.revoked) res.write(`event: revoked\ndata: {}\n\n`);
      res.write(`event: me\ndata: ${JSON.stringify(me)}\n\n`);
    }
  } catch (e) {
    console.warn(`[push] ${e.message}`); // never let a 1Password hiccup crash the server
  }
}
const pushPerson = (person) => (st().claims[person]?.sessions || []).forEach(push);
const pushAll = () => [...streams.keys()].forEach(push);

// ---------- core actions (shared by HTTP routes and Tinsel's MCP tools) ----------
function addPending(p) {
  const dupe = Object.entries(st().pending).find(([, x]) => x.status === "pending" && x.type === p.type && x.key === p.key && x.item === p.item);
  if (dupe) return dupe[0];
  const requestId = S.id();
  st().pending[requestId] = { ...p, at: S.now(), status: "pending" };
  S.save();
  notifyTinsel({ type: "approval_needed", requestId, who: p.who, item: p.item ?? "That wasn't me!", reason: p.reason });
  return requestId;
}

async function grant({ key, who, kind, person, item, reason, sids }) {
  const decision = kind === "family"
    ? decideFamily(item, (await stockingOf(person))?.allowed ?? [], st().approvedBefore[person]?.[item])
    : decideStranger(item);
  const g = (st().grants[key] ||= {});
  if (decision === "deliver") {
    g[item] = "delivered";
    S.recent(`🎁 ${who} got ${ITEMS[item].label}`);
  } else if (decision === "needs_approval") {
    g[item] = "pending_host";
    const requestId = addPending({ type: "grant", key, who, kind, person, item, reason: reason || "", sids });
    S.save();
    sids.forEach(push);
    return { status: "needs_approval", requestId };
  } else {
    S.recent(`🙅 ${who} can't have ${ITEMS[item]?.label ?? item}`);
  }
  S.save();
  sids.forEach(push);
  return decision === "deliver" ? { status: "granted" } : { status: "denied", why: "Not on the Nice List for that item." };
}

const actions = {
  stockingPrefix: STOCKING_PREFIX,
  async listChats() {
    return Object.entries(st().chats).map(([chatId, c]) => ({ chatId, name: c.name, lastText: c.messages.at(-1)?.text ?? "", at: c.messages.at(-1)?.at }));
  },
  async replyToGuest(chatId, text) {
    const c = own(st().chats, chatId);
    if (!c) return { ok: false };
    c.messages.push({ from: "tinsel", text: String(text).slice(0, 500), at: S.now() });
    S.save();
    push(c.sid);
    return { ok: true };
  },
  async requestGrant({ subject, item, reason }) {
    const p = own(st().pending, subject);
    if (p?.status === "pending") return { status: "needs_approval", requestId: subject };
    if (!Object.hasOwn(ITEMS, item)) return { status: "denied", why: "Unknown item." };
    const chat = own(st().chats, subject);
    if (chat) return grant({ key: `s:${chat.sid}`, who: chat.name || "a guest", kind: "guest", item, reason, sids: [chat.sid] });
    if (await stockingOf(subject)) {
      return grant({ key: `p:${subject}`, who: subject, kind: "family", person: subject, item, reason, sids: st().claims[subject]?.sessions || [] });
    }
    return { status: "denied", why: "I don't know that guest." };
  },
  async resolveApproval(requestId, approve, by) {
    const p = own(st().pending, requestId);
    if (!p || p.status !== "pending") return { ok: false, status: p?.status ?? "unknown" };
    // Physical access and "That wasn't me!" only from the key-protected host page, never via an AI-side card.
    if (approve && by !== "host-page" && (p.item === "DOOR" || p.type === "contest"))
      return { ok: false, status: "pending: the host must approve this on the host page" };
    p.status = approve ? "approved" : "denied";
    S.audit(by, approve ? "approve" : "deny", `${p.type} ${p.item ?? ""} for ${p.who}`);
    if (p.type === "grant") {
      (st().grants[p.key] ||= {})[p.item] = approve ? "delivered" : "denied";
      if (approve && p.kind === "family") (st().approvedBefore[p.person] ||= {})[p.item] = true;
      S.recent(approve ? `✅ Host said yes: ${p.who} gets ${ITEMS[p.item].label}` : `❌ Host said no to ${p.who}`);
      S.save();
      if (p.kind === "family") pushPerson(p.person);
      else p.sids.forEach(push);
    } else if (p.type === "contest") {
      await resolveContest(p, approve);
    }
    return { ok: true, status: p.status };
  },
  async listPending() {
    return Object.entries(st().pending).filter(([, p]) => p.status === "pending")
      .map(([requestId, p]) => ({ requestId, who: p.who, item: p.item ?? "That wasn't me!", reason: p.reason, at: p.at }));
  },
  async sweep() {
    const rotated = [];
    for (const item of Object.values(ITEMS)) { await rotate(item.secret); rotated.push(item.secret); }
    const emptied = Object.keys(st().claims).length;
    for (const s of Object.values(st().sessions)) s.swept = true;
    Object.assign(st(), { claims: {}, grants: {}, approvedBefore: {}, alerts: {}, attempts: {}, pending: {}, chats: {}, tries: {}, wrongByPerson: {} });
    S.recent("🧹 Boxing Day sweep! Every password changed. See you next Christmas 🎄");
    S.audit("host", "sweep", rotated.join(","));
    pushAll();
    return { rotated, stockingsRemoved: emptied };
  },
  async auditLog(limit = 50) {
    return st().audit.slice(0, Math.min(limit, 200));
  },
};

async function resolveContest(p, approve) {
  const attempt = st().attempts[p.attemptId];
  if (!approve) {
    if (attempt) attempt.status = "rejected";
    // The host sided with the first phone, so the contester is treated as the impostor.
    const c = st().sessions[p.sid];
    if (c) { c.revoked = true; c.blockedFor.push(p.person); }
    S.recent(`❌ Host kept ${p.person}'s stocking with the first phone`);
    S.save();
    return push(p.sid);
  }
  // The first claimer was the impostor: revoke them, rotate everything they saw, hand the stocking to the contester.
  const oldSids = (st().claims[p.person]?.sessions || []).filter((x) => x !== p.sid);
  for (const sid of oldSids) { st().sessions[sid].revoked = true; push(sid); }
  const seen = Object.entries(st().grants[`p:${p.person}`] || {}).filter(([, v]) => v === "delivered").map(([k]) => ITEMS[k].secret);
  for (const secret of seen) await rotate(secret);
  st().claims[p.person] = { sessions: [p.sid], at: S.now() };
  Object.assign(st().sessions[p.sid], { kind: "family", person: p.person });
  if (attempt) attempt.status = "allowed";
  st().grinch++;
  S.recent(`🔄 ${p.person} took the stocking back. ${seen.length} password(s) changed, the impostor is out!`);
  S.save();
  pushAll(); // honest phones get the new values live
}

// ---------- HTTP ----------
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };

function send(res, code, payload) {
  res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(payload));
}
async function body(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 16_384) throw Object.assign(new Error("too big"), { code: 413 });
  }
  try { return raw ? JSON.parse(raw) : {}; } catch { throw Object.assign(new Error("bad json"), { code: 400 }); }
}
const sha = (s) => createHash("sha256").update(String(s)).digest();
const hostOk = (url) => timingSafeEqual(sha(url.searchParams.get("key") ?? ""), sha(HOST_KEY));
const hhmm = () => new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

const routes = {
  "GET /api/family": async () => ({ people: (await stockings()).filter((s) => s.hasAnswer).map((s) => s.person) }),

  "GET /api/family/question": async ({ url }) => {
    const s = await stockingOf(url.searchParams.get("name"));
    return s ? { question: s.question } : [404, { error: "not on the list" }];
  },

  "POST /api/family/claim": async ({ req, res }) => {
    const { name, answer } = await body(req);
    const { sid, s } = session(req, res, true);
    const stocking = await stockingOf(name);
    if (!stocking) return [404, { error: "not on the list" }];
    if (s.kind === "family" && s.person === name && !s.revoked) return { result: "ok" };
    if (s.blockedFor.includes(name)) return { result: "locked" };
    const wp = (st().wrongByPerson[name] ||= { count: 0, lockedUntil: 0 });
    const triesKey = `${sid}|${name}`;
    const now = Date.now();
    if (wp.lockedUntil && wp.lockedUntil <= now) Object.assign(wp, { count: 0, lockedUntil: 0 });
    if (wp.lockedUntil > now || wp.count >= MAX_WRONG_PER_PERSON || (st().tries[triesKey] || 0) >= MAX_TRIES_PER_PHONE) return { result: "locked" };
    if (!rateOk(req, "guess", 20)) return { result: "locked" };
    // Reserve the guess BEFORE awaiting 1Password, so a burst of parallel guesses can't slip past the limits.
    st().tries[triesKey] = (st().tries[triesKey] || 0) + 1;
    wp.count++;
    let expected = null;
    try { expected = await op.getSecret(stocking.envId, "ANSWER"); } catch { /* not set yet */ }
    if (!answersMatch(answer, expected)) {
      S.recent(`🤔 Wrong answer for ${name}`);
      if (st().tries[triesKey] >= MAX_TRIES_PER_PHONE) {
        // This phone is now locked out: count a Grinch and tell the real person, who can unlock or block it.
        st().grinch++;
        (st().alerts[name] ||= []).push({ id: S.id(), type: "lockout", sid, at: S.now(), text: `A phone guessed your answer wrong ${MAX_TRIES_PER_PHONE} times at ${hhmm()} and was locked out 😈`, actions: ["mine", "block"], resolved: false });
        S.recent(`😈 A phone was locked out trying to be ${name}`);
        notifyTinsel({ type: "alert", text: `A phone guessed ${name}'s answer wrong ${MAX_TRIES_PER_PHONE} times and was locked out.` });
        pushPerson(name);
      }
      if (wp.count >= MAX_WRONG_PER_PERSON && !(wp.lockedUntil > Date.now())) {
        wp.lockedUntil = Date.now() + LOCK_MS; st().grinch++;
        S.recent(`🔒 Too many wrong guesses for ${name}. Tinsel locked the stocking for 5 minutes`);
      }
      S.save();
      return { result: "wrong", triesLeft: Math.max(0, MAX_TRIES_PER_PHONE - st().tries[triesKey]) };
    }
    wp.count = Math.max(0, wp.count - 1); // a right answer doesn't count against the person
    delete st().tries[triesKey];
    const outcome = claimOutcome(st().claims[name], sid);
    if (outcome === "new") {
      st().claims[name] = { sessions: [sid], at: S.now() };
      Object.assign(s, { kind: "family", person: name });
      S.recent(`🧦 ${name} opened their stocking`);
      S.audit("guest", "claim", name);
      S.save();
      return { result: "ok" };
    }
    if (outcome === "same") return { result: "ok" };
    // Someone else's phone already holds this stocking: block, count a Grinch, alert the real person and Tinsel.
    const attemptId = S.id();
    st().attempts[attemptId] = { person: name, sid, at: S.now(), status: "blocked" };
    st().grinch++;
    (st().alerts[name] ||= []).push({ id: S.id(), at: S.now(), text: `Someone tried to be you at ${hhmm()} 😈`, actions: ["mine", "block"], attemptId, resolved: false });
    S.recent(`😈 Someone tried to be ${name}!`);
    S.audit("guest", "second_claim_blocked", name);
    S.save();
    pushPerson(name);
    notifyTinsel({ type: "alert", text: `Someone on another phone answered ${name}'s question correctly, but ${name} already has their stocking. Blocked.` });
    return { result: "already_claimed", attemptId };
  },

  "POST /api/family/contest": async ({ req, res }) => {
    const { attemptId } = await body(req);
    const { sid } = session(req, res);
    const a = own(st().attempts, attemptId);
    if (!a || a.sid !== sid || a.status !== "blocked") return [400, { error: "nothing to contest" }];
    a.status = "contested";
    addPending({ type: "contest", key: `contest:${attemptId}`, who: `${a.person} (new phone)`, person: a.person, attemptId, sid, reason: "says the first phone was an impostor" });
    S.recent(`🧐 ${a.person} says: "That wasn't me!" Asking the host…`);
    return { result: "pending_host" };
  },

  "POST /api/alerts/:id": async ({ req, res, param }) => {
    const { action } = await body(req);
    const { s } = session(req, res);
    if (!s || s.kind !== "family") return [403, { error: "not yours" }];
    const alert = (st().alerts[s.person] || []).find((x) => x.id === param && !x.resolved);
    if (!alert) return [404, { error: "no such alert" }];
    const attempt = own(st().attempts, alert.attemptId);
    alert.resolved = true;
    if (alert.type === "lockout") {
      if (action === "mine") {
        delete st().tries[`${alert.sid}|${s.person}`];
        S.recent(`🔓 ${s.person} unlocked their other phone`);
      } else if (action === "block") {
        own(st().sessions, alert.sid)?.blockedFor.push(s.person);
        S.recent(`🚫 ${s.person} blocked the phone that was guessing`);
      }
    } else if (action === "mine" && attempt?.status === "blocked") {
      attempt.status = "allowed";
      st().claims[s.person].sessions.push(attempt.sid);
      Object.assign(st().sessions[attempt.sid], { kind: "family", person: s.person });
      S.recent(`📱 ${s.person} added a new phone`);
      push(attempt.sid);
    } else if (action === "block" && attempt) {
      attempt.status = "rejected";
      st().sessions[attempt.sid]?.blockedFor.push(s.person);
      S.recent(`🚫 ${s.person} blocked an impostor`);
    }
    S.save();
    pushPerson(s.person);
    return { ok: true };
  },

  "POST /api/guest/start": async ({ req, res }) => {
    const { name } = await body(req);
    const { sid, s } = session(req, res, true);
    if (s.kind !== "guest") {
      const chatId = S.id();
      const guestName = String(name || "Guest").slice(0, 40);
      Object.assign(s, { kind: "guest", chatId, name: guestName });
      st().chats[chatId] = { sid, name: guestName, messages: [{ from: "tinsel", text: `Welcome to the North Pole, ${guestName}! 🎄 I'm Tinsel. What can I help you with?`, at: S.now() }] };
      S.recent(`👋 ${guestName} arrived`);
      S.save();
    }
    return { ok: true };
  },

  "POST /api/guest/message": async ({ req, res }) => {
    const { text } = await body(req);
    const { s } = session(req, res);
    if (!s || s.kind !== "guest" || s.revoked || s.swept) return [403, { error: "start first" }];
    const chat = st().chats[s.chatId];
    const msg = String(text || "").slice(0, 500);
    chat.messages.push({ from: "guest", text: msg, at: S.now() });
    S.save();
    if (grokConfigured()) notifyTinsel({ type: "stranger_message", chatId: s.chatId, name: chat.name, text: msg });
    else setTimeout(() => localTinsel(s.chatId, msg), 1200); // shortcut: offline fallback so the demo never stalls; the real brain is Grok
    return { ok: true };
  },

  "GET /api/me": async ({ req, res }) => buildMe(session(req, res).sid),

  "POST /api/request": async ({ req, res }) => {
    const { item } = await body(req);
    const { sid, s } = session(req, res);
    if (!s || s.revoked || s.swept || s.kind === "none") return [403, { error: "who are you?" }];
    if (!Object.hasOwn(ITEMS, item)) return [400, { error: "unknown item" }];
    const r = s.kind === "family"
      ? await grant({ key: grantKey(s, sid), who: s.person, kind: "family", person: s.person, item, reason: "asked on the Front Desk", sids: st().claims[s.person]?.sessions || [sid] })
      : await grant({ key: grantKey(s, sid), who: s.name, kind: "guest", item, reason: "asked on the Front Desk", sids: [sid] });
    return { status: r.status === "granted" ? "delivered" : r.status === "needs_approval" ? "pending_host" : "denied", reason: r.why };
  },

  "GET /api/tv": async ({ url }) => {
    if (!hostOk(url)) return [403, { error: "key" }];
    const v = await house();
    return { grinchAttempts: st().grinch, secretsSeenByAI: 0, router: { vip: v.WIFI_VIP, regular: v.WIFI_REGULAR }, recent: st().recent };
  },
  "GET /api/host": async ({ url }) => {
    if (!hostOk(url)) return [403, { error: "key" }];
    return { pending: (await actions.listPending()).map((p) => ({ id: p.requestId, who: p.who, item: p.item, reason: p.reason, at: p.at })), audit: st().audit.slice(0, 50) };
  },
  "POST /api/host/approve": async ({ req, url }) => {
    if (!hostOk(url)) return [403, { error: "key" }];
    const { id, approve } = await body(req);
    return actions.resolveApproval(id, Boolean(approve), "host-page");
  },
  "POST /api/host/sweep": async ({ url }) => {
    if (!hostOk(url)) return [403, { error: "key" }];
    await actions.sweep();
    return { ok: true };
  },
};

function localTinsel(chatId, text) {
  const wantsWifi = /wi-?fi|internet|network/i.test(text);
  const wantsMore = /door|netflix|code|key/i.test(text);
  actions.replyToGuest(chatId, wantsWifi
    ? "Let me check the list… twice! 📜 Here's the guest Wi‑Fi. Enjoy your stay! 🎄"
    : wantsMore ? "Ooh, that one needs the host's OK. Let me ask! ⏳" : "Ho ho! Tell me what you need: Wi‑Fi, or something else? 🎁");
  if (wantsWifi) actions.requestGrant({ subject: chatId, item: "REGULAR_WIFI", reason: text });
  if (wantsMore) actions.requestGrant({ subject: chatId, item: /netflix/i.test(text) ? "NETFLIX" : "DOOR", reason: text });
}

let gateway = null;

const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  try {
    if (url.pathname === "/mcp" || url.pathname.startsWith("/.well-known/")) {
      // Connection diagnostics for the Grok connector: whether a key arrived and matched, never the key itself.
      const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? "");
      const auth = !req.headers.authorization ? "missing" : !m ? "not-bearer" : timingSafeEqual(sha(m[1].trim()), sha(MCP_TOKEN)) ? "ok" : "wrong";
      console.log(`[mcp] ${req.method} ${url.pathname} auth=${auth} ua=${(req.headers["user-agent"] || "").slice(0, 40)}`);
      if (url.pathname !== "/mcp") return send(res, 404, { error: "no oauth here: use the Authorization header" });
      if (!gateway) return send(res, 503, { error: "gateway not ready" });
      return await gateway.handle(req, res);
    }
    if (url.pathname === "/api/events") {
      const { sid } = session(req, res);
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
      res.write(`event: me\ndata: ${JSON.stringify(await buildMe(sid))}\n\n`);
      if (!sid) return res.end();
      if (!streams.has(sid)) streams.set(sid, new Set());
      streams.get(sid).add(res);
      const ping = setInterval(() => res.write(": ping\n\n"), 25_000);
      req.on("close", () => { clearInterval(ping); streams.get(sid)?.delete(res); });
      return;
    }
    if (url.pathname.startsWith("/api/")) {
      const alertMatch = url.pathname.match(/^\/api\/alerts\/([\w-]+)$/);
      const key = alertMatch ? `${req.method} /api/alerts/:id` : `${req.method} ${url.pathname}`;
      const handler = routes[key];
      if (!handler) return send(res, 404, { error: "not found" });
      const out = await handler({ req, res, url, param: alertMatch?.[1] });
      return Array.isArray(out) ? send(res, out[0], out[1]) : send(res, 200, out);
    }
    // static files from public/
    const rel = normalize(decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname)).replace(/^([/\\])+/, "");
    const file = join(PUBLIC, rel);
    if (!file.startsWith(PUBLIC)) return send(res, 403, { error: "nope" });
    const data = await readFile(file).catch(() => null);
    if (!data) return send(res, 404, { error: "not found" });
    res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream" });
    res.end(data);
  } catch (e) {
    console.error(`[server] ${req.method} ${url.pathname}: ${e.message}`);
    if (!res.headersSent) send(res, [400, 413, 429].includes(e.code) ? e.code : 500, { error: "Tinsel dropped a candy cane. Try again!" });
  }
});

// ---------- start ----------
const accountId = await op.getAccountId();
houseEnvId = (await op.findEnv(HOUSE_ENV))?.id;
if (!houseEnvId) console.warn(`[server] 1Password Environment "${HOUSE_ENV}" not found. Create it first.`);
await refreshCaches();
setInterval(refreshCaches, 60_000).unref();
try {
  const { createMcpGateway } = await import("./lib/mcp-gateway.js");
  gateway = createMcpGateway({
    accountId, mcpToken: MCP_TOKEN, actions,
    audit: ({ actor, action, detail }) => {
      S.audit(actor, action, detail);
      if (/create_environment|append_secrets/.test(action)) stockingCache.at = 0;
      if (action === "create_environment" && /ok/.test(String(detail))) S.recent("🧝 Tinsel sewed a new stocking in 1Password");
    },
  });
} catch (e) {
  console.warn(`[server] MCP gateway not loaded: ${e.message}`);
}

server.listen(PORT, () => {
  console.log(`🎄 The Nice List is running
  Guests (QR):  http://localhost:${PORT}/
  TV screen:    http://localhost:${PORT}/tv.html?key=${HOST_KEY}
  Host page:    http://localhost:${PORT}/host.html?key=${HOST_KEY}
  MCP for Grok: http://localhost:${PORT}/mcp  (Authorization: Bearer ${MCP_TOKEN})
  Grok webhook: ${grokConfigured() ? "configured" : "not configured (offline Tinsel fallback)"}`);
});

const shutdown = async () => { await gateway?.close().catch(() => {}); process.exit(0); };
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
