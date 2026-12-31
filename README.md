<div align="center">

<img src="docs/assets/githelm-banner.svg" alt="GitHelm — Cross-Platform Crimson Desktop Command Deck for GitHub" width="100%" />

<p>
  <strong>Close your 35 GitHub browser tabs.</strong><br/>
  Everything <code>github.com</code> does + a Human-First Local Git Workshop + <code>Git-It</code> Bookmarks + Zero-Key Subscription AI — in one blazing native desktop app for Windows, macOS, and Linux.
</p>

<p>
  <a href="#why-githelm">Why GitHelm</a> ·
  <a href="#how-it-compares">Comparison</a> ·
  <a href="#quickstart">Quickstart</a> ·
  <a href="#chrome-clipper">Chrome Clipper</a> ·
  <a href="docs/ROADMAP.md">Roadmap</a> ·
  <a href="docs/LAUNCH_CHECKLIST.md">Launch Checklist</a>
</p>

</div>

---

## Why GitHelm

1. **Zero-Tab Split-View Cockpit:** Pin active repos, issues, and PRs in the header and drag any tab straight into the window (or click the Split icon) to inspect Code beside an Issue or PR — zero browser tab sprawl.
2. **Hybrid Tauri v2 + Blood (`v0.0.26`) Native Engine:** Press `Ctrl+K` / `Cmd+K` for sub-millisecond fuzzy search across cloud repos, local projects, issues, PRs, and `Git-It` bookmarks — backed by a local offline cache when Wi-Fi drops.
3. **Browse First, Sign In in 1 Click:** Explore and search all of public GitHub immediately with no login wall. Connect an account in 1 click via local **`gh` CLI**, Windows **`Git-It` DPAPI import**, **GitHub Browser Device Code**, or a Personal Access Token (with multi-account switching).
4. **Zero-Key Subscription AI ($0 Extra API Bills):** Auto-detects the coding subscriptions already signed in on your machine — **Claude (`claude`)**, **OpenAI Codex (`codex`)**, and **Google Antigravity (`agy`)** — plus **GitHub Models** (free with your GitHub login) and **Local Ollama**. Explains unfamiliar repos in plain English, turns 40-file PRs into 3 bullets, diagnoses red CI checks, and drafts commit notes & PR descriptions.
5. **Human-First Local Git Workshop:** Directly scans your project folders via `.git/HEAD` in native Blood (`93` repos in ~60 ms). Save snapshots, sync to GitHub, start safe branches, **Undo Last Save**, or click **Open PR** right after pushing — plus 1-click launch into **Antigravity**, **VS Code**, **Terminal**, or **Explorer**.
6. **Supercharged `Git-It` Ecosystem:** 100% backward-compatible with `hits.json` (`my-hits` / `my-gits`), upgraded with **Tags**, **Collections**, **Notes**, **Pins**, a cross-platform **Floating Tray Quick-Popup**, **`githelm://` deep links**, and the bundled **GitHelm Clipper** Chrome extension (`extension/`).

---

## How It Compares

| Capability | `github.com` (Browser) | GitHub Desktop | **GitHelm** |
|---|:---:|:---:|:---:|
| Cloud Repos, Code, Issues, PRs, Releases, Gists | Yes | No | **Yes (Native + Offline Cache)** |
| Local Hard-Drive Git Workshop (Snapshots, Branches, Sync) | No | Yes | **Yes (Human-First + AI Notes)** |
| Side-by-Side Split View (No 35 Browser Tabs) | No | No | **Yes (Drag Tab or 1-Click)** |
| `Ctrl+K` Global Search Across Cloud + Local + Bookmarks | No | No | **Yes (Blood Native Engine)** |
| Smart Triage Inbox (Humans vs. Dependency Bots + `J/K/E`) | No | No | **Yes + Zero-Noise OS Toasts** |
| Plain-English AI Using Your Existing Claude/Codex/Antigravity CLI | No | No | **Yes ($0 Extra API Keys)** |
| Interactive Drag-and-Drop Kanban + 1-Click Colored Labels | Slow web UI | No | **Yes** |
| `Git-It` Cloud Bookmarks + Floating Cross-Platform Tray Popup | No | No | **Yes + Chrome Clipper** |

---

## Architecture

```text
GitHelm/
├── engine/                 # Native Blood (v0.0.26) engine: fuzzy search, diff risk analyzer, .git/HEAD scanner
├── src-tauri/              # Tauri v2 Rust host: DPAPI/gh/OAuth auth, GitHub REST API, local Git, AI CLIs, updater, tray
├── src/                    # React 19 + TypeScript + Tailwind v4 crimson-dark/ruby-light dashboard + TrayPopup
├── extension/              # Upgraded Manifest V3 Chrome Clipper (tags, notes & githelm:// deep links)
└── docs/                   # SPEC.md, LAUNCH_CHECKLIST.md, and SVG brand assets
```

---

## Quickstart

### Prerequisites
- **Node.js 22+** & **pnpm 10+**
- **Rust 1.85+** (`rustup`)
- **Blood 0.0.26+** (optional for dev — Rust automatically uses the compiled `githelm-engine` binary when bundled and falls back cleanly otherwise)

### Build, Test & Run

```powershell
# 1. Install frontend dependencies
pnpm install

# 2. Compile the native Blood engine (optional if prebuilt)
Push-Location engine
blood check && blood lint && blood test
blood build githelm_engine.main -o ../src-tauri/binaries/githelm-engine.exe
Pop-Location

# 3. Run all test suites (Vitest + Rust)
pnpm test
cargo test --manifest-path src-tauri/Cargo.toml

# 4. Launch in dev mode OR build standalone Windows installers (.msi & -setup.exe)
pnpm tauri dev
pnpm tauri build
```

---

## Chrome Clipper

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select `extension/`.
3. Enter a fine-grained GitHub token with **Contents: Read and write** on your `my-hits` (or `my-gits`) repo and click **Test and save**.
4. Visit any GitHub repo to click **Git It!**, attach **Tags / Collection / Notes**, or click **Open in GitHelm ↗** (`githelm://repo/owner/name`).

---

## License

[MIT](LICENSE) © Sean Robert Wright
