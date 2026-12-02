// Repo City data layer: fetch a repo's recent history from GitHub, classify risk, build the city model.
// Runs entirely in the visitor's browser. The token is only sent to api.github.com.

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

/* ---------- risk rules (mirrors trust/risk.py) ---------- */
const B_ = '(^|[\\/._-])', E_ = '([\\/._-]|$)';
const HIGH = [
  /^\.github\/workflows\//,
  new RegExp(B_ + '(auth|authn|authz|authentication|authorization|crypto|cryptography|security|secrets?|iam|oauth2?|saml|jwt|permissions?)' + E_, 'i'),
  new RegExp(B_ + '(payments?|billing|checkout|invoices?|webhooks?)' + E_, 'i'),
  /^(infra|infrastructure|terraform|deploy|deployment|k8s|kubernetes|helm|charts|ops)\//i,
  /(^|\/)migrations?\//i,
  /(^|\/)CODEOWNERS$/,
  /(^|\/)(prod|production)[^/]*\.(ya?ml|json|tf|env|ini|toml)$/i,
  /(^|\/)\.env(\.|$)/,
];
const MEDIUM = [/(^|\/)(package(-lock)?\.json|yarn\.lock|pnpm-lock\.yaml|requirements[^/]*\.txt|Pipfile(\.lock)?|poetry\.lock|pyproject\.toml|go\.(mod|sum)|Cargo\.(toml|lock)|Gemfile(\.lock)?|composer\.(json|lock)|Directory\.Packages\.props|packages\.lock\.json|global\.json|pom\.xml|build\.gradle(\.kts)?|Dockerfile)$/];
const LOW = [/^docs?\//i, /\.(md|mdx|rst|txt|png|jpe?g|svg|gif)$/i, /(^|\/)(tests?|__tests__|spec|specs|testdata|fixtures?|e2e)\//i, /\.(test|spec)\.[a-z]+$/i, /(^|\/)(LICENSE|CHANGELOG|\.gitignore)/i];
const RANK = {low: 0, normal: 1, medium: 2, high: 3};
export function levelOf(path) {
  if (HIGH.some(r => r.test(path))) return 'high';
  if (MEDIUM.some(r => r.test(path))) return 'medium';
  if (LOW.some(r => r.test(path))) return 'low';
  return 'normal';
}
const reasonOf = lvl => lvl === 'high' ? 'High-risk path' : lvl === 'medium' ? 'Dependency change' : '';

/* ---------- who wrote it ---------- */
const AI_RE = /copilot|claude|anthropic|cursor|devin|codex|openai|aider|sweep|gemini|jules|amazon-?q|codegen|factory-?droid|codeium|windsurf|tabnine/i;
const AUTO_RE = /dependabot|renovate|github-actions|\[bot\]|-bot$/i;
const trailers = msg => [...String(msg || '').matchAll(/^co-authored-by:\s*(.+)$/gim)].map(m => m[1]);
function aiAgent(login, name, email, msg) {
  for (const s of [login, name, email, ...trailers(msg)]) if (s && AI_RE.test(s)) {
    if (/copilot/i.test(s)) return 'Copilot';
    if (/claude|anthropic/i.test(s)) return 'Claude';
    if (/cursor/i.test(s)) return 'Cursor';
    if (/devin/i.test(s)) return 'Devin';
    if (/codex|openai/i.test(s)) return 'Codex';
    return 'AI agent';
  }
  return null;
}

/* ---------- GitHub API ---------- */
const COMMITS_Q = `query($o:String!,$n:String!,$c:String,$k:Int!){repository(owner:$o,name:$n){nameWithOwner isPrivate
 defaultBranchRef{name target{... on Commit{history(first:$k,after:$c){pageInfo{hasNextPage endCursor}
 nodes{oid url messageHeadline message committedDate author{name email user{login}}
 associatedPullRequests(first:3){nodes{number url title merged baseRefName author{login} mergedBy{login}
 reviews(states:APPROVED,first:20){nodes{author{login}}} files(first:100){nodes{path}}}}}}}}}}}`;
const OPEN_Q = `query($o:String!,$n:String!){repository(owner:$o,name:$n){pullRequests(states:OPEN,first:25,orderBy:{field:UPDATED_AT,direction:DESC}){
 nodes{number url title isDraft author{login} reviews(states:APPROVED,first:10){nodes{author{login}}}
 files(first:100){nodes{path}} commits(last:1){nodes{commit{message author{name email}}}}}}}}`;

async function gql(token, query, variables, f = fetch) {
  const r = await f('https://api.github.com/graphql', {method: 'POST', headers: {Authorization: 'bearer ' + token, 'Content-Type': 'application/json'}, body: JSON.stringify({query, variables})});
  let j = {}; try { j = await r.json(); } catch {}
  if (r.status === 401) throw new Error('GitHub rejected the token. Check it was copied in full and has not expired.');
  if (!r.ok || j.errors) throw new Error((j.errors && j.errors[0] && j.errors[0].message) || j.message || ('GitHub returned ' + r.status));
  return j.data;
}
async function rest(token, path, f = fetch) {
  const r = await f('https://api.github.com' + path, {headers: {Authorization: 'bearer ' + token, Accept: 'application/vnd.github+json'}});
  if (!r.ok) throw new Error('GitHub returned ' + r.status);
  return r.json();
}
export function parseRepo(s) {
  s = String(s || '').trim().replace(/\.git$/, '').replace(/^https?:\/\/(www\.)?github\.com\//i, '').replace(/^github\.com\//i, '');
  const m = s.match(/^([A-Za-z0-9-_.]+)\/([A-Za-z0-9-_.]+)/);
  return m ? {owner: m[1], name: m[2]} : null;
}

export async function scan({owner, name, token, limit = 100, onProgress = () => {}, fetchImpl = fetch}) {
  const commits = []; let cursor = null, info = null;
  while (commits.length < limit) {
    onProgress(`Reading recent changes… ${commits.length}/${limit}`);
    const d = await gql(token, COMMITS_Q, {o: owner, n: name, c: cursor, k: Math.min(50, limit - commits.length)}, fetchImpl);
    if (!d.repository) throw new Error('Repository not found, or the token cannot see it.');
    info = d.repository;
    const h = info.defaultBranchRef && info.defaultBranchRef.target && info.defaultBranchRef.target.history;
    if (!h) throw new Error('This repository has no commits on its default branch.');
    commits.push(...h.nodes);
    if (!h.pageInfo.hasNextPage) break; cursor = h.pageInfo.endCursor;
  }
  const base = info.defaultBranchRef.name;
  // commits that reached main without a PR: fetch their file list (capped)
  const direct = commits.filter(c => !pickPR(c, base));
  let k = 0;
  for (const c of direct.slice(0, 40)) {
    onProgress(`Checking direct pushes… ${++k}/${Math.min(40, direct.length)}`);
    try { c.files = (await rest(token, `/repos/${owner}/${name}/commits/${c.oid}`, fetchImpl)).files.map(f => f.filename); } catch { c.files = []; }
  }
  onProgress('Looking for open pull requests…');
  let open = [];
  try { open = (await gql(token, OPEN_Q, {o: owner, n: name}, fetchImpl)).repository.pullRequests.nodes.filter(p => !p.isDraft); } catch {}
  onProgress('Building the city…');
  return buildModel(info.nameWithOwner, base, commits.slice(0, limit), open, info.isPrivate);
}
function pickPR(c, base) {
  const prs = (c.associatedPullRequests && c.associatedPullRequests.nodes) || [];
  return prs.find(p => p.merged && p.baseRefName === base) || prs.find(p => p.merged) || null;
}

/* ---------- model ---------- */
const ROOTS = new Set(['src', 'lib', 'app', 'apps', 'pkg', 'packages', 'services', 'internal', 'cmd', 'source', 'modules', 'crates', 'libs']);
function keyAt(path, d) {
  const parts = path.split('/');
  if (parts.length === 1) return MEDIUM.some(r => r.test(path)) ? 'dependencies' : /^CODEOWNERS$/.test(path) ? 'CODEOWNERS' : 'root files';
  const extra = ROOTS.has(parts[0]) || parts[0] === '.github' ? 1 : 0;
  return parts.slice(0, Math.min(d + extra, parts.length - 1)).join('/');
}
function chooseDepth(paths) {
  // deepest folder level that still gives at most 15 buildings
  let best = 1;
  for (let d = 1; d <= 4; d++) { const n = new Set(paths.map(p => keyAt(p, d))).size; if (n <= 15) best = d; else break; }
  return best;
}

export function buildModel(repo, base, commits, openPRs = [], isPrivate = false) {
  const rows = commits.slice().reverse().map(c => {
    const pr = pickPR(c, base);
    const files = pr ? pr.files.nodes.map(f => f.path) : (c.files || []);
    const login = c.author && c.author.user && c.author.user.login;
    const agent = aiAgent(login, c.author && c.author.name, c.author && c.author.email, c.message) || (pr && aiAgent(pr.author && pr.author.login));
    const auto = !agent && AUTO_RE.test(login || (pr && pr.author && pr.author.login) || '');
    const prAuthor = pr && pr.author && pr.author.login;
    const approvers = pr ? pr.reviews.nodes.map(r => r.author && r.author.login).filter(a => a && a !== prAuthor && a !== login) : [];
    const who = agent ? `${agent}${login && !AI_RE.test(login) ? ' with @' + login : ''}` : login ? '@' + login : (c.author && c.author.name) || 'unknown';
    return {files, ai: !!agent, auto, author: who, pr: pr ? pr.number : null, url: pr ? pr.url : c.url, sha: c.oid.slice(0, 7),
      signed: approvers.length > 0, by: approvers.length ? '@' + approvers[0] : null,
      why: !pr ? 'Direct push to main, no pull request' : (pr.mergedBy && pr.mergedBy.login === prAuthor) ? 'Self-merged with no independent approval' : 'Merged with no approving review'};
  });
  const allPaths = rows.flatMap(r => r.files);
  const depth = chooseDepth(allPaths);
  const groups = new Map();
  rows.forEach(r => {
    const byKey = new Map();
    r.files.forEach(f => { const k = keyAt(f, depth); (byKey.get(k) || byKey.set(k, []).get(k)).push(f); });
    byKey.forEach((fs, k) => {
      let lvl = 'low', file = fs[0];
      fs.forEach(f => { const l = levelOf(f); if (RANK[l] > RANK[lvl]) { lvl = l; file = f; } });
      const risk = lvl === 'high' || lvl === 'medium';
      (groups.get(k) || groups.set(k, []).get(k)).push({ai: r.ai, auto: r.auto, author: r.author, pr: r.pr, url: r.url, sha: r.sha, file, risk, lvl,
        reason: reasonOf(lvl), signed: risk ? r.signed : undefined, by: r.by, why: r.signed ? null : r.why});
    });
  });
  let list = [...groups.entries()].map(([path, floors]) => ({path, floors}));
  list.sort((a, b) => b.floors.length - a.floors.length);
  if (list.length > 15) {
    const rest = list.slice(14), other = {path: 'other folders', floors: rest.flatMap(g => g.floors)};
    list = list.slice(0, 14).concat(other);
  }
  list.forEach(b => {
    const n = b.floors.length, risky = b.floors.filter(f => f.risk), high = risky.filter(f => f.lvl === 'high').length;
    b.level = risky.length / n >= .25 ? (high >= risky.length / 2 ? 'high' : 'medium') : b.floors.filter(f => f.lvl === 'low').length / n > .6 ? 'low' : 'normal';
    b.files = [...new Set(risky.map(f => f.file))].slice(0, 6);
    if (n > 45) { b.trimmed = n - 45; b.floors = b.floors.slice(-45); }
  });
  const byPath = new Map(list.map(b => [b.path, b]));
  const open = openPRs.slice(0, 10).map(p => {
    const files = p.files.nodes.map(f => f.path); if (!files.length) return null;
    let lvl = 'low', file = files[0]; files.forEach(f => { const l = levelOf(f); if (RANK[l] > RANK[lvl]) { lvl = l; file = f; } });
    const k = keyAt(file, depth), b = byPath.get(k) || byPath.get('other folders') || list[0];
    const a = p.author && p.author.login, last = p.commits.nodes[0] && p.commits.nodes[0].commit;
    const agent = aiAgent(a, last && last.author && last.author.name, last && last.author && last.author.email, last && last.message);
    const approvers = p.reviews.nodes.map(r => r.author && r.author.login).filter(x => x && x !== a);
    return {pr: p.number, url: p.url, title: p.title, path: b.path, file, risk: lvl === 'high' || lvl === 'medium', reason: reasonOf(lvl), ai: !!agent,
      author: agent ? `${agent}${a && !AI_RE.test(a) ? ' with @' + a : ''}` : '@' + (a || 'unknown'), signed: approvers.length > 0, by: approvers.length ? '@' + approvers[0] : null};
  }).filter(Boolean);
  return {repo, mode: 'real', base, isPrivate, changes: rows.length, ai: rows.filter(r => r.ai).length, buildings: list, open};
}

/* ---------- sample (illustrative) ---------- */
export function sampleModel() {
  let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const DIRS = [
    ['.github/workflows', 16, .55, 'high', ['.github/workflows/deploy.yml', '.github/workflows/release.yml']],
    ['src/auth', 18, .6, 'high', ['src/auth/session.ts', 'src/auth/jwt.ts']], ['src/payments', 22, .62, 'high', ['src/payments/refund.ts', 'src/payments/charge.ts']],
    ['infra', 13, .4, 'high', ['infra/prod/main.tf', 'infra/iam/roles.tf']], ['db/migrations', 10, .5, 'high', ['db/migrations/0042_bookings.sql']],
    ['src/booking', 28, .68, 'normal', []], ['src/api', 24, .66, 'normal', []], ['src/search', 12, .7, 'normal', []], ['src/notifications', 9, .72, 'normal', []],
    ['package.json', 11, .45, 'medium', ['package.json', 'package-lock.json']], ['src/web', 22, .64, 'normal', []], ['src/utils', 10, .6, 'normal', []],
    ['tests', 17, .75, 'low', []], ['docs', 7, .5, 'low', []], ['README.md', 3, .33, 'low', []]];
  const MISSED = {'.github/workflows': ['Direct push to main, no pull request', 'Self-merged with no independent approval'], 'src/payments': ['Merged with no approving review'],
    'infra': ['Self-merged with no independent approval'], 'src/auth': ['Merged with no approving review'], 'package.json': ['Direct push to main, no pull request']};
  const AI = ['Copilot', 'Claude', 'Cursor'], PEOPLE = ['@engineer-a', '@engineer-b', '@engineer-c'], REV = ['@reviewer-a', '@reviewer-b', '@reviewer-c', '@reviewer-d'];
  let pr = 3100, changes = 0, ai = 0;
  const buildings = DIRS.map(([path, n, share, level, files]) => {
    const floors = [];
    for (let i = 0; i < n; i++) {
      const isAI = rnd() < share, risk = level === 'high' || level === 'medium';
      floors.push({ai: isAI, author: isAI ? AI[Math.floor(rnd() * 3)] : PEOPLE[Math.floor(rnd() * 3)], pr: pr += 1 + Math.floor(rnd() * 6), risk, lvl: level,
        file: risk ? files[Math.floor(rnd() * files.length)] : path, reason: reasonOf(level), signed: risk ? true : undefined, by: risk ? REV[Math.floor(rnd() * 4)] : null});
      changes++; if (isAI) ai++;
    }
    (MISSED[path] || []).forEach((why, k) => { const f = floors[n - 2 - k * 4]; f.signed = false; f.by = null; f.why = why; if (!k) { f.ai = true; f.author = 'Copilot'; } });
    return {path, level, files, floors};
  });
  return {repo: 'acme/booking-api', mode: 'sample', changes, ai, buildings, open: []};
}
export {esc};
