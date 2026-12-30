# Contributing to GitHelm

Contributions, bug reports, and feature ideas are welcome!

## Local Development

```powershell
# 1. Install frontend dependencies
pnpm install

# 2. Run all test suites (Vitest + Rust + Blood)
pnpm test
cargo test --manifest-path src-tauri/Cargo.toml
Push-Location engine; blood check && blood lint && blood test; Pop-Location

# 3. Run in live-reload desktop dev mode
pnpm tauri dev

# 4. Build standalone release executable or OS installers
pnpm tauri build --no-bundle   # fast standalone binary
pnpm tauri build               # full .msi / .exe / .dmg / .AppImage installers
```

## Pull Request Guidelines
- Keep UI components modular, keyboard-accessible (WCAG AA), and styled with semantic `--gh-*` tokens in `src/index.css` so both Dark and Light themes stay crisp.
- Add unit tests in `src/App.test.ts` (Vitest), `src-tauri/src/lib.rs` (Rust), or `engine/src/engine_tests.blood` (Blood) for any new logic.
