use crate::models::{
    DiffStatsReport, LocalCodeSearchHit, LocalCodeSearchResponse, SearchCandidate, SearchHit,
    SearchResponse,
};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Instant;
use tokio::io::AsyncWriteExt;
use tokio::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BloodDiscoveredRepo {
    pub name: String,
    pub path: String,
    pub branch: String,
    pub detached: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct BloodScanResponse {
    pub ok: bool,
    pub engine: String,
    pub roots_scanned: u64,
    pub repos: Vec<BloodDiscoveredRepo>,
}

#[derive(Debug, Serialize)]
struct BloodSearchRequest<'a> {
    pub query: &'a str,
    pub limit: u64,
    pub items: &'a [SearchCandidate],
}

#[derive(Debug, Serialize)]
struct BloodCodeGrepRequest<'a> {
    pub query: &'a str,
    pub roots: &'a [String],
    pub case_sensitive: bool,
    pub limit: u64,
    pub max_depth: u64,
}

pub fn locate_blood_engine_binary() -> Option<PathBuf> {
    let exe_name = if cfg!(windows) {
        "githelm-engine.exe"
    } else {
        "githelm-engine"
    };

    let mut candidates = Vec::new();
    if let Ok(custom) = std::env::var("GITHELM_BLOOD_ENGINE") {
        candidates.push(PathBuf::from(custom));
    }
    if let Ok(current_exe) = std::env::current_exe() {
        if let Some(dir) = current_exe.parent() {
            candidates.push(dir.join(exe_name));
            candidates.push(dir.join("binaries").join(exe_name));
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("src-tauri").join("binaries").join(exe_name));
        candidates.push(cwd.join("binaries").join(exe_name));
        candidates.push(cwd.join("..").join("src-tauri").join("binaries").join(exe_name));
    }

    candidates.into_iter().find(|p| p.is_file())
}

pub async fn run_fuzzy_search(
    query: &str,
    limit: u64,
    items: &[SearchCandidate],
) -> (SearchResponse, f64) {
    let started = Instant::now();
    if let Some(bin) = locate_blood_engine_binary() {
        if let Ok(mut res) = invoke_blood_search(&bin, query, limit, items).await {
            let ms = started.elapsed().as_secs_f64() * 1000.0;
            res.elapsed_ms = ms;
            return (res, ms);
        }
    }

    // Resilient pure-Rust fallback if sidecar binary isn't built yet
    let res = fallback_rust_search(query, limit, items);
    let ms = started.elapsed().as_secs_f64() * 1000.0;
    (
        SearchResponse {
            elapsed_ms: ms,
            ..res
        },
        ms,
    )
}

async fn invoke_blood_search(
    bin: &Path,
    query: &str,
    limit: u64,
    items: &[SearchCandidate],
) -> Result<SearchResponse, String> {
    let payload = serde_json::to_vec(&BloodSearchRequest {
        query,
        limit,
        items,
    })
    .map_err(|e| e.to_string())?;

    let mut cmd = Command::new(bin);
    cmd.arg("search")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW

    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(&payload)
            .await
            .map_err(|e| e.to_string())?;
        drop(stdin);
    }
    let out = child.wait_with_output().await.map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err("blood search exited non-zero".to_string());
    }
    serde_json::from_slice::<SearchResponse>(&out.stdout).map_err(|e| e.to_string())
}

pub async fn scan_roots_with_blood(roots: &[String]) -> (Vec<BloodDiscoveredRepo>, f64, bool) {
    let started = Instant::now();
    if roots.is_empty() {
        return (Vec::new(), 0.0, locate_blood_engine_binary().is_some());
    }

    if let Some(bin) = locate_blood_engine_binary() {
        let mut cmd = Command::new(&bin);
        cmd.arg("scan");
        for r in roots {
            cmd.arg(r);
        }
        cmd.stdout(Stdio::piped()).stderr(Stdio::null());
        #[cfg(windows)]
        cmd.creation_flags(0x08000000);

        if let Ok(out) = cmd.output().await {
            if out.status.success() {
                if let Ok(parsed) = serde_json::from_slice::<BloodScanResponse>(&out.stdout) {
                    let ms = started.elapsed().as_secs_f64() * 1000.0;
                    return (parsed.repos, ms, true);
                }
            }
        }
    }

    let repos = fallback_scan_roots(roots);
    let ms = started.elapsed().as_secs_f64() * 1000.0;
    (repos, ms, false)
}

pub async fn analyze_diff_with_blood(patch: &str) -> DiffStatsReport {
    if let Some(bin) = locate_blood_engine_binary() {
        let mut cmd = Command::new(bin);
        cmd.arg("diff-stats")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        #[cfg(windows)]
        cmd.creation_flags(0x08000000);

        if let Ok(mut child) = cmd.spawn() {
            if let Some(mut stdin) = child.stdin.take() {
                let _ = stdin.write_all(patch.as_bytes()).await;
                drop(stdin);
            }
            if let Ok(out) = child.wait_with_output().await {
                if out.status.success() {
                    if let Ok(rep) = serde_json::from_slice::<DiffStatsReport>(&out.stdout) {
                        return rep;
                    }
                }
            }
        }
    }

    let mut additions = 0u64;
    let mut deletions = 0u64;
    let mut hunks = 0u64;
    let mut files_touched = 0u64;
    let mut touches_auth = false;
    let mut touches_deps = false;
    for line in patch.lines() {
        let lo = line.to_ascii_lowercase();
        if line.starts_with("diff --git ") {
            files_touched += 1;
        } else if line.starts_with("@@") {
            hunks += 1;
        } else if line.starts_with('+') && !line.starts_with("+++") {
            additions += 1;
            if lo.contains("token") || lo.contains("secret") || lo.contains("oauth") {
                touches_auth = true;
            }
        } else if line.starts_with('-') && !line.starts_with("---") {
            deletions += 1;
        }
        if lo.contains("cargo.toml") || lo.contains("package.json") {
            touches_deps = true;
        }
    }
    let churn = additions + deletions;
    let risk_level = if touches_auth || churn > 800 {
        "high"
    } else if touches_deps || churn > 200 {
        "medium"
    } else {
        "low"
    }
    .to_string();

    DiffStatsReport {
        ok: true,
        engine: "rust-fallback".to_string(),
        additions,
        deletions,
        hunks,
        files_touched: files_touched.max(1),
        touches_auth_or_secrets: touches_auth,
        touches_deps_or_config: touches_deps,
        risk_level,
    }
}

fn fallback_rust_search(query: &str, limit: u64, items: &[SearchCandidate]) -> SearchResponse {
    let q = query.trim().to_ascii_lowercase();
    let mut hits: Vec<SearchHit> = items
        .iter()
        .filter_map(|item| {
            let t = item.title.to_ascii_lowercase();
            let s = item.subtitle.to_ascii_lowercase();
            let score = if q.is_empty() {
                100
            } else if t == q {
                1000
            } else if t.starts_with(&q) {
                720
            } else if t.contains(&q) {
                480
            } else if s.contains(&q)
                || item
                    .tags
                    .iter()
                    .any(|tg| tg.to_ascii_lowercase().contains(&q))
            {
                200
            } else {
                0
            };
            if score > 0 {
                Some(SearchHit {
                    id: item.id.clone(),
                    kind: item.kind.clone(),
                    title: item.title.clone(),
                    subtitle: item.subtitle.clone(),
                    score,
                })
            } else {
                None
            }
        })
        .collect();
    hits.sort_by(|a, b| b.score.cmp(&a.score).then_with(|| a.title.cmp(&b.title)));
    hits.truncate(limit.max(1) as usize);
    SearchResponse {
        ok: true,
        engine: "rust-fallback".to_string(),
        total_scanned: items.len() as u64,
        matches: hits,
        elapsed_ms: 0.0,
    }
}

fn fallback_scan_roots(roots: &[String]) -> Vec<BloodDiscoveredRepo> {
    let mut out = Vec::new();
    for root in roots {
        let rp = Path::new(root);
        if !rp.is_dir() {
            continue;
        }
        if let Ok(entries) = std::fs::read_dir(rp) {
            for entry in entries.flatten() {
                let p = entry.path();
                let head = p.join(".git").join("HEAD");
                if head.is_file() {
                    let raw = std::fs::read_to_string(&head).unwrap_or_default();
                    let trimmed = raw.trim();
                    let (branch, detached) =
                        if let Some(b) = trimmed.strip_prefix("ref: refs/heads/") {
                            (b.to_string(), false)
                        } else {
                            (trimmed.chars().take(8).collect(), true)
                        };
                    out.push(BloodDiscoveredRepo {
                        name: entry.file_name().to_string_lossy().to_string(),
                        path: p.to_string_lossy().to_string(),
                        branch,
                        detached,
                    });
                }
            }
        }
    }
    out.sort_by(|a, b| a.name.cmp(&b.name));
    out
}

pub async fn run_local_code_search(
    query: &str,
    roots: &[String],
    case_sensitive: bool,
    limit: u64,
) -> (LocalCodeSearchResponse, f64) {
    let started = Instant::now();
    if query.trim().is_empty() || roots.is_empty() {
        return (
            LocalCodeSearchResponse {
                ok: true,
                engine: if locate_blood_engine_binary().is_some() {
                    "blood-0.0.26".to_string()
                } else {
                    "rust-fallback".to_string()
                },
                files_scanned: 0,
                matches: Vec::new(),
                elapsed_ms: 0.0,
            },
            0.0,
        );
    }

    if let Some(bin) = locate_blood_engine_binary() {
        if let Ok(mut res) =
            invoke_blood_code_grep(&bin, query, roots, case_sensitive, limit).await
        {
            let ms = started.elapsed().as_secs_f64() * 1000.0;
            res.elapsed_ms = ms;
            return (res, ms);
        }
    }

    let mut res = fallback_rust_local_code_search(query, roots, case_sensitive, limit, 6);
    let ms = started.elapsed().as_secs_f64() * 1000.0;
    res.elapsed_ms = ms;
    (res, ms)
}

async fn invoke_blood_code_grep(
    bin: &Path,
    query: &str,
    roots: &[String],
    case_sensitive: bool,
    limit: u64,
) -> Result<LocalCodeSearchResponse, String> {
    let payload = serde_json::to_vec(&BloodCodeGrepRequest {
        query,
        roots,
        case_sensitive,
        limit,
        max_depth: 6,
    })
    .map_err(|e| e.to_string())?;

    let mut cmd = Command::new(bin);
    cmd.arg("grep")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);

    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(&payload)
            .await
            .map_err(|e| e.to_string())?;
        drop(stdin);
    }
    let out = child.wait_with_output().await.map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err("blood grep exited non-zero".to_string());
    }
    serde_json::from_slice::<LocalCodeSearchResponse>(&out.stdout).map_err(|e| e.to_string())
}

fn fallback_skip_dir(name: &str) -> bool {
    name.is_empty()
        || name.starts_with('.')
        || matches!(
            name,
            "node_modules"
                | "target"
                | "dist"
                | "build"
                | "bin"
                | "obj"
                | "vendor"
                | "__pycache__"
                | "binaries"
                | "gen"
                | "icons"
        )
}

fn fallback_skip_file(name: &str) -> bool {
    let lo = name.to_ascii_lowercase();
    [
        ".png", ".jpg", ".jpeg", ".gif", ".ico", ".webp", ".pdf", ".zip", ".tar", ".gz", ".exe",
        ".dll", ".so", ".dylib", ".wasm", ".o", ".a", ".lock", ".map", ".min.js", ".min.css",
    ]
    .iter()
    .any(|ext| lo.ends_with(ext))
        || lo == "pnpm-lock.yaml"
        || lo == "package-lock.json"
}

pub fn fallback_rust_local_code_search(
    query: &str,
    roots: &[String],
    case_sensitive: bool,
    limit: u64,
    max_depth: u64,
) -> LocalCodeSearchResponse {
    let cap = limit.max(1) as usize;
    let needle = if case_sensitive {
        query.trim().to_string()
    } else {
        query.trim().to_ascii_lowercase()
    };
    let mut hits = Vec::new();
    let mut files_scanned = 0u64;

    if needle.is_empty() {
        return LocalCodeSearchResponse {
            ok: true,
            engine: "rust-fallback".to_string(),
            files_scanned: 0,
            matches: hits,
            elapsed_ms: 0.0,
        };
    }

    fn walk(
        dir: &Path,
        repo_name: &str,
        repo_path: &Path,
        needle: &str,
        case_sensitive: bool,
        depth: u64,
        max_depth: u64,
        cap: usize,
        files_scanned: &mut u64,
        hits: &mut Vec<LocalCodeSearchHit>,
    ) {
        if depth > max_depth || hits.len() >= cap {
            return;
        }
        let Ok(entries) = std::fs::read_dir(dir) else {
            return;
        };
        for entry in entries.flatten() {
            if hits.len() >= cap {
                break;
            }
            let p = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            if p.is_dir() {
                if fallback_skip_dir(&name) {
                    continue;
                }
                let (next_name, next_repo_path) = if depth == 0 && p.join(".git").join("HEAD").is_file() {
                    (name.clone(), p.clone())
                } else {
                    (repo_name.to_string(), repo_path.to_path_buf())
                };
                walk(
                    &p,
                    &next_name,
                    &next_repo_path,
                    needle,
                    case_sensitive,
                    depth + 1,
                    max_depth,
                    cap,
                    files_scanned,
                    hits,
                );
            } else if p.is_file() {
                if fallback_skip_file(&name) {
                    continue;
                }
                let Ok(meta) = p.metadata() else { continue };
                if meta.len() > 524_288 {
                    continue;
                }
                let Ok(text) = std::fs::read_to_string(&p) else {
                    continue;
                };
                *files_scanned += 1;
                let rel = p
                    .strip_prefix(repo_path)
                    .unwrap_or(&p)
                    .to_string_lossy()
                    .replace('\\', "/");
                let mut per_file = 0usize;
                for (idx, line) in text.lines().enumerate() {
                    if hits.len() >= cap || per_file >= 5 {
                        break;
                    }
                    let matched = if case_sensitive {
                        line.contains(needle)
                    } else {
                        line.to_ascii_lowercase().contains(needle)
                    };
                    if matched {
                        let trimmed = line.trim();
                        let snippet: String = trimmed.chars().take(180).collect();
                        hits.push(LocalCodeSearchHit {
                            repo_name: repo_name.to_string(),
                            repo_path: repo_path.to_string_lossy().to_string(),
                            rel_path: rel.clone(),
                            line_number: (idx + 1) as u64,
                            line_text: snippet,
                        });
                        per_file += 1;
                    }
                }
            }
        }
    }

    for root in roots {
        if hits.len() >= cap {
            break;
        }
        let rp = Path::new(root);
        if !rp.is_dir() {
            continue;
        }
        let rname = rp
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| root.clone());
        walk(
            rp,
            &rname,
            rp,
            &needle,
            case_sensitive,
            0,
            max_depth,
            cap,
            &mut files_scanned,
            &mut hits,
        );
    }

    LocalCodeSearchResponse {
        ok: true,
        engine: "rust-fallback".to_string(),
        files_scanned,
        matches: hits,
        elapsed_ms: 0.0,
    }
}
