# GitHelm

**Close your 35 GitHub browser tabs.**  
GitHelm is a cross-platform native desktop command deck for **Windows, macOS, and Linux** — combining everything `github.com` does with a human-friendly Local Git Workshop, `Git-It` cloud bookmarks, and zero-key subscription AI.

Built on a hybrid **Tauri v2 (Rust + React 19)** + **Blood (`v0.0.26`) Native Engine** architecture.

---

## Why GitHelm Exists

1. **Zero-Tab Split-View Cockpit:** Pin active repositories, issues, and PRs in the command header and click the **Split** button on any tab to view Code and an Issue or PR side-by-side — zero browser tab sprawl.
2. **Blood-Powered Speed (`<20ms`) + Offline Brain:** Press `Ctrl+K` / `Cmd+K` to fuzzy-jump across cloud repos, local hard-drive projects, issues, PRs, and `Git-It` bookmarks, scored natively by [Blood](https://github.com/anomalyco/blood) with local disk caching when Wi-Fi drops.
3. **Browse First, Sign In If Needed:** Explore and search all of public GitHub immediately with zero account gate. When you want private repos, notifications, or bookmark sync, connect in **1 click** via:
   - Auto-detected local **GitHub CLI (`gh`)** session
   - Auto-imported Windows **`Git-It`** (`%APPDATA%\GitIt\token.bin` DPAPI) credentials
   - **1-Click Browser Device Code** flow or Personal Access Token (with multi-account switching)
4. **Zero-Key Subscription AI ($0 Extra API Bills):** Auto-detects the coding subscriptions already signed in on your machine — **Claude (`claude`)**, **OpenAI Codex (`codex`)**, and **Google Antigravity (`agy`)** — plus **GitHub Models** (included free with your GitHub login) and **Local Ollama**. Explains unfamiliar repos in plain English, summarizes 40-file PRs into 3 bullets, diagnoses broken checks, and drafts commit notes.
5. **Human-First Local Git Workshop:** Scans your project drives (e.g. `E:\Projects`) in milliseconds via direct `.git/HEAD` inspection in Blood. Save snapshots, sync to GitHub, start safe branches, or **Undo Last Save** without terminal jargon — plus 1-click launch into **Antigravity**, **VS Code**, **Terminal**, or **Explorer**.
6. **Supercharged `Git-It` (`hits.json`) + Chrome Clipper + System Tray:** 100% backward-compatible with `Git-It`'s `hits.json` format, upgraded with **Tags**, **Collections**, **Personal Notes**, **Pins**, a cross-platform **System Tray** launcher, and the bundled Manifest V3 **GitHelm Clipper** browser extension (`extension/`).

---

## Four-Zone Dashboard Anatomy

- **Two-Tier Smart Side Nav:** Permanent far-left icon rail (`Morning Briefing`, `Smart Inbox`, `Cloud Repos`, `Local Workshop`, `Git-It Hits`, `Pull Requests`, `Issues`, `Gists`, `Explore`, `Settings`) + collapsible contextual repository rail (`Overview & Code`, `Local on This PC`, `Issues`, `Pull Requests`, `Checks Tracker`, `Kanban Board`, `Releases`, `Repo Controls`).
- **Command Header + Pinned Split Tabs:** Context breadcrumbs, `Ctrl+K` Blood search bar, `Git It! ★` 1-click bookmark toggle, `+ New` creator/cloner, theme toggle (Crimson Dark / Ruby Light), and account switcher.
- **Customizable Morning Briefing:** Reorder, hide, or expand your home cards (*Continue Local Work*, *Needs Your Attention*, *Latest Git-It Bookmarks*, *Breakout Repos Today*).
- **28px Live Telemetry Footer:** Active local branch & 1-click sync · `Git-It` & offline cache counter · GitHub API hourly fuel gauge · Blood engine latency (`ms`) · active AI subscription pill.

---

## Repository Layout

```text
GitHelm/
├── engine/                 # Native Blood (v0.0.26) core: fuzzy search, diff risk analyzer, .git/HEAD scanner
├── src-tauri/              # Tauri v2 Rust host: auth/DPAPI, GitHub REST API, local Git, Git-It sync, AI CLIs, tray
├── src/                    # React 19 + TypeScript + Tailwind v4 crimson-dark cockpit UI
├── extension/              # Upgraded Manifest V3 Chrome Clipper (tags, notes & githelm:// deep links)
└── docs/SPEC.md            # Product & architecture specification
```

---

## Quickstart (Clean Machine)

### Prerequisites
- **Node.js 22+** & **pnpm 10+**
- **Rust 1.85+** (`rustup`)
- **Blood 0.0.26+** (optional for dev — Rust automatically uses the compiled `githelm-engine` binary when present and includes a built-in fallback)

### Build & Run

```powershell
# 1. Install frontend dependencies
pnpm install

# 2. (Optional) Compile the native Blood engine
Push-Location engine
blood check && blood lint && blood test
blood build githelm_engine.main -o ../src-tauri/binaries/githelm-engine.exe
Pop-Location

# 3. Launch GitHelm desktop app in development mode
pnpm tauri dev

# 4. Run all test suites (Vitest + Rust + Blood)
pnpm test
cargo test --manifest-path src-tauri/Cargo.toml
```

### Install the Bundled Chrome Clipper (`extension/`)
1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select the `extension/` folder inside `GitHelm`.
3. Paste a fine-grained GitHub token with **Contents: Read and write** on your `my-hits` (or `my-gits`) private bookmarks repo and click **Test and save**.

---

## License

[MIT](LICENSE) © Sean Robert Wright
