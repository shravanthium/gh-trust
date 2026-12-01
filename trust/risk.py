"""Who wrote a change, and how risky is it?

Risk tiers: high > medium > low. A change takes the highest tier of any file it touches,
plus content signals from the diff when we have it.
"""
import re

AI_AGENTS = re.compile(r"copilot|claude|codex|cursor|devin|openhands|sweep|jules|gemini|amazon q|aider", re.I)
AUTOMATION = re.compile(r"\[bot\]|dependabot|renovate|github-actions|mergify", re.I)

HIGH_PATHS = [
    (r"(^|/)\.github/workflows/", "CI/CD workflow"),
    (r"(^|/)(auth|authn|authz|oauth|login|sso|jwt|crypto|cryptography|security|secrets?|iam|rbac)(/|[._-])", "auth / security code"),
    (r"(payment|billing|checkout|stripe|invoice|webhook)", "payments / webhooks"),
    (r"(^|/)(terraform|infra|deploy|helm|k8s|kubernetes)(/|$)|\.tf$|(^|/)Dockerfile", "infrastructure / deploy"),
    (r"(^|/)migrations?/", "database migration"),
    (r"(^|/)CODEOWNERS$|(^|/)\.github/dependabot\.ya?ml$", "governance config"),
    (r"\.env(\.|$)|(^|/)config/(prod|production)", "production config"),
]
MEDIUM_PATHS = [
    (r"(^|/)(package(-lock)?\.json|yarn\.lock|pnpm-lock\.yaml|go\.(mod|sum)|requirements.*\.txt|pyproject\.toml|"
     r"poetry\.lock|Cargo\.(toml|lock)|Gemfile(\.lock)?|pom\.xml|build\.gradle|.*\.csproj|Directory\.Packages\.props)$",
     "dependencies"),
]
LOW_PATHS = re.compile(r"(\.(md|txt|rst|png|jpe?g|gif|svg)$|(^|/)(docs?|tests?|testdata|__tests__|spec|baselines?|examples?)/|_test\.\w+$|\.test\.\w+$)", re.I)

DIFF_SIGNALS = [
    (r"^\+.*permissions:\s*write-all", "grants write-all to a workflow"),
    (r"^\+.*\b(contents|packages|id-token|actions):\s*write", "adds write permission to a workflow"),
    (r"^\+.*pull_request_target", "uses pull_request_target (runs untrusted code with secrets)"),
    (r"^\+.*(AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY|ghp_[A-Za-z0-9]{30,}|xox[baprs]-)", "possible hard-coded secret"),
    (r"^\+.*(verify\s*=\s*False|InsecureSkipVerify:\s*true|rejectUnauthorized:\s*false)", "disables TLS verification"),
    (r"^\+.*\b(eval\(|exec\(|dangerouslySetInnerHTML)", "dynamic code execution / raw HTML"),
]
ORDER = {"low": 0, "medium": 1, "high": 2}


def author_kind(name="", email="", login="", coauthors=""):
    who = " ".join([name or "", email or "", login or ""])
    if AI_AGENTS.search(who):
        return "ai-agent"
    if AUTOMATION.search(who):
        return "automation"
    if AI_AGENTS.search(coauthors or ""):
        return "ai-assisted"
    return "human"


def classify(paths, patches=None, lines_changed=0):
    tier, reasons = "low", []

    def bump(t, why):
        nonlocal tier
        if ORDER[t] > ORDER[tier]:
            tier = t
        if why not in reasons:
            reasons.append(why)

    def short(p):
        parts = p.split("/")
        return "/".join(parts[-2:]) if len(parts) > 2 else p

    for p in paths:
        hit = False
        if LOW_PATHS.search(p) and not re.search(r"(^|/)\.github/workflows/", p):
            continue  # docs, tests, fixtures
        for rx, why in HIGH_PATHS:
            if re.search(rx, p, re.I):
                bump("high", f"{why}: {short(p)}")
                hit = True
                break
        if hit:
            continue
        for rx, why in MEDIUM_PATHS:
            if re.search(rx, p, re.I):
                bump("medium", f"{why}: {short(p)}")
                hit = True
        if not hit and not LOW_PATHS.search(p):
            bump("medium", "source code")
    for patch in patches or []:
        for rx, why in DIFF_SIGNALS:
            if re.search(rx, patch or "", re.M):
                bump("high", why)
    if lines_changed > 800:
        bump("medium" if tier == "low" else tier, f"large change ({lines_changed} lines)")
    rank = lambda r: 0 if r == "source code" else (1 if r.startswith(("dependencies", "large")) else 2)
    reasons.sort(key=rank, reverse=True)
    return tier, reasons[:4]
