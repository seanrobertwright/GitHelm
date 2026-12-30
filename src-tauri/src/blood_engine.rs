use crate::models::{DiffStatsReport, SearchCandidate, SearchHit, SearchResponse};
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
