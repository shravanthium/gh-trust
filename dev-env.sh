# Project-local environment for gh trust. Nothing is installed globally.
# Usage (from the gh-trust folder):   source dev-env.sh
GT_HOME="$PWD"
if [ ! -f "$GT_HOME/gh-trust" ]; then echo "Run this from the gh-trust folder"; return 1 2>/dev/null || exit 1; fi

# 1) Python venv (only extra package: openpyxl for Excel output)
[ -d "$GT_HOME/.venv" ] || python3 -m venv "$GT_HOME/.venv"
. "$GT_HOME/.venv/bin/activate"
python -c "import openpyxl" 2>/dev/null || pip install -q openpyxl

# 2) Copilot CLI: use an existing one if present, else install into ./.tools (local, not global)
if command -v copilot >/dev/null 2>&1; then
  export TRUST_COPILOT_CMD="$(command -v copilot)"
else
  [ -x "$GT_HOME/.tools/node_modules/.bin/copilot" ] || npm install --silent --prefix "$GT_HOME/.tools" @github/copilot
  export TRUST_COPILOT_CMD="$GT_HOME/.tools/node_modules/.bin/copilot"
fi

# 3) Fusion effort levels (replace with the exact names from `copilot` → /model)
export TRUST_COPILOT_DRAFT_MODEL="${TRUST_COPILOT_DRAFT_MODEL:-copilot-fusion-standard}"
export TRUST_COPILOT_CRITIC_MODEL="${TRUST_COPILOT_CRITIC_MODEL:-copilot-fusion-max}"

# 4) Run gh trust without installing the extension: `trust <command>`
alias trust="$GT_HOME/gh-trust"

echo "✅ gh trust env ready"
echo "   python  : $(command -v python)"
echo "   copilot : $TRUST_COPILOT_CMD"
echo "   fusion  : draft=$TRUST_COPILOT_DRAFT_MODEL  critic=$TRUST_COPILOT_CRITIC_MODEL"
echo "   usage   : trust provenance --repo dotnet/runtime"
