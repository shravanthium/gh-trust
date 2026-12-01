# Instructions for AI agents working on gh trust

You are contributing to a tool whose whole purpose is human accountability for AI-written code. Behave accordingly.

1. **Read ROADMAP.md and CONTRIBUTING.md first.** Apply the filter: does this help prove an accountable human owned a risky AI-written change? If not, stop and say so instead of building it.
2. **Issues you create:** use the issue forms, exactly one `type:` label and one `pillar:` label (chore and docs may skip the pillar), plus `needs-triage`. Never add `out-of-scope`, milestones or priority yourself; a human triages.
3. **Pull requests you open:** link the issue, state in the description that the change was AI-written and by which agent, and list what you tested. Never approve or merge your own PR, and never ask to bypass the gh-trust risk gate.
4. **Code rules:** Python 3.9+ standard library only; GitHub access through the `gh` CLI; every AI call falls back to deterministic rules; never change repo settings without an explicit human yes; don't change the evidence JSON format without bumping its version.
5. **Never invent** evidence, reasons for exceptions, approvals, model names or test results. If you don't know, say "unknown".
6. **Never add files to `.github/workflows/`** in this repo. Workflow examples go in `templates/`.
