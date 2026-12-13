'use strict';
// Living-room TV, "the wall at Christmas": polls /api/tv every 2 s. Split-flap boards flip when the count or a Wi-Fi password changes.
// Server text only reaches the page through textContent. Every SVG shape below is built from constants.

const $ = (sel) => document.querySelector(sel);
const NS = 'http://www.w3.org/2000/svg';
const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
const still = () => motionQuery.matches;
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
// A hidden tab may never finish an animation; never let that stall a flip.
const settle = (a) => Promise.race([a.finished.catch(() => {}), sleep(a.effect.getTiming().duration + 120)]);
const tvUrl = `/api/tv?key=${encodeURIComponent(new URLSearchParams(location.search).get('key') || '')}`;
const r1 = (n) => Math.round(n * 10) / 10;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function sv(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.append(e);
  return e;
}
// Seeded so the hand-drawn garland and lights look the same on every load.
function rng(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function timeOf(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

// ---------- stage: 1920 design pixels wide, scaled to the screen; extra height on 16:10 goes to the wall ----------
const stage = $('#stage');
function fit() {
  const s = Math.min(innerWidth / 1920, innerHeight / 1080);
  stage.style.setProperty('--s', s);
  stage.style.width = `${innerWidth / s}px`;
  stage.style.height = `${innerHeight / s}px`;
}
addEventListener('resize', fit);
fit();

// ---------- light string ----------
const BULBS = [['#ff5a4f', '#9e1c22'], ['#ffd45a', '#b87a0e'], ['#5fd37a', '#17663a'], ['#6aa8ff', '#1f4a99'], ['#ff9f43', '#b44d16'], ['#ff7ab8', '#9a2d66']];
function drawLights() {
  const root = $('#lights');
  const defs = $('#defs');
  const rand = rng(7);
  BULBS.forEach(([hi, lo], i) => {
    const g = sv('radialGradient', { id: `bulb${i}`, cx: '.38', cy: '.35', r: '.8' }, defs);
    sv('stop', { offset: '0', 'stop-color': '#fffbe8' }, g);
    sv('stop', { offset: '.3', 'stop-color': hi }, g);
    sv('stop', { offset: '1', 'stop-color': lo }, g);
    const h = sv('radialGradient', { id: `halo${i}` }, defs);
    sv('stop', { offset: '0', 'stop-color': hi, 'stop-opacity': '.8' }, h);
    sv('stop', { offset: '1', 'stop-color': hi, 'stop-opacity': '0' }, h);
  });
  const N = 4;
  const w = 1920 / N;
  const top = 10;
  const low = 148;
  let d = `M0 ${top}`;
  const bulbs = sv('g', {});
  let n = 0;
  for (let k = 0; k < N; k++) {
    const x0 = k * w;
    d += `Q${x0 + w / 2} ${low} ${x0 + w} ${top}`;
    for (let j = 1; j < 8; j++) {
      const t = j / 8;
      const x = x0 + w * t;
      const y = top + 2 * (low - top) * t * (1 - t);
      const slope = (2 * (low - top) * (1 - 2 * t)) / w;
      const ang = (Math.atan(slope) * 180) / Math.PI * 0.75 + (rand() - 0.5) * 18;
      const c = n % BULBS.length;
      const b = sv('g', { class: 'bulb', transform: `translate(${r1(x)} ${r1(y)}) rotate(${r1(ang)})`, style: `--i:${n}` }, bulbs);
      sv('circle', { class: 'halo', cy: 30, r: 36, fill: `url(#halo${c})` }, b);
      sv('path', { class: 'glass', d: 'M0 9C10 13 13 29 0 47-13 29-10 13 0 9z', fill: `url(#bulb${c})` }, b);
      sv('ellipse', { cx: -3.6, cy: 22, rx: 2.2, ry: 6.5, fill: '#fff', opacity: '.55' }, b);
      sv('rect', { x: -5.5, y: -2, width: 11, height: 13, rx: 2, fill: '#163a28', stroke: '#0b2216' }, b);
      sv('path', { d: 'M-5.5 3h11M-5.5 7h11', stroke: '#0b2216', 'stroke-width': 1 }, b);
      n++;
    }
  }
  sv('path', { d, fill: 'none', stroke: '#0c2418', 'stroke-width': 4 }, root);
  sv('path', { d, fill: 'none', stroke: '#3f7255', 'stroke-width': 1.2, opacity: '.55', transform: 'translate(0 -1.2)', 'stroke-dasharray': '7 5' }, root);
  root.append(bulbs);
  for (let k = 0; k <= N; k++) sv('use', { href: '#bow', x: k * w - 30, y: -12, width: 60, height: 50 }, root);
}

// ---------- garland along the mantel ----------
function drawGarland() {
  const g = $('#garland');
  const defs = $('#defs');
  const rand = rng(11);
  const xs = [96, 672, 1248, 1824];
  const base = 234;
  const sag = 52;
  const yAt = (k, t) => base + sag * 4 * t * (1 - t) + (k === 1 ? 6 : 0) * 4 * t * (1 - t);
  const greens = ['#0f2f20', '#1f4d36', '#2c6646', '#4b8a5c'];
  const needles = greens.map(() => []);
  const fairy = [];
  for (let k = 0; k < 3; k++) {
    for (let x = xs[k]; x <= xs[k + 1]; x += 4) {
      const t = (x - xs[k]) / (xs[k + 1] - xs[k]);
      const y = yAt(k, t);
      for (let m = 0; m < 6; m++) {
        const a = rand() * Math.PI * 2;
        const len = 9 + rand() * 15;
        const ox = (rand() - 0.5) * 10;
        const oy = (rand() - 0.5) * 24;
        const c = rand() < 0.12 ? 3 : Math.floor(rand() * 3);
        needles[c].push(`M${r1(x + ox)} ${r1(y + oy)}l${r1(Math.cos(a) * len)} ${r1(Math.sin(a) * len)}`);
      }
      if (x % 36 === 0) fairy.push([x + (rand() - 0.5) * 8, y + (rand() - 0.5) * 16]);
    }
  }
  greens.forEach((c, i) => sv('path', { d: needles[i].join(''), stroke: c, 'stroke-width': i === 3 ? 2 : 2.9, 'stroke-linecap': 'round', fill: 'none' }, g));
  fairy.forEach(([x, y], i) => sv('circle', { class: 'fairy', cx: r1(x), cy: r1(y), r: 2.8, style: `--i:${i}` }, g));

  const ORN = [['#ff7a6e', '#b3262d', '#4a0c10'], ['#ffe7a0', '#d9a441', '#5e400c'], ['#86d6a0', '#1f4d36', '#08180f'], ['#a8c8ff', '#2d4f7c', '#0f2142']];
  ORN.forEach(([a, b, c], i) => {
    const gr = sv('radialGradient', { id: `orn${i}`, cx: '.35', cy: '.3', r: '.85' }, defs);
    sv('stop', { offset: '0', 'stop-color': a }, gr);
    sv('stop', { offset: '.45', 'stop-color': b }, gr);
    sv('stop', { offset: '1', 'stop-color': c }, gr);
  });
  [0.2, 0.5, 0.8].forEach((t, j) => {
    for (let k = 0; k < 3; k++) {
      const x = xs[k] + (xs[k + 1] - xs[k]) * t;
      const y = yAt(k, t);
      const drop = 12 + ((k + j) % 2) * 16;
      const r = j === 1 ? 18 : 13;
      const cy = y + drop + 5 + r;
      sv('path', { d: `M${x} ${y}v${drop}`, stroke: '#d9a441', 'stroke-width': 1.3 }, g);
      sv('rect', { x: x - 4.5, y: y + drop - 1, width: 9, height: 7, rx: 1.5, fill: 'url(#brass)' }, g);
      sv('circle', { cx: x, cy, r, fill: `url(#orn${(k * 3 + j) % ORN.length})` }, g);
      sv('path', { d: `M${x - r * 0.92} ${cy + r * 0.1}q${r * 0.92} ${r * 0.42} ${r * 1.84} 0`, stroke: '#f2c230', 'stroke-opacity': '.6', fill: 'none', 'stroke-width': 2 }, g);
      sv('ellipse', { cx: x - r * 0.36, cy: cy - r * 0.38, rx: r * 0.2, ry: r * 0.32, fill: '#fff', opacity: '.65', transform: `rotate(-25 ${x - r * 0.36} ${cy - r * 0.38})` }, g);
    }
  });
  xs.forEach((x) => sv('use', { href: '#bow', x: x - 36, y: base - 28, width: 72, height: 60 }, g));
}

// ---------- embers and drifting motes ----------
function sprinkle() {
  const rand = rng(3);
  for (let i = 0; i < 18; i++) {
    const e = el('i', 'ember');
    e.style.cssText = `--x:${r1(40 + rand() * 440)}px;--dx:${r1((rand() - 0.5) * 140)}px;--t:${r1(2.8 + rand() * 3)}s;--d:${r1(-rand() * 6)}s`;
    $('#embers').append(e);
  }
  for (let i = 0; i < 16; i++) {
    const m = el('i', 'mote');
    m.style.cssText = `--x:${r1(rand() * 100)}%;--y:${r1(14 + rand() * 50)}%;--dx:${r1((rand() - 0.5) * 180)}px;--dy:${r1(-40 - rand() * 90)}px;--t:${r1(9 + rand() * 8)}s;--d:${r1(-rand() * 17)}s`;
    $('#motes').append(m);
  }
}

// ---------- cross-stitch sampler ----------
const GLYPH = {
  A: '01110 10001 10001 11111 10001 10001 10001', D: '11110 10001 10001 10001 10001 10001 11110',
  E: '11111 10000 10000 11110 10000 10000 11111', H: '10001 10001 10001 11111 10001 10001 10001',
  I: '01110 00100 00100 00100 00100 00100 01110', N: '10001 11001 10101 10011 10001 10001 10001',
  O: '01110 10001 10001 10001 10001 10001 01110', P: '11110 10001 10001 11110 10000 10000 10000',
  R: '11110 10001 10001 11110 10100 10010 10001', S: '01111 10000 10000 01110 00001 00001 11110',
  T: '11111 00100 00100 00100 00100 00100 00100', V: '10001 10001 10001 10001 10001 01010 00100',
  W: '10001 10001 10001 10101 10101 11011 10001',
  0: '01110 10001 10001 10001 10001 10001 01110', 1: '00100 01100 00100 00100 00100 00100 01110',
  2: '01110 10001 00001 00010 00100 01000 11111', 3: '11110 00001 00001 01110 00001 00001 11110',
  4: '00010 00110 01010 10010 11111 00010 00010', 5: '11111 10000 11110 00001 00001 10001 01110',
  6: '01110 10000 10000 11110 10001 10001 01110', 7: '11111 00001 00010 00100 01000 01000 01000',
  8: '01110 10001 10001 01110 10001 10001 01110', 9: '01110 10001 10001 01111 00001 00001 01110',
};
const THREAD = { r: '#b3262d', g: '#1f4d36', y: '#c48a1e', b: '#6b3d22', w: '#6d8fae' };
const TREE = ['...y...', '..ggg..', '.ggrgg.', '..ggg..', '.gggrg.', 'ggrgggg', '...b...'];
const HEART = ['.rr.rr.', 'rrrrrrr', 'rrrrrrr', '.rrrrr.', '..rrr..', '...r...'];
const FLAKE = ['w.w.w', '.www.', 'wwwww', '.www.', 'w.w.w'];

function drawSampler(seen) {
  const art = $('#sampler-art');
  const W = 396;
  art.replaceChildren();
  sv('rect', { width: W, height: 450, fill: 'url(#aida)' }, art);
  const paths = {};
  const X = (x, y, c, color) => {
    const p = c * 0.14;
    (paths[color] ||= []).push(`M${r1(x + p)} ${r1(y + p)}L${r1(x + c - p)} ${r1(y + c - p)}M${r1(x + c - p)} ${r1(y + p)}L${r1(x + p)} ${r1(y + c - p)}`);
  };
  const widthOf = (text, bold) => [...text].reduce((w, ch) => w + (ch === ' ' ? 3 : bold ? 7 : 6), 0) - 1;
  // bold: each stitch also fills the cell to its right, for the big number.
  const words = (text, y, c, color, bold = false) => {
    let col = Math.round((W / c - widthOf(text, bold)) / 2);
    for (const ch of text) {
      if (ch === ' ') { col += 3; continue; }
      (GLYPH[ch] || '').split(' ').forEach((row, ry) => [...row].forEach((bit, rx) => {
        if (bit === '1') X((col + rx) * c, y + ry * c, c, color);
        if (bold && bit === '1' && row[rx + 1] !== '1') X((col + rx + 1) * c, y + ry * c, c, color);
      }));
      col += bold ? 7 : 6;
    }
  };
  const picture = (rows, x, y, c) => rows.forEach((row, ry) => [...row].forEach((k, rx) => { if (THREAD[k]) X(x + rx * c, y + ry * c, c, THREAD[k]); }));

  for (let x = 30; x <= W - 36; x += 12) { X(x, 30, 6, x % 24 === 6 ? THREAD.r : THREAD.g); X(x, 414, 6, x % 24 === 6 ? THREAD.g : THREAD.r); }
  words('PASSWORDS', 54, 6, THREAD.r);
  words('THE AI HAS', 108, 6, THREAD.r);
  words('EVER SEEN', 162, 6, THREAD.r);
  const digits = String(seen);
  words(digits, 222, digits.length > 2 ? 9 : 13, THREAD.g, true);
  picture(TREE, 42, 262, 6);
  picture(TREE, W - 42 - 42, 262, 6);
  picture(FLAKE, 66, 228, 4);
  picture(FLAKE, W - 86, 228, 4);
  picture(HEART, 184, 382, 4);

  const frame = sv('g', { fill: 'none', 'stroke-linecap': 'round' }, art);
  sv('rect', { x: 12, y: 12, width: W - 24, height: 426, stroke: THREAD.r, 'stroke-width': 2.4, 'stroke-dasharray': '7 5' }, frame);
  sv('rect', { x: 19, y: 19, width: W - 38, height: 412, stroke: THREAD.g, 'stroke-width': 1.6, 'stroke-dasharray': '4 4' }, frame);
  for (const [color, list] of Object.entries(paths)) {
    sv('path', { d: list.join(''), stroke: color, 'stroke-width': 2, 'stroke-linecap': 'round', fill: 'none' }, art);
    sv('path', { d: list.join(''), stroke: '#fff', 'stroke-opacity': '.16', 'stroke-width': 0.7, fill: 'none', transform: 'translate(-.4 -.4)' }, art);
  }
  const motto = sv('text', { x: W / 2, y: 366, 'text-anchor': 'middle', class: 'motto' }, art);
  motto.textContent = 'and it never will';
  motto.setAttribute('style', "font:36px 'La Belle Aurore',cursive;fill:#1f4d36;stroke:#f4ead5;stroke-width:.8;stroke-dasharray:2 3;paint-order:fill");
  $('#seen-text').textContent = digits;
}

// ---------- split-flap cells ----------
function cell() {
  const c = el('span', 'cell');
  const inner = ['half t', 'half b', 'flap ft', 'flap fb'].map((cls) => {
    const part = el('span', cls);
    const span = el('span', '', ' ');
    part.append(span);
    c.append(part);
    return span;
  });
  [c._t, c._b, c._ft, c._fb] = inner;
  c._ch = ' ';
  c._q = [];
  return c;
}
function show(c, ch) {
  c._q = [];
  c._ch = ch;
  c._t.textContent = ch;
  c._b.textContent = ch;
}
async function flipOnce(c, next, ms) {
  c._t.textContent = next;
  c._ft.textContent = c._ch;
  c._fb.textContent = next;
  const top = c._ft.parentNode.animate([{ transform: 'rotateX(0deg)' }, { transform: 'rotateX(-90deg)' }], { duration: ms, easing: 'ease-in', fill: 'forwards' });
  await settle(top);
  const bottom = c._fb.parentNode.animate([{ transform: 'rotateX(90deg)' }, { transform: 'rotateX(-8deg)', offset: 0.8 }, { transform: 'rotateX(0deg)' }], { duration: ms * 1.3, easing: 'ease-out', fill: 'forwards' });
  await settle(bottom);
  c._b.textContent = next;
  c._ch = next;
  top.cancel();
  bottom.cancel();
}
// seq: the characters to pass through, ending on the target.
async function flipTo(c, seq, ms, delay = 0) {
  if (still()) { show(c, seq[seq.length - 1]); return; }
  c._q = seq.slice();
  if (c._busy) return;
  c._busy = true;
  if (delay) await sleep(delay);
  while (c._q.length) {
    const next = c._q.shift();
    if (next !== c._ch) await flipOnce(c, next, ms);
  }
  c._busy = false;
}
function ensureCells(box, n) {
  while (box.children.length < n) box.append(cell());
  while (box.children.length > n) box.lastChild.remove();
}

// ---------- naughty attempts ----------
let grinch = null;
function updateGrinch(v) {
  const s = String(v).padStart(3, '0');
  const box = $('#grinch');
  ensureCells(box, s.length);
  [...box.children].forEach((c, i) => {
    const target = s[i];
    if (grinch === null) { show(c, target); return; }
    if (target === c._ch && !c._busy) return;
    // Count through the digits like a real flap counter.
    const seq = [];
    let d = Number(c._ch) || 0;
    for (let k = 0; k < 10 && String(d) !== target; k++) { d = (d + 1) % 10; seq.push(String(d)); }
    flipTo(c, seq.length ? seq : [target], 85, (s.length - 1 - i) * 140);
  });
  if (grinch !== null && v > grinch && !still()) {
    const plus = $('#plus');
    plus.textContent = `+${v - grinch}`;
    plus.animate([
      { opacity: 0, transform: 'translateY(24px) rotate(-10deg) scale(.6)' },
      { opacity: 1, transform: 'translateY(0) rotate(-10deg) scale(1.1)', offset: 0.2 },
      { opacity: 1, transform: 'translateY(-6px) rotate(-10deg) scale(1)', offset: 0.75 },
      { opacity: 0, transform: 'translateY(-30px) rotate(-10deg) scale(1)' }], { duration: 2600, easing: 'ease-out' });
  }
  if (v !== grinch) $('#grinch-text').textContent = `Naughty attempts: ${v}`;
  grinch = v;
}

// ---------- house router board ----------
const CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-#';
const router = { vip: null, regular: null };
let freshTimer;
function sizeBoard(n) {
  const cw = (794 - 4 * (n - 1)) / n;
  const board = $('.board');
  board.style.setProperty('--cw', `${r1(cw)}px`);
  board.style.setProperty('--ch', `${r1(Math.min(cw * 1.55, 76))}px`);
  board.style.setProperty('--fs', `${r1(Math.min(cw * 1.2, 56))}px`);
}
function setRow(box, value, intro) {
  const chars = [...value];
  [...box.children].forEach((c, i) => {
    const target = chars[i] ?? ' ';
    const hops = intro ? 1 + (i % 3) : 3 + Math.floor(Math.random() * 3);
    const seq = Array.from({ length: hops }, () => CHARSET[Math.floor(Math.random() * CHARSET.length)]);
    seq.push(target);
    flipTo(c, seq, 52, i * (intro ? 35 : 60));
  });
}
function updateRouter(r) {
  const intro = router.vip === null;
  const next = { vip: String(r.vip ?? '—'), regular: String(r.regular ?? '—') };
  const n = Math.max(18, [...next.vip].length, [...next.regular].length);
  if ($('#r-vip').children.length !== n) {
    sizeBoard(n);
    ensureCells($('#r-vip'), n);
    ensureCells($('#r-regular'), n);
  }
  const changed = [];
  for (const k of ['vip', 'regular']) {
    if (next[k] === router[k]) continue;
    setRow($(`#r-${k}`), next[k], intro);
    $(`#r-${k}-text`).textContent = `${k === 'vip' ? 'VIP' : 'Guest'} Wi-Fi password: ${next[k]}`;
    changed.push(k);
    router[k] = next[k];
  }
  if (intro || !changed.length) return;
  const board = $('.board');
  const foot = $('#rotated');
  for (const k of changed) $(`#row-${k}`).classList.add('lit');
  board.classList.remove('flash');
  $('#waves').classList.remove('on');
  void board.offsetWidth; // restart the glow for back-to-back rotations
  board.classList.add('flash');
  $('#waves').classList.add('on');
  foot.textContent = 'New password · changed just now in 1Password';
  foot.classList.add('fresh');
  clearTimeout(freshTimer);
  freshTimer = setTimeout(() => {
    foot.textContent = 'Kept in 1Password · rotated on demand';
    foot.classList.remove('fresh');
    document.querySelectorAll('.route.lit').forEach((row) => row.classList.remove('lit'));
  }, 15000);
}

// ---------- cards on the mantel ----------
// The server prefixes feed lines with an emoji; the page shows a drawn glyph instead and strips the emoji.
const KIND = {
  '😈': ['coal', 'red'], '🤔': ['coal', 'red'], '🔒': ['lock', 'red'], '🚫': ['cross', 'red'], '❌': ['cross', 'red'], '🙅': ['cross', 'red'], '🆘': ['bell', 'red'], '🧹': ['broom', 'red'],
  '🎁': ['gift', 'pine'], '✅': ['check', 'pine'], '🧦': ['stocking', 'pine'], '🔓': ['key', 'pine'], '📱': ['phone', 'pine'],
  '👋': ['star', 'gold'], '🧝': ['star', 'gold'], '🔔': ['bell', 'gold'], '🧐': ['bell', 'gold'], '🔄': ['rotate', 'gold'],
};
const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu;
const clean = (t) => t.replace(EMOJI, '').replace(/\s{2,}/g, ' ').trim();
const MAX_CARDS = 7;
let lastFeed = '';

function cardEl(r, k) {
  const raw = String(r.text ?? '');
  const [icon, tone] = KIND[String.fromCodePoint(raw.codePointAt(0) || 32)] || ['star', 'pine'];
  let hash = 0;
  for (const ch of k) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
  const li = el('li', `card tone-${tone}`);
  li.style.setProperty('--tilt', `${((hash % 7) - 3) * 0.7}deg`);
  li.style.setProperty('--h', `${172 + (hash % 3) * 10}px`);
  const inner = el('div', 'card-in');
  const ico = sv('svg', { class: 'card-ico', viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  sv('use', { href: `#i-${icon}` }, ico);
  const time = el('time', 'card-time', timeOf(r.at));
  if (time.textContent) time.dateTime = String(r.at);
  inner.append(ico, el('p', 'card-text', clean(raw)), time);
  li.append(inner);
  return li;
}

function updateFeed(recent, intro) {
  const items = recent.slice(0, MAX_CARDS);
  const sig = JSON.stringify(items);
  if (sig === lastFeed) return;
  lastFeed = sig;
  const list = $('#feed');
  const old = new Map();
  const before = new Map();
  for (const li of list.children) { old.set(li._key, li); before.set(li, li.offsetLeft); }
  const next = items.map((r) => {
    const k = `${r.at}|${r.text}`;
    const li = old.get(k) || cardEl(r, k);
    old.delete(k);
    li._key = k;
    return li;
  });
  list.replaceChildren(...next);
  if (intro || still()) return;
  next.forEach((li, i) => {
    if (before.has(li)) {
      const dx = before.get(li) - li.offsetLeft;
      if (dx) li.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 750, easing: 'cubic-bezier(.2,.8,.2,1)' });
      return;
    }
    li.animate([
      { transform: 'translateY(-170px) rotate(-12deg)', opacity: 0 },
      { transform: 'translateY(0) rotate(7deg)', opacity: 1, offset: 0.42 },
      { transform: 'rotate(-4.5deg)', offset: 0.62 },
      { transform: 'rotate(2deg)', offset: 0.8 },
      { transform: 'rotate(-.6deg)', offset: 0.92 },
      { transform: 'none', opacity: 1 }], { duration: 1500, delay: i * 110, easing: 'ease-out', fill: 'backwards' });
  });
}

// ---------- polling ----------
let seen = null;
function notice(kind) {
  const n = $('#notice');
  n.hidden = !kind;
  n.className = `notice ${kind || ''}`;
  if (kind === 'key') n.replaceChildren('This screen needs the host’s key.', el('small', '', 'Open the TV link from your host page.'));
  else n.textContent = kind === 'net' ? 'Reconnecting to the North Pole…' : '';
}

async function tick() {
  $('#clock').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  let t;
  try {
    const res = await fetch(tvUrl, { cache: 'no-store', headers: { Accept: 'application/json' } });
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
    t = await res.json();
  } catch (e) {
    notice(e.status === 401 || e.status === 403 ? 'key' : 'net');
    return;
  }
  notice(null);
  const intro = grinch === null;
  updateGrinch(Math.max(0, Number(t.grinchAttempts) || 0));
  const s = Math.max(0, Number(t.secretsSeenByAI) || 0);
  if (s !== seen) { seen = s; drawSampler(s); }
  updateRouter(t.router || {});
  updateFeed(Array.isArray(t.recent) ? t.recent : [], intro);
}

drawLights();
drawGarland();
sprinkle();
drawSampler(0);
sizeBoard(18);
ensureCells($('#r-vip'), 18);
ensureCells($('#r-regular'), 18);
ensureCells($('#grinch'), 3);
// Fonts change glyph widths inside the flaps; start once they are in so the intro flip lands cleanly.
(document.fonts ? document.fonts.ready : Promise.resolve()).then(() => {
  tick();
  setInterval(tick, 2000);
});
