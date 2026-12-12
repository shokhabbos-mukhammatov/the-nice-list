// End-to-end: real server.js + a fake `op` (no 1Password prompts, no Grok). Every phone keeps its own cookie.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "nicelist-"));
const DB = join(dir, "op.json");
const PORT = 18000 + Math.floor(Math.random() * 1000);
const KEY = "test-host-key";
const base = `http://127.0.0.1:${PORT}`;
let srv;

const secret = (value, concealed = true) => ({ value, concealed });
writeFileSync(DB, JSON.stringify({
  envs: [
    { id: "house", name: "North Pole House", secrets: { WIFI_VIP: secret("vip-1"), WIFI_REGULAR: secret("reg-1"), NETFLIX: secret("nf-1"), DOOR_CODE: secret("1225") } },
    { id: "g", name: "Stocking: Grandma", secrets: { QUESTION: secret("Dog's name?", false), TIER: secret("family_vip", false), ANSWER: secret("Biscuit"), ALLOW_VIP_WIFI: secret("yes", false), ALLOW_NETFLIX: secret("yes", false) } },
    { id: "a", name: "Stocking: Aunt", secrets: { QUESTION: secret("Christmas 2019?", false), ANSWER: secret("Lake Tahoe"), ALLOW_VIP_WIFI: secret("yes", false) } },
    { id: "x", name: "santa-elf", secrets: {} },
  ],
}));
const houseValue = (n) => JSON.parse(readFileSync(DB, "utf8")).envs[0].secrets[n].value;

function phone() {
  let cookie = "";
  return async (method, path, body) => {
    const res = await fetch(base + path, { method, headers: { "content-type": "application/json", cookie }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, ...(await res.json()) };
  };
}
const item = (me, key) => me.items.find((i) => i.key === key);

before(async () => {
  srv = spawn(process.execPath, ["server.js"], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), HOST_KEY: KEY, MCP_TOKEN: "t", OP_BIN: process.execPath, OP_PREFIX_ARGS: JSON.stringify([join(root, "test", "fake-op.mjs")]), FAKE_OP_DB: DB, NL_STATE_FILE: join(dir, "state.json"), GROK_WEBHOOK_URL: "", GROK_WEBHOOK_KEY: "" },
  });
  await new Promise((resolve, reject) => {
    srv.stdout.on("data", (d) => String(d).includes("is running") && resolve());
    srv.on("exit", (code) => reject(new Error(`server exited ${code}`)));
  });
});
after(() => srv?.kill());

test("only stockings with an answer are listed, names only", async () => {
  const r = await phone()("GET", "/api/family");
  assert.deepEqual(r.people.sort(), ["Aunt", "Grandma"]);
});

test("Grandma: wrong answer, right answer, VIP Wi-Fi instantly, Netflix needs the host", async () => {
  const grandma = phone();
  assert.equal((await grandma("POST", "/api/family/claim", { name: "Grandma", answer: "rex" })).result, "wrong");
  assert.equal((await grandma("POST", "/api/family/claim", { name: "Grandma", answer: " biscuit! " })).result, "ok");
  let me = await grandma("GET", "/api/me");
  assert.equal(me.kind, "family");
  assert.equal(item(me, "NETFLIX").value, undefined, "no value before delivery");
  assert.equal((await grandma("POST", "/api/request", { item: "VIP_WIFI" })).status, "delivered");
  assert.equal((await grandma("POST", "/api/request", { item: "NETFLIX" })).status, "pending_host");
  assert.equal((await grandma("POST", "/api/request", { item: "DOOR" })).status, "denied", "not in her stocking");
  me = await grandma("GET", "/api/me");
  assert.equal(item(me, "VIP_WIFI").value, "vip-1");

  const host = await phone()("GET", `/api/host?key=${KEY}`);
  const req = host.pending.find((p) => p.item === "NETFLIX");
  assert.ok(req);
  assert.ok((await phone()("POST", `/api/host/approve?key=${KEY}`, { id: req.id, approve: true })).ok);
  me = await grandma("GET", "/api/me");
  assert.equal(item(me, "NETFLIX").value, "nf-1");
  globalThis.grandma = grandma;
});

test("a second phone that knows the answer is blocked, and Grandma can block it", async () => {
  const aunt = phone();
  const r = await aunt("POST", "/api/family/claim", { name: "Grandma", answer: "Biscuit" });
  assert.equal(r.result, "already_claimed");
  assert.equal((await aunt("GET", "/api/me")).kind, "none", "the impostor gets nothing");
  const me = await globalThis.grandma("GET", "/api/me");
  assert.equal(me.alerts.length, 1);
  assert.ok((await globalThis.grandma("POST", `/api/alerts/${me.alerts[0].id}`, { action: "block" })).ok);
  assert.equal((await aunt("POST", "/api/family/claim", { name: "Grandma", answer: "Biscuit" })).result, "locked");
  const tv = await phone()("GET", `/api/tv?key=${KEY}`);
  assert.ok(tv.grinchAttempts >= 1);
  assert.equal(tv.secretsSeenByAI, 0);
});

test("'That wasn't me!': the host approves, the first phone is revoked and passwords rotate", async () => {
  const realGrandma = phone();
  const r = await realGrandma("POST", "/api/family/claim", { name: "Grandma", answer: "Biscuit" });
  assert.equal(r.result, "already_claimed");
  assert.equal((await realGrandma("POST", "/api/family/contest", { attemptId: r.attemptId })).result, "pending_host");
  const host = await phone()("GET", `/api/host?key=${KEY}`);
  const contest = host.pending.find((p) => p.item === "That wasn't me!");
  await phone()("POST", `/api/host/approve?key=${KEY}`, { id: contest.id, approve: true });
  assert.equal((await globalThis.grandma("GET", "/api/me")).revoked, true, "old phone is out");
  assert.notEqual(houseValue("WIFI_VIP"), "vip-1", "VIP Wi-Fi rotated");
  assert.notEqual(houseValue("NETFLIX"), "nf-1", "Netflix rotated");
  const me = await realGrandma("GET", "/api/me");
  globalThis.realGrandma = realGrandma;
  assert.equal(me.person, "Grandma");
  assert.equal(item(me, "VIP_WIFI").value, houseValue("WIFI_VIP"), "she sees the new value");
});

test("strangers: regular Wi-Fi at most on their own, the door needs the host, VIP never", async () => {
  const plumber = phone();
  assert.ok((await plumber("POST", "/api/guest/start", { name: "Plumber" })).ok);
  assert.equal((await plumber("POST", "/api/request", { item: "REGULAR_WIFI" })).status, "delivered");
  assert.equal((await plumber("POST", "/api/request", { item: "VIP_WIFI" })).status, "denied");
  assert.equal((await plumber("POST", "/api/request", { item: "DOOR" })).status, "pending_host");
  assert.equal((await plumber("POST", "/api/request", { item: "__proto__" })).status, 400);
  const me = await plumber("GET", "/api/me");
  assert.equal(item(me, "REGULAR_WIFI").value, houseValue("WIFI_REGULAR"));
  assert.equal(item(me, "DOOR").value, undefined);
});

test("a phone that guesses wrong 3 times is locked out, and the real person can unlock it", async () => {
  const guesser = phone();
  for (let i = 0; i < 3; i++) assert.equal((await guesser("POST", "/api/family/claim", { name: "Grandma", answer: "nope" })).result, "wrong");
  assert.equal((await guesser("POST", "/api/family/claim", { name: "Grandma", answer: "Biscuit" })).result, "locked");
  const me = await globalThis.realGrandma("GET", "/api/me");
  const alert = me.alerts.find((a) => /locked out/.test(a.text));
  assert.ok(alert, "Grandma sees the lockout");
  assert.ok((await globalThis.realGrandma("POST", `/api/alerts/${alert.id}`, { action: "mine" })).ok);
  assert.equal((await guesser("POST", "/api/family/claim", { name: "Grandma", answer: "Biscuit" })).result, "already_claimed", "unlocked: now just a normal second claim");
});

test("a burst of parallel guesses can't slip past the per-person limit", async () => {
  const guesses = await Promise.all(Array.from({ length: 12 }, () => phone()("POST", "/api/family/claim", { name: "Aunt", answer: "wrong-guess" })));
  const wrong = guesses.filter((g) => g.result === "wrong").length;
  assert.ok(wrong <= 6, `only 6 guesses may be checked, got ${wrong}`);
  assert.equal((await phone()("POST", "/api/family/claim", { name: "Aunt", answer: "Lake Tahoe" })).result, "locked");
});

test("a __proto__ cookie can't corrupt the server", async () => {
  const res = await fetch(`${base}/api/guest/start`, { method: "POST", headers: { cookie: "nl_session=__proto__", "content-type": "application/json" }, body: "{}" });
  assert.equal(res.status, 200);
  assert.equal({}.kind, undefined, "Object.prototype untouched");
  assert.equal((await phone()("GET", "/api/family")).people.length, 2, "server still healthy");
});

test("host-only endpoints need the key", async () => {
  assert.equal((await phone()("GET", "/api/tv")).status, 403);
  assert.equal((await phone()("GET", "/api/host?key=nope")).status, 403);
  assert.equal((await phone()("POST", "/api/host/sweep")).status, 403);
});

test("Boxing Day sweep rotates everything and empties every stocking", async () => {
  const door = houseValue("DOOR_CODE");
  assert.ok((await phone()("POST", `/api/host/sweep?key=${KEY}`)).ok);
  assert.notEqual(houseValue("DOOR_CODE"), door);
  const me = await globalThis.grandma("GET", "/api/me");
  assert.equal(me.swept, true);
  assert.equal(me.items.length, 0);
});
