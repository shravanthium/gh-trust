"""gh trust gate: risk-tiered review for (agent-written) pull requests, powered by Copilot Fusion.

  low    → Fusion Standard quick review                     → can merge
  medium → Fusion Standard review + 1 human approval
  high   → Fusion Max critique   + 1 independent human approval, merge blocked until then

  gh trust gate 42                    # analyse PR #42 of the current repo (works on public repos too)
  gh trust gate 42 --enforce          # also post the PR comment + commit status `gh-trust/risk-gate`
"""
import argparse
import datetime as dt
import json
import os
import re

from . import ghapi, llm
from .risk import DIFF_SIGNALS, author_kind, classify

CONTEXT = "gh-trust/risk-gate"
MARKER = "<!-- gh-trust-gate -->"
NEEDS_HUMAN = {"low": 0, "medium": 1, "high": 1}

REVIEW_SYS = ("You are an independent security and compliance reviewer for a pull request that may have been "
              "written by an AI agent. Review ONLY the diff given. Look for: secrets, auth/permission changes, "
              "broadened CI permissions, injection, disabled TLS, unsafe deserialization, missing input validation, "
              "risky dependency changes, and changes that do not match the PR description. Do not invent issues. "
              'Return JSON: {"verdict":"pass"|"concerns","summary":"one sentence",'
              '"findings":[{"severity":"high|medium|low","file":"...","issue":"..."}]}')


def fetch(repo, pr):
    s, p = ghapi.api(f"repos/{repo}/pulls/{pr}")
    if s != 200:
        raise SystemExit(f"Cannot read PR #{pr} in {repo} (HTTP {s}).")
    _, files = ghapi.api(f"repos/{repo}/pulls/{pr}/files?per_page=100")
    _, reviews = ghapi.api(f"repos/{repo}/pulls/{pr}/reviews?per_page=100")
    _, commits = ghapi.api(f"repos/{repo}/pulls/{pr}/commits?per_page=100")
    p["_coauthors"] = " ".join((c.get("commit") or {}).get("message", "") for c in commits or []
                               if "co-authored-by" in (c.get("commit") or {}).get("message", "").lower())
    return p, files or [], reviews or []


def offline_review(files, reasons):
    findings = []
    for f in files:
        for rx, why in DIFF_SIGNALS:
            if re.search(rx, f.get("patch") or "", re.M):
                findings.append({"severity": "high", "file": f["filename"], "issue": why})
    return {"verdict": "concerns" if findings else "pass",
            "summary": f"{len(findings)} risky pattern(s) found." if findings else "No risky patterns found.",
            "findings": findings}


def fusion_review(engine, tier, p, files, reasons):
    if engine == "offline":
        return offline_review(files, reasons), "rules (offline)"
    diff = ""
    for f in files:
        diff += f"\n--- {f['filename']} ({f.get('status')})\n{(f.get('patch') or '')[:6000]}"
    user = (f"PR #{p['number']}: {p.get('title')}\nAuthor: {(p.get('user') or {}).get('login')}\n"
            f"Description: {(p.get('body') or '')[:1500]}\nRisk tier: {tier} ({'; '.join(reasons)})\n\nDIFF:{diff[:40000]}")
    role = "critic" if tier == "high" else "draft"  # Fusion Max for high risk, Standard otherwise
    try:
        out = llm.chat(engine, role, REVIEW_SYS, user)
    except Exception as e:
        print(f"⚠️  {engine} review failed ({str(e)[:400]}); using offline rules.")
        r = offline_review(files, reasons)
        r["engine_error"] = str(e)[:1000]
        return r, "rules (offline fallback)"
    model = ((llm.COPILOT_CRITIC if role == "critic" else llm.COPILOT_DRAFT) if engine == "copilot"
             else (llm.STRONG if role == "critic" else llm.CHEAP))
    return out, model


def decide(p, files, reviews, engine):
    login = (p.get("user") or {}).get("login", "")
    kind = author_kind(login=login, coauthors=p.get("_coauthors", ""))
    if (p.get("user") or {}).get("type") == "Bot" and kind == "human":
        kind = "automation"
    paths = [f["filename"] for f in files]
    tier, reasons = classify(paths, [f.get("patch") for f in files], p.get("additions", 0) + p.get("deletions", 0))
    review, model = fusion_review(engine, tier, p, files, reasons)
    approvers = sorted({(r.get("user") or {}).get("login") for r in reviews
                        if r.get("state") == "APPROVED" and (r.get("user") or {}).get("type") == "User"} - {login, None})
    need = NEEDS_HUMAN[tier]
    blockers = []
    if review.get("verdict") == "concerns" and tier != "low":
        blockers.append(f"review raised {len(review.get('findings') or [])} finding(s)")
    if len(approvers) < need:
        blockers.append(f"needs {need} independent human approval")
    return {"repo": None, "pr": p["number"], "title": p.get("title"), "author": login, "author_kind": kind,
            "head_sha": (p.get("head") or {}).get("sha"), "tier": tier, "reasons": reasons,
            "review": review, "review_model": model, "approvers": approvers,
            "allowed": not blockers, "blockers": blockers,
            "evaluated_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")}


def to_markdown(d):
    who = {"ai-agent": "🤖 AI agent", "ai-assisted": "🧑‍💻🤖 AI-assisted", "automation": "⚙️ automation",
           "human": "👤 human"}[d["author_kind"]]
    tier = {"low": "🟢 LOW", "medium": "🟡 MEDIUM", "high": "🔴 HIGH"}[d["tier"]]
    status = "✅ **Can merge**" if d["allowed"] else "⛔ **Merge blocked**: " + "; ".join(d["blockers"])
    lines = [MARKER, f"## 🛡️ gh trust risk gate: {tier}", "",
             f"| | |", "|---|---|",
             f"| Author | {who} (@{d['author']}) |",
             f"| Why this tier | {'; '.join(d['reasons']) or 'docs/tests only'} |",
             f"| Review | **{d['review_model']}**: {d['review'].get('summary', '')} |",
             f"| Human approval | {', '.join('@' + a for a in d['approvers']) or 'none yet'} "
             f"(required: {NEEDS_HUMAN[d['tier']]}) |", "", status]
    if d["review"].get("findings"):
        lines += ["", "**Findings**"] + [f"- `{f.get('severity')}` {f.get('file')}: {f.get('issue')}"
                                         for f in d["review"]["findings"][:10]]
    lines += ["", f"<sub>Evidence recorded {d['evaluated_at']} · SOC 2 CC8.1 (authorised, reviewed change)</sub>"]
    return "\n".join(lines)


def enforce(repo, d, md):
    state = "success" if d["allowed"] else "failure"
    desc = ("OK: " if d["allowed"] else "Blocked: ") + (d["tier"] + " risk" if d["allowed"] else "; ".join(d["blockers"]))
    if d["head_sha"]:
        ghapi.api(f"repos/{repo}/statuses/{d['head_sha']}", "POST",
                  {"state": state, "context": CONTEXT, "description": desc[:140]})
    s, comments = ghapi.api(f"repos/{repo}/issues/{d['pr']}/comments?per_page=100")
    mine = next((c for c in comments or [] if MARKER in (c.get("body") or "")), None)
    if mine:
        ghapi.api(f"repos/{repo}/issues/comments/{mine['id']}", "PATCH", {"body": md})
    else:
        ghapi.api(f"repos/{repo}/issues/{d['pr']}/comments", "POST", {"body": md})
    return state


def main(argv=None):
    ap = argparse.ArgumentParser(prog="gh trust gate")
    ap.add_argument("pr", type=int)
    ap.add_argument("--repo", default=None)
    ap.add_argument("--engine", choices=["copilot", "models", "offline"], default="copilot")
    ap.add_argument("--enforce", action="store_true", help="post PR comment + commit status (your repos only)")
    a = ap.parse_args(argv)
    repo = a.repo or ghapi.current_repo()
    p, files, reviews = fetch(repo, a.pr)
    print(f"🔎 PR #{a.pr} in {repo}: {len(files)} files · reviewing with engine={a.engine} ...")
    d = decide(p, files, reviews, a.engine)
    d["repo"] = repo
    md = to_markdown(d)
    print(md.replace(MARKER + "\n", ""))
    os.makedirs("evidence", exist_ok=True)
    path = os.path.join("evidence", f"gate_{repo.replace('/', '_')}_pr{a.pr}.json")
    with open(path, "w") as f:
        json.dump(d, f, indent=2)
    print(f"\n📁 Evidence: {path}")
    if a.enforce:
        print(f"📌 Status `{CONTEXT}` → {enforce(repo, d, md)}; comment posted on PR #{a.pr}")
