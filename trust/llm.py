"""Model engines for the questionnaire agent.

copilot : GitHub Copilot CLI with Copilot Fusion (the live-demo path).
          Command is configurable because CLI flags may differ by version:
            TRUST_COPILOT_CMD   default: copilot
            TRUST_COPILOT_DRAFT_MODEL  default: copilot-fusion-standard (cheap, fast)
            TRUST_COPILOT_CRITIC_MODEL default: copilot-fusion-max (Fusion may run Critique internally)
models  : GitHub Models REST API, two models wired as a Fusion-style Cascade + Critique.
offline : no model; deterministic rules. Demo safety net.
"""
import json
import os
import re
import shlex
import subprocess
import urllib.request

from . import ghapi

MODELS_URL = "https://models.github.ai/inference/chat/completions"
CHEAP = os.environ.get("TRUST_DRAFT_MODEL", "openai/gpt-4.1-mini")
STRONG = os.environ.get("TRUST_CRITIC_MODEL", "openai/gpt-4.1")


def _extract_json(text):
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        raise ValueError("Model did not return JSON:\n" + text[:500])
    return json.loads(m.group(0))


def _token():
    return os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN") or ghapi.gh("auth", "token")


def models_chat(model, system, user):
    body = {"model": model, "temperature": 0,
            "response_format": {"type": "json_object"},
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]}
    req = urllib.request.Request(MODELS_URL, data=json.dumps(body).encode(), method="POST", headers={
        "Authorization": f"Bearer {_token()}", "Content-Type": "application/json",
        "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=120) as r:
        data = json.load(r)
    return _extract_json(data["choices"][0]["message"]["content"])


COPILOT_DRAFT = os.environ.get("TRUST_COPILOT_DRAFT_MODEL", "copilot-fusion-standard")
COPILOT_CRITIC = os.environ.get("TRUST_COPILOT_CRITIC_MODEL", "copilot-fusion-max")


def copilot_chat(system, user, role="draft"):
    cmd = shlex.split(os.environ.get("TRUST_COPILOT_CMD", "copilot"))
    model = COPILOT_DRAFT if role == "draft" else COPILOT_CRITIC
    prompt = f"{system}\n\n{user}\n\nReturn ONLY the JSON object, no prose, no code fences. Do not run tools."
    full = cmd + (["--model", model] if model else []) + ["-p", prompt]
    p = subprocess.run(full, capture_output=True, text=True, timeout=600)
    if p.returncode != 0:
        raise RuntimeError(f"Copilot CLI failed ({' '.join(full[:3])} ...): {p.stderr.strip()[:400]}")
    return _extract_json(p.stdout)


def chat(engine, role, system, user):
    """role: 'draft' (cheap first) or 'critic' (strong, independent)."""
    if engine == "copilot":
        return copilot_chat(system, user, role)
    if engine == "models":
        return models_chat(CHEAP if role == "draft" else STRONG, system, user)
    raise ValueError(engine)
