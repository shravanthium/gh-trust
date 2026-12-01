# Contributing to gh trust

These rules apply to **everyone who opens issues or pull requests, people and AI agents alike.**
Read [ROADMAP.md](ROADMAP.md) first: it explains why gh trust exists and what it will not become.

## 1. Pass the filter
Before you open an issue or a pull request, answer:
> Does this help prove an accountable human owned a risky AI-written change?

If not, don't open it. Generic security scanning, dashboards and GRC features are `out-of-scope` and will be closed with a link to the roadmap.

## 2. Labels: every issue gets exactly one type and one pillar
| Group | Labels | Rule |
|---|---|---|
| Type | `type: feature`, `type: bug`, `type: docs`, `type: chore` | Exactly one |
| Pillar | `pillar: provenance`, `pillar: gate`, `pillar: evidence` | Exactly one; `type: chore` and `type: docs` may skip it |
| Status | `needs-triage`, `out-of-scope`, `experimental` | Set by maintainers |
| Help | `good first issue`, `help wanted` | Optional |

Issue forms add the type label and `needs-triage`. Name the pillar in the form; a maintainer adds the pillar label and the milestone when triaging.

## 3. Milestones
Every accepted issue belongs to one milestone: **v1.x: Trustworthy core**, **v2: Accountability ledger** or **v3: Reach**. Don't create new milestones.

## 4. Issues
- Use the issue forms. Blank issues are turned off.
- One problem per issue. Titles start with a verb: "Detect Devin bot commits", not "Devin support?".
- Say which pillar it strengthens and how it passes the filter.
- Security vulnerabilities: don't open a public issue; use GitHub's private vulnerability reporting on this repo.

## 5. Pull requests
- Link the issue (`Closes #123`). No issue, no PR, except typo fixes.
- Python 3.9+, standard library only (the optional Excel export may use openpyxl). Talk to GitHub through the `gh` CLI.
- Never crash on stage: every AI call must fall back to deterministic rules.
- Never change repository settings without an explicit human "yes".
- Every decision a command makes is written to `evidence/` as JSON. Don't change the evidence format without bumping its version.
- No workflow files in `.github/workflows/` of this repo (it is published on the GitHub Marketplace). Put workflow examples in `templates/`.
- Keep PRs small and say what you tested.

## 6. Rules for AI agents
AI agents (Copilot coding agent, Claude, Codex and others) must also follow [AGENTS.md](AGENTS.md). In short: pass the filter, label correctly, never invent evidence, and say in the PR that it was AI-written.
