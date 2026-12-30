# GitHelm — Master Product & Architecture Specification

**Tagline:** Close your 35 GitHub browser tabs. Your entire GitHub universe — cloud repos, local projects, issues, PRs, checks, and Git-It bookmarks — in one blazing crimson-dark command deck.

## 1. Core Vision & Differentiation

GitHelm is a cross-platform native desktop command center for **Windows, macOS, and Linux** built on a **Hybrid Tauri v2 (Rust + React/TypeScript) + Blood (`v0.0.26`) Native Engine** architecture:

- **Tauri v2 Host (Rust):** Native windowing, system tray quick-launcher, OS-protected credential storage (including automatic 1-click import of local `gh` CLI sessions and Windows `Git-It` DPAPI `token.bin`), GitHub REST API client with offline cache & live rate-limit telemetry, human-friendly Local Git Workshop, and zero-key AI CLI harness integration.
- **Blood Native Core (`engine/`):** Compiled native Blood binary (`githelm-engine`) handling ultra-fast sub-20ms fuzzy search/ranking across repositories, issues, PRs, and `Git-It` hits, local workspace directory scanning, and diff summary metrics.
- **Visual Identity:** Obsidian/charcoal dark cockpit (`#090A0D` / `#101217`) accented with deep crimson red (`#DC2626` / `#991B1B`), crisp tabular telemetry, and instant Dark / Light / System theme switching.

## 2. Four-Zone Dashboard Anatomy

1. **Two-Tier Smart Side Nav:**
   - **Global Left Icon Rail (always accessible):** `Home (Morning Briefing)`, `Smart Triage Inbox`, `My Repos`, `Local Workshop`, `Git-It Hits`, `Pull Requests`, `Issues`, `Gists`, `Explore & Trending`, and `Settings`.
   - **Collapsible Repo Context Rail:** Appears when inspecting any repository (`Overview & Code`, `Local Changes`, `Issues`, `Pull Requests`, `Pizza-Tracker Checks`, `Kanban Board`, `Releases`, `Repo Controls`).
2. **Command Header + Pinned Split-View Tabs:**
   - Context breadcrumbs, centered **`Search or Jump Anywhere (Ctrl+K)`** powered by the Blood engine, `+ New` quick menu, **`Git It!` ★** bookmark toggle, `Sync`, and Multi-Account Switcher.
   - Pinned workspace tabs with **1-click Split View** so any two tabs (e.g., an Issue alongside Code or a PR diff) can sit side-by-side without browser tab sprawl.
3. **Customizable Content Area:**
   - **Morning Briefing Home:** *Continue Local Work*, *Needs Your Attention*, *Latest `Git-It` Hits*, and *Trending Today* — with an **Edit Dashboard** mode to toggle, reorder, or resize widgets.
   - Dedicated rich views for Cloud Code Explorer + Cloud Quick-Edit, Side-by-Side PR Reviews with Plain-English Merge Guide, Issues, Domino's Pizza-Tracker Checks + Re-run, Smart Triage Inbox (Humans vs. Bots), Releases, Gists, Kanban Board, and Human-First Local Git Workshop.
4. **28px Live Telemetry Footer:**
   - *Left:* Active local repo branch & 1-click Sync status.
   - *Center:* `Git-It` (`my-hits`) & offline cache sync pulse.
   - *Right:* GitHub API hourly rate-limit fuel gauge, Blood engine search latency (`ms`), and active AI subscription badge.

## 3. Zero-Key Subscription AI Engine

Zero server costs for maintainers and zero extra token bills for users with existing coding subscriptions:
- Auto-detects locally signed-in CLI harnesses: **Claude (`claude`)**, **Codex (`codex`)**, and **Antigravity (`agy`)**, plus **Local Ollama (`ollama`)**.
- Supports **GitHub Models** out-of-the-box using the active GitHub sign-in token, plus optional Bring-Your-Own API keys.
- Powers plain-English explanations for unfamiliar repositories, 3-bullet PR change/risk summaries, commit snapshot notes, and failed CI step diagnoses.

## 4. Supercharged `Git-It` (`hits.json`) Ecosystem

- **100% Backward-Compatible `hits.json` Schema:** Preserves `{ "version": 1, "hits": [{ "fullName", "url", "description", "addedAt" }] }` while enriching entries with optional `tags`, `collection`, `note`, `unread`, and `pinned` fields.
- **Cross-Platform System Tray:** Quick-access tray icon on Windows, macOS, and Linux.
- **Bundled Chrome Clipper (`extension/`):** Manifest V3 browser extension adding **Git It!** + optional tags/notes + **"Open in GitHelm"** (`githelm://`) directly onto `github.com` repository headers.
