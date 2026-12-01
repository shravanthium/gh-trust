#!/usr/bin/env python3
"""Open ONE pull request that fixes every failing control that lives in code.

Run from inside a local clone of the target repo:
  gh trust fix [--dry-run]

Fixes: CODEOWNERS, dependabot.yml, least-privilege `permissions:` in workflows.
Settings-level gaps are handled by settings.py, which asks a human first.
This is the deterministic path; the Agent Skill lets Copilot write richer fixes.
"""
import argparse
import datetime as dt
import glob
import os
import re
import subprocess

from . import ghapi
from .scan import run

PR_FIXABLE = {"codeowners", "dependabot_config", "workflow_perms_declared"}


def sh(*cmd):
    subprocess.run(cmd, check=True)


def fix_codeowners():
    login = ghapi.gh("api", "user", "--jq", ".login")
    os.makedirs(".github", exist_ok=True)
    with open(".github/CODEOWNERS", "w") as f:
        f.write(f"# Every change needs an accountable reviewer (SOC 2 CC8.1)\n* @{login}\n")
    return ".github/CODEOWNERS", f"Added `.github/CODEOWNERS` → `@{login}` owns all paths"


def fix_dependabot():
    eco = []
    detect = {"npm": ["package.json"], "pip": ["requirements.txt", "pyproject.toml"],
              "gomod": ["go.mod"], "maven": ["pom.xml"], "docker": ["Dockerfile"],
              "bundler": ["Gemfile"], "composer": ["composer.json"]}
    for name, files in detect.items():
        if any(os.path.exists(f) for f in files):
            eco.append(name)
    if os.path.isdir(".github/workflows"):
        eco.append("github-actions")
    eco = eco or ["github-actions"]
    body = ["version: 2", "updates:"]
    for e in eco:
        body += [f'  - package-ecosystem: "{e}"', '    directory: "/"',
                 "    schedule:", '      interval: "weekly"']
    os.makedirs(".github", exist_ok=True)
    with open(".github/dependabot.yml", "w") as f:
        f.write("\n".join(body) + "\n")
    return ".github/dependabot.yml", f"Added `.github/dependabot.yml` ({', '.join(eco)}, weekly)"


def fix_workflow_perms():
    changed = []
    for path in sorted(glob.glob(".github/workflows/*.y*ml")):
        text = open(path).read()
        if re.search(r"^permissions:", text, re.M):
            continue
        block = "permissions:\n  contents: read\n\n"
        new, n = re.subn(r"^jobs:", block + "jobs:", text, count=1, flags=re.M)
        if n:
            open(path, "w").write(new)
            changed.append(path)
    return changed, f"Added `permissions: contents: read` to {', '.join(os.path.basename(p) for p in changed)}"


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", default=None, help="owner/name (default: current repo)")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args(argv)
    a.repo = a.repo or ghapi.current_repo()

    rep = run(a.repo)
    todo = [r for r in rep["results"] if r["status"] == "fail" and r["id"] in PR_FIXABLE]
    if not todo:
        print("Nothing to fix in code. 🎉")
        return

    if a.dry_run:
        print("Would fix in one PR:")
        for r in todo:
            print(f"  - {r['title']} ({r['soc2']})")
        return
    stamp = dt.datetime.now().strftime("%H%M%S")
    branch = f"gh-trust/fixes-{stamp}"
    sh("git", "checkout", "-b", branch)

    files, notes = [], []
    for r in todo:
        if r["id"] == "codeowners":
            f, n = fix_codeowners(); files.append(f)
        elif r["id"] == "dependabot_config":
            f, n = fix_dependabot(); files.append(f)
        else:
            fs, n = fix_workflow_perms(); files += fs
        notes.append(f"- [x] **{r['title']}** ({r['soc2']}): {n}")

    body = "\n".join([
        "## 🛡️ gh trust: compliance fixes",
        "",
        f"Score before: **{rep['score']}%**. Re-run the audit after merge to see the new score.",
        "",
        *notes,
        "",
        "**A human must approve this PR.** Settings-level gaps (branch protection, secret scanning, "
        "Dependabot alerts) need an admin and are listed in the scorecard issue.",
    ])
    print(body)
    sh("git", "add", *files)
    sh("git", "commit", "-m", "chore(compliance): fix SOC 2 gaps found by gh trust")
    sh("git", "push", "-u", "origin", branch)
    url = ghapi.gh("pr", "create", "-R", a.repo, "--title", "🛡️ Fix SOC 2 compliance gaps",
                   "--body", body, "--head", branch)
    print("🔀 PR opened:", url)


if __name__ == "__main__":
    main()
