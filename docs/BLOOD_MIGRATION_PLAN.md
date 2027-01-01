# GitHelm — Total Blood Migration Plan (`v0.4.0` → Blood-First Core)

**Objective:** Migrate every eligible parser, indexer, cache/database layer, Git engine, Markdown/syntax renderer, credential vault, AI harness orchestrator, GitHub API client, and shared Clipper runtime out of Rust/TypeScript/JavaScript into **Blood (`v0.0.29+`)** — shrinking Tauri/Rust from 11,004 LOC down to a ~250-LOC OS window/tray/updater host.

---

## 1. Current Codebase Baseline (`v0.4.0` `[VERIFIED]`)

| Layer | Directory | Files | Lines | Share | Current Responsibility |
|---|---|---:|---:|---:|---|
| **Blood Native Core** | `engine/src/` | 10 | 1,758 | 6.0% | `serve` NDJSON loop, fuzzy search, workspace `.git/HEAD` scan, diff risk stats, local grep, symbol outline scan, plus 5 unwired Wave 11 parsers |
| **Tauri Rust Backend** | `src-tauri/src/` | 18 | 11,004 | 37.4% | 115 `#[tauri::command]` wrappers, GitHub REST/GraphQL/Wiki client (`3,531` LOC), Local Git subprocess runner & parsers (`1,301` LOC), Blood pipe client + duplicated Rust fallbacks (`895` LOC), DPAPI/OAuth/PAT auth, JSON cache, AI CLI runner |
| **React / TypeScript UI** | `src/` | 36 | 16,086 | 54.7% | Four-zone cockpit UI, plus client-side side-by-side diff parser, ANSI log tokenizer, `highlight.js` + `react-markdown`/`rehype` pipeline, rebase validator, workspace audit reducers |
| **Chrome Clipper (MV3)** | `extension/` | 4 | 546 | 1.9% | Duplicated `hits.json` schema validation, `owner/repo` parser, UTF-8 Base64 codec, and optimistic-concurrency GitHub Contents API upsert |
| **Total** | | **68** | **29,394** | **100%** | |

### Wave 11 (`33d7e8d`) Audit Findings (`[VERIFIED]`)

1. **Five Wave 11 Blood endpoints exist in `engine/src/main.blood` (`lines 88–115`) but are never called by Rust or TypeScript:**
   - `parse-status` (`engine/src/git_parse.blood`) — `src-tauri/src/local_git.rs` still runs Rust `parse_porcelain_status`.
   - `parse-hunks` (`engine/src/git_parse.blood`) — `src-tauri/src/local_git.rs` still runs Rust `parse_diff_hunks`.
   - `ci-excerpt` (`engine/src/ci_log.blood`) — `src-tauri/src/github.rs` still runs Rust `strip_ansi_codes` + `extract_failing_log_excerpt`.
   - `triage-notif` (`engine/src/triage.blood`) — `src-tauri/src/github.rs` still runs 2-bucket Rust `classify_notification_bucket`, hiding Blood's 5-bucket priority scoring (`review_requested`, `mention`, `ci_failure`, `bot`, `general`).
   - `semver-cmp` (`engine/src/triage.blood`) — `src-tauri/src/updater.rs` still runs Rust `is_newer_version`.
2. **Cold process spawn left in `grep`:** `run_local_code_search` (`src-tauri/src/blood_engine.rs:401–433`) still spawns a new `githelm-engine grep` process per call instead of using `invoke_blood_serve("grep", ...)`.
3. **Hardcoded engine version strings:** `src-tauri/src/commands/auth.rs:51` and `src/App.tsx:94` hardcode `"Blood 0.0.26"` instead of reading `githelm-engine` `health` (`"blood-0.0.29"`), and `search.blood`, `code_search.blood`, `diff.blood`, and `workspace_scan.blood` still stamp `"blood-0.0.26"`.

---

## 2. Blood `0.0.29` Capability & Package Mapping (`[VERIFIED]`)

| Subsystem to Migrate | Blood `std` / First-Party `pkg/*` / Build Target | Authority / Notes |
|---|---|---|
| **In-Process Rust ↔ Blood Bridge** | `blood build --emit staticlib --emit-header githelm_engine.h --rt-prefix gh_blood`, `@export`, `abi.C` | Zero-IPC C ABI linked in `src-tauri/build.rs`; eliminates sidecar pipe serialization & 450+ LOC of Rust fallbacks |
| **RPC Command Router** | `pkg/jsonrpc`, `std.json` (`@derive(std.Json)`, `std.json.Cursor`) | Collapses 115 Tauri commands into 1 generic `blood_dispatch` bridge |
| **Local Git Inspection & Config** | `pkg/git` (`early`), `pkg/git.config` (`early`), `std.tasks`, `std.sys.Process` | Native `.git` index/refs/status/config reading + concurrent `std.tasks` process execution |
| **File Walking & Live Watch** | `pkg/walk`, `pkg/watch`, `pkg/regex`, `pkg/fuzzy`, `pkg/tree_sitter` | `.gitignore`-aware traversal, incremental live watcher, AST symbol extraction |
| **Diffs & Merge Conflicts** | `pkg/diff` (`ffi`) | Unified diff hunking, side-by-side row pairing, intraline word diffs, 3-way merge conflict blocks |
| **Syntax, Markdown, Diagrams & ANSI** | `pkg/syntax`, `pkg/md`, `pkg/html`, `pkg/mermaid`, `pkg/ansi` | Real `.blood` lexer (replaces fake Rust grammar), GFM → sanitized HTML, Mermaid → SVG, ANSI SGR spans |
| **Offline Cache & Config DB** | `pkg/bsqlite` (`pkg/sql.sqlite`), `pkg/cache`, `pkg/config` | Replaces whole-file `offline-cache-v1.json` rewrites with indexed SQLite + TinyLFU/TTL memory cache |
| **Workflow YAML & SemVer** | `pkg/yaml` (`early`), `pkg/semver` (`early`) | Replaces hand-rolled YAML indentation parser in `github.rs` and custom semver tuple splitter |
| **Credentials & Secret Sealing** | `std.Redacted`, Windows `crypt32` DPAPI (`extern service`), `libsodium` (`Ffi.archives`) | Never use unaudited `std.crypto`; bind OS DPAPI and `crypto_box_seal` via audited C FFI |
| **HTTPS, Rate Limits & Retries** | `pkg/http`, `pkg/http.tls`, `pkg/tls.awslc` (`allow_ffi: true`), `pkg/ratelimit`, `pkg/schedule`, `std.sync.SingleFlight`, `pkg/zip` | Production TLS requires `tls.awslc` (AWS-LC FFI), not unaudited pure-Blood `tls` |
| **AI Harnesses & MCP Server** | `std.sys.Process`, `std.tasks`, `pkg/http`, `pkg/grammar`, `pkg/mcp`, `pkg/mcp.stdio` | Parallel CLI detection, prompt redaction, structured JSON grammar constraints, native MCP server |
| **Clipper & Browser Preview** | `blood build --target wasm32-unknown-unknown --emit cdylib` | Shared SIMD128 `.wasm` core for Chrome MV3 extension & Vite Browser Preview |
| **Terminal & Native Desktop UI** | `pkg/tui` + `pkg/terminal` (CLI cockpit); `pkg/ui` + `pkg/ui.app` (Phase 6 experimental) | Zero-C retained-frame TUI now; full native GPU desktop UI once `ui.desktop` tray/updater mature |

---

## 3. Itemized Migration Plan (Phases 1–6)

### Phase 1 — Wire Unfinished Wave 11 Endpoints & Switch to In-Process FFI

- [x] **1. Wire the 5 unused Wave 11 Blood endpoints and delete their Rust duplicates** `[VERIFIED]`
  - Route `parse_porcelain_status` (`src-tauri/src/local_git.rs:92–139`) → `parse_porcelain_status_blood` (`engine/src/git_parse.blood:73–135`).
  - Route `parse_diff_hunks` (`src-tauri/src/local_git.rs:789–842`) → `parse_diff_hunks_blood` (`engine/src/git_parse.blood:186–227`).
  - Extend `CiLogExcerptResponse` (`engine/src/ci_log.blood:10–16`) with `first_error_line: Option<u64>`, `total_lines: u64`, and `truncated: bool` (porting `truncate_log_preserving_tail`), then delete `strip_ansi_codes`, `truncate_log_preserving_tail`, and `extract_failing_log_excerpt` from `src-tauri/src/github.rs:3084–3154`.
  - Route `classify_notification_bucket` (`src-tauri/src/github.rs:3055–3069`) → `classify_notification_blood` (`engine/src/triage.blood:36–61`) and surface Blood's `bucket` + `priority` score in `src/components/views/SmartInboxView.tsx`.
  - Route `is_newer_version` (`src-tauri/src/updater.rs:60–65`) → `is_newer_semver_blood` (`engine/src/triage.blood:89–107`) or `pkg/semver`.
- [x] **2. Route `grep` and `health` through persistent Blood execution & unify version telemetry** `[VERIFIED]`
  - Switch `run_local_code_search` (`src-tauri/src/blood_engine.rs:401–433`) from per-call `invoke_blood_code_grep` subprocess spawning to persistent `invoke_blood_serve("grep", ...)`.
  - Query Blood `health` in `get_bootstrap_state` / `get_telemetry` (`src-tauri/src/commands/auth.rs:28–62`) instead of hardcoding `"Blood 0.0.26"`, and define a single `ENGINE_VERSION` constant across `engine/src/*.blood`.
- [x] **3. Link Blood in-process via C ABI (`--emit cdylib`) and eliminate pipe/one-shot subprocess overhead** `[VERIFIED]`
  - Note: `--emit staticlib` is currently Arm64 Apple + Linux/Android ELF only in `blood 0.0.29` (not `x86_64-pc-windows-msvc`), so cross-platform in-process C ABI uses `--emit cdylib` (`githelm-engine.dll` / `githelm-engine.dylib` / `githelm-engine.so`) loaded once via `libloading` with per-thread `blood_thread_enter`/`blood_thread_leave` guards and `blood_last_trap_code()` fault isolation.
  - Added `@export("githelm_engine_call")` in `engine/src/ffi.blood`, routed `invoke_blood_serve` in-process first, and deleted the redundant one-shot subprocess spawners in `src-tauri/src/blood_engine.rs`.

---

### Phase 2 — Full Local Git Engine, Native Rebase Editor & Live Workspace Indexer

- [ ] **4. Migrate all remaining Git porcelain/log parsers out of `src-tauri/src/local_git.rs`** `[VERIFIED]`
  - Port `parse_github_full_name_from_remote`, `parse_stash_list`, `parse_local_commit_log`, `parse_local_tag_list`, `parse_worktree_porcelain`, `parse_remote_list`, and `parse_rebase_commits` into `engine/src/git_parse.blood`.
- [ ] **5. Consolidate interactive rebase validation & replace POSIX `sh`/`cp` scripts with native Blood** `[VERIFIED]`
  - Unify `src/lib/rebasePlan.ts` (`validateRebaseDraft`, `toRebasePlanEntries`) and `format_rebase_todo` (`src-tauri/src/local_git.rs:862–905`) inside `engine/src/git_rebase.blood`.
  - Replace the temporary `#!/bin/sh` + `cp` `GIT_SEQUENCE_EDITOR` / `GIT_EDITOR` script generator in `start_interactive_rebase` (`src-tauri/src/local_git.rs:1018–1140`) with a native Blood subcommand (`githelm-engine rebase-editor`) so interactive rebase works cleanly on Windows without POSIX shell utilities on `PATH`.
- [ ] **6. Replace `O(3N)` serial `git` status spawns with Blood `pkg/git` + `pkg/git.config` + `std.tasks`** `[VERIFIED]`
  - `scan_local_repositories` (`src-tauri/src/local_git.rs:49–89`) currently spawns 3 sequential `git.exe` processes per discovered repository.
  - Use `pkg/git` (index, refs, HEAD, status, commit summary) and `pkg/git.config` (`.git/config` remote URL lexer) across `std.tasks` worker threads in `engine/src/workspace_scan.blood`, falling back to `std.sys.Process` inside Blood only for edge-case repository formats `[LIKELY]`.
- [ ] **7. Move all Local Git mutations, concurrent batch fetch & external tool launching into Blood** `[VERIFIED]`
  - Port `get_local_diff`, `save_snapshot`, `stage_file`, `unstage_file`, `stage_all`, `unstage_all`, `commit_staged`, stash CRUD, tag CRUD, worktree CRUD, remote CRUD, `cherry_pick_commit`, `resolve_conflict`, `apply_local_hunk`, `continue/abort/skip_rebase`, `clone_repository`, `batch_fetch_repos` (`std.tasks`), and `open_in_external_tool` from `src-tauri/src/local_git.rs` into `engine/src/git_ops.blood`.
- [ ] **8. Upgrade Blood code search & `#symbol` indexing with `pkg/walk`, `pkg/watch`, `pkg/regex`, `pkg/fuzzy`, and `pkg/tree_sitter`** `[VERIFIED]`
  - Replace hardcoded skip-lists in `engine/src/code_search.blood` with `.gitignore`-aware `pkg/walk` + `pkg/regex`.
  - Replace line-prefix scanning in `engine/src/symbols.blood` with incremental AST symbol extraction via `pkg/tree_sitter`.
  - Run `pkg/watch` on configured `workspace_roots` so dirty-file counts, active branches, and symbol tables stay hot in memory without full directory walks on every `Ctrl+K` open.

---

### Phase 3 — Replace Frontend JS Diffing, Syntax Highlighting, Markdown & ANSI Libraries

- [ ] **9. Move side-by-side diff pairing, intraline word diffs & 3-way merge conflict parsing to Blood (`pkg/diff`)** `[VERIFIED]`
  - Replace `parseSideBySidePatch` (`src/components/views/PrReviewPanel.tsx:43–92`) and `partitionChangedFiles` / `countConflictMarkers` / `suggestWorktreePath` (`src/components/views/LocalWorkshopView.tsx:58–96`) with `engine/src/diff_render.blood` powered by `pkg/diff` (emitting paired `change` rows with intraline highlight spans and structured ours/base/theirs conflict regions).
- [ ] **10. Replace `highlight.js` (and fake Rust-for-Blood highlighting) with Blood `pkg/syntax`** `[VERIFIED]`
  - `src/components/common/CodeView.tsx:6` and `src/components/common/MarkdownView.tsx:110` currently alias `.blood` to `'rust'` in `highlight.js`.
  - Build `engine/src/highlight.blood` using `pkg/syntax` + native `.blood` keyword/type/effect lexing + `pkg/html` entity escaping, and remove `highlight.js` from `package.json`.
- [ ] **11. Replace `react-markdown`, `remark-gfm`, `rehype-raw`, and `rehype-sanitize` with Blood `pkg/md` + `pkg/html` + `pkg/mermaid`** `[VERIFIED]`
  - Move GFM → sanitized HTML rendering, `slugifyHeading`, `normalizeRepoRelativePath`, and `resolveRepoMarkdownUrl` (`src/components/common/MarkdownView.tsx:21–106`) into `engine/src/markdown.blood`.
  - Render fenced ```` ```mermaid ```` blocks natively to inline SVG via Blood's pure `pkg/mermaid`.
  - Remove `react-markdown`, `remark-gfm`, `rehype-raw`, `rehype-sanitize`, and unused `kokoro-js` (`package.json:19`) from `package.json`.
- [ ] **12. Replace `src/lib/ansiLog.ts` with Blood `pkg/ansi`** `[VERIFIED]`
  - Port `parseAnsiSegments`, `isErrorLogLine`, `findFirstErrorLineIndex`, `parseActionsUrlIds`, and `formatBytes` (`src/lib/ansiLog.ts:1–124`) into `engine/src/ci_log.blood` using `pkg/ansi`.

---

### Phase 4 — SQLite Persistence, Resident Search Index, Domain Reducers & Credential Vault

- [ ] **13. Replace whole-file `OfflineCache` JSON rewrites (`cache.rs`) with Blood `pkg/bsqlite` + `pkg/cache`** `[VERIFIED]`
  - `src-tauri/src/cache.rs:40–57` locks a mutex and rewrites the entire `offline-cache-v1.json` file on every write.
  - Build `engine/src/store.blood` backed by `pkg/bsqlite` (`pkg/sql.sqlite`) + bounded `pkg/cache` (TTL/TTI + ETag storage), and migrate `settings.json` (`pkg/config`) and dashboard widget layout persistence (`githelm.widgets.v1` in `src/App.tsx:48–60`) into SQLite.
- [ ] **14. Keep the Command Palette candidate index resident in Blood (`pkg/fuzzy`)** `[VERIFIED]`
  - Stop rebuilding and serializing the full `SearchCandidate[]` array in `src/components/modals/CommandPalette.tsx:214–285` on every keystroke; query Blood with `{ query, limit }` directly against resident cached repos, issues, PRs, local workspaces, and `Git-It` hits.
- [ ] **15. Migrate all GitHub JSON normalizers, workflow YAML parsers & security triage rules to Blood** `[VERIFIED]`
  - Replace `parse_workflow_dispatch_inputs` (`src-tauri/src/github.rs:3190–3318`) with `pkg/yaml`.
  - Port `parse_repo`, `parse_issue`, `parse_commit_summary`, `parse_reactions`, `parse_release_item`, `parse_notification`, `format_user_event_summary`, `parse_dependabot_alerts`, `parse_secret_scanning_alerts`, `parse_code_scanning_alerts`, `severity_rank`, `summarize_security_status`, `merge_repo_topics`, `build_asset_upload_url`, and `sanitize_artifact_filename` (`src-tauri/src/github.rs:2875–3531`) into `engine/src/github_models.blood` using zero-copy `std.json.Cursor`.
  - Port `parse_githelm_deep_link` (`src-tauri/src/lib.rs:134–154`), `getDismissReasonsForSource` (`SecurityTriageView.tsx`), `parseTopicList` + `summarizeWorkspaceAudit` (`BatchOpsPanel.tsx`), `isValidReleaseTag` (`ReleaseStudioView.tsx`), `isValidActionsKeyName` (`SecretsVariablesView.tsx`), and `hits.json` tag/search/upsert merge logic (`src-tauri/src/git_it.rs`, `GitItHitsView.tsx`).
- [ ] **16. Migrate Credential Vault, `gh` CLI probing & Windows DPAPI (`auth.rs`) to Blood** `[VERIFIED]`
  - Port multi-account persistence (`accounts.json`), `probe_gh_cli_token` (`std.sys.Process`), and `%APPDATA%\GitIt\settings.json` + `token.bin` import (`src-tauri/src/auth.rs`) into `engine/src/auth.blood`.
  - Bind Windows `CryptProtectData`, `CryptUnprotectData`, and `LocalFree` via Blood `extern service` (`Ffi.windows { libs: ["crypt32", "kernel32"] }`) with tokens wrapped in `std.Redacted`, removing `windows-sys` from `src-tauri/Cargo.toml`.
- [ ] **17. Migrate GitHub Actions Secret Sealed-Box Encryption (`seal_github_secret`) via `libsodium` FFI** `[VERIFIED]`
  - Replace Rust's `crypto_box` crate (`src-tauri/src/github.rs:3334–3345`) by binding `crypto_box_seal` from SHA-256-pinned `libsodium` (`Ffi.archives` in `engine/package.blood`). Do **not** use unaudited `std.crypto`.

---

### Phase 5 — Blood Networking Client, AI Harness Orchestrator & Single-Command Rust Shim

- [ ] **18. Migrate GitHub REST, GraphQL, Artifact ZIP & Wiki Networking (`github.rs` + `git_it.rs`) to Blood** `[LIKELY]`
  - Build `engine/src/github_client.blood` on `pkg/http` + `pkg/http.tls` + `pkg/tls.awslc` (AWS-LC FFI TLS), `std.sync.SingleFlight`, `pkg/ratelimit`, `pkg/schedule` (optimistic-concurrency 409/422 retries for `hits.json`), and `pkg/zip` (Actions artifact archive inspection/extraction).
  - Port `fetch_wiki_pages` (`src-tauri/src/github.rs:2282–2368`), OAuth Device Flow (`start_device_flow` / `poll_device_flow` in `src-tauri/src/auth.rs:238–315`), and release check HTTP fetch (`src-tauri/src/updater.rs:76–135`).
  - *Contingency:* `pkg/tls.awslc` is marked `early` in Blood `0.0.29` `[VERIFIED]`; if AWS-LC static linking on Windows MSVC hits build issues, expose a 30-line `extern service` HTTPS callback from Rust while keeping 100% of routing, GraphQL, caching, retries, and rate-limit state in Blood `[LIKELY]`.
- [ ] **19. Migrate Zero-Key Subscription AI Orchestrator & Prompt Builders (`ai.rs`) to Blood** `[VERIFIED]`
  - Port `detect_ai_providers` (concurrent `claude`/`codex`/`agy`/`ollama --version` checks via `std.tasks` + `std.sys.Process`), `invoke_cli_prompt` (45s timeout), `call_ollama` (`http://127.0.0.1:11434/api/generate`), `call_github_models` / `call_openai_compatible`, secret redaction (`std.Redacted`), and `pkg/grammar` schema constraints from `src-tauri/src/ai.rs` and `src-tauri/src/commands/engine_ai.rs` into `engine/src/ai.blood`.
- [ ] **20. Collapse 115 Tauri `#[tauri::command]` functions into a single `blood_dispatch` RPC shim** `[VERIFIED]`
  - Replace `src-tauri/src/commands/{repos,issues_prs,local_git,git_it,auth,engine_ai}.rs` (`2,105` LOC) with one `blood_dispatch(method, params)` command routed by Blood's `pkg/jsonrpc`, leaving only OS window/tray/toast/updater hooks in Rust and removing `reqwest`, `chrono`, `base64`, `crypto_box`, and `windows-sys` from `src-tauri/Cargo.toml`.

---

### Phase 6 — WebAssembly (`wasm32`), MCP Server, Native TUI & Experimental Native GUI

- [ ] **21. Compile shared pure-Blood core to WebAssembly (`wasm32-unknown-unknown`) for Chrome Clipper & Browser Preview** `[VERIFIED]`
  - Build `githelm_core.wasm` (`blood build --target wasm32-unknown-unknown --emit cdylib`) sharing `hits.json` validation/merge/base64, fuzzy search, diff alignment, syntax highlighting, and GFM Markdown rendering across `extension/` and `!isTauriRuntime()` Browser Preview (`src/lib/api.ts`).
- [ ] **22. Ship a Blood MCP Server (`githelm-engine mcp`) via `pkg/mcp`** `[VERIFIED]`
  - Expose local workspace status, cross-repo `#symbol` search, local code grep, CI failure excerpts, and `Git-It` bookmarks over `pkg/mcp.stdio` / `pkg/mcp.http` so `claude`, `codex`, and `agy` agents can query GitHelm natively.
- [ ] **23. Ship a zero-C Blood Terminal Cockpit (`githelm-engine tui`) via `pkg/tui` + `pkg/terminal`** `[VERIFIED]`
  - Provide a fast terminal UI over the exact same Blood core for SSH sessions and terminal panes (Smart Triage Inbox, hunk staging, interactive rebase, CI failure logs).
- [ ] **24. Move background notification scheduling out of React `setInterval` into Blood `pkg/schedule`** `[VERIFIED]`
  - Replace the 60s `setInterval` + `seenNotifIdsRef` loop (`src/App.tsx:284–300`) with a Blood `pkg/schedule` background poller emitting only deduplicated human-priority notification events to the Tauri toast hook.
- [ ] **25. *(Experimental North-Star)* Evaluate replacing Tauri + React with Blood Native Desktop `pkg/ui` (`ui.app.run`)** `[VERIFIED]`
  - Blood `0.0.29` includes cross-platform GPU desktop windowing (`pkg/ui`, `pkg/ui.app`, `pkg/ui.desktop`, `pkg/ui.terminal`). Hold full GUI replacement until `pkg/ui.desktop` adds Windows/Linux system-tray popup windows and signed self-updater parity with `tauri-plugin-updater`.

---

## 4. Explicit Host Boundary (What Stays Outside Blood Through Phase 5)

1. **Thin Tauri v2 OS Host (`~250 LOC` in `src-tauri/src/lib.rs` + `updater.rs`):**
   - WebView window creation, `TrayIconBuilder` + borderless `tray-popup` window toggling, `tauri-plugin-deep-link` OS URL registration (`githelm://`), `tauri-plugin-notification` native OS toasts, `tauri-plugin-opener`, and `tauri-plugin-updater` minisign signature verification + binary self-restart `[VERIFIED]`.
2. **Thin Chrome MV3 Extension Shell (`~180 LOC` in `extension/`):**
   - `chrome.storage.local`, `chrome.runtime.onMessage`, `fetch` transport, and `github.com` DOM button injection calling into `githelm_core.wasm` `[VERIFIED]`.

---

## 5. Projected Architecture Footprint (Post-Phase 5)

| Layer | `v0.4.0` Today | Target Post-Phase 5 | Net Change |
|---|---:|---:|---|
| **Blood (`engine/`)** | 1,758 LOC (6.0%) | ~9,500 LOC (~42.0%) | **+7,742 LOC (~97% of all backend logic)** `[LIKELY]` |
| **Rust (`src-tauri/`)** | 11,004 LOC (37.4%) | ~250 LOC (~1.1%) | **-10,754 LOC (-97.7% Rust eliminated)** `[LIKELY]` |
| **TS/React (`src/`)** | 16,086 LOC (54.7%) | ~12,500 LOC (~55.3%) | **-3,586 LOC & -6 npm dependencies** `[LIKELY]` |
| **Clipper (`extension/`)** | 546 LOC (1.9%) | ~180 LOC + `.wasm` (~0.8%) | **-366 LOC duplicated JS eliminated** `[LIKELY]` |

---

## 6. Verification Gate (Required on Every Slice)

```powershell
# 1. Blood static checks, linter, and MemFs/unit test suite
Push-Location engine
blood check
blood lint
blood test
blood build githelm_engine.main -o ..\src-tauri\binaries\githelm-engine.exe
Pop-Location

# 2. Rust host tests
Push-Location src-tauri
cargo test
Pop-Location

# 3. Frontend Vitest suite + strict TypeScript & Vite production build
pnpm test
pnpm build
```

### Immediate First Slice (Phase 1, Items 1–2)
Wire `parse-status`, `parse-hunks`, `ci-excerpt`, `triage-notif`, `semver-cmp`, `grep`, and `health` through `invoke_blood_serve` in `src-tauri/src/blood_engine.rs`, remove the duplicated Rust functions in `local_git.rs`, `github.rs`, and `updater.rs`, and pass all three verification gates above.
