"""Thin wrapper around the `gh` CLI so we need no extra Python packages.

Set AUDIT_FIXTURE=path/to/fixture.json to run fully offline (demo backup):
the fixture maps "METHOD path" -> [status, data].
"""
import json
import os
import re
import subprocess

_FIXTURE = None
CALL_LOG = []  # every API call made, kept as audit evidence


def _fixture():
    global _FIXTURE
    if _FIXTURE is None and os.environ.get("AUDIT_FIXTURE"):
        with open(os.environ["AUDIT_FIXTURE"]) as f:
            _FIXTURE = json.load(f)
    return _FIXTURE


def api(path, method="GET", body=None):
    """Return (status, data). status 200 means success (incl. 204)."""
    fx = _fixture()
    if fx is not None:
        key = re.sub(r"&since=[^&]*", "", f"{method} {path}")
        status, data = fx.get(key, [404, None])
        CALL_LOG.append({"method": method, "path": path, "status": status})
        return status, data

    cmd = ["gh", "api", "-X", method, path, "-H", "Accept: application/vnd.github+json"]
    stdin = None
    if body is not None:
        cmd += ["--input", "-"]
        stdin = json.dumps(body)
    p = subprocess.run(cmd, input=stdin, capture_output=True, text=True)
    if p.returncode != 0:
        m = re.search(r"HTTP (\d{3})", p.stderr)
        status = int(m.group(1)) if m else 0
        CALL_LOG.append({"method": method, "path": path, "status": status})
        return status, None
    out = p.stdout.strip()
    try:
        data = json.loads(out) if out else None
    except json.JSONDecodeError:
        data = out
    CALL_LOG.append({"method": method, "path": path, "status": 200})
    return 200, data


def gh(*args, stdin=None, check=True):
    """Run any other gh command (issue, pr, label...)."""
    p = subprocess.run(["gh", *args], input=stdin, capture_output=True, text=True)
    if check and p.returncode != 0:
        raise RuntimeError(f"gh {' '.join(args)} failed: {p.stderr.strip()}")
    return p.stdout.strip()


def current_repo():
    """owner/name of the repo in the current directory."""
    try:
        return gh("repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner")
    except RuntimeError:
        raise SystemExit("Not inside a GitHub repo clone. Pass --repo owner/name.")
