#!/usr/bin/env python3
"""Apply admin-level settings fixes. Shows the plan, then asks a human to type 'yes'.

  gh trust settings
Humans set direction; the agent closes the loop.
"""
import argparse

from .ghapi import api
from . import ghapi
from .scan import run


def plan_for(rep):
    repo, br = rep["repo"], rep["default_branch"]
    fails = {r["id"] for r in rep["results"] if r["status"] != "pass"}
    steps = []
    if fails & {"branch_protection", "required_reviews"}:
        steps.append(("Protect default branch: require 1 review, code-owner review and the gh-trust risk gate", "PUT",
                      f"repos/{repo}/branches/{br}/protection",
                      {"required_status_checks": {"strict": False, "contexts": ["gh-trust/risk-gate"]}, "enforce_admins": False,
                       "required_pull_request_reviews": {"required_approving_review_count": 1,
                                                         "require_code_owner_reviews": True},
                       "restrictions": None, "allow_force_pushes": False, "allow_deletions": False}))
    if "secret_scanning" in fails:
        steps.append(("Enable secret scanning + push protection", "PATCH", f"repos/{repo}",
                      {"security_and_analysis": {"secret_scanning": {"status": "enabled"},
                                                 "secret_scanning_push_protection": {"status": "enabled"}}}))
    if "dependabot_alerts" in fails:
        steps.append(("Enable Dependabot alerts", "PUT", f"repos/{repo}/vulnerability-alerts", None))
        steps.append(("Enable Dependabot security updates", "PUT",
                      f"repos/{repo}/automated-security-fixes", None))
    if "workflow_default_perms" in fails:
        steps.append(("Make Actions token read-only by default", "PUT",
                      f"repos/{repo}/actions/permissions/workflow",
                      {"default_workflow_permissions": "read", "can_approve_pull_request_reviews": False}))
    return steps


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", default=None, help="owner/name (default: current repo)")
    ap.add_argument("--yes", action="store_true", help="skip the confirmation prompt")
    a = ap.parse_args(argv)
    a.repo = a.repo or ghapi.current_repo()
    steps = plan_for(run(a.repo))
    if not steps:
        print("All settings already compliant. 🎉")
        return
    print("Planned admin changes:")
    for i, (desc, m, path, _) in enumerate(steps, 1):
        print(f"  {i}. {desc}   [{m} {path}]")
    if not a.yes and input("\nApply these? Type 'yes': ").strip().lower() != "yes":
        print("Cancelled. Nothing changed.")
        return
    for desc, m, path, body in steps:
        s, _ = api(path, method=m, body=body)
        print(("✅" if s == 200 else f"❌ HTTP {s}"), desc)


if __name__ == "__main__":
    main()
