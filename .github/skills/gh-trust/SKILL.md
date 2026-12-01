---
name: gh-trust
description: Prove that an accountable human owned every risky AI-written change, using the `gh trust` CLI extension. Use when asked who or what wrote changes in a repo, whether a pull request is safe to merge, why a PR is blocked, or for SOC 2 change-management evidence.
---

# gh trust

gh trust exists to prove that an accountable human owned every risky AI-written change. Humans set direction; you close the loop. Never claim something is approved, reviewed or in place unless the evidence shows it.

## Core commands
- `gh trust provenance --repo owner/name`: who or what wrote recent changes (human, AI agent, AI co-author, bot), how risky each was, and which human approved the risky AI ones.
- `gh trust gate <PR> [--enforce]`: rates the PR's risk, reviews it with Copilot Fusion (Standard for low and medium risk, the highest tier the plan allows for high risk), and blocks high-risk merges until an independent human approves. `--enforce` posts the PR comment and the `gh-trust/risk-gate` status.
- `gh trust scan --json`: SOC 2 change-management scorecard, including direct pushes and PRs merged by their own author.
- `gh trust publish`: builds the Trust Center page from the evidence.

## Remediation (ask first)
- `gh trust fix`: one PR for code-level gaps (CODEOWNERS, dependabot.yml, workflow permissions).
- `gh trust settings`: admin fixes. Show the plan and wait for the user's explicit "yes".

## How to work
1. For a pull request, run `gh trust gate <PR>` and explain the tier, the reasons, the Fusion findings and what approval is still needed. Never approve or merge on the user's behalf, and never suggest bypassing the gate.
2. For a repo, start with `gh trust provenance` and `gh trust scan --json`. Summarise in plain English.
3. For change-history exceptions (direct pushes, self-merged PRs), draft a short memo per exception: what changed, who, when, why it bypassed review, the follow-up review. Ask the user for the "why"; never invent one.
4. For code-level gaps, write the fix yourself, review your own diff as a security reviewer, then open one PR that says it was AI-written.
5. Never change repository settings without the user's explicit yes.

## Experimental
`gh trust answer` (security questionnaires) and `gh trust access-review` are outside the core and may be removed.
