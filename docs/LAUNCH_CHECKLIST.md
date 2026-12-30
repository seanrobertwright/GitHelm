# GitHelm Launch-Day Checklist

Everything is wired so you can go from Private beta to Public launch in under 5 minutes:

1. **Optional (60s): Register a Branded GitHelm GitHub OAuth App**
   - Open **GitHelm → Settings → Register GitHelm OAuth App ↗** (`https://github.com/settings/applications/new`).
   - Name: `GitHelm`, Homepage: `https://github.com/seanrobertwright/GitHelm`, Callback URL: `http://localhost`, and check **Enable Device Flow**.
   - Paste the public Client ID into Settings (or set it as the default in `src-tauri/src/models.rs`).
2. **Capture 2–3 Crisp Screenshots & a 30s Demo GIF**
   - Morning Briefing + `Ctrl+K` Blood Search
   - Side-by-Side Split View (Code + PR Diff with AI 3-Bullet Summary)
   - Floating Crimson Tray Quick-Popup + Chrome Clipper
3. **Flip `seanrobertwright/GitHelm` from Private → Public**
   - You can do this right inside **GitHelm → `seanrobertwright/GitHelm` → Repo Controls → Flip Repository to PUBLIC (Launch!)**.
   - Bonus: public repositories get **unlimited free GitHub Actions minutes** so `.github/workflows/ci.yml` and `.github/workflows/release.yml` run automatically for free!
4. **Cut `v0.1.0` Cross-Platform Release (Windows, macOS, Linux)**
   ```powershell
   git tag v0.1.0
   git push origin v0.1.0
   ```
   GitHub Actions builds signed/packaged `.msi`/`.exe`, `.dmg`, and `.AppImage`/`.deb` installers into a Draft Release on GitHub — review the notes and hit **Publish Release**!
