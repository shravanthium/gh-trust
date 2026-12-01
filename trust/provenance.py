"""gh trust provenance: who (or what) wrote each change, how risky it was, and did a human approve it.

Works on ANY repo, including popular public ones, from git history (no admin access needed).
Review data for risky AI changes is pulled from the GitHub API when available.

  gh trust provenance --repo microsoft/typescript-go --commits 150
"""
import argparse
import datetime as dt
import json
import os
import re
import subprocess

from . import ghapi
from .risk import author_kind, classify

CACHE = os.path.expanduser("~/.cache/gh-trust")
ICON = {"ai-agent": "🤖", "ai-assisted": "🧑‍💻🤖", "automation": "⚙️", "human": "👤"}
LABEL = {"ai-agent": "AI agent", "ai-assisted": "AI co-authored", "automation": "automation bot", "human": "human"}


def git(path, *args):
    return subprocess.run(["git", "-C", path, *args], capture_output=True, text=True, check=True).stdout


def ensure_history(repo, depth, path=None):
    if path:
        return path
    d = os.path.join(CACHE, repo.replace("/", "_"))
    if os.path.isdir(os.path.join(d, ".git")) or os.path.exists(os.path.join(d, "HEAD")):
        subprocess.run(["git", "-C", d, "fetch", "-q", "--filter=blob:none", f"--depth={depth}", "origin"],
                       capture_output=True)
        subprocess.run(["git", "-C", d, "reset", "-q", "--soft", "FETCH_HEAD"], capture_output=True)
        return d
    os.makedirs(CACHE, exist_ok=True)
    print(f"⬇️  Fetching last {depth} commits of {repo} (history only, no file contents) ...")
    subprocess.run(["git", "clone", "-q", "--filter=blob:none", "--no-checkout", f"--depth={depth}",
                    "--single-branch", f"https://github.com/{repo}", d], check=True)
    return d


def read_commits(path, n):
    fmt = "%x1e%H%x1f%an%x1f%ae%x1f%aI%x1f%s%x1f%(trailers:key=Co-authored-by,valueonly,separator=;)"
    out = git(path, "log", f"-n{n + 1}", f"--format={fmt}", "--name-only", "--no-renames")
    commits = []
    for chunk in out.split("\x1e")[1:]:
        head, _, files = chunk.partition("\n")
        sha, name, email, date, subject, co = (head.split("\x1f") + [""] * 6)[:6]
        m = re.search(r"\(#(\d+)\)\s*$", subject) or re.search(r"Merge pull request #(\d+)", subject)
        commits.append({"sha": sha, "author": name, "email": email, "date": date, "subject": subject,
                        "coauthors": co, "pr": int(m.group(1)) if m else None,
                        "paths": [f for f in files.splitlines() if f.strip()]})
    return commits[:-1] if len(commits) > n else commits  # last one is the shallow boundary


def check_review(repo, pr):
    """Return (status, approvers, pr_author). status: approved | not-approved | not-checked."""
    s, p = ghapi.api(f"repos/{repo}/pulls/{pr}")
    if s != 200 or not isinstance(p, dict):
        return "not-checked", [], None
    author = (p.get("user") or {}).get("login")
    s, reviews = ghapi.api(f"repos/{repo}/pulls/{pr}/reviews?per_page=100")
    if s != 200:
        return "not-checked", [], author
    approvers = sorted({(r.get("user") or {}).get("login") for r in reviews or []
                        if r.get("state") == "APPROVED" and (r.get("user") or {}).get("type") == "User"}
                       - {author, None})
    return ("approved" if approvers else "not-approved"), approvers, author


def run(repo, n=150, path=None, reviews=True, max_lookups=30):
    path = ensure_history(repo, n + 1, path)
    commits = read_commits(path, n)
    lookups = 0
    for c in commits:
        c["kind"] = author_kind(c["author"], c["email"], coauthors=c["coauthors"])
        c["tier"], c["reasons"] = classify(c["paths"])
        c["review"], c["approvers"] = "n/a", []
        ai = c["kind"] in ("ai-agent", "ai-assisted")
        if ai and c["tier"] == "high":
            c["review"] = "not-checked"
            if reviews and not c["pr"] and lookups < max_lookups:  # find the PR from the commit
                s, prs = ghapi.api(f"repos/{repo}/commits/{c['sha']}/pulls")
                if s == 200 and prs:
                    c["pr"] = prs[0].get("number")
            if reviews and c["pr"] and lookups < max_lookups:
                lookups += 1
                c["review"], c["approvers"], _ = check_review(repo, c["pr"])
    kinds = {k: sum(c["kind"] == k for c in commits) for k in ICON}
    risky_ai = [c for c in commits if c["kind"] in ("ai-agent", "ai-assisted") and c["tier"] == "high"]
    return {
        "repo": repo, "generated_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "window": {"commits": len(commits), "from": commits[-1]["date"] if commits else None,
                   "to": commits[0]["date"] if commits else None},
        "by_author_kind": kinds,
        "ai_share": round(100 * (kinds["ai-agent"] + kinds["ai-assisted"]) / max(len(commits), 1)),
        "high_risk_ai": {
            "total": len(risky_ai),
            "approved": sum(c["review"] == "approved" for c in risky_ai),
            "not_approved": sum(c["review"] == "not-approved" for c in risky_ai),
            "not_checked": sum(c["review"] == "not-checked" for c in risky_ai),
        },
        "commits": commits,
    }


def bar(n, total, width=28):
    filled = round(width * n / total) if total else 0
    return "█" * filled + "░" * (width - filled)


def to_markdown(rep):
    w, k, h = rep["window"], rep["by_author_kind"], rep["high_risk_ai"]
    total = w["commits"]
    d0 = (w["from"] or "")[:10]
    d1 = (w["to"] or "")[:10]
    lines = [f"# 🔍 Change provenance: `{rep['repo']}`", "",
             f"Last **{total}** changes on the default branch ({d0} → {d1}).", "",
             "```"]
    for kind in ICON:
        lines.append(f"{LABEL[kind]:<15} {bar(k[kind], total)} {k[kind]:>4}  ({round(100 * k[kind] / max(total, 1))}%)")
    lines += ["```", "",
              f"**{rep['ai_share']}% of changes were written or co-written by AI.**", "",
              f"## High-risk AI changes: {h['total']}", "",
              f"✅ independent human approval: **{h['approved']}** · 🚨 no human approval: **{h['not_approved']}** · "
              f"⚪ not checked: **{h['not_checked']}**", ""]
    risky = [c for c in rep["commits"] if c["kind"] in ("ai-agent", "ai-assisted") and c["tier"] == "high"]
    if risky:
        lines += ["| | Change | Who | Why high-risk | Human approval |", "|---|---|---|---|---|"]
        for c in risky[:25]:
            ref = f"#{c['pr']}" if c["pr"] else c["sha"][:7]
            appr = {"approved": "✅ " + ", ".join("@" + a for a in c["approvers"][:2]),
                    "not-approved": "🚨 none", "not-checked": "⚪ not checked"}[c["review"]]
            lines.append(f"| {ICON[c['kind']]} | {ref} {c['subject'][:60]} | {c['author']} | "
                         f"{'; '.join(c['reasons'][:2])} | {appr} |")
    lines += ["", "_Risk tiers come from file paths (CI, auth, payments, infra, migrations, dependencies). "
              "Authorship from commit author and Co-authored-by trailers._"]
    return "\n".join(lines)


def main(argv=None):
    ap = argparse.ArgumentParser(prog="gh trust provenance")
    ap.add_argument("--repo", default=None, help="owner/name, e.g. microsoft/typescript-go")
    ap.add_argument("--commits", type=int, default=150)
    ap.add_argument("--path", default=None, help="use an existing local clone")
    ap.add_argument("--no-reviews", action="store_true", help="skip GitHub API review lookups")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    repo = a.repo or ghapi.current_repo()
    rep = run(repo, a.commits, a.path, reviews=not a.no_reviews)
    os.makedirs("evidence", exist_ok=True)
    base = os.path.join("evidence", f"provenance_{repo.replace('/', '_')}_{rep['generated_at'][:19].replace(':', '')}")
    with open(base + ".json", "w") as f:
        json.dump(rep, f, indent=2)
    md = to_markdown(rep)
    with open(base + ".md", "w") as f:
        f.write(md)
    print(json.dumps(rep, indent=2) if a.json else md)
    print(f"\n📁 Evidence saved: {base}.md / .json")
