'use strict';
// Host page, "Santa's workshop ledger": approvals, the Boxing Day sweep and Tinsel's logbook. Polls /api/host every 3 s.
// Server text only reaches the page through textContent. The host key stays in the URL; nothing is stored.

const $ = (sel) => document.querySelector(sel);
const key = new URLSearchParams(location.search).get('key') || '';
const q = `?key=${encodeURIComponent(key)}`;
const ITEM = {
  VIP_WIFI: 'VIP Wi‑Fi', REGULAR_WIFI: 'Guest Wi‑Fi', PARTY_PLAYLIST: 'Party playlist', TV_PIN: 'TV & casting PIN', NETFLIX: 'Netflix',
  DISNEY_PLUS: 'Disney+', PARKING: 'Parking gate code', GARAGE: 'Garage code', DOOR: 'Front door code', ALARM: 'Alarm code', PRESENT_CLOSET: 'Present closet',
};
// Server strings carry emoji; the ledger is ink only.
const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu;
const clean = (t) => String(t ?? '').replace(EMOJI, '').replace(/\s{2,}/g, ' ').trim();
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
// A backgrounded tab may never finish an animation; never let that stall a decision.
const settle = (a) => Promise.race([a.finished.catch(() => {}), sleep(a.effect.getTiming().duration + 120)]);

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function icon(id) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#${id}`);
  svg.append(use);
  return svg;
}
function timeOf(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

async function api(path, body) {
  const opts = body === undefined
    ? { headers: { Accept: 'application/json' } }
    : { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) };
  const res = await fetch(path, { ...opts, credentials: 'same-origin', cache: 'no-store' });
  if (!res.ok) throw Object.assign(new Error(`Request failed (${res.status})`), { status: res.status });
  return res.json();
}

let toastTimer;
function say(text) {
  const t = $('#toast');
  clearTimeout(toastTimer);
  t.textContent = text;
  t.classList.remove('show');
  void t.offsetWidth; // replay the entrance for back-to-back messages
  t.classList.add('show');
  toastTimer = setTimeout(() => t.classList.remove('show'), 4500);
}

function message(kind, text, sub) {
  const m = $('#host-msg');
  document.body.classList.toggle('locked', kind === 'locked');
  m.hidden = !kind;
  m.className = `pinned ${kind === 'soft' ? 'soft' : ''}`;
  m.replaceChildren(...(kind ? [text, ...(sub ? [el('small', '', sub)] : [])] : []));
}

// ---------- pending approvals ----------
const numbers = new Map(); // id -> entry number, stable across polls
let nextNo = 1;
let loaded = false;

function describe(p) {
  if (Object.hasOwn(ITEM, p.item)) return ['asks for', ITEM[p.item]];
  if (p.item) return ['says', `“${clean(p.item)}”`];
  return ['needs', 'your OK'];
}

function entryEl(p) {
  if (!numbers.has(p.id)) numbers.set(p.id, nextNo++);
  const who = clean(p.who) || 'Someone';
  const [verb, what] = describe(p);
  const li = el('li', 'entry');
  li._id = p.id;
  const meta = el('p', 'entry-meta');
  const time = el('time', '', timeOf(p.at));
  if (time.textContent) time.dateTime = String(p.at);
  meta.append(el('span', '', `No. ${String(numbers.get(p.id)).padStart(3, '0')}`), time);
  const line = el('p', 'what');
  line.append(el('span', 'label', verb), el('strong', '', what));
  const actions = el('div', 'actions');
  for (const approve of [true, false]) {
    const b = el('button', `btn ${approve ? 'btn-approve' : 'btn-deny'}`);
    b.type = 'button';
    b.dataset.fid = `${p.id}:${approve}`;
    b.setAttribute('aria-label', `${approve ? 'Approve' : 'Deny'}: ${who}, ${verb} ${what}`);
    b.append(icon(approve ? 'i-check' : 'i-cross'), approve ? 'Approve' : 'Deny');
    b.addEventListener('click', () => decide(li, p, approve));
    actions.append(b);
  }
  li.append(meta, el('p', 'who', who), line);
  if (p.reason) li.append(el('p', 'reason', `“${clean(p.reason)}”`));
  li.append(actions);
  return li;
}

function updateQuiet() {
  const n = $('#pending').children.length;
  $('#quiet').hidden = n > 0;
  const live = [...$('#pending').children].filter((li) => !li._resolving).length;
  $('#pending-count').hidden = live === 0;
  $('#pending-count').textContent = String(live);
}

function renderPending(pending) {
  const ol = $('#pending');
  const byId = new Map([...ol.children].map((li) => [li._id, li]));
  const fresh = [];
  const next = pending.map((p) => {
    let li = byId.get(p.id);
    if (!li) { li = entryEl(p); if (loaded) fresh.push(p); }
    byId.delete(p.id);
    return li;
  });
  // Settled elsewhere: drop it. Entries mid-stamp stay put until their own animation removes them.
  for (const li of byId.values()) if (!li._resolving) li.remove();
  // Insert without moving existing rows, so a focused button keeps its focus.
  let ref = ol.firstElementChild;
  for (const li of next) {
    while (ref && ref._resolving && ref !== li) ref = ref.nextElementSibling;
    if (li === ref) { ref = ref.nextElementSibling; continue; }
    ol.insertBefore(li, ref);
    if (loaded && !still()) li.animate([{ opacity: 0, transform: 'translateY(-14px) rotate(-1deg)' }, { opacity: 1, transform: 'none' }], { duration: 450, easing: 'cubic-bezier(.2,.9,.3,1.2)' });
  }
  updateQuiet();
  if (fresh.length) {
    $('#announce').textContent = fresh.map((p) => { const [verb, what] = describe(p); return `New request: ${clean(p.who) || 'Someone'} ${verb} ${what}.`; }).join(' ');
  }
}

async function stamp(li, approve) {
  const s = el('div', `stamp ${approve ? 'ok' : 'no'}`, approve ? 'Approved' : 'Denied');
  s.setAttribute('aria-hidden', 'true');
  li.append(s);
  li.classList.add('stamped');
  if (still()) { await sleep(1100); return; }
  await settle(s.animate([
    { opacity: 0, transform: 'translate(-50%, -50%) rotate(-18deg) scale(2.4)' },
    { opacity: 0.95, transform: 'translate(-50%, -50%) rotate(-8deg) scale(.93)', offset: 0.72 },
    { opacity: 0.9, transform: 'translate(-50%, -50%) rotate(-9deg) scale(1)' }], { duration: 360, easing: 'cubic-bezier(.55,0,.75,.35)', fill: 'forwards' }));
  li.animate([{ transform: 'none' }, { transform: 'translateY(3px) scale(.995)', offset: 0.35 }, { transform: 'none' }], { duration: 200 });
  await sleep(900);
  await settle(li.animate([
    { height: `${li.offsetHeight}px`, opacity: 1, marginBottom: '16px' },
    { height: '0px', opacity: 0, marginBottom: '0px', paddingTop: '0px', paddingBottom: '0px', borderTopWidth: '0px', borderBottomWidth: '0px' }],
  { duration: 420, easing: 'cubic-bezier(.6,0,.8,.4)', fill: 'forwards' }));
}

async function decide(li, p, approve) {
  if (li._resolving) return;
  const buttons = li.querySelectorAll('button');
  buttons.forEach((b) => { b.disabled = true; });
  let r;
  try {
    r = await api(`/api/host/approve${q}`, { id: p.id, approve });
  } catch {
    buttons.forEach((b) => { b.disabled = false; });
    say("That didn't go through. Please try again.");
    return;
  }
  li._resolving = true;
  updateQuiet();
  const who = clean(p.who) || 'them';
  say(r && r.ok === false ? 'That one was already settled.' : approve ? `Approved. Tinsel will tell ${who}.` : `Denied. Tinsel will let ${who} down gently.`);
  const hadFocus = li.contains(document.activeElement);
  await stamp(li, approve);
  // Keep keyboard users in the list: move on to the next entry, or back to the heading.
  const after = li.nextElementSibling || li.previousElementSibling;
  li.remove();
  updateQuiet();
  if (hadFocus || document.activeElement === document.body) {
    const target = after && !after._resolving ? after.querySelector('button:not(:disabled)') : null;
    (target || $('#pending-h')).focus({ preventScroll: !target });
  }
  load();
}

// ---------- audit log ----------
function badgeKind(action) {
  if (/approve|grant|deliver|ok|claim|unlock/i.test(action)) return 'ok';
  if (/deny|block|revoke|sweep|lock|wrong|second/i.test(action)) return 'no';
  if (/rotate|change/i.test(action)) return 'gold';
  return '';
}
function renderAudit(rows) {
  $('#audit').replaceChildren(...rows.map((raw) => {
    const a = typeof raw === 'object' && raw !== null ? raw : { detail: String(raw) };
    const tr = el('tr');
    const time = el('td', 't-time');
    const t = el('time', '', timeOf(a.at));
    if (t.textContent) t.dateTime = String(a.at);
    time.append(t);
    const action = clean(a.action).replace(/_/g, ' ');
    const act = el('td', 't-action');
    if (action) act.append(el('span', `badge ${badgeKind(action)}`, action));
    const detail = a.detail == null ? '' : typeof a.detail === 'string' ? clean(a.detail) : clean(JSON.stringify(a.detail));
    tr.append(time, el('td', 't-actor', clean(a.actor)), act, el('td', 't-detail', detail));
    return tr;
  }));
  $('#audit-empty').hidden = rows.length > 0;
}

// ---------- polling ----------
let lastPending = '';
let lastAudit = '';
let inflight = false;

async function load() {
  if (!key) { message('locked', 'This ledger is locked.', 'Open it with your host link.'); return; }
  if (inflight) return;
  inflight = true;
  let d;
  try {
    d = await api(`/api/host${q}`);
  } catch (e) {
    if (e.status === 401 || e.status === 403) message('locked', 'That host link doesn’t look right.', 'Check the link you were given, then try again.');
    else message('soft', 'Reconnecting to the North Pole…');
    return;
  } finally {
    inflight = false;
  }
  message(null);
  const pending = Array.isArray(d.pending) ? d.pending.filter((p) => p && p.id != null) : [];
  const audit = Array.isArray(d.audit) ? d.audit.slice(0, 50) : [];
  const pj = JSON.stringify(pending);
  if (pj !== lastPending) { lastPending = pj; renderPending(pending); }
  const aj = JSON.stringify(audit);
  if (aj !== lastAudit) { lastAudit = aj; renderAudit(audit); }
  loaded = true;
}

// ---------- Boxing Day sweep ----------
const dlg = $('#confirm');
$('#sweep').addEventListener('click', () => { dlg.returnValue = ''; dlg.showModal(); });
// showModal makes the page inert, but Tab can still leave for the browser chrome; keep it cycling between the two buttons.
dlg.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab') return;
  const [first, last] = [dlg.querySelector('button'), [...dlg.querySelectorAll('button')].pop()];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});
dlg.addEventListener('close', async () => {
  if (dlg.returnValue !== 'sweep') return;
  const btn = $('#sweep');
  btn.disabled = true;
  try {
    await api(`/api/host/sweep${q}`, {});
    say('Swept. Every password changed. See you next Christmas.');
  } catch {
    say("The sweep didn't go through. Please try again.");
  }
  btn.disabled = false;
  load();
});

$('#dateline').textContent = new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
load();
setInterval(load, 3000);
