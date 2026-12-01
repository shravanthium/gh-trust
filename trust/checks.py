"""SOC 2 control checks against a GitHub repository.

SOC 2 mapping is indicative (Trust Services Criteria 2017), not an auditor opinion.
Each check returns a dict:
  id, title, soc2, status (pass|fail|unknown), observed, endpoint, fix_type (pr|setting), remediation
"""
import base64
import datetime as dt
import re

from .ghapi import api


def _file(repo, path):
    status, data = api(f"repos/{repo}/contents/{path}")
    if status != 200 or not isinstance(data, dict):
        return None
    try:
        return base64.b64decode(data.get("content", "")).decode("utf-8", "replace")
    except Exception:
        return ""


def _result(cid, title, soc2, status, observed, endpoint, fix_type, remediation):
    return dict(id=cid, title=title, soc2=soc2, status=status, observed=observed,
                endpoint=endpoint, fix_type=fix_type, remediation=remediation)


class Ctx:
    """Fetches shared data once."""

    def __init__(self, repo):
        self.repo = repo
        s, self.meta = api(f"repos/{repo}")
        if s != 200:
            raise SystemExit(f"Cannot read repo {repo} (HTTP {s}). Check the name and `gh auth status`.")
        self.branch = self.meta.get("default_branch", "main")
        self.prot_status, self.protection = api(f"repos/{repo}/branches/{self.branch}/protection")
        _, rules = api(f"repos/{repo}/rules/branches/{self.branch}")
        self.rules = rules if isinstance(rules, list) else []
        owner = self.meta.get("owner") or {}
        self.org = owner.get("login") if owner.get("type") == "Organization" else None

    def pr_rule(self):
        for r in self.rules:
            if r.get("type") == "pull_request":
                return r.get("parameters", {}) or {}
        return None


def check_branch_protection(c):
    ep = f"repos/{c.repo}/branches/{c.branch}/protection (+ rulesets)"
    if c.prot_status == 200 or c.pr_rule() is not None:
        return _result("branch_protection", f"Default branch `{c.branch}` is protected", "CC8.1",
                       "pass", "Branch protection or ruleset active", ep, "setting", "")
    status = "unknown" if c.prot_status == 403 else "fail"
    obs = "Token lacks admin read" if status == "unknown" else "No protection, no ruleset"
    return _result("branch_protection", f"Default branch `{c.branch}` is protected", "CC8.1",
                   status, obs, ep, "setting",
                   "Protect the default branch: block force-push and require pull requests.")


def check_required_reviews(c):
    n = 0
    if c.prot_status == 200 and c.protection:
        n = (c.protection.get("required_pull_request_reviews") or {}).get("required_approving_review_count", 0)
    pr = c.pr_rule()
    if pr:
        n = max(n, pr.get("required_approving_review_count", 0))
    ok = n >= 1
    return _result("required_reviews", "Changes need at least 1 approving review", "CC8.1",
                   "pass" if ok else ("unknown" if c.prot_status == 403 else "fail"),
                   f"required_approving_review_count = {n}",
                   f"repos/{c.repo}/branches/{c.branch}/protection", "setting",
                   "" if ok else "Require ≥1 approving review (and code-owner review) before merge.")


def check_codeowners(c):
    for p in ("CODEOWNERS", ".github/CODEOWNERS", "docs/CODEOWNERS"):
        if _file(c.repo, p) is not None:
            return _result("codeowners", "CODEOWNERS defines accountable reviewers", "CC8.1 / CC6.3",
                           "pass", f"Found {p}", f"repos/{c.repo}/contents/{p}", "pr", "")
    return _result("codeowners", "CODEOWNERS defines accountable reviewers", "CC8.1 / CC6.3",
                   "fail", "No CODEOWNERS file", f"repos/{c.repo}/contents/.github/CODEOWNERS", "pr",
                   "Add .github/CODEOWNERS so every change has a named owner.")


def check_secret_scanning(c):
    sa = c.meta.get("security_and_analysis")
    ep = f"repos/{c.repo} → security_and_analysis"
    if not sa:
        return _result("secret_scanning", "Secret scanning + push protection on", "CC6.1 / CC7.1",
                       "unknown", "Not visible (needs admin token)", ep, "setting",
                       "Enable secret scanning and push protection.")
    ss = (sa.get("secret_scanning") or {}).get("status")
    pp = (sa.get("secret_scanning_push_protection") or {}).get("status")
    ok = ss == "enabled" and pp == "enabled"
    return _result("secret_scanning", "Secret scanning + push protection on", "CC6.1 / CC7.1",
                   "pass" if ok else "fail", f"secret_scanning={ss}, push_protection={pp}", ep, "setting",
                   "" if ok else "Enable secret scanning and push protection.")


def check_dependabot_alerts(c):
    s, _ = api(f"repos/{c.repo}/vulnerability-alerts")
    ok = s == 200
    return _result("dependabot_alerts", "Dependabot vulnerability alerts on", "CC7.1",
                   "pass" if ok else ("unknown" if s == 403 else "fail"),
                   "enabled" if ok else f"HTTP {s} (disabled)",
                   f"repos/{c.repo}/vulnerability-alerts", "setting",
                   "" if ok else "Turn on Dependabot alerts.")


def check_dependabot_config(c):
    for p in (".github/dependabot.yml", ".github/dependabot.yaml"):
        if _file(c.repo, p) is not None:
            return _result("dependabot_config", "Automated dependency updates configured", "CC7.1 / CC8.1",
                           "pass", f"Found {p}", f"repos/{c.repo}/contents/{p}", "pr", "")
    return _result("dependabot_config", "Automated dependency updates configured", "CC7.1 / CC8.1",
                   "fail", "No .github/dependabot.yml", f"repos/{c.repo}/contents/.github/dependabot.yml",
                   "pr", "Add .github/dependabot.yml for weekly dependency updates.")


def check_default_workflow_permissions(c):
    s, d = api(f"repos/{c.repo}/actions/permissions/workflow")
    ep = f"repos/{c.repo}/actions/permissions/workflow"
    if s != 200 or not isinstance(d, dict):
        return _result("workflow_default_perms", "Actions token is read-only by default", "CC6.3",
                       "unknown", f"HTTP {s}", ep, "setting", "Set default workflow permissions to read.")
    perm = d.get("default_workflow_permissions")
    approve = d.get("can_approve_pull_request_reviews")
    ok = perm == "read" and not approve
    return _result("workflow_default_perms", "Actions token is read-only by default", "CC6.3",
                   "pass" if ok else "fail", f"default={perm}, can_approve_prs={approve}", ep, "setting",
                   "" if ok else "Set default workflow permissions to read; block Actions approving PRs.")


def check_workflow_permissions_declared(c):
    ep = f"repos/{c.repo}/contents/.github/workflows"
    s, listing = api(ep)
    if s != 200 or not isinstance(listing, list):
        return _result("workflow_perms_declared", "Every workflow declares least-privilege permissions",
                       "CC6.3", "pass", "No workflows", ep, "pr", "")
    missing = []
    for f in listing:
        name = f.get("name", "")
        if not name.endswith((".yml", ".yaml")):
            continue
        text = _file(c.repo, f".github/workflows/{name}") or ""
        if not re.search(r"^permissions:", text, re.M):
            missing.append(name)
    ok = not missing
    return _result("workflow_perms_declared", "Every workflow declares least-privilege permissions", "CC6.3",
                   "pass" if ok else "fail",
                   "All workflows declare permissions" if ok else f"Missing in: {', '.join(missing)}",
                   ep, "pr", "" if ok else "Add `permissions: contents: read` at the top of each workflow.")


def check_change_history(c, days=90):
    """SOC 2 Type II tests the whole period, not today's settings."""
    since = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=days)).strftime("%Y-%m-%dT%H:%M:%SZ")
    ep = f"repos/{c.repo}/commits + pulls (last {days} days)"
    s, commits = api(f"repos/{c.repo}/commits?sha={c.branch}&since={since}&per_page=30")
    direct = []
    for cm in commits if isinstance(commits, list) else []:
        s2, prs = api(f"repos/{c.repo}/commits/{cm['sha']}/pulls")
        if s2 == 200 and not prs:
            info = cm.get("commit", {})
            who = (cm.get("author") or {}).get("login") or info.get("author", {}).get("name", "?")
            direct.append({"sha": cm["sha"][:7], "message": info.get("message", "").splitlines()[0][:70],
                           "author": who, "date": info.get("author", {}).get("date", "")})
    s, pulls = api(f"repos/{c.repo}/pulls?state=closed&base={c.branch}&per_page=30")
    unreviewed = []
    for p in pulls if isinstance(pulls, list) else []:
        if not p.get("merged_at") or p["merged_at"] < since:
            continue
        s3, reviews = api(f"repos/{c.repo}/pulls/{p['number']}/reviews")
        author = (p.get("user") or {}).get("login")
        approvers = {(r.get("user") or {}).get("login") for r in (reviews or [])
                     if r.get("state") == "APPROVED"} - {author, None}
        if not approvers:
            unreviewed.append({"number": p["number"], "title": p.get("title", "")[:70],
                               "author": author, "merged_at": p["merged_at"]})
    ok = not direct and not unreviewed
    obs = (f"0 exceptions in {days} days" if ok else
           f"{len(direct)} direct push(es), {len(unreviewed)} merge(s) without independent approval")
    r = _result("change_history", f"Every change in the last {days} days was peer-reviewed", "CC8.1",
                "pass" if ok else "fail", obs, ep, "process",
                "" if ok else "Explain each exception (emergency change memo) and enforce reviews going forward.")
    r["details"] = {"direct_pushes": direct, "unreviewed_merges": unreviewed}
    return r


def check_admin_access(c, limit=3):
    ep = f"repos/{c.repo}/collaborators"
    s, users = api(f"repos/{c.repo}/collaborators?affiliation=all&per_page=100")
    if s != 200 or not isinstance(users, list):
        return _result("admin_access", f"Admin access limited (≤{limit} people)", "CC6.3",
                       "unknown", f"HTTP {s}", ep, "setting", "Review who holds admin.")
    admins = [u.get("login") for u in users if (u.get("permissions") or {}).get("admin")]
    ok = len(admins) <= limit
    return _result("admin_access", f"Admin access limited (≤{limit} people)", "CC6.3",
                   "pass" if ok else "fail", f"{len(admins)} admin(s): {', '.join(admins[:6])}", ep, "setting",
                   "" if ok else "Remove admin from people who don't need it.")


def check_org_2fa(c):
    if not c.org:
        return None  # personal repo: no org members to check
    ep = f"orgs/{c.org}/members?filter=2fa_disabled"
    s, users = api(ep)
    if s != 200 or not isinstance(users, list):
        return _result("org_2fa", "Every org member uses 2FA", "CC6.1", "unknown",
                       f"HTTP {s} (needs org owner token)", ep, "setting", "Require 2FA for the organization.")
    ok = not users
    return _result("org_2fa", "Every org member uses 2FA", "CC6.1", "pass" if ok else "fail",
                   "All members have 2FA" if ok else f"{len(users)} without 2FA: {', '.join(u['login'] for u in users[:5])}",
                   ep, "setting", "" if ok else "Require 2FA in organization settings.")


ALL_CHECKS = [
    check_branch_protection,
    check_required_reviews,
    check_codeowners,
    check_secret_scanning,
    check_dependabot_alerts,
    check_dependabot_config,
    check_default_workflow_permissions,
    check_workflow_permissions_declared,
    check_admin_access,
    check_org_2fa,
    check_change_history,
]
