"""Model engines for the questionnaire agent.

copilot : GitHub Copilot CLI with Copilot Fusion (the live-demo path).
          Command is configurable because CLI flags may differ by version:
            TRUST_COPILOT_CMD   default: copilot
            TRUST_FUSION_DRAFT_TIER    default: standard  (cheap, fast)
            TRUST_FUSION_CRITIC_TIER   default: max       (Fusion may run Cascade/Critique internally)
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


FUSION_DRAFT_TIER = os.environ.get("TRUST_FUSION_DRAFT_TIER", "standard")
FUSION_CRITIC_TIER = os.environ.get("TRUST_FUSION_CRITIC_TIER", "max")
COPILOT_DRAFT = f"Copilot Fusion {FUSION_DRAFT_TIER.title()}"
COPILOT_CRITIC = f"Copilot Fusion {FUSION_CRITIC_TIER.title()}"


def copilot_chat(system, user, role="draft"):
    """Copilot CLI, non-interactive, with Copilot Fusion at the given effort tier:
    copilot --model fusion --fusion-tier <standard|high|max> -s -p PROMPT"""
    cmd = shlex.split(os.environ.get("TRUST_COPILOT_CMD", "copilot"))
    tier = FUSION_DRAFT_TIER if role == "draft" else FUSION_CRITIC_TIER
    prompt = f"{system}\n\n{user}\n\nReturn ONLY the JSON object, no prose, no code fences. Do not run tools or edit files."
    base = cmd + ["--model", "fusion", "--fusion-tier", tier]
    attempts = [base + ["-s", "--no-ask-user", "-p", prompt], base + ["-s", "-p", prompt], base + ["-p", prompt]]
    err = ""
    for full in attempts:
        p = subprocess.run(full, capture_output=True, text=True, timeout=600)
        if p.returncode == 0:
            return _extract_json(p.stdout)
        err = (p.stderr or p.stdout).strip()
        if not re.search(r"unknown|unrecognized|invalid (option|argument)", err, re.I):
            break  # a real error, not a flag mismatch
    raise RuntimeError(f"Copilot CLI (fusion {tier}) failed: {err[:600]}")


def chat(engine, role, system, user):
    """role: 'draft' (cheap first) or 'critic' (strong, independent)."""
    if engine == "copilot":
        return copilot_chat(system, user, role)
    if engine == "models":
        return models_chat(CHEAP if role == "draft" else STRONG, system, user)
    raise ValueError(engine)
