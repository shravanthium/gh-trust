// Repo City start page: reads the form, scans the repo, hands the model to the renderer.
import {scan, parseRepo, sampleModel, esc} from './data.js';
{
const $ = id => document.getElementById(id);
const qs = new URLSearchParams(location.search);
$('repo').value = qs.get('repo') || '';
let running = false;
function status(msg, err) {$('status').textContent = msg; $('status').className = err ? 'err' : ''; $('busy').style.display = running && !err ? 'block' : 'none';}
async function launch(model) {
  const {start} = await import('./city.js');
  $('start').hidden = true; $('hud').hidden = false;
  $('sub').innerHTML = model.mode === 'real'
    ? `<span class="mono">${esc(model.repo)}</span>, last ${model.changes} changes on <span class="mono">${esc(model.base)}</span>. Every folder is a building; every floor is one change. <b style="color:var(--glass)">Glass</b> floors were written with AI.`
    : `One repo, <span class="mono">acme/booking-api</span>. Every folder is a building; every floor is one change. <b style="color:var(--glass)">Glass</b> floors were written with AI. A reviewer comes for every red flag.`;
  $('tag').textContent = model.mode === 'real' ? `Live from GitHub · ${new Date().toLocaleDateString()}` : 'Sample data, made up for the demo';
  document.title = `${model.repo} · Repo City`;
  start(model);
}
$('form').addEventListener('submit', async e => {
  e.preventDefault(); if (running) return;
  const r = parseRepo($('repo').value), token = $('token').value.trim();
  if (!r) return status('Enter a repository as owner/name, for example dotnet/runtime.', true);
  if (!token) return status('Add a GitHub token so the page can read review history, or try the sample.', true);
  history.replaceState(null, '', '?repo=' + encodeURIComponent(r.owner + '/' + r.name));
  running = true; status('Connecting to GitHub…');
  try {
    const model = await scan({owner: r.owner, name: r.name, token, limit: +$('limit').value, onProgress: m => status(m), fetchImpl: fetch});
    if (!model.changes) throw new Error('No changes found on the default branch.');
    $('token').value = ''; running = false; status(''); launch(model);
  } catch (err) {running = false; status(err.message || String(err), true);}
});
$('sample').onclick = () => launch(sampleModel());
$('again').onclick = () => {location.href = location.pathname + (parseRepo($('repo').value) ? '?repo=' + encodeURIComponent($('repo').value) : '');};
if (qs.has('sample')) launch(sampleModel());
}
