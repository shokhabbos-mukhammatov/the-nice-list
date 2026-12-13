'use strict';
// The guest page. Security rule: a secret value only ever comes from this phone's own /api/me
// (or its live update), lives in memory, and is never put in a URL, in storage, or in the console.

const ACTION_LABELS = { mine: 'That was me, new phone', block: 'Block them' };
const STILL = new URLSearchParams(location.search).has('skipintro'); // rehearsals and headless screenshots: no intro, no entrances
if (STILL) document.documentElement.classList.add('still');
const PAPERS = ['red', 'green', 'gold', 'cream', 'plum'];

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
  for (const sec of document.querySelectorAll('section[data-view]')) sec.hidden = sec.dataset.view !== next;
  document.body.dataset.view = next;
  if (prev && prev !== 'loading') {
    window.scrollTo(0, 0);
    const hd = $(`section[data-view="${next}"] [tabindex="-1"]`);
    if (hd) hd.focus({ preventScroll: true });
  }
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

// ---------- gifts on the hearth ----------
function boxEl(i, extra) {
  return h('span', { class: `box paper-${PAPERS[i % PAPERS.length]}`, 'aria-hidden': 'true' },
    h('span', { class: 'box-body' }),
    h('span', { class: 'box-lid' }, s('svg', { class: 'box-bow', viewBox: '0 0 120 80' }, s('use', { href: '#bow' }))),
    extra);
}

function nameOf(it) {
  return clean(it.label) || (Object.hasOwn(CATALOG, it.key) ? CATALOG[it.key][0] : it.key);
}

// A delivered gift: tapping it pulls the ribbon, lifts the lid in 3D and flips out a kraft tag with the value.
function giftEl(it, name, i) {
  const k = it.key;
  const glyph = glyphOf(k);
  let li;
  const toggle = (open) => {
    if (open) revealed.add(k); else revealed.delete(k);
    li.classList.toggle('open', open);
    tag.inert = !open;
    const target = li.querySelector(`[data-fid="${CSS.escape(`${k}:${open ? 'copy' : 'open'}`)}"]`);
    if (target) target.focus({ preventScroll: true });
  };
  const tag = h('div', { class: 'kraft' },
    h('p', { class: 'kraft-name' }, icon(glyph), name),
    h('code', { class: 'secret' }, it.value == null ? '' : String(it.value)),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn btn-brass btn-sm', 'data-fid': `${k}:copy`, 'aria-label': `Copy ${name}`, onclick: (e) => copy(it, e.currentTarget) }, icon('i-copy'), 'Copy'),
      h('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'data-fid': `${k}:hide`, onclick: () => toggle(false) }, icon('i-eye-off'), 'Hide')));
  const open = revealed.has(k);
  tag.inert = !open;
  li = h('li', { class: `gift gift-delivered enter${open ? ' open' : ''}`, style: `--i:${i}` },
    h('div', { class: 'gift-stage' },
      h('button', { type: 'button', class: 'box-btn', 'data-fid': `${k}:open`, 'aria-label': `Tap to unwrap ${name}`, onclick: () => toggle(true) }, boxEl(i)),
      h('p', { class: 'gift-label' }, icon(glyph), name),
      h('p', { class: 'gift-hint', 'aria-hidden': 'true' }, 'Tap to unwrap')),
    tag);
  return li;
}

function itemEl(it, i) {
  const k = it.key;
  const name = nameOf(it);
  if (it.status === 'delivered') return giftEl(it, name, i);
  let extra = null;
  let body;
  switch (it.status) {
    case 'pending_host':
      extra = h('span', { class: 'wait-tag' }, 'For the host');
      body = [checking('Tinsel is asking the host…')];
      break;
    case 'available':
      body = [h('button', { type: 'button', class: 'btn btn-red btn-sm', 'data-fid': `${k}:ask`, onclick: () => ask(it) }, 'Ask Tinsel')];
      break;
    case 'denied':
      body = [h('p', { class: 'gift-note' }, 'Not this time. The host kept this one wrapped.')];
      break;
    default: // locked
      extra = icon('i-lock', 'box-lock');
      body = [h('p', { class: 'gift-note' }, 'Not on your list this year.')];
  }
  return h('li', { class: `gift gift-${it.status} enter`, style: `--i:${i}` },
    h('div', { class: 'gift-stage' }, boxEl(i, extra), h('p', { class: 'gift-label' }, icon(glyphOf(k)), name)),
    h('div', { class: 'gift-action' }, body));
}

function renderItems(list, items) {
  reconcile(list, items, (it) => it.key, (it) => `${it.status}\u0001${it.status === 'delivered' ? it.value : ''}\u0001${it.label}`, itemEl);
  for (const el of list.children) if (el._key != null) el.classList.toggle('flash', flashing.has(el._key));
}

// An alert is a telegram pinned to the mantel.
function alertEl(a, i) {
  return h('div', { class: 'telegram enter', style: `--i:${i}` },
    h('p', { class: 'tg-head' }, h('span', {}, 'Telegram'), h('span', {}, 'Naughty attempt')),
    h('p', { class: 'tg-text' }, clean(a.text)),
    h('div', { class: 'row' }, (a.actions || []).map((act) => h('button', {
      type: 'button',
      class: `btn btn-sm ${act === 'block' ? 'btn-red' : 'btn-brass'}`,
      'data-fid': `${a.id}:${act}`,
      onclick: () => alertAction(a.id, act),
    }, ACTION_LABELS[act] || act))));
}

function tipDone() {
  try { return localStorage.getItem('nl_tip') === 'done'; } catch { return false; }
}

function renderStocking() {
  $('#s-name').textContent = me.person || 'Your';
  keepFocus(() => {
    reconcile($('#alerts'), me.alerts || [], (a) => a.id, (a) => `${a.text}\u0001${(a.actions || []).join()}`, alertEl);
    const items = me.items || [];
    if (items.length) renderItems($('#items'), items);
    else $('#items').replaceChildren(h('li', { class: 'empty' }, 'Your stocking is empty for now.'));
  });
  $('#tip').hidden = tipDone();
  if (flashing.size) setTimeout(() => flashing.clear(), 3500);
}

// Tinsel's notes hang on a twine line with a clothespin; the guest's replies are typed paper strips.
function postEl(msg) {
  const mine = msg.from === 'guest';
  if (mine) {
    return h('li', { class: 'post from-guest' },
      h('div', { class: 'strip' }, h('span', { class: 'who' }, 'You'), h('p', {}, String(msg.text || ''))));
  }
  return h('li', { class: 'post from-tinsel' },
    s('svg', { class: 'peg', viewBox: '0 0 14 40', 'aria-hidden': 'true' }, s('use', { href: '#pin' })),
    h('div', { class: 'note' }, h('span', { class: 'who' }, 'Tinsel'), h('p', {}, clean(msg.text))));
}

function renderGuest() {
  keepFocus(() => {
    const gifts = (me.items || []).filter((i) => ['delivered', 'pending_host', 'denied'].includes(i.status));
    renderItems($('#guest-items'), gifts);
  });
  const chat = me.chat || [];
  const log = $('#chat');
  if (chat.length < chatShown) { log.replaceChildren(); chatShown = 0; }
  for (const msg of chat.slice(chatShown)) log.append(postEl(msg));
  const grew = chat.length > chatShown;
  chatShown = chat.length;
  const waiting = chat.length > 0 && chat[chat.length - 1].from === 'guest';
  const box = $('#chat-wait');
  if (waiting !== Boolean(box.firstChild)) box.replaceChildren(...(waiting ? [checking('Checking the list… twice')] : []));
  if (grew) (box.firstChild || log.lastElementChild).scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
  if (flashing.size) setTimeout(() => flashing.clear(), 3500);
}

// ---------- state ----------
function applyMe(next) {
  if (!next || typeof next !== 'object') return;
  const before = new Map((me.items || []).map((i) => [i.key, i]));
  for (const it of next.items || []) {
    const was = before.get(it.key);
    if (it.status !== 'delivered' || !was) continue;
    if (was.status !== 'delivered') say(`${nameOf(it)} is in your stocking!`);
    else if (was.value !== it.value) { flashing.add(it.key); say(`${nameOf(it)} was just changed. Here's the new one.`); }
  }
  const seen = new Set((me.alerts || []).map((a) => a.id));
  const fresh = (next.alerts || []).find((a) => !seen.has(a.id));
  if (fresh && view) say(`Telegram: ${clean(fresh.text)}`);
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
    say('Oh dear, a snowdrift got in the way. Please try again.');
    return undefined;
  } finally {
    clearTimeout(t);
    $('#wait').hidden = true;
    busyNow = false;
  }
}

// ---------- the guest's invitation: a red envelope with the card half out ----------
function envelope(eyebrow, l1, l2, cls = '') {
  return h('div', { class: `env ${cls}` },
    h('div', { class: 'env-back' }),
    h('div', { class: 'env-card' }, h('p', { class: 'env-eyebrow' }, eyebrow), h('p', { class: 'env-l1' }, l1), h('p', { class: 'env-l2' }, l2)),
    s('svg', { class: 'env-front', viewBox: '0 0 300 190', preserveAspectRatio: 'none' },
      s('path', { d: 'M0 0 150 104 300 0V190H0Z', fill: 'url(#g-env)' }),
      s('path', { d: 'M0 190 128 90M300 190 172 90', fill: 'none', stroke: 'rgba(60,0,0,.28)', 'stroke-width': 1.2 })),
    s('svg', { class: 'env-flap', viewBox: '0 0 300 112', preserveAspectRatio: 'none' },
      s('path', { d: 'M0 0H300L150 112Z', fill: 'url(#g-flap)' }),
      s('path', { d: 'M3 1.5 150 109 297 1.5', fill: 'none', stroke: 'rgba(242,194,48,.8)', 'stroke-width': 1.4 })));
}

// A correct answer: a red wax seal and a "checked twice" stamp thump onto the letter, then on to the mantel.
async function sealSlam() {
  if (reduced()) return;
  const letter = $('#letter');
  const shake = () => letter.animate([
    { transform: 'translate(0, 0)' }, { transform: 'translate(-6px, 3px) rotate(-.5deg)' },
    { transform: 'translate(5px, -2px) rotate(.3deg)' }, { transform: 'translate(-2px, 1px)' }, { transform: 'none' },
  ], { duration: 320, easing: 'ease-out' });
  const seal = s('svg', { class: 'slam-seal', viewBox: '0 0 100 100', 'aria-hidden': 'true' }, s('use', { href: '#seal' }));
  letter.append(seal);
  await settle(seal.animate([{ transform: 'scale(3) rotate(-30deg)', opacity: 0 }, { transform: 'scale(1) rotate(-10deg)', opacity: 1 }],
    { duration: 300, easing: 'cubic-bezier(.6,0,1,.6)', fill: 'both' }));
  shake();
  await sleep(420);
  const mark = h('span', { class: 'slam-mark', 'aria-hidden': 'true' }, 'Checked twice');
  letter.append(mark);
  await settle(mark.animate([{ transform: 'scale(2.4) rotate(0deg)', opacity: 0 }, { transform: 'scale(1) rotate(-9deg)', opacity: 0.9 }],
    { duration: 240, easing: 'cubic-bezier(.6,0,1,.6)', fill: 'both' }));
  shake();
  await sleep(1000);
}

// ---------- actions ----------
async function copy(it, btn) {
  try {
    await navigator.clipboard.writeText(String(it.value));
    say('Copied! Paste it where you need it.');
  } catch {
    const code = btn.closest('li').querySelector('code');
    if (code) getSelection().selectAllChildren(code);
    say('Selected. Press and hold to copy it.');
  }
}

async function ask(it) {
  const r = await busy('Checking the list… twice', () => api('/api/request', { item: it.key }));
  if (!r) return;
  if (r.status === 'denied') say(r.reason ? `Tinsel says: ${clean(r.reason)}` : 'Tinsel says that one is not on your list.');
  else if (r.status === 'pending_host') say('Tinsel is asking the host…');
  await refresh();
}

async function alertAction(id, action) {
  const r = await busy('Telling Tinsel…', () => api(`/api/alerts/${encodeURIComponent(id)}`, { action }));
  if (!r) return;
  say(action === 'block' ? 'Blocked! They are on the naughty list now.' : 'Got it. Welcome back, new phone.');
  await refresh();
}

// Tapping a name underlines it in red ink, then Tinsel writes her letter.
async function choose(row, name) {
  if (busyNow) return;
  for (const r of document.querySelectorAll('.name-row.picked')) r.classList.remove('picked');
  row.classList.add('picked');
  await sleep(reduced() ? 0 : 420);
  pick(name);
}

async function openFamily() {
  const r = await busy('Unrolling the list…', () => api('/api/family'));
  if (!r) return;
  const people = Array.isArray(r.people) ? r.people : [];
  $('#people').replaceChildren(...(people.length
    ? people.map((name, i) => h('li', { style: `--i:${i}` },
      h('button', { type: 'button', class: 'name-row', onclick: (e) => choose(e.currentTarget, String(name)) },
        h('span', { class: 'nm' }, String(name)),
        h('span', { class: 'leader', 'aria-hidden': 'true' }),
        s('svg', { class: 'tick', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, s('path', { d: 'M4 13.5 9 18 20 6' })),
        s('svg', { class: 'ink', viewBox: '0 0 200 12', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, s('path', { d: 'M2 8c40-6 90-6 130-2s50 2 66-3' })))))
    : [h('li', { class: 'empty' }, 'The list is empty! Ask the host to add you.')]));
  show('family');
  // Unroll: the paper is revealed top to bottom while the lower rod travels down with it.
  const scroll = $('#scroll');
  scroll.style.setProperty('--h', `${scroll.querySelector('.scroll-paper').offsetHeight}px`);
  scroll.classList.remove('unroll');
  void scroll.offsetWidth;
  scroll.classList.add('unroll');
}

async function pick(name) {
  const r = await busy('Finding your page…', () => api(`/api/family/question?name=${encodeURIComponent(name)}`));
  if (!r) return;
  picked = name;
  for (const el of document.querySelectorAll('#letter .slam-seal, #letter .slam-mark')) el.remove();
  $('#q-name').textContent = name;
  $('#q-text').textContent = r.question || 'What is your secret answer?';
  $('#answer').value = '';
  $('#q-msg').textContent = '';
  show('question');
  $('#answer').focus();
}

function triesText(n) {
  if (n === 1) return 'One more try.';
  return typeof n === 'number' ? `${n} tries left.` : 'Try again?';
}

$('#answer-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('#answer');
  const r = await busy('Checking the list… twice', () => api('/api/family/claim', { name: picked, answer: input.value }));
  if (!r) return;
  if (r.result !== 'ok') listen(); // on success the live stream opens after the seal lands, so it can't cut the moment short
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
    await sealSlam();
    listen();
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
    say('Tinsel didn\'t catch that. Please try again.');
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

// First visit in this tab: a few lines of narration fade up one by one, then the stage. SKIP ends it.
function introSeen() {
  try { return sessionStorage.getItem('nl_intro') === 'seen'; } catch { return true; }
}

async function intro() {
  try { sessionStorage.setItem('nl_intro', 'seen'); } catch { /* private mode: it just plays again next time */ }
  show('intro');
  const lines = [...document.querySelectorAll('.narration li')];
  let skip;
  const skipped = new Promise((r) => { skip = r; });
  $('#skip').addEventListener('click', () => skip(), { once: true });
  const play = (async () => {
    for (const [i, li] of lines.entries()) {
      await sleep(i ? 1650 : 450);
      for (const prev of lines.slice(0, i)) prev.classList.add('past');
      li.classList.add('on');
    }
    await sleep(2100);
  })();
  await Promise.race([play, skipped]);
  const sec = $('section[data-view="intro"]');
  if (!reduced()) await settle(sec.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 450, easing: 'ease-in', fill: 'forwards' }));
  for (const a of sec.getAnimations()) a.cancel();
}

// ---------- start ----------
countdown($('#countdown'));
countdown($('#countdown-next'));
$('#invite').append(envelope('The North Pole', 'You’re', 'invited', 'invite'));
for (const side of document.querySelectorAll('.cozy-side')) side.append(cozy());
$('#letter-date').textContent = `North Pole, ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}`;

(async () => {
  try {
    const first = await api('/api/me');
    if (first && first.kind === 'none' && !first.revoked && !first.swept && !introSeen() && !STILL) await intro();
    applyMe(first);
    if (me.kind !== 'none' && !me.revoked) listen(); // phone remembered by its cookie
  } catch {
    say('Tinsel is still lacing her boots. Pull down to try again.');
  }
  if (view === 'loading' || view === 'intro' || !view) show('welcome');
  setInterval(() => { if (stream && !me.revoked) refresh(); }, 10000); // safety net if live updates drop
})();
