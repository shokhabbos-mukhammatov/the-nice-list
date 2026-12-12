'use strict';
// The guest page. Security rule: a secret value only ever comes from this phone's own /api/me
// (or its live update), lives in memory, and is never put in a URL, in storage, or in the console.

const ACTION_LABELS = { mine: 'That was me, new phone 📱', block: 'Block them 🚫' };
const EMOJI = /^(\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic})*)\s*/u;

let me = { kind: 'none', items: [], alerts: [], chat: [] };
let view = null;
let picked = null; // family name being claimed
let attemptId = null; // blocked claim, for "That wasn't me!"
let busyNow = false;
let stream = null;
let chatShown = 0;
const revealed = new Set(); // item keys the guest unwrapped (keys only)
const flashing = new Set(); // item keys whose value just changed

// ---------- views ----------
function show(next) {
  if (next === view) return;
  const prev = view;
  view = next;
  for (const s of document.querySelectorAll('[data-view]')) s.hidden = s.dataset.view !== next;
  document.body.classList.toggle('dark', next === 'revoked');
  if (prev && prev !== 'loading') { const hd = $(`[data-view="${next}"] [tabindex="-1"]`); if (hd) hd.focus(); }
}

function checking(text) {
  const el = $('#tpl-checking').content.firstElementChild.cloneNode(true);
  el.querySelector('p').textContent = text;
  return el;
}

function render() {
  if (me.revoked) return show('revoked');
  if (me.swept) return show('swept');
  if (me.kind === 'family') { renderStocking(); return show('stocking'); }
  if (me.kind === 'guest') { renderGuest(); return show('chat'); }
  if (!view || ['loading', 'stocking', 'chat', 'revoked', 'swept'].includes(view)) show('welcome');
}

function rerender(fid) {
  render();
  const el = fid && document.querySelector(`[data-fid="${CSS.escape(fid)}"]`);
  if (el) el.focus();
}

function itemEl(it) {
  const k = it.key;
  const label = String(it.label || k);
  const m = label.match(EMOJI);
  const icon = m ? m[1] : '🎁';
  const name = m ? label.slice(m[0].length) : label;
  let body;
  switch (it.status) {
    case 'delivered':
      body = revealed.has(k)
        ? [h('code', { class: 'secret' }, it.value == null ? '' : String(it.value)),
          h('div', { class: 'row' },
            h('button', { type: 'button', class: 'btn gold small', 'data-fid': `${k}:copy`, onclick: (e) => copy(it, e.currentTarget) }, 'Copy 📋'),
            h('button', { type: 'button', class: 'btn ghost small', 'data-fid': `${k}:hide`, onclick: () => { revealed.delete(k); rerender(`${k}:open`); } }, 'Hide'))]
        : [h('p', { class: 'note' }, 'Wrapped and waiting for you.'),
          h('button', { type: 'button', class: 'btn gold small', 'data-fid': `${k}:open`, onclick: () => { revealed.add(k); rerender(`${k}:copy`); } }, 'Tap to unwrap 🎁')];
      break;
    case 'pending_host':
      body = [checking('Tinsel is asking the host…')];
      break;
    case 'available':
      body = [h('button', { type: 'button', class: 'btn red small', 'data-fid': `${k}:ask`, onclick: () => ask(it) }, 'Ask Tinsel 🔔')];
      break;
    case 'denied':
      body = [h('p', { class: 'note' }, 'Not this time. The host kept this one wrapped 🎀')];
      break;
    default: // locked
      body = [h('p', { class: 'note' }, 'Not on your list this year 🔒')];
  }
  return h('li', { class: `ornament ${it.status}${flashing.has(k) ? ' flash' : ''}` },
    h('span', { class: 'bauble', 'aria-hidden': 'true' }, icon),
    h('div', {}, h('h3', {}, name), body));
}

function tipDone() {
  try { return localStorage.getItem('nl_tip') === 'done'; } catch { return false; }
}

function renderStocking() {
  $('#s-name').textContent = me.person || 'Your';
  keepFocus(() => {
    $('#alerts').replaceChildren(...(me.alerts || []).map((a) => h('div', { class: 'alert' },
      h('p', {}, `⚠️ ${a.text}`),
      h('div', { class: 'row' }, (a.actions || []).map((act) => h('button', {
        type: 'button',
        class: `btn small ${act === 'block' ? 'red' : 'green'}`,
        'data-fid': `${a.id}:${act}`,
        onclick: () => alertAction(a.id, act),
      }, ACTION_LABELS[act] || act))))));
    const items = me.items || [];
    $('#items').replaceChildren(...(items.length
      ? items.map(itemEl)
      : [h('li', { class: 'note' }, 'Your stocking is empty for now 🧦')]));
  });
  $('#tip').hidden = tipDone();
  if (flashing.size) setTimeout(() => flashing.clear(), 3500);
}

function renderGuest() {
  keepFocus(() => {
    const gifts = (me.items || []).filter((i) => ['delivered', 'pending_host', 'denied'].includes(i.status));
    $('#guest-items').replaceChildren(...gifts.map(itemEl));
  });
  const chat = me.chat || [];
  const log = $('#chat');
  if (chat.length < chatShown) { log.replaceChildren(); chatShown = 0; }
  for (const msg of chat.slice(chatShown)) {
    const mine = msg.from === 'guest';
    log.append(h('li', { class: `bubble-msg ${mine ? 'from-guest' : 'from-tinsel'}` },
      h('span', { class: 'who' }, mine ? 'You' : '🧝 Tinsel'), String(msg.text || '')));
  }
  const grew = chat.length > chatShown;
  chatShown = chat.length;
  const waiting = chat.length > 0 && chat[chat.length - 1].from === 'guest';
  const box = $('#chat-wait');
  if (waiting !== Boolean(box.firstChild)) box.replaceChildren(...(waiting ? [checking('Checking the list… twice')] : []));
  if (grew) (box.firstChild || log.lastElementChild).scrollIntoView({ block: 'nearest' });
  if (flashing.size) setTimeout(() => flashing.clear(), 3500);
}

// ---------- state ----------
function applyMe(next) {
  if (!next || typeof next !== 'object') return;
  const before = new Map((me.items || []).map((i) => [i.key, i]));
  for (const it of next.items || []) {
    const was = before.get(it.key);
    if (it.status !== 'delivered' || !was) continue;
    if (was.status !== 'delivered') say(`${it.label} is in your stocking! 🎁`);
    else if (was.value !== it.value) { flashing.add(it.key); say(`${it.label} was just changed. Here's the new one ✨`); }
  }
  const seen = new Set((me.alerts || []).map((a) => a.id));
  const fresh = (next.alerts || []).find((a) => !seen.has(a.id));
  if (fresh && view) say(`⚠️ ${fresh.text}`);
  me = next;
  render();
}

async function refresh() {
  try { applyMe(await api('/api/me')); } catch { /* next poll or live update will catch up */ }
}

// Live updates. Only opened once this phone has a session (the cookie arrives with the first POST).
function listen() {
  if (stream || !window.EventSource) return;
  stream = new EventSource('/api/events');
  stream.addEventListener('me', (e) => { try { applyMe(JSON.parse(e.data)); } catch { /* ignore a garbled update */ } });
  stream.addEventListener('revoked', () => applyMe({ ...me, revoked: true }));
}

// Runs fn with Tinsel's "checking the list… twice" overlay (shown only if it takes a moment).
async function busy(text, fn) {
  if (busyNow) return undefined;
  busyNow = true;
  const t = setTimeout(() => { $('#wait-text').textContent = text; $('#wait').hidden = false; }, 300);
  try {
    return await fn();
  } catch {
    say('Oh dear, a snowdrift got in the way. Please try again ❄️');
    return undefined;
  } finally {
    clearTimeout(t);
    $('#wait').hidden = true;
    busyNow = false;
  }
}

// ---------- actions ----------
async function copy(it, btn) {
  try {
    await navigator.clipboard.writeText(String(it.value));
    say('Copied! 📋 Paste it where you need it.');
  } catch {
    const code = btn.closest('li').querySelector('code');
    if (code) getSelection().selectAllChildren(code);
    say('Selected. Press and hold to copy it.');
  }
}

async function ask(it) {
  const r = await busy('Checking the list… twice', () => api('/api/request', { item: it.key }));
  if (!r) return;
  if (r.status === 'denied') say(r.reason ? `Tinsel says: ${r.reason}` : 'Tinsel says that one is not on your list.');
  else if (r.status === 'pending_host') say('Tinsel is asking the host…');
  await refresh();
}

async function alertAction(id, action) {
  const r = await busy('Telling Tinsel…', () => api(`/api/alerts/${encodeURIComponent(id)}`, { action }));
  if (!r) return;
  say(action === 'block' ? 'Blocked! They are on the naughty list now 😈' : 'Got it. Welcome back, new phone 📱');
  await refresh();
}

async function openFamily() {
  const r = await busy('Unrolling the list…', () => api('/api/family'));
  if (!r) return;
  const people = Array.isArray(r.people) ? r.people : [];
  $('#people').replaceChildren(...(people.length
    ? people.map((name) => h('button', { type: 'button', class: 'btn green big', onclick: () => pick(String(name)) }, String(name)))
    : [h('p', {}, 'The list is empty! Ask the host to add you 📜')]));
  show('family');
}

async function pick(name) {
  const r = await busy('Finding your page…', () => api(`/api/family/question?name=${encodeURIComponent(name)}`));
  if (!r) return;
  picked = name;
  $('#q-name').textContent = name;
  $('#q-text').textContent = r.question || 'What is your secret answer?';
  $('#answer').value = '';
  $('#q-msg').textContent = '';
  show('question');
  $('#answer').focus();
}

function triesText(n) {
  if (n === 1) return 'One more try 🎄';
  return typeof n === 'number' ? `${n} tries left.` : 'Try again?';
}

$('#answer-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('#answer');
  const r = await busy('Checking the list… twice', () => api('/api/family/claim', { name: picked, answer: input.value }));
  if (!r) return;
  listen();
  const msg = $('#q-msg');
  if (r.result === 'wrong') {
    msg.textContent = `Hmm, that's not on my list… ${triesText(r.triesLeft)}`;
    msg.classList.remove('shake');
    void msg.offsetWidth; // restart the wiggle
    msg.classList.add('shake');
    input.select();
    return;
  }
  input.value = '';
  if (r.result === 'ok') {
    await refresh();
  } else if (r.result === 'already_claimed') {
    attemptId = r.attemptId;
    $('#c-name').textContent = picked;
    $('#contest-area').replaceChildren(contestBtn);
    show('claimed');
  } else if (r.result === 'locked') {
    show('locked');
  }
});

const contestBtn = $('#contest');
contestBtn.addEventListener('click', async () => {
  const r = await busy('Telling Tinsel…', () => api('/api/family/contest', { attemptId }));
  if (!r) return;
  listen();
  $('#contest-area').replaceChildren(checking('Tinsel is asking the host…'));
  say('Tinsel is asking the host…');
});

$('#guest-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('#guest-name').value.trim();
  const r = await busy('Fetching Tinsel…', () => api('/api/guest/start', name ? { name } : {}));
  if (!r) return;
  listen();
  await refresh();
});

$('#chat-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('#chat-text');
  const btn = e.currentTarget.querySelector('button');
  const text = input.value.trim();
  if (!text || btn.disabled) return;
  btn.disabled = true;
  try {
    await api('/api/guest/message', { text });
    input.value = '';
    await refresh();
  } catch {
    say('Tinsel didn\'t catch that. Please try again ❄️');
  } finally {
    btn.disabled = false;
  }
});

$('#tip-ok').addEventListener('click', () => {
  try { localStorage.setItem('nl_tip', 'done'); } catch { /* private mode: just hide it */ }
  $('#tip').hidden = true;
});

document.addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]');
  if (!go) return;
  if (go.dataset.go === 'family') openFamily();
  else show(go.dataset.go);
});

// ---------- start ----------
(async () => {
  try {
    applyMe(await api('/api/me'));
    if (me.kind !== 'none' && !me.revoked) listen(); // phone remembered by its cookie
  } catch {
    say('Tinsel is still lacing her boots. Pull down to try again ❄️');
  }
  if (view === 'loading' || !view) show('welcome');
  setInterval(() => { if (stream && !me.revoked) refresh(); }, 10000); // safety net if live updates drop
})();
