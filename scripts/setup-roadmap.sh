#!/usr/bin/env bash
# Creates labels, milestones and roadmap issues. Safe to re-run: labels are upserted,
# milestones and issues are skipped if one with the same title exists.
set -euo pipefail
REPO="${1:-$(gh repo view --json nameWithOwner -q .nameWithOwner)}"
echo "▶ $REPO"

label() { gh label create "$1" --color "$2" --description "$3" --force -R "$REPO" >/dev/null; }
label "type: feature"       1F6FEB "New capability"
label "type: bug"           D73A4A "Something is wrong"
label "type: docs"          0E8A16 "Documentation"
label "type: chore"         6E7781 "Maintenance, tests, cleanup"
label "pillar: provenance"  8250DF "Who or what wrote the change"
label "pillar: gate"        BF3989 "Risk-matched review and human sign-off"
label "pillar: evidence"    1A7F37 "Signed, verifiable proof"
label "needs-triage"        FBCA04 "Waiting for a maintainer"
label "out-of-scope"        E4E669 "Doesn't pass the roadmap filter"
label "experimental"        C5DEF5 "Outside the core; may be removed"
label "good first issue"    7057FF "Good for newcomers"
label "help wanted"         008672 "Extra attention is needed"
echo "  ✓ labels"

milestone() {
  if ! gh api "repos/$REPO/milestones?state=all&per_page=100" -q '.[].title' | grep -qxF "$1"; then
    gh api -X POST "repos/$REPO/milestones" -f title="$1" -f description="$2" >/dev/null
  fi
}
M1="v1.x: Trustworthy core"; M2="v2: Accountability ledger"; M3="v3: Reach"
milestone "$M1" "Make provenance, the gate and evidence reliable"
milestone "$M2" "Signed decisions, org-wide view, auditor exports"
milestone "$M3" "Org rollout, Copilot Chat, GitHub App"
echo "  ✓ milestones"

issue() { # title, labels, milestone, body
  if gh issue list -R "$REPO" --state all --search "in:title \"$1\"" --json title -q '.[].title' | grep -qxF "$1"; then return; fi
  gh issue create -R "$REPO" --title "$1" --label "$2" --milestone "$3" --body "$4" >/dev/null
  echo "  + $1"
}
F="Part of [ROADMAP.md](../blob/main/ROADMAP.md)."
issue "Detect more AI agents and report unknown honestly" "type: feature,pillar: provenance,good first issue" "$M1" "Recognise Copilot coding agent metadata, Claude, Codex, Devin and Cursor bot accounts and commit trailers. When unsure, record \`unknown\` rather than guessing. $F"
issue "Make the risk policy configurable with .github/gh-trust.yml" "type: feature,pillar: gate" "$M1" "Let teams define their own high, medium and low paths and diff signals, and the Fusion tier per risk level. Defaults stay as today. $F"
issue "Only count approvals made after the last push" "type: feature,pillar: gate" "$M1" "An agent can push new code after a human approves. The gate should ignore approvals older than the PR's latest commit. $F"
issue "Verify Copilot Fusion in GitHub Actions and document the token" "type: docs,pillar: gate" "$M1" "Confirm which token permission COPILOT_GITHUB_TOKEN needs for the Copilot CLI in Actions, and document it in the README. $F"
issue "Record the Fusion tier that reviewed each PR in the evidence" "type: feature,pillar: evidence" "$M1" "Store the requested and actual Fusion tier (after plan fallback) in the gate evidence JSON and the PR comment. $F"
issue "Add unit tests for risk classification and gate decisions" "type: chore" "$M1" "Use the offline fixture so tests run without network. No workflow files in this repo; document how to run them locally. $F"
issue "Version the evidence JSON format (v1)" "type: feature,pillar: evidence" "$M1" "Add a schema_version field and a JSON Schema file for gate, provenance and scan evidence. $F"
issue "Mark answer and access-review as experimental" "type: docs" "$M1" "They don't pass the roadmap filter. Label them experimental in --help and the README. $F"
issue "Sign every gate decision with an artifact attestation" "type: feature,pillar: evidence" "$M2" "Each gate decision becomes a signed record that anyone can verify with gh attestation verify. $F"
issue "Org-wide provenance report" "type: feature,pillar: provenance" "$M2" "Run provenance across every repo in an organisation and summarise AI share and approval rates. $F"
issue "Auditor export for a date range" "type: feature,pillar: evidence" "$M2" "One evidence pack listing every high-risk AI change in a period, who approved it and when. $F"
issue "Auditor sampling mode" "type: feature,pillar: evidence" "$M2" "Pick a random sample of changes from the audit period and show the proof for each. $F"
issue "One-click org rollout with rulesets and required workflows" "type: feature,pillar: gate" "$M3" "Make the risk gate a required check across an organisation in one step. $F"
issue "Explain why a PR is blocked from Copilot Chat" "type: feature,pillar: gate" "$M3" "Ask '@gh-trust why is this PR blocked?' and get the tier, reasons and what approval is needed. $F"
issue "Distribute as a GitHub App" "type: feature,pillar: gate" "$M3" "For teams that don't want to manage Actions workflows. $F"
echo "✅ Roadmap ready: https://github.com/$REPO/milestones"
