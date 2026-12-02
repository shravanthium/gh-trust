// GitHub access for Repo City, through the GitHub CLI (`gh`) and the user's existing login.
// No token ever reaches the canvas page.
import {spawn} from 'node:child_process';

export class GhError extends Error {
  constructor(message, details = {}) { super(message); this.name = 'GhError'; Object.assign(this, details); }
}

export function runGh(args, {input, cwd, timeoutMs = 120_000} = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn('gh', args, {cwd, windowsHide: true,
      env: {...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1', GH_NO_UPDATE_NOTIFIER: '1', GH_PAGER: ''}});
    const out = [], err = [];
    child.stdout.on('data', d => out.push(d));
    child.stderr.on('data', d => err.push(d));
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on('error', e => { clearTimeout(timer); reject(new GhError(e.code === 'ENOENT' ? 'GitHub CLI (gh) was not found. Install it and run `gh auth login`.' : e.message)); });
    child.on('close', code => {
      clearTimeout(timer);
      const stdout = Buffer.concat(out).toString('utf8'), stderr = Buffer.concat(err).toString('utf8');
      if (code === 0) resolve(stdout);
      else reject(new GhError((stderr || stdout || `gh exited with code ${code}`).trim(), {stdout, stderr, exitCode: code}));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? '');
  });
}

const reply = (status, body) => ({ok: status < 400, status, json: async () => body});

// A fetch() look-alike for data.js: GraphQL and REST calls become `gh api` calls.
export async function ghFetch(url, opts = {}) {
  const path = String(url).replace('https://api.github.com', '');
  try {
    const text = path === '/graphql'
      ? await runGh(['api', 'graphql', '--input', '-'], {input: opts.body})
      : await runGh(['api', path]);
    return reply(200, JSON.parse(text));
  } catch (e) {
    try { const parsed = JSON.parse(e.stdout || ''); if (parsed && parsed.data) return reply(200, parsed); } catch {}
    const auth = /auth login|not logged|401|Bad credentials/i.test(e.message);
    return reply(auth ? 401 : 500, {message: e.message});
  }
}

export async function graphql(query, variables) {
  const r = await ghFetch('https://api.github.com/graphql', {body: JSON.stringify({query, variables})});
  const j = await r.json();
  if (!r.ok) throw new GhError(j.message || 'GitHub request failed');
  if (j.errors && !j.data) throw new GhError(j.errors.map(x => x.message).join('; '));
  return j.data;
}

export async function detectRepo(cwd) {
  const out = await runGh(['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner'], {cwd, timeoutMs: 30_000});
  return out.trim();
}

// Everything needed to answer "why is this PR blocked?"
const PR_Q = `query($o:String!,$n:String!,$num:Int!){repository(owner:$o,name:$n){pullRequest(number:$num){
 number title url state isDraft headRefOid author{login}
 files(first:100){nodes{path}}
 reviews(last:50){nodes{state submittedAt author{login} commit{oid}}}
 commits(last:1){nodes{commit{message author{name email user{login}} status{contexts{context state description}}}}}}}}`;
export async function fetchPR(repo, number) {
  const [o, n] = repo.split('/');
  const d = await graphql(PR_Q, {o, n, num: number});
  if (!d.repository || !d.repository.pullRequest) throw new GhError(`PR #${number} was not found in ${repo}.`);
  return d.repository.pullRequest;
}
