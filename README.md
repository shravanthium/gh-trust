# gh trust

**Ship at agent speed. Prove a human was accountable.**

AI agents now open a large share of pull requests. SOC 2 and every enterprise customer still ask one question:
*was each change to production reviewed by an accountable human?* Agentic development quietly breaks that.
`gh trust` puts the answer back, inside GitHub, using Copilot Fusion to spend review effort where the risk is.

```
gh extension install shravanthium/gh-trust

gh trust provenance --repo owner/name      who/what wrote each change, how risky, did a human approve (any repo)
gh trust gate 42 --enforce                  risk-tiered Copilot Fusion review; blocks risky merges until a human approves
gh trust scan --issue                       SOC 2 scorecard incl. change-history exceptions
gh trust publish                            Trust Center on GitHub Pages, evidence signed with artifact attestations
gh trust fix | settings | access-review | answer   (remediation PR, admin fixes, access review, questionnaires)
```

## How Copilot Fusion is used
| PR risk tier (from paths + diff) | Review | Merge rule |
|---|---|---|
| 🟢 Low: docs, tests | **Fusion Standard**: quick, cheap | can merge |
| 🟡 Medium: source, dependencies | **Fusion Standard** | + 1 human approval |
| 🔴 High: auth, crypto, payments, CI workflows, infra, migrations, secrets | **Fusion Max**: deep critique | + 1 independent human approval; blocked until then |

Every decision is saved as evidence (author type, tier, reviewer model, human approver) = SOC 2 CC8.1 / separation of duties.

- Fusion runs through the Copilot CLI (`--engine copilot`, default). Set the exact names with
  `TRUST_COPILOT_DRAFT_MODEL` (default `copilot-fusion-standard`) and `TRUST_COPILOT_CRITIC_MODEL` (default `copilot-fusion-max`);
  CLI binary via `TRUST_COPILOT_CMD`. **Confirm names + non-interactive flag with your GitHub expert.**
- In Actions the gate uses GitHub Models (`--engine models`); `--engine offline` is rule-based. Any engine failure falls back to offline, so the demo never crashes.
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

## Continuous use in a repo
- `templates/trust-workflow.yml`: scorecard issue + Trust Center + signed evidence on every merge and weekly.
- `templates/gate-workflow.yml`: risk gate on every PR and review. Make `gh-trust/risk-gate` a required check (`gh trust settings`).
- `.github/skills/gh-trust/SKILL.md`: Agent Skill so Copilot (or any agent) can run the workflow for you.

_SOC 2 mapping is indicative (AICPA TSC 2017), not an auditor's opinion._

