# gh trust roadmap

## Why this project exists
AI agents write code faster than anyone can be held accountable for it.
**gh trust exists to prove that an accountable human owned every risky AI-written change.**

## The moat: three pillars
| Pillar | Label | What it means |
|---|---|---|
| Provenance | `pillar: provenance` | Knowing whether a change was written by a human, an AI agent or an AI co-author |
| Risk-matched human gate | `pillar: gate` | Copilot Fusion review effort that scales with risk, plus required human sign-off on high risk |
| Signed, GitHub-native evidence | `pillar: evidence` | Proof that lives where the code lives and anyone can verify |

## The filter
Every feature must answer **yes** to:
> Does this help prove an accountable human owned a risky AI-written change?

If the answer is no, it is out of scope (label `out-of-scope`), however useful it sounds.

## Milestones
### v1.x: Trustworthy core
- Detect more AI agents (Copilot agent metadata, Claude, Codex, Devin, Cursor), and say "unknown" rather than guess
- Risk policy as config (`.github/gh-trust.yml`)
- Stale approvals: an approval only counts if it came after the last push
- Copilot Fusion verified in GitHub Actions; record the tier that reviewed each PR
- Tests and a stable evidence format (v1)
- Mark `answer` and `access-review` as experimental

### v2: Accountability ledger
- Sign every gate decision with an artifact attestation
- Org-wide provenance across all repos
- Auditor export: every high-risk AI change in a date range, and who approved it
- Auditor sampling mode

### v3: Reach
- One-click org rollout with rulesets and required workflows
- ~~Ask in Copilot Chat why a PR is blocked~~ shipped in v1.1.0 as the Repo City canvas (`why_blocked`)
- GitHub App distribution

## Not doing
- A full compliance platform (policy management, vendor risk, HR onboarding)
- Generic security scanning (CodeQL, Scorecard and Dependabot already do this; link to them)
- A separate dashboard: everything stays in GitHub's own UI
  (Repo City lives inside GitHub Pages and the Copilot app and only shows evidence GitHub already holds; no decisions are made there)
- Questionnaire automation as a headline feature
