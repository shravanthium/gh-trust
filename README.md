# gh trust

**Ship at agent speed. Prove a human was accountable.**

AI agents now open a large share of pull requests. SOC 2 and every enterprise customer still ask one question:
*was each change to production reviewed by an accountable human?* Agentic development quietly breaks that.
`gh trust` puts the answer back, inside GitHub, using Copilot Fusion to spend review effort where the risk is.

**Website:** [shravanthium.com/gh-trust](https://shravanthium.com/gh-trust/) · **Marketplace:** `uses: shravanthium/gh-trust@v1`

```
gh extension install shravanthium/gh-trust

gh trust provenance --repo owner/name      who/what wrote each change, how risky, did a human approve (any repo)
gh trust gate 42 --enforce                  risk-tiered Copilot Fusion review; blocks risky merges until a human approves
gh trust scan --issue                       SOC 2 scorecard incl. change-history exceptions
gh trust publish                            Trust Center on GitHub Pages, evidence signed with artifact attestations
gh trust fix | settings                     remediation PR for code gaps; admin fixes after you type yes
gh trust answer | access-review            experimental: questionnaires, quarterly access review
```

## How Copilot Fusion is used
| PR risk tier (from paths + diff) | Review | Merge rule |
|---|---|---|
| 🟢 Low: docs, tests | **Fusion Standard**: quick, cheap | can merge |
| 🟡 Medium: source, dependencies | **Fusion Standard** | + 1 human approval |
| 🔴 High: auth, crypto, payments, CI workflows, infra, migrations, secrets | **Highest Fusion tier your plan allows** (Max → High → Standard) | + 1 independent human approval; blocked until then |

Every decision is saved as evidence (author type, tier, reviewer model, human approver) = SOC 2 CC8.1 / separation of duties.

- Fusion runs through the Copilot CLI (`--engine copilot`, default): `copilot --model fusion --fusion-tier <tier> -s -p …`.
  Tiers: `TRUST_FUSION_DRAFT_TIER` (default `standard`) and `TRUST_FUSION_CRITIC_TIER` (default `max`); binary via `TRUST_COPILOT_CMD`.
- In GitHub Actions, the action uses Copilot Fusion when you pass `copilot-token`, otherwise GitHub Models. `--engine offline` is rule-based. If any AI engine fails, gh trust falls back to the rules, so a gate never errors out.
- Risk tiers are path/diff heuristics; authorship comes from commit author, PR author and `Co-authored-by` trailers.

## Install
```bash
gh extension install shravanthium/gh-trust
```
Or run it without installing, from a clone, in a project-local environment:
```bash
source dev-env.sh      # .venv + local Copilot CLI, nothing global
trust --help
```

## Use it as a GitHub Action
Gate every pull request, with no install:
```yaml
name: gh trust
on:
  pull_request:
  pull_request_review:
    types: [submitted, dismissed]
permissions:
  contents: read
  pull-requests: write
  issues: write
  statuses: write
  models: read
jobs:
  gate:
    runs-on: ubuntu-latest
    steps:
      - uses: shravanthium/gh-trust@v1
        with:
          copilot-token: ${{ secrets.COPILOT_GITHUB_TOKEN }}   # optional: review with Copilot Fusion
```
Then make `gh-trust/risk-gate` a required status check in branch protection. Without `copilot-token`, reviews use GitHub Models.
An approval counts only when its reviewed commit matches the current PR head. A stale approval, missing commit ID, or later decisive non-approval does not satisfy the human gate. The same rule is used in CLI provenance reports.

Other commands: `command: scan` (SOC 2 scorecard issue) and `command: provenance`. Outputs: `tier`, `allowed`.

## Continuous use in a repo
- `templates/trust-workflow.yml`: scorecard issue + Trust Center + signed evidence on every merge and weekly.
- `templates/gate-workflow.yml`: risk gate on every PR and review (same as the action example above). Make `gh-trust/risk-gate` a required check (`gh trust settings`).
- `.github/skills/gh-trust/SKILL.md`: Agent Skill so Copilot (or any agent) can run the workflow for you.

_SOC 2 mapping is indicative (AICPA TSC 2017), not an auditor's opinion._


## Repo City: see who signed for the AI

Your repository as a voxel city. Every folder is a building and every change is a floor. Glass floors were written with AI. A red flag marks every change that needed a human but has no approval from anyone other than its author, and a reviewer walks over and climbs to each one.

![Repo City](copilot/repo-city/assets/preview.png)

- **In the GitHub Copilot app:** a canvas that reads your repo through `gh` and lets you ask Copilot "which risky changes have no reviewer?" or "why is PR 42 blocked?" (including approvals that went stale after new pushes).
  ```
  copilot plugin marketplace add shravanthium/gh-trust
  copilot plugin install repo-city@gh-trust
  ```
- **On the web:** [shravanthium.com/gh-trust/city](https://shravanthium.com/gh-trust/city/) scans any repo in your browser with a read-only token. Nothing is stored.

## Roadmap and contributing
Why gh trust exists, what it will and won't become: [ROADMAP.md](ROADMAP.md). Rules for people and AI agents: [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md).

## License
MIT. Fonts in `docs/fonts/` are under the SIL Open Font License 1.1. Security issues: see [SECURITY.md](SECURITY.md).
