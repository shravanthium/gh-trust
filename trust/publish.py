"""gh trust publish: build the public Trust Center (GitHub Pages) + evidence files.

  gh trust publish                 # writes _site/ (index.html + evidence/latest.json)
  gh trust publish --out docs      # e.g. to serve Pages from /docs on main
The included workflow deploys _site/ to Pages and signs the evidence with an attestation.
"""
import argparse
import html
import json
import os
import string

from . import ghapi
from .answer import HERE, load_policies
from .scan import run

GROUPS = [("Change management", "CC8"), ("Access control", "CC6"), ("Vulnerability management", "CC7")]
CHIP = {"pass": ("pass", "Passing"), "fail": ("fail", "Remediation in progress"), "unknown": ("unknown", "Not assessed")}


def build(rep, policies, outdir):
    owner, name = rep["repo"].split("/")
    os.makedirs(os.path.join(outdir, "evidence"), exist_ok=True)
    with open(os.path.join(outdir, "evidence", "latest.json"), "w") as f:
        json.dump(rep, f, indent=2)

    groups = []
    for label, prefix in GROUPS:
        rows = [r for r in rep["results"] if r["soc2"].startswith(prefix)]
        if not rows:
            continue
        items = "".join(
            f'<div class="ctrl"><div><div class="t">{html.escape(r["title"].replace("`", ""))}</div>'
            f'<div class="s">SOC 2 {html.escape(r["soc2"])}</div></div>'
            f'<span class="chip {CHIP[r["status"]][0]}">{CHIP[r["status"]][1]}</span></div>' for r in rows)
        groups.append(f'<h2>{label} <small>{prefix}</small></h2><div class="group">{items}</div>')

    pols = "".join(
        f'<li><a href="https://github.com/{rep["repo"]}/blob/{rep["default_branch"]}/{p["path"]}">'
        f'{html.escape(p["title"])}</a><br><span style="color:#59636e;font-size:13px">{p["id"]}</span></li>'
        for p in policies)
    scored = [r for r in rep["results"] if r["status"] != "unknown"]
    tpl = string.Template(open(os.path.join(HERE, "templates", "trust-center.html")).read())
    page = tpl.safe_substitute(
        company=html.escape(owner), repo=rep["repo"], verified=rep["generated_at"].replace("T", " ").replace("+00:00", " UTC"),
        passing=sum(r["status"] == "pass" for r in scored), assessed=len(scored), policy_count=len(policies),
        groups="".join(groups), policies=pols, evidence_url="evidence/latest.json", evidence_file="latest.json")
    with open(os.path.join(outdir, "index.html"), "w") as f:
        f.write(page)
    return os.path.join(outdir, "index.html")


def main(argv=None):
    ap = argparse.ArgumentParser(prog="gh trust publish")
    ap.add_argument("--repo", default=None)
    ap.add_argument("--out", default="_site")
    a = ap.parse_args(argv)
    a.repo = a.repo or ghapi.current_repo()
    rep = run(a.repo)
    path = build(rep, load_policies(), a.out)
    owner, name = a.repo.split("/")
    print(f"🌐 Trust Center built: {path}")
    print(f"   Live after the workflow runs: https://{owner.lower()}.github.io/{name}/")
