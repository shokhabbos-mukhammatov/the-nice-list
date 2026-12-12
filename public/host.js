'use strict';
// Host page: approvals, the Boxing Day sweep, and Tinsel's logbook. Polls every 3 s.

const key = new URLSearchParams(location.search).get('key') || '';
const q = `?key=${encodeURIComponent(key)}`;
const ITEM_NAMES = { VIP_WIFI: '🛜 VIP Wi‑Fi', REGULAR_WIFI: '📶 Regular Wi‑Fi', NETFLIX: '📺 Netflix', DOOR: '🚪 Door code' };
let lastJson = '';

function pendingEl(p) {
  // Grant requests carry an item key; contests carry a phrase like "That wasn't me!".
  const what = ITEM_NAMES[p.item] ? `would like ${ITEM_NAMES[p.item]}` : p.item ? `says “${p.item}”` : 'needs your OK';
  return h('li', { class: 'ornament pending_host' },
    h('span', { class: 'bauble', 'aria-hidden': 'true' }, '🔔'),
    h('div', {},
      h('h3', {}, `${p.who || 'Someone'} ${what}`),
      p.reason && h('p', {}, `“${p.reason}”`),
      p.at && h('p', { class: 'note' }, timeOf(p.at)),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn green small', 'data-fid': `${p.id}:yes`, onclick: (e) => decide(p, true, e.currentTarget) }, 'Approve ✅'),
        h('button', { type: 'button', class: 'btn red small', 'data-fid': `${p.id}:no`, onclick: (e) => decide(p, false, e.currentTarget) }, 'Deny ❌'))));
}

function auditEl(a) {
  if (typeof a !== 'object' || a === null) return h('li', {}, String(a));
  const detail = a.detail == null || a.detail === '' ? '' : ` · ${typeof a.detail === 'string' ? a.detail : JSON.stringify(a.detail)}`;
  return h('li', {}, h('time', {}, timeOf(a.at)), ' ', h('strong', {}, a.actor || ''), ` ${a.action || ''}${detail}`);
}

async function load() {
  if (!key) { $('#host-msg').textContent = 'Open this page with your host link 🔑'; return; }
  let d;
  try {
    d = await api(`/api/host${q}`);
  } catch (e) {
    $('#host-msg').textContent = e.status === 401 || e.status === 403
      ? "That host link doesn't look right 🔑"
      : 'Reconnecting to the North Pole…';
    return;
  }
  $('#host-msg').textContent = '';
  const json = JSON.stringify(d);
  if (json === lastJson) return;
  lastJson = json;
  const pending = Array.isArray(d.pending) ? d.pending : [];
  const audit = Array.isArray(d.audit) ? d.audit : [];
  keepFocus(() => {
    $('#pending').replaceChildren(...(pending.length
      ? pending.map(pendingEl)
      : [h('li', { class: 'note' }, 'Nothing waiting. Enjoy your cocoa ☕')]));
    $('#audit').replaceChildren(...audit.slice(0, 50).map(auditEl));
  });
}

async function decide(p, approve, btn) {
  for (const b of btn.closest('li').querySelectorAll('button')) b.disabled = true;
  try {
    await api(`/api/host/approve${q}`, { id: p.id, approve });
    say(approve ? `Approved! 🎁 Tinsel will tell ${p.who || 'them'}.` : 'Denied. Tinsel will let them down gently 🎀');
  } catch {
    say("That didn't go through. Please try again ❄️");
  }
  lastJson = '';
  load();
}

const dlg = $('#confirm');
$('#sweep').addEventListener('click', () => { dlg.returnValue = ''; dlg.showModal(); });
dlg.addEventListener('close', async () => {
  if (dlg.returnValue !== 'sweep') return;
  try {
    await api(`/api/host/sweep${q}`, {});
    say('Swept! See you next Christmas 🎄');
  } catch {
    say("The sweep didn't go through. Please try again ❄️");
  }
  lastJson = '';
  load();
});

load();
setInterval(load, 3000);
