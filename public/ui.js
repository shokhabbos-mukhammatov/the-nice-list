'use strict';
// Tiny helpers shared by index.html, tv.html and host.html (classic script, so it works with any static server).
// Every bit of text goes in through textContent/append, never innerHTML.

const $ = (sel, root = document) => root.querySelector(sel);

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
function say(text) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.textContent = ''; }, 4500);
}

function timeOf(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

// Re-render without losing keyboard focus: buttons carry data-fid, we refocus the same one afterwards.
function keepFocus(fn) {
  const fid = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.fid : null;
  fn();
  if (fid) { const el = document.querySelector(`[data-fid="${CSS.escape(fid)}"]`); if (el) el.focus(); }
}
