# Repo City (gh trust)

See who signed for the AI. Repo City draws your repository as a voxel city in the GitHub Copilot app:

- every **folder** is a building, every **change** on the default branch is a floor
- **glass** floors were written with an AI agent or co-author, **stone** floors by people
- **gold** corners: a risky change that someone other than the author approved
- **red corners and a flag**: a change that needed a human and has no independent approval (direct push, self-merge or merged without review). One reviewer walks over and climbs to each flag
- open pull requests arrive as see-through floors on top; unapproved risky ones get a flag too

It uses the same rules as [gh trust](https://github.com/shravanthium/gh-trust): high-risk paths (workflows, auth, payments, infra, migrations, governance and production config), dependencies and other source code need a human approval; docs and tests don't.

## Install

From the gh-trust marketplace:

```
copilot plugin marketplace add shravanthium/gh-trust
copilot plugin install repo-city@gh-trust
```

Once listed in Awesome Copilot:

```
copilot plugin install repo-city@awesome-copilot
```

Reload Copilot extensions after installing.

Then ask Copilot to "open Repo City". It opens on the repository in your current folder, or pass `owner/name`.

## Ask Copilot

The canvas gives the agent these actions:

| Action | What it answers |
|---|---|
| `get_summary` | AI share, how many changes needed a human, how many are signed, open flags per folder |
| `list_flags` | Every unapproved change that needed a human, with PR links and the reason |
| `explain_folder` | One building's changes, and moves the camera to it |
| `why_blocked` | Why a pull request is blocked, including approvals that went stale after new pushes, and what would unblock it |
| `focus_folder` / `refresh` | Move the camera; read the repository again |

Try: *"Which risky changes in this repo have no reviewer?"* or *"Why is PR 42 blocked?"*

## Privacy and security

- GitHub is read through the GitHub CLI (`gh`) with your existing login. No token reaches the canvas page.
- The page is served from `127.0.0.1` with a per-session token, a Host check and a strict Content-Security-Policy. It talks only to that local server.
- Nothing is stored. Closing the canvas stops the server.

## Requirements

- GitHub Copilot app
- GitHub CLI, signed in (`gh auth login`)

## Honest limits

- The AI share is a minimum: AI use that isn't marked by a co-author line or agent account counts as human.
- It reads the latest 100 changes by default (up to 300).

MIT licensed. three.js (MIT) is bundled under `ui/vendor`.
