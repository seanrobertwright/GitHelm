use crate::models::{
    BatchRepoOpResult, DiffStatsReport, LocalCodeSearchHit, LocalCodeSearchResponse,
    LocalCommitItem, LocalDiffHunk, LocalFileChange, LocalRebaseCommitItem, LocalRemoteItem,
    LocalRepoStatus, LocalStashEntry, LocalSymbolHit, LocalSymbolSearchResponse, LocalTagItem,
    LocalWorktreeItem, RebasePlanEntry, SearchCandidate, SearchHit, SearchResponse,
};
use serde::{Deserialize, Serialize};
use std::cell::RefCell;
use std::ffi::CStr;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::OnceLock;
use std::time::Instant;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::sync::Mutex;

type BloodEngineCallFn = unsafe extern "C" fn(
    cmd_ptr: *const u8,
    cmd_len: usize,
    payload_ptr: *const u8,
    payload_len: usize,
    out_buf_ptr: *mut u8,
    out_buf_len: usize,
    out_len: *mut u64,
) -> i32;
type BloodThreadEnterFn = unsafe extern "C" fn() -> i32;
type BloodThreadLeaveFn = unsafe extern "C" fn();
type BloodLastTrapCodeFn = unsafe extern "C" fn() -> i32;
type BloodLastTrapMsgFn = unsafe extern "C" fn() -> *const std::ffi::c_char;

struct BloodThreadGuard(BloodThreadLeaveFn);

impl Drop for BloodThreadGuard {
    fn drop(&mut self) {
        unsafe { (self.0)() };
    }
}

thread_local! {
    static BLOOD_THREAD_GUARD: RefCell<Option<BloodThreadGuard>> = const { RefCell::new(None) };
}

struct BloodNativeLib {
    _library: libloading::Library,
    engine_call: BloodEngineCallFn,
    thread_enter: BloodThreadEnterFn,
    thread_leave: BloodThreadLeaveFn,
    last_trap_code: BloodLastTrapCodeFn,
    last_trap_msg: BloodLastTrapMsgFn,
}

// Function pointers live as long as `_library`, which is stored in a process-lifetime OnceLock.
unsafe impl Send for BloodNativeLib {}
unsafe impl Sync for BloodNativeLib {}

impl BloodNativeLib {
    fn load(path: &Path) -> Result<Self, String> {
        // Ignore 0-byte CI placeholder files before asking the OS loader to open them.
        let meta = std::fs::metadata(path).map_err(|e| e.to_string())?;
        if meta.len() < 1024 {
            return Err("blood cdylib is a placeholder".to_string());
        }
        unsafe {
            let library = libloading::Library::new(path)
                .map_err(|e| format!("failed loading blood cdylib {}: {e}", path.display()))?;
            let engine_call: BloodEngineCallFn = *library
                .get::<BloodEngineCallFn>(b"githelm_engine_call\0")
                .map_err(|e| format!("missing githelm_engine_call: {e}"))?;
            let thread_enter: BloodThreadEnterFn = *library
                .get::<BloodThreadEnterFn>(b"blood_thread_enter\0")
                .map_err(|e| format!("missing blood_thread_enter: {e}"))?;
            let thread_leave: BloodThreadLeaveFn = *library
                .get::<BloodThreadLeaveFn>(b"blood_thread_leave\0")
                .map_err(|e| format!("missing blood_thread_leave: {e}"))?;
            let last_trap_code: BloodLastTrapCodeFn = *library
                .get::<BloodLastTrapCodeFn>(b"blood_last_trap_code\0")
                .map_err(|e| format!("missing blood_last_trap_code: {e}"))?;
            let last_trap_msg: BloodLastTrapMsgFn = *library
                .get::<BloodLastTrapMsgFn>(b"blood_last_trap_msg\0")
                .map_err(|e| format!("missing blood_last_trap_msg: {e}"))?;
            Ok(Self {
                _library: library,
                engine_call,
                thread_enter,
                thread_leave,
                last_trap_code,
                last_trap_msg,
            })
        }
    }

    fn ensure_thread_registered(&self) {
        BLOOD_THREAD_GUARD.with(|cell| {
            let mut slot = cell.borrow_mut();
            if slot.is_none() {
                unsafe {
                    let _ = (self.thread_enter)();
                }
                *slot = Some(BloodThreadGuard(self.thread_leave));
            }
        });
    }

    fn call_with_initial_cap(
        &self,
        cmd_name: &str,
        payload: &str,
        initial_cap: usize,
    ) -> Result<String, String> {
        self.ensure_thread_registered();
        let cmd_bytes = cmd_name.as_bytes();
        let payload_bytes = payload.as_bytes();
        let mut out_buf = vec![0u8; initial_cap.max(64)];

        for attempt in 0..2 {
            let mut out_len: u64 = 0;
            let rc = unsafe {
                (self.engine_call)(
                    cmd_bytes.as_ptr(),
                    cmd_bytes.len(),
                    payload_bytes.as_ptr(),
                    payload_bytes.len(),
                    out_buf.as_mut_ptr(),
                    out_buf.len(),
                    &mut out_len,
                )
            };
            let trap = unsafe { (self.last_trap_code)() };
            if trap != 0 {
                let msg = unsafe {
                    let ptr = (self.last_trap_msg)();
                    if ptr.is_null() {
                        "unknown blood trap".to_string()
                    } else {
                        CStr::from_ptr(ptr).to_string_lossy().into_owned()
                    }
                };
                return Err(format!("blood cdylib trap ({trap}): {msg}"));
            }

            if rc == 0 {
                let len = (out_len as usize).min(out_buf.len());
                return String::from_utf8(out_buf[..len].to_vec())
                    .map_err(|e| format!("blood cdylib returned invalid utf8: {e}"));
            }

            if rc == 2 && attempt == 0 {
                let needed = out_len as usize;
                if needed == 0 || needed > 64 * 1024 * 1024 {
                    return Err(format!("blood cdylib requested invalid buffer size {needed}"));
                }
                out_buf.resize(needed, 0);
                continue;
            }

            let len = (out_len as usize).min(out_buf.len());
            let detail = String::from_utf8_lossy(&out_buf[..len]).to_string();
            return Err(format!("blood cdylib error (rc={rc}): {detail}"));
        }

        Err("blood cdylib exhausted buffer retries".to_string())
    }
}

static NATIVE_CDYLIB: OnceLock<Option<BloodNativeLib>> = OnceLock::new();

pub fn locate_blood_engine_cdylib() -> Option<PathBuf> {
    let lib_name = if cfg!(windows) {
        "githelm-engine.dll"
    } else if cfg!(target_os = "macos") {
        "githelm-engine.dylib"
    } else {
        "githelm-engine.so"
    };

    let mut candidates = Vec::new();
    if let Ok(custom) = std::env::var("GITHELM_BLOOD_CDYLIB") {
        candidates.push(PathBuf::from(custom));
    }
    if let Ok(current_exe) = std::env::current_exe() {
        if let Some(dir) = current_exe.parent() {
            candidates.push(dir.join(lib_name));
            candidates.push(dir.join("binaries").join(lib_name));
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("src-tauri").join("binaries").join(lib_name));
        candidates.push(cwd.join("binaries").join(lib_name));
        candidates.push(cwd.join("..").join("src-tauri").join("binaries").join(lib_name));
    }
    candidates.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("binaries").join(lib_name));

    candidates.into_iter().find(|p| p.is_file())
}

fn native_cdylib() -> Option<&'static BloodNativeLib> {
    NATIVE_CDYLIB
        .get_or_init(|| {
            let path = locate_blood_engine_cdylib()?;
            BloodNativeLib::load(&path).ok()
        })
        .as_ref()
}

pub fn is_blood_cdylib_loaded() -> bool {
    native_cdylib().is_some()
}

pub fn invoke_blood_cdylib_sync(
    cmd_name: &str,
    payload: &str,
    initial_cap: usize,
) -> Result<String, String> {
    let lib = native_cdylib().ok_or("blood cdylib not loaded")?;
    lib.call_with_initial_cap(cmd_name, payload, initial_cap)
}

struct BloodServeWorker {
    _child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
}

impl BloodServeWorker {
    fn spawn(bin: &Path) -> Result<Self, String> {
        let mut cmd = Command::new(bin);
        cmd.arg("serve")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        #[cfg(windows)]
        cmd.creation_flags(0x08000000);

        let mut child = cmd.spawn().map_err(|e| format!("spawn blood serve failed: {e}"))?;
        let stdin = child.stdin.take().ok_or("blood serve stdin unavailable")?;
        let stdout = child.stdout.take().ok_or("blood serve stdout unavailable")?;
        Ok(Self {
            _child: child,
            stdin,
            stdout: BufReader::new(stdout),
        })
    }

    async fn call(&mut self, cmd_name: &str, payload: &str) -> Result<String, String> {
        let envelope = serde_json::json!({
            "cmd": cmd_name,
            "payload": payload,
        });
        let mut line = serde_json::to_string(&envelope).map_err(|e| e.to_string())?;
        line.push('\n');
        self.stdin
            .write_all(line.as_bytes())
            .await
            .map_err(|e| format!("blood serve write failed: {e}"))?;
        self.stdin
            .flush()
            .await
            .map_err(|e| format!("blood serve flush failed: {e}"))?;

        let mut resp = String::new();
        let n = self
            .stdout
            .read_line(&mut resp)
            .await
            .map_err(|e| format!("blood serve read failed: {e}"))?;
        if n == 0 {
            return Err("blood serve EOF".to_string());
        }
        Ok(resp)
    }
}

static SERVE_WORKER: OnceLock<Mutex<Option<BloodServeWorker>>> = OnceLock::new();

pub async fn invoke_blood_serve(cmd_name: &str, payload: &str) -> Result<String, String> {
    if let Some(lib) = native_cdylib() {
        let cmd_owned = cmd_name.to_string();
        let payload_owned = payload.to_string();
        let initial_cap = payload.len().saturating_add(65536).min(1024 * 1024);
        let res = tokio::task::spawn_blocking(move || {
            lib.call_with_initial_cap(&cmd_owned, &payload_owned, initial_cap)
        })
        .await
        .map_err(|e| format!("blood cdylib worker join error: {e}"))?;
        if res.is_ok() {
            return res;
        }
    }

    let bin = locate_blood_engine_binary().ok_or("blood engine binary not found")?;
    let lock = SERVE_WORKER.get_or_init(|| Mutex::new(None));
    let mut guard = lock.lock().await;

    for attempt in 0..2 {
        if guard.is_none() {
            *guard = Some(BloodServeWorker::spawn(&bin)?);
        }
        if let Some(worker) = guard.as_mut() {
            match worker.call(cmd_name, payload).await {
                Ok(resp) => return Ok(resp),
                Err(e) => {
                    *guard = None;
                    if attempt == 1 {
                        return Err(e);
                    }
                }
            }
        }
    }
    Err("blood serve exhausted retries".to_string())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BloodHealthReport {
    pub ok: bool,
    pub engine: String,
    pub capabilities: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct BloodParsedGitStatus {
    pub ok: bool,
    pub ahead: u64,
    pub behind: u64,
    pub files: Vec<LocalFileChange>,
}

#[derive(Debug, Deserialize)]
struct BloodParsedHunksResponse {
    pub ok: bool,
    pub hunks: Vec<LocalDiffHunk>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BloodCiLogExcerpt {
    pub ok: bool,
    pub engine: String,
    pub raw_log: String,
    pub total_lines: usize,
    pub truncated: bool,
    pub first_error_line: Option<usize>,
    pub error_count: u64,
    pub excerpt: String,
}

#[derive(Debug, Deserialize)]
struct BloodNotificationTriageResult {
    pub ok: bool,
    pub bucket: String,
    pub priority: u64,
}

#[derive(Debug, Deserialize)]
struct BloodSemverCompareResult {
    pub ok: bool,
    pub is_newer: bool,
}

#[derive(Debug, Deserialize)]
struct BloodParsedStashesResponse {
    pub ok: bool,
    pub stashes: Vec<LocalStashEntry>,
}

#[derive(Debug, Deserialize)]
struct BloodParsedCommitsResponse {
    pub ok: bool,
    pub commits: Vec<LocalCommitItem>,
}

#[derive(Debug, Deserialize)]
struct BloodParsedTagsResponse {
    pub ok: bool,
    pub tags: Vec<LocalTagItem>,
}

#[derive(Debug, Deserialize)]
struct BloodParsedWorktreesResponse {
    pub ok: bool,
    pub worktrees: Vec<LocalWorktreeItem>,
}

#[derive(Debug, Deserialize)]
struct BloodParsedRemotesResponse {
    pub ok: bool,
    pub remotes: Vec<LocalRemoteItem>,
}

#[derive(Debug, Deserialize)]
struct BloodParsedRebaseCommitsResponse {
    pub ok: bool,
    pub commits: Vec<LocalRebaseCommitItem>,
}

#[derive(Debug, Deserialize)]
struct BloodFormatRebaseTodoResponse {
    pub ok: bool,
    pub todo: String,
    pub error: String,
}

#[derive(Debug, Deserialize)]
struct BloodHydratedWorkspaceResponse {
    pub ok: bool,
    pub repos: Vec<LocalRepoStatus>,
}

#[derive(Debug, Deserialize)]
struct BloodBatchFetchResponse {
    pub ok: bool,
    pub results: Vec<BatchRepoOpResult>,
}

#[derive(Debug, Deserialize)]
struct BloodGitActionResponse {
    pub ok: bool,
    pub stdout: String,
    pub stderr: String,
}

static CACHED_HEALTH: OnceLock<Mutex<Option<BloodHealthReport>>> = OnceLock::new();

pub async fn get_engine_health() -> Option<BloodHealthReport> {
    let cell = CACHED_HEALTH.get_or_init(|| Mutex::new(None));
    if let Some(cached) = cell.lock().await.clone() {
        return Some(cached);
    }
    let raw = invoke_blood_serve("health", "").await.ok()?;
    let report = serde_json::from_str::<BloodHealthReport>(&raw).ok()?;
    if report.ok {
        *cell.lock().await = Some(report.clone());
        Some(report)
    } else {
        None
    }
}

pub fn format_engine_version_label(engine_id: &str) -> String {
    if let Some(ver) = engine_id.strip_prefix("blood-") {
        format!("Blood {ver}")
    } else {
        engine_id.to_string()
    }
}

pub async fn parse_porcelain_status_with_blood(raw: &str) -> (u64, u64, Vec<LocalFileChange>) {
    if let Ok(resp) = invoke_blood_serve("parse-status", raw).await {
        if let Ok(parsed) = serde_json::from_str::<BloodParsedGitStatus>(&resp) {
            if parsed.ok {
                return (parsed.ahead, parsed.behind, parsed.files);
            }
        }
    }
    crate::local_git::parse_porcelain_status(raw)
}

pub async fn parse_diff_hunks_with_blood(raw_diff: &str) -> Vec<LocalDiffHunk> {
    if raw_diff.trim().is_empty() {
        return Vec::new();
    }
    if let Ok(resp) = invoke_blood_serve("parse-hunks", raw_diff).await {
        if let Ok(parsed) = serde_json::from_str::<BloodParsedHunksResponse>(&resp) {
            if parsed.ok {
                return parsed.hunks;
            }
        }
    }
    crate::local_git::parse_diff_hunks(raw_diff)
}

pub async fn extract_ci_log_with_blood(
    raw_log: &str,
    max_bytes: u64,
    max_lines: u64,
) -> Option<BloodCiLogExcerpt> {
    let payload = serde_json::to_string(&serde_json::json!({
        "raw_log": raw_log,
        "max_bytes": max_bytes,
        "max_lines": max_lines,
    }))
    .ok()?;
    let resp = invoke_blood_serve("ci-excerpt", &payload).await.ok()?;
    let parsed = serde_json::from_str::<BloodCiLogExcerpt>(&resp).ok()?;
    if parsed.ok {
        Some(parsed)
    } else {
        None
    }
}

pub async fn classify_notification_with_blood(
    reason: &str,
    title: &str,
    kind: &str,
) -> (String, u64) {
    if let Ok(payload) = serde_json::to_string(&serde_json::json!({
        "reason": reason,
        "title": title,
        "kind": kind,
    })) {
        if let Ok(resp) = invoke_blood_serve("triage-notif", &payload).await {
            if let Ok(parsed) = serde_json::from_str::<BloodNotificationTriageResult>(&resp) {
                if parsed.ok {
                    return (parsed.bucket, parsed.priority);
                }
            }
        }
    }
    let bucket = crate::github::classify_notification_bucket(reason, title);
    let priority = if bucket == "bot" { 20 } else { 50 };
    (bucket, priority)
}

pub async fn is_newer_semver_with_blood(current: &str, latest: &str) -> Option<bool> {
    let payload = serde_json::to_string(&serde_json::json!({
        "current": current,
        "latest": latest,
    }))
    .ok()?;
    let resp = invoke_blood_serve("semver-cmp", &payload).await.ok()?;
    let parsed = serde_json::from_str::<BloodSemverCompareResult>(&resp).ok()?;
    if parsed.ok {
        Some(parsed.is_newer)
    } else {
        None
    }
}

pub async fn parse_stash_list_with_blood(raw: &str) -> Vec<LocalStashEntry> {
    if let Ok(resp) = invoke_blood_serve("parse-stashes", raw).await {
        if let Ok(parsed) = serde_json::from_str::<BloodParsedStashesResponse>(&resp) {
            if parsed.ok {
                return parsed.stashes;
            }
        }
    }
    crate::local_git::parse_stash_list(raw)
}

pub async fn parse_local_commit_log_with_blood(raw: &str) -> Vec<LocalCommitItem> {
    if let Ok(resp) = invoke_blood_serve("parse-commits", raw).await {
        if let Ok(parsed) = serde_json::from_str::<BloodParsedCommitsResponse>(&resp) {
            if parsed.ok {
                return parsed.commits;
            }
        }
    }
    crate::local_git::parse_local_commit_log(raw)
}

pub async fn parse_local_tag_list_with_blood(raw: &str) -> Vec<LocalTagItem> {
    if let Ok(resp) = invoke_blood_serve("parse-tags", raw).await {
        if let Ok(parsed) = serde_json::from_str::<BloodParsedTagsResponse>(&resp) {
            if parsed.ok {
                return parsed.tags;
            }
        }
    }
    crate::local_git::parse_local_tag_list(raw)
}

pub async fn parse_worktree_porcelain_with_blood(raw: &str) -> Vec<LocalWorktreeItem> {
    if let Ok(resp) = invoke_blood_serve("parse-worktrees", raw).await {
        if let Ok(parsed) = serde_json::from_str::<BloodParsedWorktreesResponse>(&resp) {
            if parsed.ok {
                return parsed.worktrees;
            }
        }
    }
    crate::local_git::parse_worktree_porcelain(raw)
}

pub async fn parse_remote_list_with_blood(raw: &str) -> Vec<LocalRemoteItem> {
    if let Ok(resp) = invoke_blood_serve("parse-remotes", raw).await {
        if let Ok(parsed) = serde_json::from_str::<BloodParsedRemotesResponse>(&resp) {
            if parsed.ok {
                return parsed.remotes;
            }
        }
    }
    crate::local_git::parse_remote_list(raw)
}

pub async fn parse_rebase_commits_with_blood(raw: &str) -> Option<Vec<LocalRebaseCommitItem>> {
    let resp = invoke_blood_serve("parse-rebase-commits", raw).await.ok()?;
    let parsed = serde_json::from_str::<BloodParsedRebaseCommitsResponse>(&resp).ok()?;
    if parsed.ok {
        Some(parsed.commits)
    } else {
        None
    }
}

pub async fn format_rebase_todo_with_blood(entries: &[RebasePlanEntry]) -> Result<String, String> {
    if let Ok(payload) = serde_json::to_string(&serde_json::json!({ "entries": entries })) {
        if let Ok(resp) = invoke_blood_serve("format-rebase-todo", &payload).await {
            if let Ok(parsed) = serde_json::from_str::<BloodFormatRebaseTodoResponse>(&resp) {
                return if parsed.ok {
                    Ok(parsed.todo)
                } else {
                    Err(parsed.error)
                };
            }
        }
    }
    crate::local_git::format_rebase_todo(entries)
}

pub async fn hydrate_workspace_with_blood(
    roots: &[String],
) -> Option<(Vec<LocalRepoStatus>, f64)> {
    let started = Instant::now();
    let payload = serde_json::to_string(&serde_json::json!({ "roots": roots })).ok()?;
    let resp = invoke_blood_serve("hydrate-workspace", &payload).await.ok()?;
    let parsed = serde_json::from_str::<BloodHydratedWorkspaceResponse>(&resp).ok()?;
    if parsed.ok {
        Some((parsed.repos, started.elapsed().as_secs_f64() * 1000.0))
    } else {
        None
    }
}

pub async fn batch_fetch_with_blood(repo_paths: &[String]) -> Option<Vec<BatchRepoOpResult>> {
    let payload = serde_json::to_string(&serde_json::json!({ "repo_paths": repo_paths })).ok()?;
    let resp = invoke_blood_serve("batch-fetch", &payload).await.ok()?;
    let parsed = serde_json::from_str::<BloodBatchFetchResponse>(&resp).ok()?;
    if parsed.ok {
        Some(parsed.results)
    } else {
        None
    }
}

pub async fn run_git_action_with_blood(
    repo_path: &str,
    args: &[&str],
    stdin_data: Option<&str>,
) -> Option<Result<String, String>> {
    let payload = serde_json::to_string(&serde_json::json!({
        "repo_path": repo_path,
        "args": args,
        "stdin_data": stdin_data,
    }))
    .ok()?;
    let resp = invoke_blood_serve("git-action", &payload).await.ok()?;
    let parsed = serde_json::from_str::<BloodGitActionResponse>(&resp).ok()?;
    if parsed.ok {
        Some(Ok(parsed.stdout))
    } else {
        let stderr = parsed.stderr.trim().to_string();
        let stdout = parsed.stdout.trim().to_string();
        Some(Err(if !stderr.is_empty() { stderr } else { stdout }))
    }
}

pub async fn highlight_code_with_blood(
    code: &str,
    filename: &str,
    lang: &str,
) -> Result<serde_json::Value, String> {
    let payload = serde_json::to_string(&serde_json::json!({
        "code": code,
        "filename": filename,
        "lang": lang,
    }))
    .map_err(|e| e.to_string())?;
    let resp = invoke_blood_serve("highlight", &payload).await?;
    serde_json::from_str::<serde_json::Value>(&resp).map_err(|e| e.to_string())
}

pub async fn render_side_by_side_diff_with_blood(
    patch: &str,
    filename: &str,
) -> Result<serde_json::Value, String> {
    let payload = serde_json::to_string(&serde_json::json!({
        "patch": patch,
        "filename": filename,
    }))
    .map_err(|e| e.to_string())?;
    let resp = invoke_blood_serve("side-by-side-diff", &payload).await?;
    serde_json::from_str::<serde_json::Value>(&resp).map_err(|e| e.to_string())
}

pub async fn parse_conflict_blocks_with_blood(text: &str) -> Result<serde_json::Value, String> {
    let resp = invoke_blood_serve("parse-conflicts", text).await?;
    serde_json::from_str::<serde_json::Value>(&resp).map_err(|e| e.to_string())
}

pub async fn render_markdown_with_blood(
    content: &str,
    owner: &str,
    repo: &str,
    branch: &str,
    file_path: &str,
) -> Result<serde_json::Value, String> {
    let payload = serde_json::to_string(&serde_json::json!({
        "content": content,
        "owner": owner,
        "repo": repo,
        "branch": branch,
        "file_path": file_path,
    }))
    .map_err(|e| e.to_string())?;
    let resp = invoke_blood_serve("render-markdown", &payload).await?;
    serde_json::from_str::<serde_json::Value>(&resp).map_err(|e| e.to_string())
}

pub async fn tokenize_ansi_log_with_blood(raw_log: &str) -> Result<serde_json::Value, String> {
    let resp = invoke_blood_serve("tokenize-ansi-log", raw_log).await?;
    serde_json::from_str::<serde_json::Value>(&resp).map_err(|e| e.to_string())
}

#[derive(Debug, Serialize)]
struct BloodSymbolQuery<'a> {
    pub query: &'a str,
    pub roots: &'a [String],
    pub limit: u64,
    pub max_depth: u64,
}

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
    if let Ok(payload) = serde_json::to_string(&BloodSearchRequest {
        query,
        limit,
        items,
    }) {
        if let Ok(raw) = invoke_blood_serve("search", &payload).await {
            if let Ok(mut res) = serde_json::from_str::<SearchResponse>(&raw) {
                let ms = started.elapsed().as_secs_f64() * 1000.0;
                res.elapsed_ms = ms;
                return (res, ms);
            }
        }
    }

    // Resilient pure-Rust fallback if neither cdylib nor sidecar binary is built yet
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

pub async fn scan_roots_with_blood(roots: &[String]) -> (Vec<BloodDiscoveredRepo>, f64, bool) {
    let started = Instant::now();
    if roots.is_empty() {
        return (
            Vec::new(),
            0.0,
            is_blood_cdylib_loaded() || locate_blood_engine_binary().is_some(),
        );
    }

    if let Ok(payload) = serde_json::to_string(&serde_json::json!({ "roots": roots })) {
        if let Ok(raw) = invoke_blood_serve("scan", &payload).await {
            if let Ok(parsed) = serde_json::from_str::<BloodScanResponse>(&raw) {
                let ms = started.elapsed().as_secs_f64() * 1000.0;
                return (parsed.repos, ms, true);
            }
        }
    }

    let repos = fallback_scan_roots(roots);
    let ms = started.elapsed().as_secs_f64() * 1000.0;
    (repos, ms, false)
}

pub async fn analyze_diff_with_blood(patch: &str) -> DiffStatsReport {
    if let Ok(raw) = invoke_blood_serve("diff-stats", patch).await {
        if let Ok(rep) = serde_json::from_str::<DiffStatsReport>(&raw) {
            return rep;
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
                    "blood-0.0.29".to_string()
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

    if let Ok(payload) = serde_json::to_string(&BloodCodeGrepRequest {
        query,
        roots,
        case_sensitive,
        limit,
        max_depth: 6,
    }) {
        if let Ok(raw) = invoke_blood_serve("grep", &payload).await {
            if let Ok(mut res) = serde_json::from_str::<LocalCodeSearchResponse>(&raw) {
                let ms = started.elapsed().as_secs_f64() * 1000.0;
                res.elapsed_ms = ms;
                return (res, ms);
            }
        }
    }

    let mut res = fallback_rust_local_code_search(query, roots, case_sensitive, limit, 6);
    let ms = started.elapsed().as_secs_f64() * 1000.0;
    res.elapsed_ms = ms;
    (res, ms)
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

pub async fn run_symbol_search(
    query: &str,
    roots: &[String],
    limit: u64,
) -> (LocalSymbolSearchResponse, f64) {
    let started = Instant::now();
    if roots.is_empty() {
        return (
            LocalSymbolSearchResponse {
                ok: true,
                engine: if locate_blood_engine_binary().is_some() {
                    "blood-0.0.29".to_string()
                } else {
                    "rust-fallback".to_string()
                },
                files_scanned: 0,
                symbols: Vec::new(),
                elapsed_ms: 0.0,
            },
            0.0,
        );
    }

    if let Ok(payload) = serde_json::to_string(&BloodSymbolQuery {
        query,
        roots,
        limit: limit.clamp(1, 100),
        max_depth: 6,
    }) {
        if let Ok(raw) = invoke_blood_serve("symbols", &payload).await {
            if let Ok(mut res) = serde_json::from_str::<LocalSymbolSearchResponse>(&raw) {
                let ms = started.elapsed().as_secs_f64() * 1000.0;
                res.elapsed_ms = ms;
                return (res, ms);
            }
        }
    }

    let mut res = fallback_symbol_search(query, roots, limit);
    let ms = started.elapsed().as_secs_f64() * 1000.0;
    res.elapsed_ms = ms;
    (res, ms)
}

pub fn fallback_symbol_search(
    query: &str,
    roots: &[String],
    limit: u64,
) -> LocalSymbolSearchResponse {
    let needle = query.trim().to_ascii_lowercase();
    let cap = limit.clamp(1, 100) as usize;
    let mut files_scanned = 0u64;
    let mut hits: Vec<LocalSymbolHit> = Vec::new();

    fn extract_line_symbol(line: &str) -> Option<(&'static str, String)> {
        let t = line.trim();
        if t.is_empty() || t.starts_with("//") || t.starts_with('#') || t.starts_with('*') {
            return None;
        }
        let rest = t
            .strip_prefix("export default ")
            .or_else(|| t.strip_prefix("export async "))
            .or_else(|| t.strip_prefix("export "))
            .or_else(|| t.strip_prefix("pub async "))
            .or_else(|| t.strip_prefix("pub "))
            .or_else(|| t.strip_prefix("priv "))
            .or_else(|| t.strip_prefix("async "))
            .unwrap_or(t);
        let prefixes: [(&str, &'static str); 10] = [
            ("fn ", "fn"),
            ("function ", "fn"),
            ("def ", "fn"),
            ("func ", "fn"),
            ("struct ", "struct"),
            ("enum ", "enum"),
            ("trait ", "trait"),
            ("interface ", "interface"),
            ("class ", "class"),
            ("type ", "type"),
        ];
        for (pfx, kind) in prefixes {
            if let Some(after) = rest.strip_prefix(pfx) {
                let ident: String = after
                    .trim_start()
                    .chars()
                    .take_while(|c| c.is_ascii_alphanumeric() || *c == '_')
                    .collect();
                if !ident.is_empty() {
                    return Some((kind, ident));
                }
            }
        }
        None
    }

    fn walk_syms(
        dir: &Path,
        repo_name: &str,
        repo_path: &Path,
        needle: &str,
        depth: usize,
        cap: usize,
        files_scanned: &mut u64,
        hits: &mut Vec<LocalSymbolHit>,
    ) {
        if depth > 6 || hits.len() >= cap {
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
                if name.starts_with('.')
                    || matches!(
                        name.as_str(),
                        "node_modules" | "target" | "dist" | "build" | "vendor" | "__pycache__"
                    )
                {
                    continue;
                }
                let (next_name, next_repo) = if depth == 0 && p.join(".git").join("HEAD").is_file()
                {
                    (name.as_str(), p.as_path())
                } else {
                    (repo_name, repo_path)
                };
                walk_syms(&p, next_name, next_repo, needle, depth + 1, cap, files_scanned, hits);
            } else if p.is_file() {
                let lo = name.to_ascii_lowercase();
                if !(lo.ends_with(".blood")
                    || lo.ends_with(".rs")
                    || lo.ends_with(".ts")
                    || lo.ends_with(".tsx")
                    || lo.ends_with(".js")
                    || lo.ends_with(".jsx")
                    || lo.ends_with(".py")
                    || lo.ends_with(".go"))
                {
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
                for (idx, line) in text.lines().enumerate() {
                    if hits.len() >= cap {
                        break;
                    }
                    if let Some((kind, sym_name)) = extract_line_symbol(line) {
                        if needle.is_empty() || sym_name.to_ascii_lowercase().contains(needle) {
                            hits.push(LocalSymbolHit {
                                repo_name: repo_name.to_string(),
                                repo_path: repo_path.to_string_lossy().to_string(),
                                rel_path: rel.clone(),
                                line_number: (idx + 1) as u64,
                                kind: kind.to_string(),
                                name: sym_name,
                                signature: line.trim().chars().take(160).collect(),
                            });
                        }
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
        walk_syms(rp, &rname, rp, &needle, 0, cap, &mut files_scanned, &mut hits);
    }

    LocalSymbolSearchResponse {
        ok: true,
        engine: "rust-fallback".to_string(),
        files_scanned,
        symbols: hits,
        elapsed_ms: 0.0,
    }
}
