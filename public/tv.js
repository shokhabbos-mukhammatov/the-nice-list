'use strict';
// Living-room TV: polls /api/tv every 2 s and makes a fuss when a Wi-Fi password changes.

// Opened as /tv.html?key=<host key>; /api/tv needs the same key.
const tvUrl = `/api/tv?key=${encodeURIComponent(new URLSearchParams(location.search).get('key') || '')}`;
let first = true;
let lastFeed = '';
let rotatedTimer;

function flash(el) {
  el.classList.remove('changed');
  void el.offsetWidth; // restart the animation
  el.classList.add('changed');
}

function setText(el, value, row) {
  const v = String(value);
  if (el.textContent === v) return false;
  el.textContent = v;
  if (!first) flash(row || el);
  return !first;
}

async function tick() {
  let t;
  try {
    t = await api(tvUrl);
  } catch (e) {
    $('#offline').textContent = e.status === 401 || e.status === 403 ? 'Open this screen with the host link 🔑' : 'Reconnecting…';
    $('#offline').hidden = false;
    return;
  }
  $('#offline').hidden = true;
  setText($('#grinch'), t.grinchAttempts ?? 0);
  setText($('#seen'), t.secretsSeenByAI ?? 0);
  const router = t.router || {};
  const vip = setText($('#r-vip'), router.vip ?? '—', $('#row-vip'));
  const regular = setText($('#r-regular'), router.regular ?? '—', $('#row-regular'));
  if (vip || regular) {
    $('#rotated').textContent = '🔄 New password! Changed just now in 1Password';
    clearTimeout(rotatedTimer);
    rotatedTimer = setTimeout(() => { $('#rotated').textContent = ''; }, 15000);
  }
  const recent = Array.isArray(t.recent) ? t.recent.slice(0, 12) : [];
  const json = JSON.stringify(recent);
  if (json !== lastFeed) {
    lastFeed = json;
    $('#feed').replaceChildren(...recent.map((r) => h('li', {}, h('time', {}, timeOf(r.at)), String(r.text || ''))));
  }
  first = false;
}

tick();
setInterval(tick, 2000);
