#!/usr/bin/env python3
"""gh trust: SOC 2 scorecard + evidence pack for a GitHub repo.

Usage:
  gh trust scan [--repo owner/name]            # print scorecard
  gh trust scan --issue                         # also post/update the scorecard issue
"""
import argparse
import datetime as dt
import json
import os
import tempfile

from . import ghapi
from .checks import ALL_CHECKS, Ctx

ICON = {"pass": "✅", "fail": "❌", "unknown": "⚪"}
LABEL = "gh-trust"


def run(repo):
    ctx = Ctx(repo)
    results = [r for r in (chk(ctx) for chk in ALL_CHECKS) if r]
    scored = [r for r in results if r["status"] != "unknown"]
    passed = sum(r["status"] == "pass" for r in scored)
    score = round(100 * passed / len(scored)) if scored else 0
    return {
        "repo": repo,
        "default_branch": ctx.branch,
        "generated_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "score": score,
        "passed": passed,
        "total": len(scored),
        "results": results,
        "api_calls": list(ghapi.CALL_LOG),
    }


def to_markdown(rep):
    lines = [
        f"# 🛡️ gh trust — `{rep['repo']}`",
        "",
        f"**Score: {rep['score']}%** ({rep['passed']}/{rep['total']} controls passing) · "
        f"generated {rep['generated_at']}",
        "",
        "| | Control | SOC 2 | Observed | Fix |",
        "|---|---|---|---|---|",
    ]
    for r in rep["results"]:
        fix = "" if r["status"] == "pass" else {"pr": "🤖 agent PR", "setting": "👤 admin setting",
                                                 "process": "📝 exception memo"}[r["fix_type"]]
        lines.append(f"| {ICON[r['status']]} | {r['title']} | {r['soc2']} | {r['observed']} | {fix} |")
    fails = [r for r in rep["results"] if r["status"] != "pass"]
    if fails:
        lines += ["", "## Remediation", ""]
        lines += [f"- **{r['title']}** — {r['remediation']}" for r in fails]
    hist = next((r for r in rep["results"] if r["id"] == "change_history"), None)
    if hist and hist["status"] == "fail":
        d = hist["details"]
        lines += ["", "## Change-history exceptions (what an auditor will sample)", ""]
        lines += [f"- 🚨 Direct push `{x['sha']}` by @{x['author']} on {x['date'][:16].replace('T', ' ')}: {x['message']}"
                  for x in d["direct_pushes"]]
        lines += [f"- 🚨 PR #{x['number']} merged by @{x['author']} with no independent approval: {x['title']}"
                  for x in d["unreviewed_merges"]]
    lines += [
        "",
        "<details><summary>Evidence (API calls, timestamped)</summary>",
        "",
        "| Method | Endpoint | HTTP |",
        "|---|---|---|",
    ]
    lines += [f"| {c['method']} | `{c['path']}` | {c['status']} |" for c in rep["api_calls"]]
    lines += ["", "</details>", "",
              "_SOC 2 mapping is indicative (TSC 2017) and does not replace an auditor's opinion._"]
    return "\n".join(lines)


def save_evidence(rep, outdir="evidence"):
    os.makedirs(outdir, exist_ok=True)
    stamp = rep["generated_at"].replace(":", "").replace("+0000", "Z")
    base = os.path.join(outdir, f"{rep['repo'].replace('/', '_')}_{stamp}")
    with open(base + ".json", "w") as f:
        json.dump(rep, f, indent=2)
    with open(base + ".md", "w") as f:
        f.write(to_markdown(rep))
    return base


def post_issue(rep):
    repo = rep["repo"]
    ghapi.gh("label", "create", LABEL, "-R", repo, "--color", "0E8A16",
             "--description", "Compliance scorecard", "--force", check=False)
    existing = ghapi.gh("issue", "list", "-R", repo, "--label", LABEL, "--state", "open",
                        "--json", "number", "--jq", ".[0].number", check=False)
    with tempfile.NamedTemporaryFile("w", suffix=".md", delete=False) as f:
        f.write(to_markdown(rep))
        body = f.name
    title = f"🛡️ Compliance scorecard: {rep['score']}%"
    if existing:
        ghapi.gh("issue", "edit", existing, "-R", repo, "--title", title, "--body-file", body)
        return f"updated issue #{existing}"
    url = ghapi.gh("issue", "create", "-R", repo, "--title", title, "--body-file", body, "--label", LABEL)
    return f"created {url}"


def _unused_main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--repo", required=True, help="owner/name")
    ap.add_argument("--issue", action="store_true", help="post/update the scorecard issue")
    ap.add_argument("--json", action="store_true", help="print JSON instead of Markdown")
    a = ap.parse_args()
    rep = run(a.repo)
    base = save_evidence(rep)
    print(json.dumps(rep, indent=2) if a.json else to_markdown(rep))
    print(f"\n📁 Evidence saved: {base}.json / .md")
    if a.issue:
        print("📝", post_issue(rep))


if __name__ == "__main__":
    main()
