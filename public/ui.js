'use strict';
// Shared helpers and stage dressing for index.html, tv.html and host.html (classic script, so it works with any static server).
// Data only ever goes in through textContent/append/setAttribute, never innerHTML. The sprite below is built from constants.

const $ = (sel, root = document) => root.querySelector(sel);
const SVG_NS = 'http://www.w3.org/2000/svg';
const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
const reduced = () => motionQuery.matches;
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
// Wait for a Web Animation, but never longer than its duration: a throttled or backgrounded tab must not stall a flow.
const settle = (anim) => Promise.race([anim.finished.catch(() => {}), sleep((anim.effect.getTiming().duration || 0) + 120)]);

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (v != null && v !== false) el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter((k) => k != null && k !== false));
  return el;
}

function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) el.setAttribute(k, v);
  el.append(...kids.flat().filter((k) => k != null && k !== false));
  return el;
}

// The house's items: display name (fallback when a label is missing) and the glyph drawn for it.
const CATALOG = {
  VIP_WIFI: ['VIP Wi‑Fi', 'i-wifi'],
  REGULAR_WIFI: ['Guest Wi‑Fi', 'i-wifi-guest'],
  PARTY_PLAYLIST: ['Party playlist', 'i-music'],
  TV_PIN: ['TV & casting PIN', 'i-tv'],
  NETFLIX: ['Netflix', 'i-film'],
  DISNEY_PLUS: ['Disney+', 'i-castle'],
  PARKING: ['Parking gate code', 'i-parking'],
  GARAGE: ['Garage code', 'i-garage'],
  DOOR: ['Front door code', 'i-door'],
  ALARM: ['Alarm code', 'i-alarm'],
  PRESENT_CLOSET: ['Present closet', 'i-gift'],
};
const glyphOf = (key) => (Object.hasOwn(CATALOG, key) ? CATALOG[key][1] : 'i-gift');

// A drawn glyph from the sprite: icon('i-wifi')
function icon(id, cls = 'ico') {
  return s('svg', { class: cls, 'aria-hidden': 'true', focusable: 'false' }, s('use', { href: `#${id}` }));
}

// Server text can carry emoji (labels like "🛜 VIP Wi‑Fi", log lines); this design draws its own glyphs instead.
const PICTO = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}][\u{FE0F}\u{20E3}\u{1F3FB}-\u{1F3FF}]*(?:‍\p{Extended_Pictographic}\u{FE0F}?)*/gu;
function clean(t) {
  return String(t ?? '').replace(PICTO, '').replace(/️/g, '').replace(/\s{2,}/g, ' ').replace(/\s+([.,!?:;])/g, '$1').trim();
}

// GET when body is undefined, otherwise POST JSON. Throws with .status on HTTP errors (no body in the message).
async function api(path, body) {
  const opts = body === undefined
    ? { headers: { Accept: 'application/json' } }
    : { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) };
  const res = await fetch(path, { ...opts, credentials: 'same-origin', cache: 'no-store' });
  if (!res.ok) throw Object.assign(new Error(`Request failed (${res.status})`), { status: res.status });
  return res.json();
}

let toastTimer;
let toastClear;
function say(text) {
  const el = $('#toast');
  if (!el) return;
  clearTimeout(toastTimer);
  clearTimeout(toastClear);
  el.textContent = text;
  el.classList.remove('show');
  void el.offsetWidth; // replay the entrance for back-to-back messages
  el.classList.add('show');
  toastTimer = setTimeout(() => { el.classList.remove('show'); }, 4500);
  toastClear = setTimeout(() => { el.textContent = ''; }, 5000);
}

function timeOf(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

// Re-render without losing keyboard focus: buttons carry data-fid, we refocus the same one afterwards.
function keepFocus(fn) {
  const fid = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.fid : null;
  fn();
  if (fid) { const el = document.querySelector(`[data-fid="${CSS.escape(fid)}"]`); if (el && el !== document.activeElement) el.focus({ preventScroll: true }); }
}

// Keyed list update: unchanged rows keep their node (so a flipped card or a running animation survives a live update).
// Signatures live in JS expandos, never in attributes, because a row may hold a secret value.
function reconcile(list, items, keyOf, sigOf, build) {
  const old = new Map();
  for (const el of list.children) if (el._key != null) old.set(el._key, el);
  const next = items.map((it, i) => {
    const key = keyOf(it, i);
    const sig = sigOf(it, i);
    const el = old.get(key);
    if (el && el._sig === sig) { old.delete(key); return el; }
    const fresh = build(it, i);
    fresh._key = key;
    fresh._sig = sig;
    return fresh;
  });
  next.forEach((el, i) => { if (list.children[i] !== el) list.insertBefore(el, list.children[i] || null); });
  while (list.children.length > next.length) list.lastElementChild.remove();
}

// ---------- split-flap cells (countdown, Grinch counter, router board) ----------
function flapCell(ch = ' ') {
  const half = (cls) => h('span', { class: cls }, h('span', {}, ch));
  const el = h('span', { class: 'flap', 'aria-hidden': 'true' }, half('f-top'), half('f-bot'), half('f-leaf f-lt'), half('f-leaf f-lb'));
  el.dataset.ch = ch;
  el._target = ch;
  return el;
}

async function flipOnce(cell, ch, dur) {
  const old = cell.dataset.ch;
  if (old === ch) return;
  cell.dataset.ch = ch;
  const [top, bot, lt, lb] = cell.children;
  if (reduced() || document.hidden) { for (const part of cell.children) part.firstChild.textContent = ch; return; }
  lt.firstChild.textContent = old;
  lb.firstChild.textContent = ch;
  top.firstChild.textContent = ch;
  const a = lt.animate([{ transform: 'rotateX(0deg)', opacity: 1 }, { transform: 'rotateX(-90deg)', opacity: 1 }], { duration: dur, easing: 'cubic-bezier(.55,.05,.85,.35)', fill: 'forwards' });
  await settle(a);
  const b = lb.animate([{ transform: 'rotateX(90deg)', opacity: 1 }, { transform: 'rotateX(0deg)', opacity: 1 }], { duration: dur * 1.35, easing: 'cubic-bezier(.2,.9,.35,1.3)', fill: 'forwards' });
  await settle(b);
  bot.firstChild.textContent = ch;
  a.cancel();
  b.cancel();
}

function flapTo(cell, ch, dur = 150) {
  cell._q = (cell._q || Promise.resolve()).then(() => flipOnce(cell, ch, dur)).catch(() => {});
  return cell._q;
}

// Digits in a row of flaps; rebuilds when the length changes (99 → 100).
function setDigits(group, str, dur) {
  if (group.childElementCount !== str.length) { group.replaceChildren(...[...str].map((c) => flapCell(c))); return; }
  [...str].forEach((c, i) => { const cell = group.children[i]; if (cell._target !== c) { cell._target = c; flapTo(cell, c, dur); } });
}

// Countdown to Christmas morning (Dec 25, 07:00 local), Fiesta tiles with split-flap digits.
// shortcut: after 07:00 on the 25th it counts to next year, fine until someone demos it on Christmas Day.
function christmasMorning() {
  const now = new Date();
  let t = new Date(now.getFullYear(), 11, 25, 7);
  if (t <= now) t = new Date(now.getFullYear() + 1, 11, 25, 7);
  return t;
}

function countdown(el) {
  const units = [['d', 'Days'], ['h', 'Hours'], ['m', 'Min'], ['s', 'Sec']];
  const groups = {};
  const sr = h('span', { class: 'sr-only' });
  el.replaceChildren(...units.map(([k, name]) => {
    groups[k] = h('span', { class: 'cd-digits' });
    return h('span', { class: 'cd-unit' }, groups[k], h('span', { class: 'cd-label', 'aria-hidden': 'true' }, name));
  }), sr);
  let lastMin = -1;
  const tick = () => {
    const sec = Math.max(0, Math.floor((christmasMorning() - Date.now()) / 1000));
    const v = { d: Math.floor(sec / 86400), h: Math.floor(sec / 3600) % 24, m: Math.floor(sec / 60) % 60, s: sec % 60 };
    for (const [k] of units) setDigits(groups[k], String(v[k]).padStart(2, '0'), 140);
    if (v.m !== lastMin) { lastMin = v.m; sr.textContent = `${v.d} days, ${v.h} hours and ${v.m} minutes until Christmas morning`; }
  };
  tick();
  setInterval(tick, 1000);
}

// ---------- sprite: line glyphs (24px grid, 1.75 stroke from CSS) and illustrations ----------
const SPRITE = `<svg xmlns="http://www.w3.org/2000/svg"><defs>
<radialGradient id="g-red" cx=".36" cy=".3" r=".78"><stop offset="0" stop-color="#f0766a"/><stop offset=".42" stop-color="#b3262d"/><stop offset="1" stop-color="#560c11"/></radialGradient>
<radialGradient id="g-green" cx=".36" cy=".3" r=".78"><stop offset="0" stop-color="#6bbb88"/><stop offset=".48" stop-color="#1f5a3d"/><stop offset="1" stop-color="#08251a"/></radialGradient>
<radialGradient id="g-goldball" cx=".36" cy=".3" r=".8"><stop offset="0" stop-color="#fff3c0"/><stop offset=".42" stop-color="#f2c230"/><stop offset="1" stop-color="#6f4b06"/></radialGradient>
<linearGradient id="g-gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fbe08a"/><stop offset=".5" stop-color="#d9a93a"/><stop offset="1" stop-color="#8f6510"/></linearGradient>
<linearGradient id="g-bow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe9a0"/><stop offset=".5" stop-color="#f2c230"/><stop offset="1" stop-color="#9c6e0c"/></linearGradient>
<radialGradient id="g-halo"><stop offset="0" stop-color="#ffcf7a" stop-opacity=".55"/><stop offset="1" stop-color="#ffcf7a" stop-opacity="0"/></radialGradient>
<radialGradient id="g-sheen" cx=".32" cy=".26" r=".85"><stop offset="0" stop-color="#fff" stop-opacity=".6"/><stop offset=".42" stop-color="#fff" stop-opacity=".06"/><stop offset="1" stop-color="#000" stop-opacity=".34"/></radialGradient>
<linearGradient id="g-env" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c8343b"/><stop offset="1" stop-color="#931a21"/></linearGradient>
<linearGradient id="g-flap" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a41f27"/><stop offset="1" stop-color="#d23f44"/></linearGradient>
</defs>
<symbol id="i-wifi" viewBox="0 0 24 24"><path d="M2.5 9.2a14 14 0 0 1 19 0"/><path d="M5.6 12.6a9.4 9.4 0 0 1 12.8 0"/><path d="M8.8 16a4.9 4.9 0 0 1 6.4 0"/><circle cx="12" cy="19.3" r="1.15" fill="currentColor" stroke="none"/></symbol>
<symbol id="i-wifi-guest" viewBox="0 0 24 24"><path d="M2 9.6a13 13 0 0 1 16.4-1.4"/><path d="M5.1 13a8.4 8.4 0 0 1 9.3-1.7"/><circle cx="9.6" cy="17.6" r="1.15" fill="currentColor" stroke="none"/><circle cx="18.4" cy="14.6" r="2.1"/><path d="M14.8 21.2a3.6 3.6 0 0 1 7.2 0"/></symbol>
<symbol id="i-music" viewBox="0 0 24 24"><path d="M9 18.3V5.6l11-2.3v12.4"/><path d="M9 9.4l11-2.3"/><circle cx="6.5" cy="18.3" r="2.5"/><circle cx="17.5" cy="15.7" r="2.5"/></symbol>
<symbol id="i-film" viewBox="0 0 24 24"><rect x="3" y="4.5" width="18" height="15" rx="2.2"/><path d="M3 8.6h2.6M3 12h2.6M3 15.4h2.6M18.4 8.6H21M18.4 12H21M18.4 15.4H21"/><path d="M10.3 9.3v5.4l4.4-2.7z"/></symbol>
<symbol id="i-castle" viewBox="0 0 24 24"><path d="M3.5 20.5h17"/><path d="M5 20.5v-8.2l1.8-1.5 1.8 1.5V9.2L12 5.8l3.4 3.4v3.1l1.8-1.5 1.8 1.5v8.2"/><path d="M10.2 20.5v-3.3a1.8 1.8 0 0 1 3.6 0v3.3"/><path d="M12 5.8V2.8l2 .9-2 .9"/></symbol>
<symbol id="i-parking" viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="17" height="17" rx="3.6"/><path d="M9.6 17V7.5h3.3a2.9 2.9 0 0 1 0 5.8H9.6"/></symbol>
<symbol id="i-garage" viewBox="0 0 24 24"><path d="M3 10.2 12 4l9 6.2v10.3H3z"/><path d="M6.6 20.5v-8.2h10.8v8.2"/><path d="M6.6 15h10.8M6.6 17.8h10.8"/></symbol>
<symbol id="i-door" viewBox="0 0 24 24"><path d="M6 21V4.6A1.6 1.6 0 0 1 7.6 3h8.8A1.6 1.6 0 0 1 18 4.6V21"/><path d="M3.5 21h17"/><circle cx="12" cy="11" r="1.7"/><path d="M12 12.7v2.8"/></symbol>
<symbol id="i-alarm" viewBox="0 0 24 24"><path d="M6.2 16.4V11a5.8 5.8 0 0 1 11.6 0v5.4l1.5 2.1H4.7z"/><path d="M10 20.6a2.2 2.2 0 0 0 4 0"/><path d="M3.4 8.6A9.4 9.4 0 0 1 5.7 4.4M20.6 8.6a9.4 9.4 0 0 0-2.3-4.2"/></symbol>
<symbol id="i-tv" viewBox="0 0 24 24"><rect x="3" y="6.5" width="18" height="12" rx="2"/><path d="M8.5 21.5h7"/><path d="M8.8 3 12 6.5 15.2 3"/></symbol>
<symbol id="i-key" viewBox="0 0 24 24"><circle cx="7.8" cy="12" r="4.3"/><path d="M12.1 12H21"/><path d="M18.2 12v3.4"/><path d="M15.3 12v2.4"/></symbol>
<symbol id="i-lock" viewBox="0 0 24 24"><rect x="5" y="10.5" width="14" height="10" rx="2.2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/><path d="M12 14.6v2.2"/></symbol>
<symbol id="i-copy" viewBox="0 0 24 24"><rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.2"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"/></symbol>
<symbol id="i-check" viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></symbol>
<symbol id="i-x" viewBox="0 0 24 24"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></symbol>
<symbol id="i-arrow" viewBox="0 0 24 24"><path d="M4 12h15"/><path d="m13.5 6.5 5.5 5.5-5.5 5.5"/></symbol>
<symbol id="i-back" viewBox="0 0 24 24"><path d="M20 12H5"/><path d="M10.5 6.5 5 12l5.5 5.5"/></symbol>
<symbol id="i-eye-off" viewBox="0 0 24 24"><path d="M3.5 3.5l17 17"/><path d="M10.4 6.1A9.6 9.6 0 0 1 12 6c5.4 0 9 6 9 6a16.5 16.5 0 0 1-2.7 3.4"/><path d="M6.3 7.7C4.2 9.2 3 12 3 12s3.6 6 9 6c1.6 0 3-.5 4.2-1.2"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></symbol>
<symbol id="i-send" viewBox="0 0 24 24"><path d="M4 11.5 20 4l-5 16-3.2-6.4z"/><path d="M11.8 13.6 20 4"/></symbol>
<symbol id="i-home" viewBox="0 0 24 24"><path d="M3.8 11 12 4l8.2 7"/><path d="M6.4 9.4V20h11.2V9.4"/><path d="M10 20v-5.4h4V20"/></symbol>
<symbol id="i-shield" viewBox="0 0 24 24"><path d="M12 3 4.6 6v5.4c0 4.6 3.2 8.4 7.4 9.6 4.2-1.2 7.4-5 7.4-9.6V6z"/><path d="M12 8.2v4.6"/><circle cx="12" cy="16.1" r=".95" fill="currentColor" stroke="none"/></symbol>
<symbol id="i-refresh" viewBox="0 0 24 24"><path d="M19.6 10.2A7.8 7.8 0 0 0 5.4 7.4L4 9"/><path d="M4 4.2V9h4.8"/><path d="M4.4 13.8a7.8 7.8 0 0 0 14.2 2.8L20 15"/><path d="M20 19.8V15h-4.8"/></symbol>
<symbol id="i-gift" viewBox="0 0 24 24"><rect x="3.5" y="9" width="17" height="11.5" rx="1.6"/><path d="M3.5 13.2h17"/><path d="M12 9v11.5"/><path d="M12 9C10.4 5.6 6.4 5 6.4 7.4S10 9 12 9zm0 0c1.6-3.4 5.6-4 5.6-1.6S14 9 12 9z"/></symbol>
<symbol id="i-snow" viewBox="0 0 24 24"><path d="M12 2.5v19M3.8 7.2l16.4 9.6M3.8 16.8l16.4-9.6"/><path d="m9.4 4 2.6 2 2.6-2M9.4 20l2.6-2 2.6 2"/></symbol>
<symbol id="i-bell" viewBox="0 0 24 24"><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/></symbol>
<symbol id="i-sparkle" viewBox="0 0 24 24"><path d="M12 1.5c.7 5.4 3.4 8.1 10.5 10.5C15.4 14.4 12.7 17.1 12 22.5c-.7-5.4-3.4-8.1-10.5-10.5C8.6 9.6 11.3 6.9 12 1.5z" fill="currentColor" stroke="none"/></symbol>
<symbol id="bow" viewBox="0 0 120 80"><g fill="url(#g-bow)" stroke="#8a600b" stroke-width=".9" stroke-linejoin="round"><path d="M56 43 40 77l8.5-4 4 7.5L62 45z"/><path d="M64 43l16 34-8.5-4-4 7.5L58 45z"/><path d="M60 40C44 17 13 13 15 32c2 17 29 16 45 8z"/><path d="M60 40c16-23 47-27 45-8-2 17-29 16-45 8z"/></g><path d="M58 38C46 24 27 20 24 29M62 38c12-14 31-18 34-9" fill="none" stroke="rgba(90,60,5,.45)" stroke-width="1.4" stroke-linecap="round"/><rect x="51" y="31" width="18" height="18" rx="5" fill="url(#g-bow)" stroke="#8a600b" stroke-width=".9"/></symbol>
</svg>`;

// Seeded random so the drawn foliage looks the same on every load.
function rng(seed) { let x = seed; return () => { x = (x * 16807) % 2147483647; return (x - 1) / 2147483646; }; }

function ornamentSymbol(id, fill, band) {
  return s('symbol', { id, viewBox: '0 0 60 84' },
    s('circle', { cx: 30, cy: 4.5, r: 3, fill: 'none', stroke: '#d9a93a', 'stroke-width': 1.4 }),
    s('rect', { x: 22.5, y: 7, width: 15, height: 9.5, rx: 2, fill: 'url(#g-gold)' }),
    s('path', { d: 'M22.5 10.4h15M22.5 13.2h15', stroke: 'rgba(0,0,0,.25)', 'stroke-width': 0.8 }),
    s('circle', { cx: 30, cy: 50, r: 27, fill }),
    s('path', { d: 'M3.6 44q26.4 10 52.8 0M3.4 56q26.6 10 53.2 0', fill: 'none', stroke: band, 'stroke-width': 2.4, 'stroke-linecap': 'round', opacity: 0.92 }),
    s('path', { d: 'M7 50.5q23 8 46 0', fill: 'none', stroke: band, 'stroke-width': 1.6, 'stroke-dasharray': '0.5 5', 'stroke-linecap': 'round' }),
    s('ellipse', { cx: 19.5, cy: 38, rx: 5.5, ry: 10, fill: '#fff', opacity: 0.32, transform: 'rotate(35 19.5 38)' }));
}

function dropSymbol(id) {
  return s('symbol', { id, viewBox: '0 0 60 84' },
    s('circle', { cx: 30, cy: 4.5, r: 3, fill: 'none', stroke: '#d9a93a', 'stroke-width': 1.4 }),
    s('rect', { x: 24, y: 7, width: 12, height: 8.5, rx: 2, fill: 'url(#g-gold)' }),
    s('path', { d: 'M30 15.5C43 27 53 45 47 61c-3.6 9.6-10 15.6-17 22.5C23 76.6 16.6 70.6 13 61 7 45 17 27 30 15.5z', fill: 'url(#g-goldball)' }),
    s('path', { d: 'M17.6 37q12.4 5 24.8 0M11.8 53q18.2 7 36.4 0', fill: 'none', stroke: '#8e1a20', 'stroke-width': 2.3, 'stroke-linecap': 'round', opacity: 0.85 }),
    s('ellipse', { cx: 22, cy: 38, rx: 4, ry: 10, fill: '#fff', opacity: 0.4, transform: 'rotate(22 22 38)' }));
}

function sealSymbol() {
  const r = rng(11);
  let d = '';
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const rad = 45 + 2.1 * Math.sin(a * 7) + 1.5 * Math.sin(a * 13 + 1) + (r() - 0.5) * 1.8;
    d += `${i ? 'L' : 'M'}${(50 + rad * Math.cos(a)).toFixed(1)} ${(50 + rad * Math.sin(a)).toFixed(1)}`;
  }
  d += 'Z';
  const t = (y, fill) => s('text', { x: 50, y, 'text-anchor': 'middle', 'font-family': '"IM Fell English", Georgia, serif', 'font-style': 'italic', 'font-size': 52, fill }, 'T');
  return s('symbol', { id: 'seal', viewBox: '0 0 100 100' },
    s('path', { d, fill: 'currentColor' }),
    s('path', { d, fill: 'url(#g-sheen)' }),
    s('circle', { cx: 50, cy: 50, r: 31, fill: 'none', stroke: 'rgba(0,0,0,.26)', 'stroke-width': 2.2 }),
    s('circle', { cx: 50, cy: 51.3, r: 31, fill: 'none', stroke: 'rgba(255,255,255,.2)', 'stroke-width': 1 }),
    t(67.6, 'rgba(255,255,255,.28)'), t(66, 'rgba(0,0,0,.36)'));
}

const NEEDLES = ['#174a30', '#226a45', '#2f7f53', '#3c8f60'];

function sprigSymbol() {
  const r = rng(9);
  const ds = NEEDLES.map(() => '');
  const stems = [];
  const branch = (x0, y0, cx, cy, x1, y1, len, n) => {
    stems.push(`M${x0} ${y0}Q${cx} ${cy} ${x1} ${y1}`);
    for (let i = 1; i <= n; i++) {
      const t = i / (n + 1);
      const x = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x1;
      const y = (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t * t * y1;
      const a = Math.atan2(2 * (1 - t) * (cy - y0) + 2 * t * (y1 - cy), 2 * (1 - t) * (cx - x0) + 2 * t * (x1 - cx));
      const L = len * (1 - t * 0.45) * (0.8 + r() * 0.4);
      for (const side of [-1, 1]) {
        const b = a + side * (0.72 + r() * 0.38);
        ds[Math.floor(r() * 4)] += `M${x.toFixed(1)} ${y.toFixed(1)}l${(Math.cos(b) * L).toFixed(1)} ${(Math.sin(b) * L).toFixed(1)}`;
      }
    }
  };
  branch(6, 116, 62, 82, 156, 12, 22, 24);
  branch(54, 87, 70, 56, 96, 42, 15, 10);
  branch(94, 57, 122, 66, 152, 60, 13, 9);
  const berries = [[38, 98, 6.2], [50, 106, 5.6], [31, 109, 5]];
  return s('symbol', { id: 'sprig', viewBox: '0 0 160 122' },
    s('path', { d: stems.join(''), fill: 'none', stroke: '#4a321a', 'stroke-width': 2.2, 'stroke-linecap': 'round' }),
    ...ds.map((d, i) => s('path', { d, fill: 'none', stroke: NEEDLES[i], 'stroke-width': 2.7, 'stroke-linecap': 'round' })),
    ...berries.map(([cx, cy, rr]) => s('circle', { cx, cy, r: rr, fill: 'url(#g-red)' })),
    ...berries.map(([cx, cy, rr]) => s('circle', { cx: cx - rr * 0.35, cy: cy - rr * 0.4, r: rr * 0.25, fill: '#fff', opacity: 0.7 })));
}

function wreathSymbol() {
  const r = rng(3);
  const ds = NEEDLES.map(() => '');
  for (let k = 0; k < 420; k++) {
    const th = (k / 420) * Math.PI * 2 + r() * 0.03;
    const rad = 66 + (r() - 0.5) * 26;
    const x = 100 + rad * Math.cos(th);
    const y = 100 + rad * Math.sin(th);
    const dir = th + Math.PI / 2 + (r() > 0.5 ? 1 : -1) * (0.35 + r() * 0.45); // needles lie along the ring, like a real wreath
    const len = 7 + r() * 8;
    ds[Math.floor(r() * 4)] += `M${x.toFixed(1)} ${y.toFixed(1)}l${(Math.cos(dir) * len).toFixed(1)} ${(Math.sin(dir) * len).toFixed(1)}`;
  }
  const kids = [s('circle', { cx: 100, cy: 100, r: 66, fill: 'none', stroke: '#0c2e1e', 'stroke-width': 28 })];
  ds.forEach((d, i) => kids.push(s('path', { d, fill: 'none', stroke: NEEDLES[i], 'stroke-width': 2.8, 'stroke-linecap': 'round' })));
  for (const deg of [200, 245, 290, 335, 20, 60, 150]) {
    const a = (deg * Math.PI) / 180;
    for (const [dx, dy] of [[0, 0], [7, 4], [-2, 8]]) {
      kids.push(s('circle', { cx: (100 + 68 * Math.cos(a) + dx).toFixed(1), cy: (100 + 68 * Math.sin(a) + dy).toFixed(1), r: 4.6, fill: 'url(#g-red)' }));
    }
  }
  for (let k = 0; k < 16; k++) {
    const a = r() * Math.PI * 2;
    kids.push(s('circle', { cx: (100 + (60 + r() * 16) * Math.cos(a)).toFixed(1), cy: (100 + (60 + r() * 16) * Math.sin(a)).toFixed(1), r: 1.9, fill: '#f2c230' }));
  }
  kids.push(s('use', { href: '#bow-red', x: 40, y: 124, width: 120, height: 80 }));
  return s('symbol', { id: 'wreath', viewBox: '0 0 200 210' }, ...kids);
}

function bowRedSymbol() {
  return s('symbol', { id: 'bow-red', viewBox: '0 0 120 80' },
    s('g', { fill: 'url(#g-red)', stroke: '#4d0a0e', 'stroke-width': 0.9, 'stroke-linejoin': 'round' },
      s('path', { d: 'M56 43 40 77l8.5-4 4 7.5L62 45z' }), s('path', { d: 'M64 43l16 34-8.5-4-4 7.5L58 45z' }),
      s('path', { d: 'M60 40C44 17 13 13 15 32c2 17 29 16 45 8z' }), s('path', { d: 'M60 40c16-23 47-27 45-8-2 17-29 16-45 8z' })),
    s('rect', { x: 51, y: 31, width: 18, height: 18, rx: 5, fill: '#9b1b22', stroke: '#4d0a0e', 'stroke-width': 0.9 }));
}

// A round "North Pole Post" postmark with cancel waves, drawn in currentColor ink.
function postmarkSymbol() {
  const mono = { 'font-family': '"Courier Prime", "Courier New", monospace', 'font-weight': 700, fill: 'currentColor', 'text-anchor': 'middle' };
  return s('symbol', { id: 'postmark', viewBox: '0 0 160 120' },
    s('path', { id: 'pm-arc', d: 'M24 60a36 36 0 1 1 72 0a36 36 0 1 1-72 0', fill: 'none' }),
    s('circle', { cx: 60, cy: 60, r: 47, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.6 }),
    s('circle', { cx: 60, cy: 60, r: 27, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.4 }),
    s('text', { ...mono, 'text-anchor': 'start', 'font-size': 10.5, 'letter-spacing': 1.2 }, s('textPath', { href: '#pm-arc' }, 'NORTH POLE POST · DEC 25 ·')),
    s('text', { ...mono, x: 60, y: 57, 'font-size': 9.5 }, 'CHECKED'),
    s('text', { ...mono, x: 60, y: 70, 'font-size': 9.5 }, 'TWICE'),
    s('path', { d: 'M108 42c8-6 16 6 24 0s16-6 24 0M108 54c8-6 16 6 24 0s16-6 24 0M108 66c8-6 16 6 24 0s16-6 24 0M108 78c8-6 16 6 24 0s16-6 24 0', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.4 }));
}

function stampSymbol() {
  return s('symbol', { id: 'stamp-art', viewBox: '0 0 60 72' },
    s('rect', { width: 60, height: 72, fill: '#b3262d' }),
    s('rect', { x: 4, y: 4, width: 52, height: 64, fill: 'none', stroke: '#f2c230', 'stroke-width': 1 }),
    s('path', { d: 'M30 15l9 14h-5l8 11h-6l9 13H15l9-13h-6l8-11h-5z', fill: '#1f5a3d' }),
    s('rect', { x: 27.5, y: 53, width: 5, height: 6, fill: '#5b3a1e' }),
    s('path', { d: 'M30 6.5l1.6 3.3 3.6.5-2.6 2.5.6 3.6-3.2-1.7-3.2 1.7.6-3.6-2.6-2.5 3.6-.5z', fill: '#f2c230' }),
    s('text', { x: 52, y: 66, 'text-anchor': 'end', 'font-family': '"IM Fell English", Georgia, serif', 'font-size': 11, fill: '#fbf4e4' }, '25'));
}

function candleSymbol() {
  return s('symbol', { id: 'candle', viewBox: '0 0 40 90' },
    s('path', { d: 'M20 23c-5-5-4-12 0-19 4 7 5 14 0 19z', fill: '#ffc84a' }),
    s('path', { d: 'M20 23c-2-2-2-5 0-9 2 4 2 7 0 9z', fill: '#fff8dc' }),
    s('path', { d: 'M20 23v4', stroke: '#2a1b12', 'stroke-width': 1.4 }),
    s('rect', { x: 12, y: 27, width: 16, height: 48, rx: 2, fill: '#f3ead6' }),
    s('path', { d: 'M12 30h16M15 29c0 6 2 8 1 14', stroke: '#d9cdb2', 'stroke-width': 1.6, fill: 'none' }),
    s('rect', { x: 7, y: 74, width: 26, height: 6, rx: 2, fill: 'url(#g-gold)' }),
    s('ellipse', { cx: 20, cy: 82, rx: 17, ry: 5, fill: 'url(#g-gold)' }));
}

function pinSymbol() {
  return s('symbol', { id: 'pin', viewBox: '0 0 14 40' },
    s('rect', { x: 1, y: 0, width: 12, height: 40, rx: 3, fill: '#c99a5c' }),
    s('path', { d: 'M7 2V38', stroke: '#8a6132', 'stroke-width': 1.2 }),
    s('rect', { x: 0, y: 14, width: 14, height: 8, rx: 2, fill: '#a3a9b0' }),
    s('path', { d: 'M1.5 16.5h11M1.5 19.5h11', stroke: '#6b7076', 'stroke-width': 1 }));
}

// A knit stocking: stitch pattern, a fair-isle band, green heel and toe, a fuzzy cuff with stitched edging.
function stockingSymbol() {
  const shape = 'M30 54H136V150c0 16 10 26 24 34 24 14 18 56-14 60-28 4-60 2-86-8-26-10-34-34-30-60z';
  let zig = 'M0 104';
  for (let x = 0; x < 180; x += 10) zig += `l5 -6 5 6`;
  const knit = (id, base, dark) => s('pattern', { id, width: 10, height: 10, patternUnits: 'userSpaceOnUse' },
    s('rect', { width: 10, height: 10, fill: base }),
    s('path', { d: 'M1 1l4 4 4-4M1 6l4 4 4-4', fill: 'none', stroke: dark, 'stroke-width': 1.6 }));
  return s('symbol', { id: 'stocking', viewBox: '0 0 170 250' },
    s('defs', {}, knit('knit-r', '#b3262d', '#8a1a20'), knit('knit-g', '#1f5a3d', '#123a27'),
      s('clipPath', { id: 'stk-clip' }, s('path', { d: shape }))),
    s('path', { d: shape, fill: 'url(#knit-r)' }),
    s('g', { 'clip-path': 'url(#stk-clip)' },
      s('rect', { x: 0, y: 94, width: 170, height: 20, fill: '#f4ead5' }),
      s('path', { d: zig, fill: 'none', stroke: '#1f5a3d', 'stroke-width': 3 }),
      s('rect', { x: 0, y: 120, width: 170, height: 5, fill: '#f2c230' }),
      s('ellipse', { cx: 42, cy: 222, rx: 34, ry: 28, fill: 'url(#knit-g)' }),
      s('ellipse', { cx: 160, cy: 214, rx: 26, ry: 36, fill: 'url(#knit-g)' }),
      s('path', { d: 'M30 54V230', stroke: 'rgba(255,255,255,.12)', 'stroke-width': 8 })),
    s('path', { d: shape, fill: 'none', stroke: 'rgba(40,0,4,.45)', 'stroke-width': 2 }),
    s('path', { d: 'M40 10c-14-14 4-26 14-12', fill: 'none', stroke: '#cdbb94', 'stroke-width': 3.5, 'stroke-linecap': 'round' }),
    s('rect', { x: 18, y: 8, width: 130, height: 54, rx: 12, fill: '#f7f0e2' }),
    s('rect', { x: 18, y: 8, width: 130, height: 54, rx: 12, fill: 'url(#g-sheen)', opacity: 0.35 }),
    s('rect', { x: 25, y: 15, width: 116, height: 40, rx: 7, fill: 'none', stroke: '#c9b48a', 'stroke-width': 1.4, 'stroke-dasharray': '4 3' }));
}

(function injectSprite() {
  const doc = new DOMParser().parseFromString(SPRITE, 'image/svg+xml');
  const sprite = document.importNode(doc.documentElement, true);
  sprite.setAttribute('class', 'sprite');
  sprite.setAttribute('aria-hidden', 'true');
  sprite.append(ornamentSymbol('orn-red', 'url(#g-red)', '#f2c230'), ornamentSymbol('orn-green', 'url(#g-green)', '#f2c230'),
    ornamentSymbol('orn-gold', 'url(#g-goldball)', '#8e1a20'), dropSymbol('orn-drop'), sealSymbol(), sprigSymbol(), bowRedSymbol(), wreathSymbol(),
    postmarkSymbol(), stampSymbol(), candleSymbol(), pinSymbol(), stockingSymbol());
  document.body.prepend(sprite);
}());

// A repeating pine garland with berries and tiny bulbs, served as a CSS background tile (--garland).
(function garlandTile() {
  const r = rng(17);
  const W = 240;
  const ds = NEEDLES.map(() => '');
  for (let i = 0; i <= 90; i++) {
    const t = i / 90;
    const x = t * W;
    const y = 10 + 4 * 24 * t * (1 - t); // the swag sags 24px in the middle
    for (let k = 0; k < 3; k++) {
      const a = r() * Math.PI * 2;
      const L = 7 + r() * 9;
      ds[Math.floor(r() * 4)] += `M${x.toFixed(1)} ${y.toFixed(1)}l${(Math.cos(a) * L).toFixed(1)} ${(Math.sin(a) * L * 0.8).toFixed(1)}`;
    }
  }
  const dots = [[40, 24, '#c22f35'], [44, 29, '#c22f35'], [120, 36, '#f2c230'], [160, 31, '#c22f35'], [196, 22, '#3a8dff'], [80, 31, '#ffb21f'], [214, 18, '#c22f35']];
  const svgEl = s('svg', { xmlns: SVG_NS, width: W, height: 56, viewBox: `0 0 ${W} 56` },
    ...ds.map((d, i) => s('path', { d, fill: 'none', stroke: NEEDLES[i], 'stroke-width': 2.6, 'stroke-linecap': 'round' })),
    ...dots.map(([cx, cy, c]) => s('circle', { cx, cy, r: 3.6, fill: c, stroke: 'rgba(0,0,0,.25)', 'stroke-width': 0.8 })));
  document.documentElement.style.setProperty('--garland', `url("data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(svgEl))}")`);
}());

// A cozy side table: a candle, a mug of cocoa with steam, a sprig of holly. Built per use so the steam can animate.
function cozy() {
  const steam = (d, i) => s('path', { class: 'steam', d, style: `--d:${-i * 1.1}s` });
  return s('svg', { class: 'cozy', viewBox: '0 0 300 250' },
    s('ellipse', { class: 'halo', cx: 92, cy: 92, rx: 70, ry: 70, fill: 'url(#g-halo)' }),
    s('use', { href: '#candle', x: 62, y: 70, width: 60, height: 135 }),
    steam('M196 120c-9-10 9-17 0-28s9-18 0-30', 0), steam('M212 118c-9-10 9-17 0-28s9-18 0-30', 1), steam('M228 120c-9-10 9-17 0-28', 2),
    s('path', { d: 'M248 150c22 0 22 34 0 34', fill: 'none', stroke: '#9c1e25', 'stroke-width': 9, 'stroke-linecap': 'round' }),
    s('path', { d: 'M182 136h68v50c0 12-8 20-20 20h-28c-12 0-20-8-20-20z', fill: '#b3262d' }),
    s('path', { d: 'M182 150h68M182 176h68', stroke: '#f4ead5', 'stroke-width': 6 }),
    s('ellipse', { cx: 216, cy: 137, rx: 34, ry: 7, fill: '#5a3216' }),
    s('rect', { x: 200, y: 131, width: 10, height: 8, rx: 2, fill: '#fbf6ea', transform: 'rotate(-12 205 135)' }),
    s('rect', { x: 218, y: 132, width: 9, height: 7, rx: 2, fill: '#fbf6ea', transform: 'rotate(14 222 135)' }),
    s('path', { d: 'M138 214c6-14 22-18 30-8-12 0-16 6-18 14-4-6-8-8-12-6z', fill: '#1f5a3d' }),
    s('path', { d: 'M160 216c10-10 26-8 30 4-10-4-16 0-20 6-2-6-6-8-10-10z', fill: '#2f7f53' }),
    s('circle', { cx: 158, cy: 212, r: 5, fill: 'url(#g-red)' }), s('circle', { cx: 166, cy: 216, r: 4.5, fill: 'url(#g-red)' }),
    s('ellipse', { cx: 150, cy: 222, rx: 146, ry: 16, fill: '#3b2414' }),
    s('ellipse', { cx: 150, cy: 218, rx: 146, ry: 16, fill: '#6b4426' }),
    s('path', { d: 'M20 216c60 8 200 8 260 0', stroke: 'rgba(255,220,170,.18)', 'stroke-width': 2, fill: 'none' }));
}

// The village on the horizon: two rows of snowy rooftops with a few lit windows, and a steeple.
function village(svgEl) {
  const r = rng(5);
  const g = [];
  const layer = (base, hMin, hMax, body, roof, lit) => {
    let x = -30;
    while (x < 1630) {
      if (r() < 0.22) {
        const th = 34 + r() * 46;
        const tw = th * 0.56;
        g.push(s('path', { d: `M${x.toFixed(1)} ${base}l${(tw / 2).toFixed(1)} -${th.toFixed(1)} ${(tw / 2).toFixed(1)} ${th.toFixed(1)}z`, fill: roof }));
        x += tw + 4;
        continue;
      }
      const w = 46 + r() * 70;
      const ht = hMin + r() * (hMax - hMin);
      const rh = w * (0.32 + r() * 0.22);
      const top = base - ht;
      g.push(s('rect', { x: x.toFixed(1), y: top.toFixed(1), width: w.toFixed(1), height: (ht + 2).toFixed(1), fill: body }));
      if (r() < 0.45) g.push(s('rect', { x: (x + w * 0.68).toFixed(1), y: (top - rh * 0.8).toFixed(1), width: 9, height: (rh * 0.6).toFixed(1), fill: roof }));
      g.push(s('path', { d: `M${(x - 5).toFixed(1)} ${top.toFixed(1)}L${(x + w / 2).toFixed(1)} ${(top - rh).toFixed(1)}L${(x + w + 5).toFixed(1)} ${top.toFixed(1)}Z`, fill: roof }));
      g.push(s('path', { d: `M${(x - 6).toFixed(1)} ${(top + 1).toFixed(1)}L${(x + w / 2).toFixed(1)} ${(top - rh).toFixed(1)}L${(x + w + 6).toFixed(1)} ${(top + 1).toFixed(1)}`, fill: 'none', stroke: '#dfeaf0', 'stroke-width': 3.4, 'stroke-linejoin': 'round', opacity: 0.85 }));
      for (let c = 0; c < Math.floor(w / 24); c++) {
        for (let rr = 0; rr < Math.floor(ht / 28); rr++) {
          if (r() < lit) g.push(s('rect', { class: r() < 0.25 ? 'win tw' : 'win', style: `--d:${(-r() * 6).toFixed(1)}s`, x: (x + 9 + c * 24).toFixed(1), y: (top + 10 + rr * 28).toFixed(1), width: 9, height: 12, rx: 1, fill: '#ffcf6b' }));
        }
      }
      x += w + 8 + r() * 26;
    }
  };
  layer(212, 26, 62, '#14303c', '#102633', 0.3);
  g.push(s('path', { d: 'M1168 212V128h30v84zM1162 130l21-62 21 62z', fill: '#102633' }), s('rect', { class: 'win', x: 1178, y: 150, width: 10, height: 16, rx: 5, fill: '#ffcf6b' }));
  layer(244, 40, 86, '#0b1c24', '#08151b', 0.45);
  g.push(s('path', { d: 'M0 226C200 212 400 238 600 224S1000 212 1200 228 1500 218 1600 226V240H0z', fill: '#2b4152' }), s('path', { d: 'M0 226C200 212 400 238 600 224S1000 212 1200 228 1500 218 1600 226', fill: 'none', stroke: '#6f8a9c', 'stroke-width': 2 }));
  svgEl.replaceChildren(...g);
}

// ---------- light string across the top, rebuilt to fit the width ----------
const BULBS = ['#ff3d3d', '#ffb21f', '#2fd47c', '#3a8dff', '#b65cff', '#ffe08a'];

function lights(host) {
  let lastW = 0;
  const draw = () => {
    const W = host.clientWidth;
    if (!W || W === lastW) return;
    lastW = W;
    const top = 8;
    const sag = W < 600 ? 14 : 20;
    const spans = Math.max(2, Math.round(W / 300));
    const seg = W / spans;
    const per = Math.max(5, Math.round(seg / (W < 600 ? 24 : 28)));
    let d = `M0 ${top}`;
    const bulbs = [];
    for (let i = 0; i < spans; i++) {
      const x0 = i * seg;
      const cx = x0 + seg / 2;
      const cy = top + sag * 2;
      d += `Q${cx.toFixed(1)} ${cy} ${(x0 + seg).toFixed(1)} ${top}`;
      for (let j = 0; j < per; j++) {
        const t = (j + 0.5) / per;
        const x = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * (x0 + seg);
        const y = (1 - t) ** 2 * top + 2 * (1 - t) * t * cy + t * t * top;
        const ang = (Math.atan2(2 * (1 - t) * (cy - top) + 2 * t * (top - cy), seg) * 180) / Math.PI;
        bulbs.push([x, y, ang]);
      }
    }
    const wire = s('svg', { class: 'wire', width: W, height: 64, viewBox: `0 0 ${W} 64` },
      s('path', { d, class: 'wire-shadow' }), s('path', { d, class: 'wire-line' }));
    // Bulbs hang in a zigzag like a real C9 string, and power on left to right when the page opens.
    host.replaceChildren(wire, ...bulbs.map(([x, y, ang], k) => h('span', {
      class: 'bulb',
      style: `left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;--a:${(ang * 0.5 + (k % 2 ? 1 : -1) * (14 + ((k * 7) % 16))).toFixed(1)}deg;--c:${BULBS[(k * 5 + (k >> 2)) % BULBS.length]};--d:${(-((k * 0.73) % 3.3)).toFixed(2)}s;--t:${(1.6 + ((k * 0.41) % 2.8)).toFixed(2)}s;--on:${(160 + ((x / W) * 900) + ((k * 53) % 120)).toFixed(0)}ms`,
    }, h('i'))));
  };
  draw();
  let t;
  addEventListener('resize', () => { clearTimeout(t); t = setTimeout(draw, 150); });
}

// ---------- depth-layered canvas snow: near flakes bigger, faster, softer; parallax with pointer or tilt ----------
function snow(canvas, density = 1) {
  const ctx = canvas.getContext('2d');
  const sprites = [[2.2, 0.6], [4, 0.45], [12, 0.2]].map(([rad, core]) => {
    const size = Math.ceil(rad * 4);
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(core, 'rgba(255,253,245,.8)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return c;
  });
  let W = 0;
  let H = 0;
  let flakes = [];
  let raf = 0;
  let last = 0;
  let tx = 0;
  let ty = 0;
  let px = 0;
  let py = 0;
  const flake = (y) => {
    const z = Math.random() ** 1.7; // most flakes far away, a few close to the lens
    const l = z < 0.55 ? 0 : z < 0.86 ? 1 : 2;
    const r = [1 + z * 2.2, 2.2 + z * 2.6, 6 + z * 8][l];
    return { x: Math.random() * W, y: y ?? Math.random() * H, z, l, r, vy: 14 + z * 80, amp: 6 + z * 26, w: 0.4 + Math.random() * 0.8, ph: Math.random() * 6.3, a: [0.5, 0.75, 0.38][l] * (0.7 + Math.random() * 0.3) };
  };
  const size = () => {
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    const nw = innerWidth;
    const nh = innerHeight;
    for (const f of flakes) { f.x *= nw / (W || nw); f.y *= nh / (H || nh); }
    W = nw;
    H = nh;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const want = Math.round((W < 768 ? 110 : 200) * density);
    while (flakes.length < want) flakes.push(flake());
    flakes.length = want;
  };
  const paint = (dt) => {
    px += (tx - px) * 0.05;
    py += (ty - py) * 0.05;
    ctx.clearRect(0, 0, W, H);
    for (const f of flakes) {
      f.y += f.vy * dt;
      f.ph += f.w * dt;
      if (f.y - f.r > H + 30) Object.assign(f, flake(-f.r * 3));
      const x = f.x + Math.sin(f.ph) * f.amp + px * f.z * 46;
      const y = f.y + py * f.z * 26;
      ctx.globalAlpha = f.a;
      ctx.drawImage(sprites[f.l], x - f.r, y - f.r, f.r * 2, f.r * 2);
    }
  };
  const frame = (t) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, last ? (t - last) / 1000 : 0);
    last = t;
    paint(dt);
  };
  const start = () => {
    cancelAnimationFrame(raf);
    raf = 0;
    last = 0;
    if (reduced()) paint(0); // a still, snowy frame
    else if (!document.hidden) raf = requestAnimationFrame(frame);
  };
  size();
  start();
  let rt;
  addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { size(); if (reduced()) paint(0); }, 120); });
  document.addEventListener('visibilitychange', start);
  motionQuery.addEventListener('change', start);
  addEventListener('pointermove', (e) => { tx = (e.clientX / W) * 2 - 1; ty = (e.clientY / H) * 2 - 1; }, { passive: true });
  addEventListener('deviceorientation', (e) => {
    if (e.gamma == null) return;
    tx = Math.max(-1, Math.min(1, e.gamma / 30));
    ty = Math.max(-1, Math.min(1, (e.beta - 45) / 30));
  }, { passive: true });
}

// ---------- pointer tilt with a moving light sheen (fine pointers only) ----------
function tilt() {
  if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  let cur = null;
  const reset = () => {
    if (!cur) return;
    cur.classList.remove('tilting');
    for (const p of ['--rx', '--ry']) cur.style.removeProperty(p);
    cur = null;
  };
  document.addEventListener('pointermove', (e) => {
    const el = e.target.closest ? e.target.closest('[data-tilt]') : null;
    if (el !== cur) reset();
    if (!el || reduced()) return;
    cur = el;
    const r = el.parentElement.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    el.classList.add('tilting');
    el.style.setProperty('--rx', `${((0.5 - y) * 8).toFixed(2)}deg`);
    el.style.setProperty('--ry', `${((x - 0.5) * 10).toFixed(2)}deg`);
    el.style.setProperty('--sx', `${((x - 0.5) * 50).toFixed(1)}%`);
    el.style.setProperty('--sy', `${((y - 0.5) * 50).toFixed(1)}%`);
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', reset);
}

// Layers marked data-depth drift against the pointer (or the phone's tilt) for a little parallax.
function parallax() {
  const els = [...document.querySelectorAll('[data-depth]')];
  if (!els.length) return;
  let tx = 0;
  let ty = 0;
  let x = 0;
  let y = 0;
  let raf = 0;
  const step = () => {
    x += (tx - x) * 0.07;
    y += (ty - y) * 0.07;
    for (const el of els) {
      const d = Number(el.dataset.depth);
      el.style.transform = `translate3d(${(x * d).toFixed(2)}px, ${(y * d * 0.6).toFixed(2)}px, 0)`;
    }
    raf = Math.abs(tx - x) + Math.abs(ty - y) > 0.002 ? requestAnimationFrame(step) : 0;
  };
  const set = (nx, ny) => {
    if (reduced()) return;
    tx = nx;
    ty = ny;
    if (!raf) raf = requestAnimationFrame(step);
  };
  addEventListener('pointermove', (e) => set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1), { passive: true });
  addEventListener('deviceorientation', (e) => {
    if (e.gamma != null) set(Math.max(-1, Math.min(1, e.gamma / 30)), Math.max(-1, Math.min(1, (e.beta - 45) / 30)));
  }, { passive: true });
}

// Every page gets the same stage.
{
  const c = $('#snow');
  if (c) snow(c, Number(c.dataset.density) || 1);
  const l = $('.lights');
  if (l) lights(l);
  const v = $('#village');
  if (v) village(v);
  tilt();
  parallax();
}
