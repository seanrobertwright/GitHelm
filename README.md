<div align="center">

<img src="docs/assets/githelm-banner.svg" alt="GitHelm — Cross-Platform Crimson Desktop Command Deck for GitHub" width="100%" />

<p>
  <strong>Close your 35 GitHub browser tabs.</strong><br/>
  Everything <code>github.com</code> does + a Human-First Local Git Workshop + CI/CD &amp; Security Command Deck + <code>Git-It</code> Bookmarks + Zero-Key Subscription AI + Native MCP Server &amp; TUI — powered by an in-process <strong>Blood</strong> native core for Windows, macOS, and Linux.
</p>

<p>
  <a href="https://github.com/seanrobertwright/GitHelm/releases/latest"><strong>Download v0.5.0</strong></a> ·
  <a href="#why-githelm">Why GitHelm</a> ·
  <a href="#blood-first-architecture">Architecture</a> ·
  <a href="#mcp-server--terminal-cockpit">MCP &amp; TUI</a> ·
  <a href="#quickstart">Quickstart</a> ·
  <a href="#chrome-clipper">Chrome Clipper</a> ·
  <a href="docs/ROADMAP.md">Roadmap</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

</div>

---

## Why GitHelm

1. **Zero-Tab Split-View Cockpit:** Pin active repos, issues, and PRs in the header and drag any tab straight into the window (or click the Split icon) to inspect Code beside an Issue, PR diff, or failing CI log — zero browser tab sprawl.
2. **In-Process Blood (`v0.0.29+`) Native Core:** Linked directly in-process via C-ABI `cdylib` (`githelm-engine.dll` / `.dylib` / `.so`) with zero IPC pipe overhead. Powers SQLite (`pkg/bsqlite`) + bounded LRU cache (`pkg/cache`), resident `Ctrl+K` fuzzy search (`pkg/fuzzy`), `.gitignore`-aware `#symbol` & full-text code search, first-class `.blood`/15-language syntax highlighting, paired side-by-side diffs, XSS-safe GFM Markdown, Windows DPAPI vault, and audited NaCl sealed-box encryption.
3. **Human-First Local Git Powerhouse:** Directly scans and hydrates local repos concurrently (`std.sys.run_batch`), with **Hunk-Level Staging**, **Visual Interactive Rebase Studio** (native Blood sequence/message editor), **Worktree Manager** (1-click launch into Antigravity, VS Code, Terminal, or Explorer), **Stash Manager**, **Commit History + Cherry-Pick**, and **Merge Conflict Resolver**.
4. **CI/CD, Security Triage & Release Studio:** Live Actions job logs with Blood ANSI SGR tokenization, **Jump to First Error**, 1-click **AI Root-Cause Diagnosis**, `workflow_dispatch` YAML input runner, artifact ZIP downloads (`pkg/zip`), **Dependabot / Secret / Code Scanning** triage, **Actions Secrets & Variables** (local Blood `crypto_box_seal`), and full **Release Studio**.
5. **Zero-Key Subscription AI ($0 Extra API Bills):** Auto-detects the coding subscriptions already signed in on your machine — **Claude (`claude`)**, **OpenAI Codex (`codex`)**, and **Google Antigravity (`agy`)** — plus **GitHub Models** (free with your GitHub login) and **Local Ollama**.
6. **Supercharged `Git-It` Ecosystem + Shared Wasm32 Core:** 100% backward-compatible with `hits.json` (`my-hits` / `my-gits`), upgraded with **Tags**, **Collections**, **Notes**, **Pins**, a cross-platform **Floating Tray Quick-Popup**, **`githelm://` deep links**, and the **GitHelm Clipper (`v2.1.0`)** Chrome MV3 extension powered by our shared 175 KB pure-Blood **`githelm_core.wasm`**.

---

## How It Compares

| Capability | `github.com` (Browser) | GitHub Desktop | **GitHelm `v0.5.0`** |
|---|:---:|:---:|:---:|
| Cloud Repos, Code, Issues, PRs, Releases, Gists, Security | Yes | No | **Yes (Native + SQLite Cache)** |
| Local Git Workshop (Hunk Staging, Rebase Studio, Worktrees) | No | Basic | **Yes (Blood Native Core)** |
| Side-by-Side Split View (No 35 Browser Tabs) | No | No | **Yes (Drag Tab or 1-Click)** |
| `Ctrl+K` Resident Search + Cross-Repo `#symbol` & Code Grep | No | No | **Yes (Blood In-Process C-ABI)** |
| CI Job Log Viewer, `workflow_dispatch` & Actions Secrets | Browser only | No | **Yes + 1-Click AI Diagnosis** |
| Smart Triage Inbox (5-Bucket Priority + Background Poller) | Noisy | No | **Yes + Zero-Noise OS Toasts** |
| Plain-English AI via Local Claude/Codex/Antigravity/Ollama | No | No | **Yes ($0 Extra API Keys)** |
| Native MCP Server (`githelm-engine mcp`) & SSH TUI (`tui`) | No | No | **Yes (Zero-C ANSI TUI + MCP)** |
| `Git-It` Bookmarks + Tray Popup + Wasm32 Chrome Clipper | No | No | **Yes (`githelm_core.wasm`)** |

---

## Blood-First Architecture

```text
GitHelm/
├── engine/                 # Native Blood core (cdylib C-ABI + CLI + MCP stdio + zero-C TUI)
│   ├── src/                # store (bsqlite/cache/fuzzy), git_parse/ops/rebase, highlight, markdown,
│   │                       # diff_render, ci_log, triage, symbols, github_models, github_client,
│   │                       # ai, auth (DPAPI), crypto_box (sealed-box), rpc (jsonrpc), mcp_server, tui, notif_poller
│   └── c/                  # Minimal OS C FFI shims: dpapi_{win,stub}.c, sealed_box.c, http_{win,unix}.c
├── engine-wasm/            # Pure-Blood wasm32-unknown-unknown core -> public/ & extension/lib/githelm_core.wasm
├── src-tauri/              # Thin Tauri v2 OS host: window/tray/deep-link/toasts/signed updater + blood_dispatch
├── src/                    # React 19 + TypeScript + Tailwind v4 crimson-dark/ruby-light cockpit + TrayPopup
├── extension/              # Manifest V3 Chrome Clipper v2.1.0 (githelm_core.wasm + tags, notes & deep links)
└── docs/                   # BLOOD_MIGRATION_PLAN.md, ROADMAP.md, SPEC.md, LAUNCH_CHECKLIST.md
```

---

## MCP Server & Terminal Cockpit

The same compiled `githelm-engine` binary ships two standalone developer modes out of the box:

### 1. Native Blood MCP Server (`githelm-engine mcp`)
Expose local workspace status, cross-repo `#symbol` search, `.gitignore`-aware code grep, CI log failure excerpts, and cached `Git-It` bookmarks over stdio MCP (`2024-11-05`) to **Claude Code**, **Codex**, or **Antigravity**:

```json
{
  "mcpServers": {
    "githelm": {
      "command": "path/to/githelm-engine",
      "args": ["mcp"]
    }
  }
}
```

### 2. Zero-C Terminal Cockpit (`githelm-engine tui`)
Run a crimson-dark ANSI terminal cockpit over SSH or inside any terminal pane:

```powershell
# Interactive TUI over your local workspaces and SQLite cache
githelm-engine tui --db "$env:LOCALAPPDATA\GitHelm\githelm.db" E:\Projects

# Non-interactive single-frame workspace snapshot
githelm-engine tui --snapshot E:\Projects
```

---

## Quickstart

### Prerequisites
- **Node.js 22+** & **pnpm 10+**
- **Rust 1.85+** (`rustup`)
- **Blood 0.0.29+** ([anomalyco/blood](https://github.com/anomalyco/blood))

### Build, Test & Run

```powershell
# 1. Install frontend dependencies
pnpm install

# 2. Check, lint, test & compile native Blood cdylib + CLI
Push-Location engine
blood check; blood lint; blood test
blood build githelm_engine --emit cdylib -o ..\src-tauri\binaries\githelm-engine.dll
blood build githelm_engine.main -o ..\src-tauri\binaries\githelm-engine.exe
Pop-Location

# 3. Build shared pure-Blood WebAssembly core (Browser Preview + Chrome Clipper)
node scripts/build-wasm.mjs

# 4. Run Rust & Frontend test suites
cargo test --manifest-path src-tauri/Cargo.toml
pnpm test

# 5. Launch in dev mode OR build standalone installers (.msi / -setup.exe / .dmg / .AppImage / .deb)
pnpm tauri dev
pnpm tauri build
```

---

## Chrome Clipper (`v2.1.0`)

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select `extension/` (includes `lib/githelm_core.wasm`).
3. Enter a fine-grained GitHub token with **Contents: Read and write** on your `my-hits` (or `my-gits`) repo and click **Test and save**.
4. Visit any GitHub repo to click **Git It!**, attach **Tags / Collection / Notes**, or click **Open in GitHelm ↗** (`githelm://repo/owner/name`).

---

## License

[MIT](LICENSE) © Sean Robert Wright
