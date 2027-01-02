# GitHelm v0.5.0 Launch Copy

Ready-to-publish release copy for **GitHelm v0.5.0** (https://github.com/seanrobertwright/GitHelm/releases/tag/v0.5.0).

---

## 1. X / Twitter Thread (5 Posts)

**Post 1 (Hook):**
I got tired of living inside 35 GitHub browser tabs, so I built **GitHelm** — a native desktop command deck for GitHub, Local Git, CI/CD, and Security.

Today **v0.5.0** ships with a complete **Blood** native core (in-process C-ABI, SQLite, Wasm32, MCP server, and SSH TUI) for Windows, macOS & Linux.

Download: https://github.com/seanrobertwright/GitHelm/releases/tag/v0.5.0

**Post 2 (Architecture):**
Under the hood, GitHelm v0.5.0 links a compiled **Blood** engine (`githelm-engine.dll`/`.dylib`/`.so`) directly in-process:
- SQLite (`pkg/bsqlite`) + bounded LRU cache replacing whole-file JSON rewrites
- Resident `Ctrl+K` fuzzy palette (`pkg/fuzzy`) — zero candidate serialization per keystroke
- First-class `.blood` + 15-language syntax highlighter, paired PR diffs & XSS-safe GFM Markdown
- Windows DPAPI vault + audited NaCl `crypto_box_seal` in Blood

**Post 3 (Daily Workflows):**
Everything that normally leaks you back to a browser tab runs natively:
- Drag-to-Split View (Code beside PR diff or failing CI log)
- Hunk-Level Staging + Visual Interactive Rebase Studio + Git Worktrees
- Live Actions logs with ANSI highlighting + 1-click AI failure diagnosis
- Dependabot / Secret / Code Scanning triage + Actions Secrets manager

**Post 4 (Zero-Key AI + MCP + TUI):**
Zero extra AI API bills — GitHelm auto-detects your existing `claude`, `codex`, `agy`, `ollama`, or GitHub Models login.

Bonus: the exact same `githelm-engine` binary also runs as:
- `githelm-engine mcp` — native stdio MCP server for Claude Code, Codex & Antigravity
- `githelm-engine tui` — zero-C crimson-dark ANSI cockpit over SSH
- `githelm_core.wasm` — 175 KB WebAssembly core shared with the Chrome MV3 Clipper

**Post 5 (CTA):**
Signed installers for Windows (`.msi` / `.exe`), macOS Apple Silicon (`.dmg`), and Linux (`.deb` / `.rpm` / `.AppImage`) are live now, MIT licensed:

https://github.com/seanrobertwright/GitHelm/releases/tag/v0.5.0

---

## 2. Hacker News / Reddit (`r/programming`, `r/github`, `r/rust`) Post

**Title:** Show HN: GitHelm v0.5.0 – Native GitHub & Local Git command deck powered by an in-process Blood core (Windows/macOS/Linux + Wasm32 + MCP + TUI)

**Body:**
I built GitHelm to replace the 35+ GitHub browser tabs I kept open every day — combining cloud repos, PR reviews, CI logs, Security triage, Actions secrets, and a local Git workshop (hunk staging, interactive rebase studio, worktrees) in one native Tauri v2 + Blood desktop app.

In **v0.5.0**, we completed a 6-phase migration moving the computational core into **Blood**:
- **In-process C-ABI (`cdylib`):** Zero pipe/spawn overhead for fuzzy search, `.gitignore`-aware `#symbol` & code grep, concurrent workspace hydration, diff pairing, syntax highlighting, and GFM Markdown.
- **SQLite + Resident Search Index:** `pkg/bsqlite` + `pkg/cache` + `pkg/fuzzy` keep the Command Palette resident in memory and eliminate whole-file cache rewrites.
- **Credential Vault & Sealed-Box FFI:** Windows DPAPI and libsodium-compatible `crypto_box_seal` (TweetNaCl + RFC 7693 BLAKE2b-192 + OS CSPRNG) run directly in Blood.
- **One Core, Four Targets:** The same Blood codebase powers the desktop `cdylib`, a 175 KB `wasm32` core (`githelm_core.wasm`) for Browser Preview & the Chrome MV3 Clipper, a stdio MCP server (`githelm-engine mcp`), and a zero-C ANSI TUI (`githelm-engine tui`).

MIT licensed, signed cross-platform installers available here:
https://github.com/seanrobertwright/GitHelm/releases/tag/v0.5.0
