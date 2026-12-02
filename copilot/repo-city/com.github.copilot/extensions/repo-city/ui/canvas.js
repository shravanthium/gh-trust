// Repo City inside the GitHub Copilot app: loads the model from the local extension server and draws it.
import {esc} from './data.js';
{
const $ = id => document.getElementById(id);
const token = document.querySelector('meta[name="canvas-token"]').content;
const api = (path, opts = {}) => fetch(path, {...opts, headers: {...(opts.headers || {}), 'x-canvas-token': token}});
let started = false;

async function load() {
  try {
    const r = await api('/api/model'), m = await r.json();
    if (!r.ok) throw new Error(m.error || 'Could not read the repository.');
    const {start} = await import('./city.js');
    $('start').hidden = true; $('hud').hidden = false;
    $('sub').innerHTML = `<span class="mono">${esc(m.repo)}</span>, last ${m.changes} changes on <span class="mono">${esc(m.base)}</span>. Every folder is a building; every floor is one change. <b style="color:var(--glass)">Glass</b> floors were written with AI.`;
    $('tag').textContent = `Read through gh · ${new Date().toLocaleString()}`;
    started = true; start(m);
  } catch (e) {
    $('loadmsg').textContent = e.message; $('loadmsg').style.color = '#ff8b84'; $('busy').style.display = 'none';
  }
}
$('again').onclick = async () => {$('again').disabled = true; $('again').textContent = 'Refreshing…'; await api('/api/refresh', {method: 'POST'});};
const ev = new EventSource('/events?token=' + encodeURIComponent(token));
ev.addEventListener('focus', e => { const d = JSON.parse(e.data); if (started && window.__city) window.__city.focus(d.path); });
ev.addEventListener('reload', () => location.reload());
load();
}
