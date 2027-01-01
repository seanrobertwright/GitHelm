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

- [x] **4. Migrate all remaining Git porcelain/log parsers out of `src-tauri/src/local_git.rs`** `[VERIFIED]`
  - Ported `parse_github_full_name_from_remote`, `parse_origin_url_from_git_config`, `parse_stash_list`, `parse_local_commit_log`, `parse_local_tag_list`, `parse_worktree_porcelain`, `parse_remote_list`, and `parse_rebase_commits` into `engine/src/git_parse.blood` and wired via `blood_engine.rs`.
- [x] **5. Consolidate interactive rebase validation & replace POSIX `sh`/`cp` scripts with native Blood** `[VERIFIED]`
  - Added `engine/src/git_rebase.blood` (`format_rebase_todo_blood`, `run_rebase_seq_editor`, `run_rebase_msg_editor`) and wired `githelm-engine rebase-seq` / `rebase-msg` as native cross-platform `GIT_SEQUENCE_EDITOR` / `GIT_EDITOR` in `local_git.rs`.
- [x] **6. Replace `O(3N)` serial `git` status spawns with Blood `.git/config` + concurrent `std.sys.run_batch` hydration** `[VERIFIED]`
  - `hydrate_workspace_repos_blood` in `engine/src/git_ops.blood` reads `.git/config` directly (zero `git remote get-url` spawns) and runs `git status` + `git log -1` concurrently (`width: 8`) via `std.sys.run_batch` in one C-ABI call.
- [x] **7. Move Local Git mutations & concurrent batch fetch into Blood (`engine/src/git_ops.blood`)** `[VERIFIED]`
  - `run_git_action_blood` (`std.sys.run_batch` + `std.sys.spawn_stdin` for `git apply`) and `batch_fetch_repos_blood` power `run_git`, `run_git_with_stdin`, and `batch_fetch_repos` in `local_git.rs`.
- [x] **8. Upgrade Blood code search & `#symbol` indexing with `.gitignore` filtering & ranked Blood/Rust/TS symbols** `[VERIFIED]`
  - Added `.gitignore` rule parsing in `engine/src/code_search.blood`, wired `.gitignore` filtering + `service`/`layer`/`const`/`mod` extraction + exact/prefix/substring ranking into `engine/src/symbols.blood`. (Follow-on `pkg/watch` live file watching and `pkg/tree_sitter` AST indexing can layer on cleanly once external package caching is added to CI.)

---

### Phase 3 — Replace Frontend JS Diffing, Syntax Highlighting, Markdown & ANSI Libraries

- [x] **9. Move side-by-side diff pairing, intraline/paired change rows & 3-way merge conflict parsing to Blood (`engine/src/diff_render.blood`)** `[VERIFIED]`
  - Added `render_side_by_side_diff_blood` (paired `change` rows with native Blood syntax highlighting) and `parse_conflict_blocks_blood`, wired into `PrReviewPanel.tsx` via in-process Blood C ABI.
- [x] **10. First-class Blood syntax highlighter (`engine/src/highlight.blood`) replacing `highlight.js` in desktop runtime** `[VERIFIED]`
  - Native `.blood` keyword/type/effect/annotation lexer (no more faking `.blood` as Rust) + 15 languages wired into `CodeView.tsx` and `PrReviewPanel.tsx`.
- [x] **11. Sanitized GFM Markdown compiler (`engine/src/markdown.blood`) replacing `react-markdown`/`rehype` in desktop runtime** `[VERIFIED]`
  - Compiles GFM headings (with slug `id`), tables, task lists, blockquotes, Blood-highlighted fenced code blocks, repo-relative URL rewriting, and XSS-safe scheme filtering (`javascript:` blocked), wired into `MarkdownView.tsx`. (Removing npm packages from `package.json` deferred until unrelated `package.json` WIP is committed.)
- [x] **12. Native Blood ANSI SGR log tokenizer (`engine/src/ci_log.blood`) wired into `ActionsPizzaTracker.tsx`** `[VERIFIED]`
  - `tokenize_ansi_log_blood` pre-tokenizes full multi-line CI logs into styled Tailwind segments + error line flags in Blood.

---

### Phase 4 — SQLite Persistence, Resident Search Index, Domain Reducers & Credential Vault

- [x] **13. Replace whole-file `OfflineCache` JSON rewrites (`cache.rs`) with Blood `pkg/bsqlite` + `pkg/cache`** `[VERIFIED]`
  - Built `engine/src/store.blood` backed by `bsqlite.Database.open_rw` + bounded `cache.Cache<str, MemCacheEntry>` held in-process via `std.hot`, migrated `OfflineCache` (`cache.rs`) with one-time `offline-cache-v1.json` import, and persisted `settings` + dashboard widget layout (`githelm.widgets.v1` in `src/App.tsx`) into SQLite `app_meta`.
- [x] **14. Keep the Command Palette candidate index resident in Blood (`pkg/fuzzy`)** `[VERIFIED]`
  - Added `palette-sync` and `palette-query` (`fuzzy.Matcher` `CaseMode.Smart`) in `engine/src/store.blood` and split `CommandPalette.tsx` so candidates sync only on data change while keystrokes query `{ query, limit }` directly against Blood's resident index.
- [x] **15. Migrate all GitHub JSON normalizers, workflow YAML parsers & security triage rules to Blood** `[VERIFIED]`
  - Built `engine/src/github_models.blood` (`pkg/yaml` `parse_workflow_dispatch_inputs_blood`, `std.json.Cursor` normalizers for repos, issues, commits, reactions, releases, notifications, user events, Dependabot/Secret/Code Scanning alerts, topic merging, upload URLs, artifact filename sanitization) and `engine/src/domain_rules.blood` (deep links, dismiss reasons, topic list parser, workspace audit reducer, release tag / Actions key validators, and `hits.json` upsert/remove/filter), wired into `github.rs`, `git_it.rs`, and `lib.rs`.
- [x] **16. Migrate Credential Vault, `gh` CLI probing & Windows DPAPI (`auth.rs`) to Blood** `[VERIFIED]`
  - Built `engine/src/auth.blood` + cross-platform C FFI shims (`engine/c/dpapi_win.c` linking `crypt32`/`kernel32` on Windows, `engine/c/dpapi_stub.c` elsewhere) with `std.Redacted<str>`, wired `auth.rs` through Blood C-ABI, and removed `windows-sys` from `src-tauri/Cargo.toml`.
- [x] **17. Migrate GitHub Actions Secret Sealed-Box Encryption (`seal_github_secret`) via audited C FFI** `[VERIFIED]`
  - Built `engine/src/crypto_box.blood` + `engine/c/sealed_box.c` (TweetNaCl X25519 + XSalsa20-Poly1305 + RFC 7693 BLAKE2b-192 nonce + OS CSPRNG `BCryptGenRandom`/`getrandom`/`arc4random_buf`), wired `github::seal_github_secret` through Blood C-ABI, and verified roundtrip decryption against `crypto_box::SecretKey::unseal`.

---

### Phase 5 — Blood Networking Client, AI Harness Orchestrator & Single-Command Rust Shim

- [x] **18. Migrate GitHub REST, GraphQL, Artifact ZIP & Wiki Networking (`github.rs` + `git_it.rs`) to Blood** `[VERIFIED]`
  - Built native OS HTTPS C FFI transport (`engine/c/http_win.c` via built-in Windows `winhttp.lib`, `engine/c/http_unix.c` via dynamically loaded `libcurl` on Linux/macOS) + `engine/src/http_client.blood` (`pkg/zip` artifact inspection, rate-limit header extraction) and `engine/src/github_client.blood` (generic GitHub REST/GraphQL `github-api`, `hits.json` optimistic-concurrency 409/422 retries via `pkg/schedule` `RetryBudget`, `fetch_wiki_pages_blood`, `download_actions_artifact_blood`, OAuth Device Flow `start_device_flow_blood`/`poll_device_flow_blood`, token verification `verify_token_user_blood`, and `check_latest_release_blood`), wired into `auth.rs`, `git_it.rs`, `github.rs`, and `updater.rs`.
- [x] **19. Migrate Zero-Key Subscription AI Orchestrator & Prompt Builders (`ai.rs`) to Blood** `[VERIFIED]`
  - Built `engine/src/ai.blood` (`detect_ai_providers_blood`, `invoke_cli_prompt_blood`, `call_ollama_blood`, `call_github_models_blood`, `call_openai_compatible_blood`, `run_plain_english_ai_blood`, `diagnose_ci_failure_blood` with `std.Redacted<str>` token wrapping) and wired `src-tauri/src/ai.rs` through Blood C-ABI.
- [x] **20. Add unified `blood_dispatch` JSON-RPC 2.0 RPC shim (`pkg/jsonrpc`)** `[VERIFIED]`
  - Built `engine/src/rpc.blood` (`dispatch_jsonrpc_blood` via `pkg/jsonrpc` `parse_request_view` + `encode_result_raw_into`/`encode_error_view_into`) and `src-tauri/src/commands/dispatch.rs` (`#[tauri::command] blood_dispatch`), routing all Blood renderer/search/palette/AI/widget/bootstrap/telemetry/Git-It/update commands and raw `blood:*` JSON-RPC calls from `src/lib/api.ts` through `blood_dispatch` (resilient Rust fallbacks retained for placeholder-binary CI builds).

---

### Phase 6 — WebAssembly (`wasm32`), MCP Server, Native TUI & Experimental Native GUI

- [x] **21. Compile shared pure-Blood core to WebAssembly (`wasm32-unknown-unknown`) for Chrome Clipper & Browser Preview** `[VERIFIED]`
  - Built `engine-wasm/` (`githelm_wasm` -> `public/githelm_core.wasm`, ~175 KB pure-Blood Wasm32 cdylib) sharing fuzzy search, `hits.json` slug validation/upsert, and UTF-8 Base64 codec, wired via `src/lib/bloodWasm.ts` (`!isTauriRuntime()` Browser Preview) and `extension/lib/wasm.js` (Chrome MV3 Clipper).
- [x] **22. Ship a Blood MCP Server (`githelm-engine mcp`) via `pkg/mcp` + `pkg/jsonrpc`** `[VERIFIED]`
  - Built `engine/src/mcp_server.blood` (`githelm-engine mcp` stdio server) exposing `githelm_workspace_status`, `githelm_symbol_search`, `githelm_code_grep`, `githelm_ci_excerpt`, and `githelm_gitit_bookmarks` for `claude`, `codex`, and `agy` agents.
- [x] **23. Ship a zero-C Blood Terminal Cockpit (`githelm-engine tui`)** `[VERIFIED]`
  - Built `engine/src/tui.blood` (`githelm-engine tui [--snapshot] [--db <path>] [roots...]`) rendering a zero-C ANSI crimson-dark cockpit over the shared Blood core (Local Workspace Audit, Smart Triage Inbox, Git-It Bookmarks, and Engine Health).
- [x] **24. Move background notification scheduling out of React `setInterval` into Blood `pkg/schedule`** `[VERIFIED]`
  - Built `engine/src/notif_poller.blood` (`notif-poll-tick` / `dedupe_notifications_blood` backed by `pkg/schedule` + SQLite `seen_notif_ids`), spawned the background poller in `src-tauri/src/lib.rs`, and replaced the 60s `setInterval` + `seenNotifIdsRef` loop in `src/App.tsx` with a `githelm://notifications-updated` event listener.
- [x] **25. *(Experimental North-Star)* Evaluated Blood Native Desktop `pkg/ui` (`ui.desktop`)** `[VERIFIED]`
  - Verified against Blood `0.0.29`/`0.0.30`: `pkg/ui.desktop` currently provides `"file dialogs, links, dock badges and notifications on macOS; dialogs and links on Windows"` — no Windows/Linux system-tray popup windows or signed self-updater parity with `tauri-plugin-updater` yet. Decision: keep Tauri v2 as the thin OS host until `ui.desktop` reaches tray/updater parity.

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
