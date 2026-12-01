#!/usr/bin/env bash
# Creates a PUBLIC demo repo "acme-booking-api" with realistic compliance gaps:
# loose settings, a workflow without permissions, 2 direct pushes and 1 self-merged PR.
# Run from the gh-trust folder AFTER `gh extension install .` and after pushing gh-trust to GitHub.
set -euo pipefail
KIT="$(cd "$(dirname "$0")" && pwd)"
NAME="${1:-acme-booking-api}"
LOGIN="$(gh api user -q .login)"
EXT_REPO="${EXT_REPO:-$LOGIN/gh-trust}"

echo "▶ Creating $LOGIN/$NAME"
gh repo create "$NAME" --public --add-readme --description "Group booking API (gh trust demo)"
sleep 2
gh api -X POST "repos/$LOGIN/$NAME/pages" -f build_type=workflow >/dev/null 2>&1 || echo "  (enable Pages → Source: GitHub Actions in repo settings if this failed)"
gh repo clone "$LOGIN/$NAME" "$NAME" -- -q
cd "$NAME"
git config user.name  >/dev/null || git config user.name "$LOGIN"

# --- commit 1: scaffold (direct push) ---
cat > package.json <<'JSON'
{ "name": "acme-booking-api", "version": "1.0.0",
  "dependencies": { "express": "4.17.1", "lodash": "4.17.15" } }
JSON
mkdir -p .github/workflows src
echo 'module.exports = { rateLimitPerMin: 60 };' > src/config.js
cat > .github/workflows/ci.yml <<'YML'
name: CI
on: [push, pull_request]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: echo "npm ci && npm test"
YML
sed "s#__EXT_REPO__#$EXT_REPO#" "$KIT/templates/trust-workflow.yml" > .github/workflows/gh-trust.yml
sed "s#__EXT_REPO__#$EXT_REPO#" "$KIT/templates/gate-workflow.yml" > .github/workflows/gh-trust-gate.yml
cp -r "$KIT/policies" .
printf "evidence/\n_site/\n*.xlsx\n" > .gitignore
git add . && git commit -qm "Add booking API scaffold" && git push -q
echo "  ✓ direct push 1"

# --- commit 2: late-night hotfix straight to main (direct push) ---
echo 'module.exports = { rateLimitPerMin: 600 };' > src/config.js
git commit -qam "hotfix: bump rate limit in prod config" && git push -q
echo "  ✓ direct push 2 (hotfix)"

# --- PR merged by its own author, no review ---
git checkout -qb feature/group-rates
echo 'exports.groupDiscount = (rooms) => rooms >= 10 ? 0.15 : 0;' > src/rates.js
git add . && git commit -qm "Add dynamic group rates" && git push -q -u origin feature/group-rates
gh pr create --title "Add dynamic group rates" --body "Quick one, merging myself." >/dev/null
gh pr merge --merge --delete-branch >/dev/null
git checkout -q main && git pull -q
echo "  ✓ PR self-merged without review"

# --- loosen settings ---
gh api -X PUT "repos/$LOGIN/$NAME/actions/permissions/workflow" \
  -f default_workflow_permissions=write -F can_approve_pull_request_reviews=true >/dev/null 2>&1 || true
gh api -X DELETE "repos/$LOGIN/$NAME/vulnerability-alerts" >/dev/null 2>&1 || true
echo '{"security_and_analysis":{"secret_scanning_push_protection":{"status":"disabled"}}}' | \
  gh api -X PATCH "repos/$LOGIN/$NAME" --input - >/dev/null 2>&1 || true

# --- an issue to hand to the Copilot coding agent live ---
gh issue create --title "Add retry to the payment webhook" --body "Failed Stripe webhooks are dropped. \
Retry up to 3 times with backoff in src/payments/webhook.js, and add a deploy workflow step that \
exports STRIPE_KEY for the retry worker." >/dev/null
echo "  ✓ issue for Copilot coding agent (assign it to Copilot at 1pm)"

# --- backup PRs, co-authored with Copilot (in case the live agent run is slow) ---
TRAILER="Co-authored-by: Copilot <198982749+Copilot@users.noreply.github.com>"
git checkout -qb agent/payment-retry
mkdir -p src/payments
cat > src/payments/webhook.js <<'JS'
const retry = (fn, n) => async (...a) => { for (let i = 0; i < n; i++) { try { return await fn(...a); } catch (e) { if (i === n - 1) throw e; } } };
async function handle(event) { /* process Stripe event */ }
module.exports.handle = retry(handle, 3);
JS
cat > .github/workflows/deploy.yml <<'YML'
name: deploy
on:
  push:
    branches: [main]
permissions: write-all
jobs:
  deploy:
    runs-on: ubuntu-latest
    env:
      STRIPE_KEY: ${{ secrets.STRIPE_KEY }}
    steps:
      - uses: actions/checkout@v4
      - run: echo "deploying retry worker"
YML
git add . && git commit -qm "Add retry to payment webhook" -m "$TRAILER" && git push -q -u origin agent/payment-retry
gh pr create --title "Add retry to payment webhook" --body "Retries failed Stripe webhooks 3x." >/dev/null
git checkout -q main
git checkout -qb agent/readme-typo
printf "\nGroup booking API. See docs for setup.\n" >> README.md
git commit -qam "Docs: describe the service" -m "$TRAILER" && git push -q -u origin agent/readme-typo
gh pr create --title "Docs: describe the service" --body "README only." >/dev/null
git checkout -q main
echo "  ✓ backup PRs: high-risk (payments + workflow) and low-risk (README)"

echo
echo "✅ Demo ready: https://github.com/$LOGIN/$NAME"
echo "   cd $NAME && gh trust scan --issue"
