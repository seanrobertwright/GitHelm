# Changelog

All notable changes to **GitHelm** are documented in this file.

## [0.3.0] — 2026-12-31

### Added
- **Wave 7 — Blood Cross-Repo Local Full-Text Code Search:** Expanded the native Blood engine (`engine/src/code_search.blood`) with sub-millisecond cross-repo local full-text code search and a dedicated **Code Search (Blood)** sub-tab in Local Workshop.
- **Wave 8 — CI/CD Command Deck & Release Studio:**
  - **Native CI Job Log Viewer & AI Failure Diagnosis:** Stream GitHub Actions job logs inline with ANSI SGR color rendering, line numbers, live search filter, **Jump to First Error**, copy, and 1-click **Diagnose Failure with AI** fed with the exact failing log tail; clicking any CI check pill in a PR jumps straight to its live logs in **Split View**.
  - **Workflow Controls & Build Artifacts:** Trigger manual `workflow_dispatch` runs with dynamic YAML-parsed inputs (`string`/`boolean`/`choice`), **Cancel** active runs, **Re-run Failed Jobs**, and download build artifacts (`.zip`) directly to your Downloads folder.
  - **Release Studio & Local Git Tag Manager:** Create, edit, publish draft, and delete GitHub Releases in-app with **Auto-Generate Notes** (GitHub API + Zero-Key AI), Write/Preview Markdown toggle, and local release asset uploads — plus a **Tags** sub-tab in Local Workshop to create, push, and delete local git tags.
- **Wave 9.1 — Git Worktree Manager & Multi-Remote / Pull-Rebase Controls:**
  - Spin up isolated Git worktrees on separate branches with auto-suggested sibling paths, prune stale metadata, and 1-click launch into **Antigravity**, **VS Code**, **Terminal**, or **Explorer** for parallel AI coding agent sessions.
  - Manage multiple remotes (`origin`, `upstream`, etc.) with **Fetch All (`--prune`)**, **Pull (`--rebase`)**, and **Pull (Merge)**.
- **Formal Roadmap:** Added `docs/ROADMAP.md` linked from `README.md`.

### Fixed
- **GitHub Flavored Markdown HTML & Relative Assets:** Wired `rehype-raw` + `rehype-sanitize` (GitHub-safe schema), relative image/link resolution against `raw.githubusercontent.com` / `github.com`, heading slug `#anchor` scrolling, and inline shields.io badge rendering.
- **Local Git Tag Listing:** Fixed `git tag --format` unit-separator delimiter so tag name, short SHA, message, and date parse cleanly across all Git versions.
- **Test Coverage:** Expanded Vitest suite to 21 passing tests and Rust unit tests to 12 passing tests.

## [0.2.0] — 2026-12-31

### Added
- **Wave 6 — Local Git Power Tools:** Granular file staging (`Stage` / `Unstage` individual files or all), staged-only commits & **Amend Last Commit**, a dedicated **Stash Manager** (`Push`, `Apply`, `Pop`, `Drop`), a **Local Commit History** tab with branch/tag badges, merge indicators, full patch previews & 1-click **Cherry-Pick**, and an in-app **Merge Conflict Detector & Resolver** (`Keep Ours`, `Keep Theirs`, `Mark Resolved`).
- **Signed In-App Auto-Updater (`tauri-plugin-updater`):** 1-click **Install & Restart** in Settings and Footer with live download progress bar, automatic signed `.sig` + `latest.json` release artifact generation, and safe browser fallback on unsigned dev builds.

### Changed & Hardened
- **Modular Rust Command Architecture:** Split `src-tauri/src/lib.rs` into domain command modules under `src-tauri/src/commands/`.
- **Strict Content Security Policy:** Enforced a production CSP in `src-tauri/tauri.conf.json` (`default-src 'self'`, `script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`).
- **Expanded Test Coverage:** Grew Vitest frontend suite to 14 tests and added Rust unit tests for stash/log/conflict parsing and updater helpers.

## [0.1.0] — 2026-12-30

### Added
- **Hybrid Tauri v2 + Blood (`v0.0.26`) Native Engine:** Sub-millisecond fuzzy search, diff risk analyzer, and direct `.git/HEAD` local workspace scanner bundled directly inside installers.
- **Four-Zone Crimson-Dark Cockpit UI:** Two-tier smart Side Nav, Command Header with pinned tabs & pointer-based Drag-to-Split View, customizable Morning Briefing home grid, and 28px live Footer telemetry bar (plus 1-click Ruby Light mode).
- **Zero-Friction Multi-Account Sign-In:** Browse public GitHub immediately with no login; 1-click connect via local `gh` CLI, Windows `Git-It` DPAPI import, GitHub OAuth Device Flow, or Personal Access Token.
- **Full GitHub & Local Workshop Workflows:** Rendered GFM Markdown + syntax-highlighted Code & Side-by-Side PR diffs, Cloud Quick-Edit, 1-click Create PR with AI drafting, plain-English Merge Guide, Domino's Pizza-Tracker Checks + Re-run, Smart Triage Inbox (Humans vs. Bots) with `J`/`K`/`E` triage, interactive drag-and-drop Kanban + 1-click colored repo label picker, Releases, Gists, and Repo Controls (including Private ↔ Public toggle).
- **Zero-Key Subscription AI:** Auto-detects local `claude`, `codex`, `agy`, and `ollama` CLIs + GitHub Models + optional API key fallback.
- **Supercharged `Git-It` Ecosystem:** Backward-compatible `hits.json` sync with tags, collections, notes & pins, cross-platform floating System Tray Quick-Popup, `githelm://` deep links, and bundled Manifest V3 Chrome Clipper (`extension/`).
- **Release Auto-Update Checker:** Live semver check against GitHub Releases surfaced in the Footer and Settings.
