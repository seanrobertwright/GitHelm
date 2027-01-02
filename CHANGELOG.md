# Changelog

All notable changes to **GitHelm** are documented in this file.

## [0.6.0] — 2027-01-02

### Added — Wave 12: Slim-Down, Live Watcher, MCP v2, Org/Projects v2 & Interactive TUI v2
- **Deep Rust & JS Slim-Down (#38, #39):** Stripped `reqwest`, `chrono`, and runtime `base64` from `src-tauri/Cargo.toml` (routing 100% of HTTP & base64 through Blood), ported Blood's 15-language syntax highlighter and XSS-safe GFM Markdown compiler into `githelm_core.wasm`, and removed `highlight.js`, `react-markdown`, `rehype-raw`, `rehype-sanitize`, and `remark-gfm` (`-196` npm packages).
- **Blood Live File Watcher (`pkg/watch`) & Scope-Aware `#symbol` Extractor (#40):** Added `githelm-engine watch` using native OS filesystem watching (`ReadDirectoryChangesW` / `inotify` / `FSEvents`) to emit `githelm://workspace-changed` and live-refresh Local Workshop automatically, plus container-aware `Container::symbol` extraction across `impl`/`class`/`trait`/`service`/`layer`, Go receivers, and arrow functions.
- **1-Click MCP Agent Registration & Extended GitHub MCP Tools (#41):** Extended `githelm-engine mcp` with `githelm_pr_diff`, `githelm_pr_review`, and `githelm_create_issue` backed by Blood HTTPS, and added 1-click registration into Claude Code, OpenAI Codex, and Google Antigravity in Settings.
- **Org Command View & GitHub Projects v2 GraphQL Boards (#42):** Added a dedicated **Orgs & Projects** room (`G O`) with live Projects v2 GraphQL Kanban columns, cross-repo organization dashboard, and a visual Team Review-Load Matrix.
- **Interactive TUI v2 (`pkg/terminal`, #43):** Upgraded `githelm-engine tui` with raw-mode keyboard navigation (`1-5`, `j/k` or arrows, `Enter`, `r`, `q`/`Ctrl+C`), interactive hunk staging (`s`/`u` via `git apply --cached`), and live GitHub Actions CI job log tailing (`--ci-repo owner/repo`).

## [0.5.0] — 2027-01-01

### Added — Total Blood Migration (Phases 1–6)
- **In-Process Blood C-ABI Core (`githelm-engine.dll` / `.dylib` / `.so`):** Eliminated IPC pipe and one-shot process spawn overhead by linking the Blood engine directly in-process via `@export("githelm_engine_call")` and `libloading` with per-thread guards and trap isolation.
- **Native Blood Git Engine & Workspace Hydrator:** Migrated all Git porcelain/log/stash/tag/worktree/remote/rebase parsers, native cross-platform `GIT_SEQUENCE_EDITOR`/`GIT_EDITOR`, concurrent `std.sys.run_batch` workspace hydration & batch fetch, and `.gitignore`-aware `#symbol` indexing into Blood.
- **Native Blood Renderers:** Replaced desktop runtime `highlight.js`, `react-markdown`/`rehype`, side-by-side diff pairing, and ANSI SGR tokenization with first-class Blood lexers (including real `.blood` syntax highlighting) and XSS-safe GFM Markdown compilation.
- **SQLite Persistence (`pkg/bsqlite` + `pkg/cache`) & Resident Command Palette (`pkg/fuzzy`):** Replaced whole-file `offline-cache-v1.json` rewrites with indexed SQLite + bounded in-memory LRU cache (`std.hot`), migrated settings and widget layouts into SQLite `app_meta`, and kept Command Palette candidates resident in Blood for zero-serialization keystroke search.
- **Blood Credential Vault, Windows DPAPI & Audited Sealed-Box FFI:** Migrated `accounts.json`, `gh` CLI probing, `%APPDATA%\GitIt` import, Windows `CryptProtectData`/`CryptUnprotectData` (`engine/c/dpapi_win.c`), and `crypto_box_seal` (`engine/c/sealed_box.c` TweetNaCl + RFC 7693 BLAKE2b-192 + OS CSPRNG) into Blood — removing `windows-sys` and runtime `crypto_box` from `src-tauri/Cargo.toml`.
- **Blood Native HTTPS Client, Zero-Key AI Orchestrator & `blood_dispatch` JSON-RPC 2.0 Shim:** Built cross-platform OS HTTPS FFI (`winhttp.lib` on Windows, dynamically loaded `libcurl` on Linux/macOS), `pkg/schedule` optimistic-concurrency retries for `hits.json`, `pkg/zip` artifact inspection, OAuth Device Flow, release update checks, zero-key AI CLI/Ollama/GitHub Models orchestration, and the unified `blood_dispatch` RPC bridge (`pkg/jsonrpc`).
- **Pure-Blood WebAssembly Core (`githelm_core.wasm`), Native MCP Server & Zero-C TUI:**
  - Shipped `engine-wasm/` (~175 KB `wasm32-unknown-unknown` cdylib) shared across Browser Preview and Chrome MV3 Clipper (`extension/lib/wasm.js`).
  - Shipped `githelm-engine mcp` (`pkg/mcp` stdio server) exposing workspace status, `#symbol` search, local grep, CI failure excerpts, and `Git-It` bookmarks to `claude`, `codex`, and `agy`.
  - Shipped `githelm-engine tui` zero-C ANSI crimson-dark terminal cockpit for SSH sessions and terminal panes.
  - Moved background notification polling & human-priority deduplication out of React `setInterval` into Blood (`engine/src/notif_poller.blood`).

## [0.4.0] — 2026-12-31

### Added
- **Wave 9.2 — Hunk-Level Staging & Interactive Rebase Studio:**
  - Stage, unstage, or discard individual unified-diff hunks (`git apply --cached`) with dedicated **Unstaged Hunks / Staged Hunks / Raw Diff** views inside Local Workshop.
  - Visual **Interactive Rebase Studio** for unpushed commits supporting `pick`, `reword`, `squash`, `fixup`, and `drop`, up/down reordering, inline commit message editing, live plan validation, and safe **Continue / Skip / Abort** conflict recovery.
- **Wave 10 — Security Triage, Actions Secrets/Variables & Multi-Repo Batch Ops:**
  - **Security & Dependabot Command View:** Unified triage across Dependabot, Secret Scanning, and Code Scanning alerts with scanner/state filters and 1-click **Dismiss** (with source-specific reasons) / **Reopen**.
  - **Actions Secrets & Variables Manager:** View, add, rotate, and delete Repository and Environment Actions secrets & variables directly in GitHelm, with local pure-Rust NaCl sealed-box encryption (`crypto_box`, Curve25519 + XSalsa20-Poly1305) against GitHub's public key.
  - **Multi-Repo Batch Ops:** Workspace status audit cards (Total / Clean / Dirty / Unpushed / Behind / Conflicted), concurrent multi-repo `git fetch --all --prune`, and batch GitHub repository topics updates.
- **Wave 11 — Blood Native Core Expansion (`blood 0.0.29`):**
  - **Persistent Blood NDJSON Worker (`githelm-engine serve`):** Long-lived stdin/stdout Blood worker with automatic crash restart and Rust fallback, eliminating per-call Windows process spawn latency.
  - **Blood Git, Diff, CI Log & Triage Modules:** Added native Blood modules `engine/src/git_parse.blood`, `engine/src/ci_log.blood`, and `engine/src/triage.blood`.
  - **Cross-Repo `#symbol` Outline Indexer:** Added `engine/src/symbols.blood` + `Ctrl+K` `#Sym` mode to jump across functions, structs, interfaces, classes, and types across local workspaces.
- **Prominent App Version Badge:** Added clickable `vX.Y.Z` version pills in the top Header bar and Footer status bar.

### Fixed
- **Settings Release Notes Rendering:** Replaced raw collapsed Markdown wall-of-text in the Settings update panel with a clean **Up to Date / Update Available** pill badge and a collapsible, scrollable `MarkdownView` release notes drawer.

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
