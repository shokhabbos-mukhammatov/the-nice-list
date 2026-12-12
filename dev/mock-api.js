// Dev-only fake of docs/CONTRACT.md §3, so the pages in public/ can be clicked through without 1Password or Grok.
//   node dev/mock-api.js   →  http://localhost:8787   (TV: /tv.html?key=elf · host: /host.html?key=elf · tricks: /dev)
//   PUBLIC_DIR=public-v2 node dev/mock-api.js   serves public-v2/ instead of public/
// Family answers: Grandma → "biscuit", Grandpa → "gingerbread", Uncle Mike → "rusty", Mrs. Kim → "mochi" (see `family`). All values here are fake demo values.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomUUID, randomInt } from 'node:crypto';
import { join, normalize, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

// PUBLIC_DIR=public-v2 serves a redesign side by side with the live public/ folder.
const PUBLIC = fileURLToPath(new URL(`../${process.env.PUBLIC_DIR || 'public'}/`, import.meta.url));
const PORT = Number(process.env.PORT) || 8787;
const HOST_KEY = 'elf';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };

const ITEMS = {
  VIP_WIFI: { label: 'VIP Wi‑Fi', approval: 'never', stranger: 'never' },
  REGULAR_WIFI: { label: 'Guest Wi‑Fi', approval: 'never', stranger: 'auto' },
  PARTY_PLAYLIST: { label: 'Party playlist', approval: 'never', stranger: 'auto' },
  TV_PIN: { label: 'TV & casting PIN', approval: 'never', stranger: 'approval' },
  NETFLIX: { label: 'Netflix', approval: 'first', stranger: 'approval' },
  DISNEY_PLUS: { label: 'Disney+', approval: 'first', stranger: 'approval' },
  PARKING: { label: 'Parking gate code', approval: 'never', stranger: 'approval' },
  GARAGE: { label: 'Garage code', approval: 'first', stranger: 'approval' },
  DOOR: { label: 'Front door code', approval: 'always', stranger: 'approval' },
  ALARM: { label: 'Alarm code', approval: 'always', stranger: 'never' },
  PRESENT_CLOSET: { label: 'Present closet', approval: 'always', stranger: 'never' },
};
const house = {
  VIP_WIFI: 'Jingle-Holly-4242', REGULAR_WIFI: 'Candy-Comet-2026', PARTY_PLAYLIST: 'https://example.com/playlist/sleigh-ride',
  TV_PIN: '4417', NETFLIX: 'northpole@example.com / Sleigh!9', DISNEY_PLUS: 'elves@example.com / Snowy#Castle7',
  PARKING: '1225', GARAGE: '8086', DOOR: '2512', ALARM: '0614', PRESENT_CLOSET: 'Key in the blue teapot, top shelf',
};
const NUMERIC = new Set(['TV_PIN', 'PARKING', 'GARAGE', 'DOOR', 'ALARM']);
// Fake demo answers only.
const family = {
  Grandma: { question: 'What did Grandpa call his dog?', answer: 'biscuit', allow: ['VIP_WIFI', 'NETFLIX', 'DOOR', 'TV_PIN', 'PRESENT_CLOSET'] },
  Grandpa: { question: 'What did Grandma bake every Christmas Eve?', answer: 'gingerbread', allow: ['VIP_WIFI', 'GARAGE', 'DOOR', 'ALARM'] },
  'Sister Sarah': { question: 'Which song did we always sing on Christmas road trips?', answer: 'jingle bell rock', allow: ['VIP_WIFI', 'PARTY_PLAYLIST', 'DISNEY_PLUS'] },
  Aunt: { question: 'Where did we spend Christmas 2019?', answer: 'lake cabin', allow: ['VIP_WIFI', 'PARKING'] },
  'Uncle Mike': { question: 'What was the name of your first car?', answer: 'rusty', allow: ['VIP_WIFI', 'GARAGE', 'PARKING', 'NETFLIX', 'TV_PIN'] },
  'Cousin Lily': { question: 'What did we name the snowman in 2018?', answer: 'sir frostington', allow: ['VIP_WIFI'] },
  Alex: { question: 'Where did we first meet?', answer: 'the bookshop', allow: ['REGULAR_WIFI', 'PARTY_PLAYLIST'] },
  'Mrs. Kim': { question: "What's the name of the cat you feed when we travel?", answer: 'mochi', allow: ['DOOR', 'ALARM', 'VIP_WIFI'] },
};

const sessions = new Map(); // sid -> { kind, person, revoked, swept, tries, grants: {KEY: status}, chat, blocked: [] }
const claims = new Map(); // person -> [sid]
const alerts = new Map(); // person -> [{ id, at, text, actions, attemptId }]
const attempts = new Map(); // attemptId -> { person, sid }
const approvedBefore = new Set(); // `${person}:${item}`
const pending = new Map(); // id -> { who, item, reason, at, sid, person?, attemptId? }
const streams = new Map(); // sid -> Set<res>
const recent = [];
const audit = [];
let grinch = 0;

const now = () => new Date().toISOString();
const id = () => randomUUID().slice(0, 8);
const log = (text, action = 'event') => {
  recent.unshift({ at: now(), text });
  audit.unshift({ at: now(), actor: 'server', action, detail: text });
  recent.length = Math.min(recent.length, 20);
};
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const WORDS = ['Jingle', 'Tinsel', 'Snowy', 'Holly', 'Comet', 'Cocoa', 'Frosty', 'Sleigh', 'Gingerbread'];
const fresh = (k) => (NUMERIC.has(k) ? String(randomInt(1000, 10000)) : `${WORDS[randomInt(WORDS.length)]}-${WORDS[randomInt(WORDS.length)]}-${randomInt(1000, 10000)}`);
const rotate = (keys) => keys.forEach((k) => { house[k] = fresh(k); });

function me(sid) {
  const s = sessions.get(sid);
  if (!s) return { kind: 'none', revoked: false, swept: false, items: [], alerts: [], chat: [] };
  const base = { kind: s.kind, person: s.person, revoked: s.revoked, swept: s.swept, items: [], alerts: [], chat: [] };
  if (s.revoked || s.swept || s.kind === 'none') return base;
  const keys = s.kind === 'family' ? family[s.person].allow : Object.keys(s.grants);
  base.items = keys.map((key) => {
    const status = s.grants[key] || 'available';
    return { key, label: ITEMS[key].label, status, ...(status === 'delivered' && { value: house[key] }) };
  });
  if (s.kind === 'family') base.alerts = (alerts.get(s.person) || []).map(({ attemptId, ...a }) => a);
  else base.chat = s.chat;
  return base;
}

function push(sid) {
  for (const res of streams.get(sid) || []) {
    if (sessions.get(sid)?.revoked) res.write('event: revoked\ndata: {}\n\n');
    res.write(`event: me\ndata: ${JSON.stringify(me(sid))}\n\n`);
  }
}
const pushAll = () => [...streams.keys()].forEach(push);

// Family members of one person share grants, like the real server's per-person key.
function grantsFor(s) {
  if (s.kind !== 'family') return [s.grants];
  return (claims.get(s.person) || []).map((x) => sessions.get(x).grants);
}
function setGrant(s, item, status) { for (const g of grantsFor(s)) g[item] = status; }

function decide(s, item) {
  const rule = ITEMS[item];
  if (s.kind === 'family') {
    if (!family[s.person].allow.includes(item)) return 'denied';
    if (rule.approval === 'never' || (rule.approval === 'first' && approvedBefore.has(`${s.person}:${item}`))) return 'deliver';
    return 'needs_approval';
  }
  return rule.stranger === 'never' ? 'denied' : rule.stranger === 'auto' ? 'deliver' : 'needs_approval';
}

function request(sid, item, reason) {
  const s = sessions.get(sid);
  const d = decide(s, item);
  if (d === 'deliver') { setGrant(s, item, 'delivered'); log(`🎁 ${s.person} got ${ITEMS[item].label}`); }
  if (d === 'denied') { setGrant(s, item, 'denied'); }
  if (d === 'needs_approval' && s.grants[item] !== 'pending_host') {
    setGrant(s, item, 'pending_host');
    pending.set(id(), { who: s.person, item, reason, at: now(), sid, person: s.kind === 'family' ? s.person : null });
    log(`🔔 ${s.person} asked for ${ITEMS[item].label}`);
  }
  (s.kind === 'family' ? claims.get(s.person) : [sid]).forEach(push);
  return { status: d === 'deliver' ? 'delivered' : d === 'denied' ? 'denied' : 'pending_host', ...(d === 'denied' && { reason: 'That one is family-only.' }) };
}

function tinselReplies(sid, text) {
  const s = sessions.get(sid);
  if (!s || s.swept || s.revoked) return;
  const wifi = /wi-?fi|internet/i.test(text);
  const more = /door|netflix|code/i.test(text);
  s.chat.push({ from: 'tinsel', at: now(), text: wifi ? "Let me check the list… twice! 📜 Here's the guest Wi‑Fi. 🎄" : more ? "Ooh, that one needs the host's OK. Let me ask! ⏳" : 'Ho ho! What do you need: Wi‑Fi, or something else? 🎁' });
  if (wifi) request(sid, 'REGULAR_WIFI', text);
  if (more) request(sid, /netflix/i.test(text) ? 'NETFLIX' : 'DOOR', text);
  push(sid);
}

function sweep() {
  rotate(Object.keys(ITEMS));
  for (const s of sessions.values()) s.swept = true;
  for (const m of [claims, alerts, attempts, pending]) m.clear();
  approvedBefore.clear();
  log('🧹 Boxing Day sweep! Every password changed. See you next Christmas 🎄', 'sweep');
  pushAll();
}

function revoke(person, keepSid) {
  const bad = (claims.get(person) || []).filter((x) => x !== keepSid);
  for (const x of bad) { sessions.get(x).revoked = true; push(x); }
  const seen = Object.entries(sessions.get(bad[0])?.grants || {}).filter(([, v]) => v === 'delivered').map(([k]) => k);
  rotate(seen);
  return seen;
}

// ---------- HTTP ----------
function send(res, code, payload) {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(payload));
}
async function body(req) {
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 10_000) throw Object.assign(new Error('too big'), { code: 413 }); }
  try { return raw ? JSON.parse(raw) : {}; } catch { throw Object.assign(new Error('bad json'), { code: 400 }); }
}
function session(req, res, create = false) {
  let sid = /(?:^|;\s*)nl_session=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
  if (sid && !sessions.has(sid)) sid = undefined;
  if (!sid && create) {
    sid = randomUUID();
    sessions.set(sid, { kind: 'none', person: null, revoked: false, swept: false, tries: 3, grants: {}, chat: [], blocked: [] });
    res.setHeader('set-cookie', `nl_session=${sid}; HttpOnly; SameSite=Lax; Path=/`);
  }
  return { sid, s: sessions.get(sid) };
}
const hostOk = (url) => url.searchParams.get('key') === HOST_KEY;

const routes = {
  'GET /api/family': () => ({ people: Object.keys(family) }),
  'GET /api/family/question': ({ url }) => {
    const p = family[url.searchParams.get('name')];
    return p ? { question: p.question } : [404, { error: 'not on the list' }];
  },
  'POST /api/family/claim': async ({ req, res }) => {
    const { name, answer } = await body(req);
    const { sid, s } = session(req, res, true);
    const p = family[name];
    if (!p) return [404, { error: 'not on the list' }];
    if (s.kind === 'family' && s.person === name && !s.revoked) return { result: 'ok' };
    if (s.blocked.includes(name) || s.tries <= 0) return { result: 'locked' };
    if (norm(answer) !== p.answer) {
      s.tries--; grinch++;
      log(`😈 Wrong answer for ${name}`);
      return s.tries > 0 ? { result: 'wrong', triesLeft: s.tries } : { result: 'locked' };
    }
    if (!claims.get(name)?.length) {
      claims.set(name, [sid]);
      Object.assign(s, { kind: 'family', person: name });
      for (const k of p.allow) if (ITEMS[k].approval === 'never') s.grants[k] = 'delivered';
      log(`🧦 ${name}'s stocking opened`);
      return { result: 'ok' };
    }
    const attemptId = id();
    attempts.set(attemptId, { person: name, sid });
    const at = new Date();
    (alerts.get(name) || alerts.set(name, []).get(name)).push({ id: id(), at: at.toISOString(), text: `Someone tried to be you at ${at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`, actions: ['mine', 'block'], attemptId });
    grinch++;
    log(`😈 Someone else tried to be ${name}!`);
    claims.get(name).forEach(push);
    return { result: 'already_claimed', attemptId };
  },
  'POST /api/family/contest': async ({ req, res }) => {
    const { attemptId } = await body(req);
    const { sid } = session(req, res, true);
    const a = attempts.get(attemptId);
    if (!a || a.sid !== sid) return [404, { error: 'no such attempt' }];
    pending.set(id(), { who: `${a.person} (new phone)`, item: "That wasn't me!", reason: 'says the first phone was an impostor', at: now(), sid, person: a.person, attemptId });
    log(`🆘 ${a.person} says "That wasn't me!"`);
    return { result: 'pending_host' };
  },
  'POST /api/alerts/:id': async ({ req, res, param }) => {
    const { action } = await body(req);
    const { s } = session(req, res);
    if (!s || s.kind !== 'family') return [403, { error: 'not yours' }];
    const list = alerts.get(s.person) || [];
    const i = list.findIndex((x) => x.id === param);
    if (i < 0) return [404, { error: 'no such alert' }];
    const [alert] = list.splice(i, 1);
    const attempt = attempts.get(alert.attemptId);
    if (action === 'mine' && attempt) {
      claims.get(s.person).push(attempt.sid);
      Object.assign(sessions.get(attempt.sid), { kind: 'family', person: s.person, grants: { ...s.grants } });
      log(`📱 ${s.person} added a new phone`);
      push(attempt.sid);
    } else if (action === 'block' && attempt) {
      sessions.get(attempt.sid).blocked.push(s.person);
      log(`🚫 ${s.person} blocked an impostor`);
    }
    claims.get(s.person).forEach(push);
    return { ok: true };
  },
  'POST /api/guest/start': async ({ req, res }) => {
    const { name } = await body(req);
    const { s } = session(req, res, true);
    if (s.kind !== 'guest') {
      const guestName = String(name || 'Guest').slice(0, 40);
      Object.assign(s, { kind: 'guest', person: guestName, chat: [{ from: 'tinsel', at: now(), text: `Welcome to the North Pole, ${guestName}! 🎄 I'm Tinsel. What can I help you with?` }] });
      log(`👋 ${guestName} arrived`);
    }
    return { ok: true };
  },
  'POST /api/guest/message': async ({ req, res }) => {
    const { text } = await body(req);
    const { sid, s } = session(req, res);
    if (!s || s.kind !== 'guest' || s.revoked || s.swept) return [403, { error: 'start first' }];
    const msg = String(text || '').slice(0, 500);
    s.chat.push({ from: 'guest', text: msg, at: now() });
    push(sid);
    setTimeout(() => tinselReplies(sid, msg), 2500); // pretend Grok is thinking
    return { ok: true };
  },
  'GET /api/me': ({ req, res }) => me(session(req, res).sid),
  'POST /api/request': async ({ req, res }) => {
    const { item } = await body(req);
    const { sid, s } = session(req, res);
    if (!s || s.revoked || s.swept || s.kind === 'none') return [403, { error: 'who are you?' }];
    if (!Object.hasOwn(ITEMS, item)) return [400, { error: 'unknown item' }];
    return request(sid, item, 'asked on the Front Desk');
  },
  'GET /api/tv': ({ url }) => (hostOk(url)
    ? { grinchAttempts: grinch, secretsSeenByAI: 0, router: { vip: house.VIP_WIFI, regular: house.REGULAR_WIFI }, recent }
    : [403, { error: 'key' }]),
  'GET /api/host': ({ url }) => (hostOk(url)
    ? { pending: [...pending].map(([pid, p]) => ({ id: pid, who: p.who, item: p.item, reason: p.reason, at: p.at })), audit: audit.slice(0, 50) }
    : [403, { error: 'key' }]),
  'POST /api/host/approve': async ({ req, url }) => {
    if (!hostOk(url)) return [403, { error: 'key' }];
    const { id: pid, approve } = await body(req);
    const p = pending.get(pid);
    if (!p) return { ok: false };
    pending.delete(pid);
    const s = sessions.get(p.sid);
    if (p.attemptId) {
      if (approve) {
        const seen = revoke(p.person, p.sid);
        claims.set(p.person, [p.sid]);
        alerts.delete(p.person);
        Object.assign(s, { kind: 'family', person: p.person, grants: {} });
        for (const k of family[p.person].allow) if (ITEMS[k].approval === 'never') s.grants[k] = 'delivered';
        grinch++;
        log(`🔄 ${p.person} took the stocking back. ${seen.length} password(s) changed!`);
        pushAll();
      } else log(`❌ Host kept ${p.person}'s stocking with the first phone`);
      return { ok: true };
    }
    setGrant(s, p.item, approve ? 'delivered' : 'denied');
    if (approve && p.person) approvedBefore.add(`${p.person}:${p.item}`);
    log(`${approve ? '✅' : '❌'} Host ${approve ? 'approved' : 'declined'} ${ITEMS[p.item].label} for ${p.who}`, 'approve');
    (p.person ? claims.get(p.person) || [] : [p.sid]).forEach(push);
    return { ok: true };
  },
  'POST /api/host/sweep': ({ url }) => (hostOk(url) ? (sweep(), { ok: true }) : [403, { error: 'key' }]),
};

// Demo tricks the real Grok/host would trigger. POST forms from GET /dev.
const tricks = {
  alert: () => {
    for (const [person, sids] of claims) {
      const at = new Date();
      (alerts.get(person) || alerts.set(person, []).get(person)).push({ id: id(), at: at.toISOString(), text: `Someone tried to be you at ${at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`, actions: ['mine', 'block'] });
      grinch++;
      sids.forEach(push);
    }
  },
  revoke: () => { for (const person of claims.keys()) { revoke(person, null); claims.delete(person); } log('🎄 Host revoked every family phone'); pushAll(); },
  rotate: () => { rotate(['VIP_WIFI', 'REGULAR_WIFI']); log('🔄 Wi‑Fi passwords changed'); pushAll(); },
  sweep,
};
const DEV_PAGE = `<!doctype html><meta name="viewport" content="width=device-width"><title>Mock tricks</title>
<h1>Mock tricks</h1><p>Guest: <a href="/">/</a> · TV: <a href="/tv.html?key=${HOST_KEY}">tv</a> · Host: <a href="/host.html?key=${HOST_KEY}">host</a></p>
${Object.keys(tricks).map((t) => `<form method="post" action="/dev/${t}"><button>${t}</button></form>`).join('')}`;

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/api/events') {
      const { sid } = session(req, res);
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write(`event: me\ndata: ${JSON.stringify(me(sid))}\n\n`);
      if (!sid) return res.end();
      if (!streams.has(sid)) streams.set(sid, new Set());
      streams.get(sid).add(res);
      const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
      req.on('close', () => { clearInterval(ping); streams.get(sid)?.delete(res); });
      return;
    }
    if (url.pathname.startsWith('/api/')) {
      const alertMatch = url.pathname.match(/^\/api\/alerts\/([\w-]+)$/);
      const handler = routes[alertMatch ? `${req.method} /api/alerts/:id` : `${req.method} ${url.pathname}`];
      if (!handler) return send(res, 404, { error: 'not found' });
      const out = await handler({ req, res, url, param: alertMatch?.[1] });
      return Array.isArray(out) ? send(res, out[0], out[1]) : send(res, 200, out);
    }
    if (url.pathname === '/dev') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(DEV_PAGE); }
    const name = url.pathname.replace(/^\/dev\//, '');
    const trick = req.method === 'POST' && Object.hasOwn(tricks, name) && tricks[name];
    if (trick) { trick(); res.writeHead(303, { location: '/dev' }); return res.end(); }
    const rel = normalize(decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)).replace(/^([/\\])+/, '');
    const file = join(PUBLIC, rel);
    if (!file.startsWith(PUBLIC)) return send(res, 403, { error: 'nope' });
    const data = await readFile(file).catch(() => null);
    if (!data) return send(res, 404, { error: 'not found' });
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch (e) {
    if (!res.headersSent) send(res, e.code === 413 || e.code === 400 ? e.code : 500, { error: 'Tinsel dropped a candy cane.' });
  }
});

server.listen(PORT, () => console.log(`Mock North Pole on http://localhost:${PORT}  ·  TV /tv.html?key=${HOST_KEY}  ·  host /host.html?key=${HOST_KEY}  ·  tricks /dev`));
