# GitHelm Roadmap

**North Star:** Close your 35 GitHub browser tabs. Every daily GitHub, Local Git, CI/CD, and AI-assisted workflow runs natively in one cross-platform Tauri v2 + Blood desktop cockpit.

> **Status Legend:** `SHIPPED` = on `main` & tagged · `ON MAIN (UNRELEASED)` = merged on `main`, awaiting next release tag · `NEXT` = active planned wave · `PLANNED` = sequenced backlog

---

## 1. Shipped Milestones

| Wave / Release | Status | Commit / PR | Highlights |
|---|---|---|---|
| **v0.1.0 Foundation** | `SHIPPED` | `c086534` (#1) | Hybrid Tauri v2 + Blood (`v0.0.26`) native engine, four-zone crimson-dark/ruby-light cockpit, `gh`/DPAPI/OAuth/PAT multi-account auth, zero-key AI CLIs (`claude`, `codex`, `agy`, `ollama`, GitHub Models), `Git-It` (`hits.json`) sync & Chrome Clipper |
| **Wave 1** | `SHIPPED` | `af0753a` (#2) | Rendered GFM Markdown, syntax-highlighted Code & PR diffs, 1-click Create PR with AI drafting, `githelm://` deep links, floating System Tray quick-popup |
| **Wave 2** | `SHIPPED` | `ff62bca` (#3) | Keyboard chords, pointer Drag-to-Split view, zero-noise OS desktop toasts, interactive drag-and-drop Kanban + colored label picker |
| **Wave 3** | `SHIPPED` | `cc349ab` (#4) | Release auto-update checker, bundled Blood installer sidecar, Launch Pack |
| **Wave 4** | `SHIPPED` | `d496fe6` (#5) | Cloud branches & commits, star/watch social controls, user profiles, PR check runs & reactions, issue milestone/assignee filters, cloud code search |
| **Wave 5** | `SHIPPED` | `982c4b8` (#6) | Discussions (GraphQL), Wiki Docs, Insights & Pulse, PR inline review threads |
| **v0.2.0 Hardening** | `SHIPPED` | `d0d2ebe` (#8) | Modularized `src-tauri/src/commands/`, strict production CSP in `tauri.conf.json`, expanded Vitest + Rust unit tests |
| **Wave 6** | `SHIPPED` | `b9059b0` (#9) | Local Git Power Tools: granular file staging, staged-only commits & Amend, Stash Manager, Local Commit History + Cherry-Pick, in-app Merge Conflict Resolver |
| **Signed Auto-Updater** | `SHIPPED` (`v0.2.0`) | `8a0a603` (#10), `ec26576` (#11) | `tauri-plugin-updater` with live download progress, signed `.sig` + `latest.json` release artifacts |
| **Wave 7** | `SHIPPED` (`v0.3.0`) | `f6020e8` (#12) | Blood native engine expanded with cross-repo local full-text code search (`engine/src/code_search.blood`) |
| **Wave 8** | `SHIPPED` (`v0.3.0`) | #14, #15, #16 | CI/CD Command Deck & Release Studio: ANSI job log viewer + AI root-cause diagnosis, PR check Split-View jump, `workflow_dispatch` runner, Cancel/Re-run Failed, Artifact downloads, Release Studio & Local Git tagging |
| **Wave 9.1** | `SHIPPED` (`v0.3.0`) | `c683dd5` (#19) | Git Worktree Manager (1-click launch into Antigravity/VS Code/Terminal/Explorer) & Multi-Remote / Pull-Rebase controls |
| **Wave 9.2** | `SHIPPED` (`v0.4.0`) | `63aa4fb` (#22) | Hunk-Level Staging (`git apply --cached` stage/unstage/discard per hunk) & Interactive Rebase Studio (visual pick/reword/squash/fixup/drop, reorder, Continue/Skip/Abort recovery) |
| **Wave 10** | `SHIPPED` (`v0.4.0`) | `655ebe4` (#23) | Security & Dependabot Command View (Dependabot/Secret/Code Scanning triage + dismiss/reopen), Actions Secrets & Variables Manager (NaCl sealed-box encryption in Rust), Multi-Repo Batch Ops (concurrent `git fetch`, workspace audit, batch GitHub topics) |
| **Wave 11** | `SHIPPED` (`v0.4.0`) | `33d7e8d` (#26) | Blood Native Core Expansion: persistent NDJSON `githelm-engine serve` worker, Blood git/diff parsers (`git_parse.blood`), Blood CI log & triage (`ci_log.blood`, `triage.blood`), and cross-repo `#symbol` outline indexer (`symbols.blood` + `Ctrl+K` `#Sym`) |
| **v0.5.0 Total Blood Core** | `SHIPPED` (`v0.5.0`) | #28–#36 (`548ed13`) | **Phases 1–6 Complete:** In-process Blood C-ABI `cdylib`, concurrent Blood Git engine + native rebase editor, native `.blood`/15-lang highlighter + GFM Markdown + paired diffs, SQLite (`bsqlite`/`cache`) + resident `fuzzy` palette, DPAPI vault + audited `sealed_box.c` FFI, native HTTPS (`winhttp`/`libcurl`) + AI orchestrator + `jsonrpc` `blood_dispatch`, pure-Blood `githelm_core.wasm` (175 KB), native MCP stdio server (`githelm-engine mcp`), zero-C TUI (`githelm-engine tui`), and Blood background notification poller |
| **Wave 12 (`v0.6.0`)** | `ON MAIN (UNRELEASED)` | #38–#43 | Deep Rust & JS slim-down (stripped `reqwest`, `chrono`, runtime `base64`, `highlight.js`, `react-markdown`, `rehype-*`, `remark-gfm`; ported Markdown/highlight to `githelm_core.wasm`), Blood `pkg/watch` live workspace watcher + scope-aware `#symbol` extractor, 1-click MCP agent registration + `githelm_pr_diff`/`githelm_pr_review`/`githelm_create_issue` tools, Org Command View + GitHub Projects v2 GraphQL boards + Team Review-Load Matrix, and raw-mode Interactive TUI v2 (`pkg/terminal`) with hunk staging & live CI log tailing |

---

## 2. Wave 12 (`ON MAIN (UNRELEASED)`)

All Wave 12 milestones are implemented on `main`, ready to tag `v0.6.0`:

- [x] **Deep Rust & JS Slim-Down (`v0.6.0`):** Routed 100% of HTTP & base64 through Blood, dropped `reqwest`/`chrono`/runtime `base64` from `src-tauri/Cargo.toml`, ported Markdown & syntax highlighting into `githelm_core.wasm`, and removed `highlight.js`, `react-markdown`, `rehype-raw`, `rehype-sanitize`, and `remark-gfm` (-196 npm packages).
- [x] **Live File Watcher (`pkg/watch`) & Scope-Aware `#symbol` Extractor:** Native OS filesystem watching emitting `githelm://workspace-changed` to auto-refresh Local Workshop, plus container-aware `#symbol` extraction (`impl`/`class`/`trait`/`service`, Go receivers, arrow functions).
- [x] **1-Click MCP Agent Registration & Extended Tools:** Settings 1-click registration for Claude Code, Codex, and Antigravity, plus `githelm_pr_diff`, `githelm_pr_review`, and `githelm_create_issue` MCP tools.
- [x] **GitHub Projects v2 & Org Command View:** Cross-repo org dashboard, Projects v2 GraphQL Kanban boards, and Team Review-Load Matrix (`G O`).
- [x] **Interactive TUI v2 (`pkg/terminal`):** Raw-mode keyboard navigation (`j/k`, arrows, `1-5`), interactive hunk staging (`s`/`u`), and live CI job log tailing over SSH.

---

## 3. Wave 8 (`SHIPPED` — `v0.3.0`) — CI/CD Command Deck & Release Studio

### Why Wave 8 Matters
Right now, `ActionsPizzaTracker` shows workflow runs, job steps, and a full Re-run button — and Releases are read-only (`list_releases`). Whenever CI turns red, a manual workflow needs triggering, or a release needs to be drafted and published, you are forced back into a browser tab. **Wave 8 eliminates the CI/CD and Release browser-tab leak.**

### Target Outcomes
1. Inspect full GitHub Actions job logs natively (with ANSI color rendering, instant jump-to-failure, and log search) without opening `github.com`.
2. Diagnose any failed CI job in 1 click using the existing zero-key AI harness (`claude` / `codex` / `agy` / `ollama` / GitHub Models) fed with the exact failing log tail.
3. Trigger `workflow_dispatch` runs with dynamic inputs, cancel stuck runs, re-run only failed jobs, and download workflow build artifacts.
4. Draft, edit, publish, and upload assets to GitHub Releases directly from GitHelm, with AI or GitHub-generated release notes and local tag creation/pushing.
5. Click any red check inside `PrReviewPanel` to open its failing job log directly in Split View beside the PR diff.

### Vertical Slices & Technical Scope

#### Slice 8.1 — CI Job Log Viewer & AI Failure Diagnosis
- **GitHub API (`src-tauri/src/github.rs`):**
  - `get_workflow_job_logs(owner, repo, job_id)` → `GET /repos/{owner}/{repo}/actions/jobs/{job_id}/logs` (follows 302 redirect to raw log text, caps/truncates safely for huge logs while preserving the failing tail).
  - `extract_failing_log_excerpt(raw_log, max_lines)` helper (unit-tested in Rust) that locates `##[error]` / exit-code markers and returns the focused failure window.
- **Commands (`src-tauri/src/commands/repos.rs` & `engine_ai.rs`):**
  - `get_workflow_job_logs` command + `diagnose_ci_failure` AI action passing workflow name, job/step name, and extracted failure excerpt to `run_plain_english_ai`.
- **Frontend (`src/components/views/ActionsPizzaTracker.tsx`, `src/lib/api.ts`, `src/types.ts`):**
  - Collapsible/expandable log drawer per job with ANSI-to-span color parser, line numbers, search filter, **Jump to First Error**, copy button, and **Diagnose with AI** card.
- **Split-View Deep Jump (`src/components/views/PrReviewPanel.tsx`, `src/App.tsx`):**
  - Clicking a failed check run opens the repo's Actions tab focused on that `run_id` / `job_id` (optionally in Split View alongside the PR diff).

#### Slice 8.2 — Workflow Controls (`workflow_dispatch`, Cancel, Re-run Failed, Artifacts)
- **GitHub API (`src-tauri/src/github.rs`):**
  - `list_repo_workflows(owner, repo)` → `GET /repos/{owner}/{repo}/actions/workflows`.
  - `dispatch_workflow(owner, repo, workflow_id, git_ref, inputs)` → `POST /repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches`.
  - `cancel_workflow_run(owner, repo, run_id)` → `POST /repos/{owner}/{repo}/actions/runs/{run_id}/cancel`.
  - `rerun_failed_jobs(owner, repo, run_id)` → `POST /repos/{owner}/{repo}/actions/runs/{run_id}/rerun-failed-jobs`.
  - `list_run_artifacts(owner, repo, run_id)` → `GET /repos/{owner}/{repo}/actions/runs/{run_id}/artifacts` + download-to-Downloads helper (`GET .../artifacts/{artifact_id}/zip`).
- **Frontend (`src/components/views/ActionsPizzaTracker.tsx`):**
  - **Run Workflow** modal/popover listing dispatchable workflows, branch/tag selector, and YAML-parsed `workflow_dispatch` inputs (string/boolean/choice).
  - Run action bar: **Cancel** (when `in_progress`/`queued`), **Re-run Failed** (when `failure`), **Re-run All**, and **Artifacts** drawer with 1-click download.

#### Slice 8.3 — Release Studio & Local Tagging
- **GitHub API (`src-tauri/src/github.rs`):**
  - `generate_release_notes(owner, repo, tag_name, target_commitish, previous_tag_name)` → `POST /repos/{owner}/{repo}/releases/generate-notes`.
  - `create_release(owner, repo, payload)` → `POST /repos/{owner}/{repo}/releases` (supports `draft`, `prerelease`, `tag_name`, `name`, `body`).
  - `update_release(owner, repo, release_id, payload)` → `PATCH /repos/{owner}/{repo}/releases/{release_id}` (publish draft / edit notes).
  - `delete_release(owner, repo, release_id)` → `DELETE /repos/{owner}/{repo}/releases/{release_id}`.
  - `upload_release_asset(upload_url, file_path)` → streams local binary/archive to GitHub's `uploads.github.com` endpoint.
- **Local Git (`src-tauri/src/local_git.rs`, `src-tauri/src/commands/local_git.rs`):**
  - `list_local_tags`, `create_local_tag` (lightweight or annotated), and `push_tag` so releases can be tagged locally and pushed straight into Release Studio.
- **Frontend (`src/components/views/RepoWorkspaceView.tsx` + new `src/components/views/ReleaseStudioModal.tsx`):**
  - Upgrade the Releases tab with **+ New Release**, **Auto-Generate Notes** (GitHub API or Zero-Key AI from commit range), Draft ↔ Publish toggle, and drag/browse local asset upload.

### Wave 8 Verification & Test Plan
- **Rust unit tests (`cargo test`):** ANSI stripping/error-window extraction (`extract_failing_log_excerpt`), `workflow_dispatch` YAML input parser, release payload serialization, and local tag list/create parser.
- **Vitest (`pnpm test`):** ANSI log line formatter, error-line jump index helper, and Release Studio form validation.
- **Type & Build Gate (`pnpm build` + `blood test`):** Zero TypeScript errors, clean Vite production bundle, and Blood engine suite green.

---

## 4. Future Backlog (Waves 9–11)

### Wave 9 (`SHIPPED` / `ON MAIN`) — Local Git Powerhouse II: Worktrees, Hunk Staging & Rebase Studio
- **Slice 9.1 (`SHIPPED` — `v0.3.0`):** Git Worktree Manager (create/list/prune/remove + 1-click launch into Antigravity/VS Code/Terminal/Explorer) & Multi-Remote / Pull-Rebase controls.
- **Slice 9.2 (`ON MAIN`) — Hunk-Level Staging & Interactive Rebase Studio:**
  - Stage, unstage, or discard individual diff hunks (`git apply --cached`) instead of whole files.
  - Visual squash, reword, reorder, and drop for unpushed local commits with safe abort/continue recovery.

### Wave 10 (`ON MAIN`) — Security Triage, Repo Secrets & Multi-Repo Batch Ops
- **Security & Dependabot Command View:** Triage Dependabot alerts, Secret Scanning alerts, and Code Scanning findings alongside PRs; 1-click dismiss/reopen with reason.
- **Actions Secrets & Variables Manager:** View, add, update, and delete repo/environment Actions variables and encrypted secrets (libsodium sealed-box encryption in Rust) without opening browser Settings.
- **Multi-Repo Batch Ops:** Run `git fetch`, status audit, or label/topic updates across an entire `Git-It` collection or local workspace root.

### Wave 11 (`ON MAIN`) — Blood Native Core Expansion & Rust/TS Replacement
**Goal:** Shift CPU-bound parsing, indexing, diffing, and classification out of Rust/TypeScript into native **Blood (`engine/`)** modules — keeping Tauri/Rust strictly as the thin OS, HTTP, and credential host while making Blood the true computational core of GitHelm.

#### Slice 11.1 — Persistent Blood NDJSON Engine (`githelm-engine serve`)
- Replace per-call subprocess spawning in `src-tauri/src/blood_engine.rs` with a long-lived Blood worker speaking newline-delimited JSON over stdin/stdout (with automatic crash restart and existing Rust fallback).
- Eliminates Windows process-spawn overhead (`~15–25ms` → `<1ms` per engine call) so Blood can power high-frequency UI operations seamlessly.

#### Slice 11.2 — Replace Rust & TS Git/Diff Parsers with `engine/src/git_parse.blood`
- Migrate `parse_porcelain_status`, `parse_stash_list`, `parse_local_commit_log`, `parse_local_tag_list`, `parse_worktree_porcelain`, and `parse_remote_list` out of `src-tauri/src/local_git.rs` into native Blood.
- Add unified-diff hunk splitting, conflict-marker detection, and side-by-side patch alignment in Blood (replacing duplicated JS parsing in `PrReviewPanel.tsx` and `LocalWorkshopView.tsx`).

#### Slice 11.3 — Replace CI Log, Workflow YAML & Triage Logic with `engine/src/ci_log.blood` & `engine/src/triage.blood`
- Move `strip_ansi_codes`, `truncate_log_preserving_tail`, `extract_failing_log_excerpt` (`src-tauri/src/github.rs`), and ANSI SGR span tokenization (`src/lib/ansiLog.ts`) into `engine/src/ci_log.blood`.
- Move `parse_workflow_dispatch_inputs`, `classify_notification_bucket` (with multi-signal priority scoring), and semver comparison (`src-tauri/src/updater.rs`) into `engine/src/triage.blood`.

#### Slice 11.4 — Blood Cross-Repo Symbol & Outline Indexer (`engine/src/symbols.blood`)
- Extend `githelm-engine` with fast native symbol extraction (functions, structs, classes, types) across Blood, Rust, TypeScript, Python, and Go repos to power `Ctrl+K` `#symbol` instant jump across all local workspaces.
