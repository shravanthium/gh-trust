// Extension: repo-city (gh trust)
// Draws the current repository as a voxel city: folders are buildings, changes are floors, glass floors
// were written with AI, and a red flag marks every change that needed a human and has no independent approval.
// Gives the agent actions to list those flags, explain a folder and say why a pull request is blocked.

import {joinSession, createCanvas, CanvasError} from '@github/copilot-sdk/extension';
import {detectRepo, ghFetch, fetchPR} from './github.mjs';
import {startServer} from './server.mjs';
import {scan, parseRepo, classifyPath} from './ui/data.js';

const CANVAS_ID = 'repo-city';
const REPO_PATTERN = '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$';
const instances = new Map(); // instanceId -> {repo, limit, model, loading, server}
let workingDirectory;

const remember = input => { if (typeof input?.workingDirectory === 'string' && input.workingDirectory.trim()) workingDirectory = input.workingDirectory; };

function load(entry) {
  entry.loading = scan({owner: entry.repo.split('/')[0], name: entry.repo.split('/')[1], token: '', limit: entry.limit, fetchImpl: ghFetch})
    .then(m => { entry.model = m; entry.error = null; entry.server && entry.server.send('model', {ok: true}); return m; })
    .catch(e => { entry.error = e.message; throw e; });
  entry.loading.catch(() => {});
  return entry.loading;
}
function need(ctx) {
  const entry = instances.get(ctx.instanceId);
  if (!entry) throw new CanvasError('canvas_instance_missing', `No Repo City is open for '${ctx.instanceId}'.`);
  return entry;
}
async function modelOf(ctx) { const e = need(ctx); return e.model || await e.loading; }

/* ---------- what the agent can ask ---------- */
function flagsOf(m) {
  const out = [];
  m.buildings.forEach(b => b.floors.forEach(f => { if (f.risk && f.signed === false) out.push({folder: b.path, pr: f.pr, url: f.url, sha: f.sha, file: f.file, why: f.why, risk: f.reason, author: f.author, ai: f.ai}); }));
  m.open.forEach(p => { if (p.risk && !p.signed) out.push({folder: p.path, pr: p.pr, url: p.url, file: p.file, why: 'Open pull request, not approved yet', risk: p.reason, author: p.author, ai: p.ai, open: true}); });
  return out;
}
function summary(m) {
  const floors = m.buildings.flatMap(b => b.floors), needs = floors.filter(f => f.risk), flags = flagsOf(m);
  return {repo: m.repo, branch: m.base, changes: m.changes, aiWritten: m.ai, aiShare: `${Math.round(m.ai / Math.max(1, m.changes) * 100)}% (a minimum: unmarked AI use counts as human)`,
    needHuman: needs.length, signed: needs.filter(f => f.signed).length, openFlags: flags.length,
    buildings: m.buildings.map(b => ({folder: b.path, level: b.level, changes: b.floors.length, flags: b.floors.filter(f => f.risk && f.signed === false).length})),
    topFlags: flags.slice(0, 10)};
}
async function whyBlocked(repo, number) {
  const pr = await fetchPR(repo, number);
  const files = pr.files.nodes.map(f => f.path);
  const classified = files.map(f => ({file: f, ...classifyPath(f)}));
  const tier = classified.some(c => c.lvl === 'high') ? 'high' : classified.some(c => c.lvl !== 'low') ? 'medium' : 'low';
  const author = pr.author && pr.author.login;
  const latest = new Map();
  pr.reviews.nodes.forEach(r => { if (r.author && r.author.login !== author) latest.set(r.author.login, r); });
  const approvals = [...latest.values()].filter(r => r.state === 'APPROVED');
  const current = approvals.filter(r => r.commit && r.commit.oid === pr.headRefOid).map(r => '@' + r.author.login);
  const stale = approvals.filter(r => !r.commit || r.commit.oid !== pr.headRefOid).map(r => '@' + r.author.login);
  const head = pr.commits.nodes[0] && pr.commits.nodes[0].commit;
  const gate = head && head.status && head.status.contexts.find(c => c.context === 'gh-trust/risk-gate');
  const needs = tier === 'low' ? 0 : 1;
  const reasons = [...new Set(classified.filter(c => c.lvl === 'high').map(c => `${c.reason}: ${c.file}`))].slice(0, 6);
  const blocked = needs > current.length;
  return {pr: pr.number, title: pr.title, url: pr.url, state: pr.state, draft: pr.isDraft, author: '@' + author, risk: tier,
    highRiskFiles: reasons, humanApprovalsNeeded: needs, approvalsOnLatestCommit: current, staleApprovals: stale,
    gateStatus: gate ? {state: gate.state, description: gate.description} : 'gh-trust/risk-gate has not reported on the latest commit',
    verdict: tier === 'low' ? 'Low risk (docs or tests only): gh trust does not require a human.'
      : !blocked ? `Has the human approval it needs (${current.join(', ')}).`
      : stale.length ? `Blocked: ${stale.join(', ')} approved an earlier commit, but new commits were pushed after that. Someone other than the author must approve the latest commit.`
      : `Blocked: this ${tier}-risk change needs an approval from someone other than ${'@' + author}, and it has none yet.`};
}

const canvas = createCanvas({
  id: CANVAS_ID,
  displayName: 'Repo City',
  description: 'gh trust: your repository as a voxel city. Folders are buildings, changes are floors, glass floors were written with AI, and red flags mark changes that needed a human but have no independent approval.',
  inputSchema: {type: 'object', additionalProperties: false, properties: {
    repo: {type: 'string', pattern: REPO_PATTERN, description: 'owner/name; defaults to the repository in the current workspace.'},
    limit: {type: 'integer', minimum: 20, maximum: 300, default: 100, description: 'How many recent changes on the default branch to read.'}}},
  actions: [
    {name: 'get_summary', description: 'AI share, how many changes needed a human, how many are signed, open flags per folder, and the top flags.',
      handler: async ctx => summary(await modelOf(ctx))},
    {name: 'list_flags', description: 'Every change that needed a human and has no approval from someone other than its author, including open pull requests. Each has the folder, file, PR link, author and the reason.',
      handler: async ctx => ({flags: flagsOf(await modelOf(ctx))})},
    {name: 'explain_folder', description: 'Details for one building (folder): its changes, AI share and every change that needed a human.',
      inputSchema: {type: 'object', properties: {folder: {type: 'string'}}, required: ['folder'], additionalProperties: false},
      handler: async ctx => {
        const m = await modelOf(ctx), q = String(ctx.input.folder).replace(/\/$/, '');
        const b = m.buildings.find(x => x.path === q) || m.buildings.find(x => x.path.endsWith(q) || q.startsWith(x.path));
        if (!b) return {error: `No building for '${q}'.`, folders: m.buildings.map(x => x.path)};
        need(ctx).server.send('focus', {path: b.path});
        return {folder: b.path, level: b.level, changes: b.floors.length, aiWritten: b.floors.filter(f => f.ai).length,
          needHuman: b.floors.filter(f => f.risk).map(f => ({pr: f.pr, url: f.url, file: f.file, risk: f.reason, author: f.author, signedBy: f.by || null, flag: f.signed === false ? f.why : null}))};
      }},
    {name: 'why_blocked', description: "Explain whether a pull request is blocked by gh trust's rule (a change that touches source, dependencies or high-risk paths needs an approval from someone other than the author, on the latest commit) and what would unblock it.",
      inputSchema: {type: 'object', properties: {pr: {type: 'integer', minimum: 1}}, required: ['pr'], additionalProperties: false},
      handler: async ctx => whyBlocked(need(ctx).repo, ctx.input.pr)},
    {name: 'focus_folder', description: 'Move the city camera to a folder and open its details.',
      inputSchema: {type: 'object', properties: {folder: {type: 'string'}}, required: ['folder'], additionalProperties: false},
      handler: async ctx => { need(ctx).server.send('focus', {path: ctx.input.folder}); return {ok: true}; }},
    {name: 'refresh', description: 'Read the repository again from GitHub and rebuild the city.',
      handler: async ctx => { const e = need(ctx); await load(e); e.server.send('reload', {}); return {ok: true}; }},
  ],
  open: async ctx => {
    let repo = ctx.input && ctx.input.repo;
    if (!repo) {
      try { repo = await detectRepo(workingDirectory); } catch (e) { throw new CanvasError('repo_not_found', 'Open Repo City inside a GitHub repository, or pass repo as owner/name. ' + e.message); }
    }
    if (!parseRepo(repo)) throw new CanvasError('bad_repo', `'${repo}' is not owner/name.`);
    const limit = (ctx.input && ctx.input.limit) || 100;
    let entry = instances.get(ctx.instanceId);
    if (entry && (entry.repo.toLowerCase() !== repo.toLowerCase() || entry.limit !== limit)) { await entry.server.close(); instances.delete(ctx.instanceId); entry = null; }
    if (!entry) {
      entry = {repo, limit, model: null, error: null};
      entry.server = await startServer({getModel: () => entry.model || entry.loading, onRefresh: () => load(entry).then(() => entry.server.send('reload', {})).catch(() => {})});
      instances.set(ctx.instanceId, entry);
      load(entry);
    }
    return {title: `Repo City · ${repo}`, status: entry.model ? `${flagsOf(entry.model).length} open flags` : 'Reading history…', url: entry.server.url};
  },
  onClose: async ctx => {
    const entry = instances.get(ctx.instanceId);
    if (entry) { instances.delete(ctx.instanceId); await entry.server.close(); }
  },
});

await joinSession({
  hooks: {onSessionStart: async i => remember(i), onUserPromptSubmitted: async i => remember(i), onPreToolUse: async i => remember(i)},
  canvases: [canvas],
});
