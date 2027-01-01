use crate::blood_engine::{
    batch_fetch_with_blood, format_rebase_todo_with_blood, hydrate_workspace_with_blood,
    locate_blood_engine_binary, parse_diff_hunks_with_blood, parse_local_commit_log_with_blood,
    parse_local_tag_list_with_blood, parse_porcelain_status_with_blood,
    parse_rebase_commits_with_blood, parse_remote_list_with_blood, parse_stash_list_with_blood,
    parse_worktree_porcelain_with_blood, run_git_action_with_blood, scan_roots_with_blood,
};
use crate::models::{
    LocalCommitItem, LocalDiffHunk, LocalFileChange, LocalFileHunksResponse,
    LocalRebaseCommitItem, LocalRebaseState, LocalRemoteItem, LocalRepoStatus, LocalStashEntry,
    LocalTagItem, LocalWorktreeItem, RebasePlanEntry, BatchRepoOpResult,
};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use tokio::io::AsyncWriteExt;
use tokio::process::Command;

async fn run_git(repo_path: &str, args: &[&str]) -> Result<String, String> {
    if let Some(blood_res) = run_git_action_with_blood(repo_path, args, None).await {
        return blood_res;
    }

    let mut cmd = Command::new("git");
    cmd.arg("-C")
        .arg(repo_path)
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);

    let out = cmd.output().await.map_err(|e| format!("git failed: {e}"))?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).to_string())
    } else {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        Err(if !stderr.is_empty() { stderr } else { stdout })
    }
}

pub fn parse_github_full_name_from_remote(remote_url: &str) -> Option<String> {
    let trimmed = remote_url.trim().trim_end_matches(".git");
    let after = if let Some(idx) = trimmed.find("github.com/") {
        &trimmed[idx + "github.com/".len()..]
    } else if let Some(idx) = trimmed.find("github.com:") {
        &trimmed[idx + "github.com:".len()..]
    } else {
        return None;
    };
    let parts: Vec<&str> = after.split('/').filter(|s| !s.is_empty()).collect();
    if parts.len() >= 2 {
        Some(format!("{}/{}", parts[0], parts[1]))
    } else {
        None
    }
}

pub async fn scan_local_repositories(roots: &[String]) -> (Vec<LocalRepoStatus>, f64, bool) {
    if let Some((repos, ms)) = hydrate_workspace_with_blood(roots).await {
        return (repos, ms, true);
    }

    let (discovered, scan_ms, used_blood) = scan_roots_with_blood(roots).await;
    let mut results = Vec::with_capacity(discovered.len());

    for repo in discovered {
        let status_raw = run_git(&repo.path, &["status", "--porcelain=v1", "-b"])
            .await
            .unwrap_or_default();
        let (ahead, behind, changed_files) = parse_porcelain_status_with_blood(&status_raw).await;
        let remote_full_name = run_git(&repo.path, &["remote", "get-url", "origin"])
            .await
            .ok()
            .and_then(|u| parse_github_full_name_from_remote(&u));
        let last_commit_summary = run_git(&repo.path, &["log", "-1", "--pretty=%s"])
            .await
            .unwrap_or_default()
            .trim()
            .to_string();

        results.push(LocalRepoStatus {
            name: repo.name,
            path: repo.path,
            branch: repo.branch,
            detached: repo.detached,
            remote_full_name,
            ahead,
            behind,
            changed_files,
            last_commit_summary,
        });
    }

    // Sort dirty or unpushed active workspaces to the top, then alphabetical
    results.sort_by(|a, b| {
        let a_active = !a.changed_files.is_empty() || a.ahead > 0;
        let b_active = !b.changed_files.is_empty() || b.ahead > 0;
        b_active
            .cmp(&a_active)
            .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
    });

    (results, scan_ms, used_blood)
}

pub fn parse_porcelain_status(raw: &str) -> (u64, u64, Vec<LocalFileChange>) {
    let mut ahead = 0u64;
    let mut behind = 0u64;
    let mut files = Vec::new();

    for (idx, line) in raw.lines().enumerate() {
        if idx == 0 && line.starts_with("## ") {
            if let Some(br_start) = line.find('[') {
                if let Some(br_end) = line[br_start..].find(']') {
                    let meta = &line[br_start + 1..br_start + br_end];
                    for part in meta.split(',') {
                        let p = part.trim();
                        if let Some(n) = p.strip_prefix("ahead ") {
                            ahead = n.trim().parse().unwrap_or(0);
                        } else if let Some(n) = p.strip_prefix("behind ") {
                            behind = n.trim().parse().unwrap_or(0);
                        }
                    }
                }
            }
            continue;
        }
        if line.len() < 4 {
            continue;
        }
        let code = &line[0..2];
        let path = line[3..].trim().to_string();
        let (status, staged) = match code {
            "UU" | "AA" | "DD" | "AU" | "UA" | "DU" | "UD" => ("Conflicted", false),
            "??" => ("Untracked", false),
            "A " | "AM" => ("Added", true),
            "M " | "MM" => ("Modified", true),
            " M" => ("Modified", false),
            "D " => ("Deleted", true),
            " D" => ("Deleted", false),
            "R " => ("Renamed", true),
            _ => ("Modified", code.as_bytes()[0] != b' '),
        };
        files.push(LocalFileChange {
            path,
            status: status.to_string(),
            staged,
        });
    }

    (ahead, behind, files)
}

pub async fn get_local_diff(repo_path: &str, file_path: Option<&str>) -> Result<String, String> {
    if let Some(fp) = file_path {
        let unstaged = run_git(repo_path, &["diff", "--", fp]).await.unwrap_or_default();
        if !unstaged.trim().is_empty() {
            return Ok(unstaged);
        }
        let staged = run_git(repo_path, &["diff", "--cached", "--", fp])
            .await
            .unwrap_or_default();
        if !staged.trim().is_empty() {
            return Ok(staged);
        }
        // Untracked file preview
        let full = Path::new(repo_path).join(fp);
        if let Ok(raw) = std::fs::read_to_string(&full) {
            let mut synth = format!("diff --git a/{fp} b/{fp}\n--- /dev/null\n+++ b/{fp}\n@@ -0,0 +1 @@\n");
            for l in raw.lines().take(250) {
                synth.push('+');
                synth.push_str(l);
                synth.push('\n');
            }
            return Ok(synth);
        }
        Ok("No textual diff available.".to_string())
    } else {
        let d = run_git(repo_path, &["diff", "HEAD"]).await.unwrap_or_default();
        Ok(d)
    }
}

pub async fn save_snapshot(repo_path: &str, summary: &str) -> Result<String, String> {
    let msg = summary.trim();
    if msg.is_empty() {
        return Err("Enter a short 1-line summary describing what you changed.".to_string());
    }
    run_git(repo_path, &["add", "-A"]).await?;
    run_git(repo_path, &["commit", "-m", msg]).await
}

pub async fn stage_file(repo_path: &str, file_path: &str) -> Result<String, String> {
    run_git(repo_path, &["add", "--", file_path]).await?;
    Ok(format!("Staged {file_path}"))
}

pub async fn unstage_file(repo_path: &str, file_path: &str) -> Result<String, String> {
    if run_git(repo_path, &["reset", "HEAD", "--", file_path]).await.is_err() {
        // Unborn HEAD fallback (initial commit before first commit exists)
        run_git(repo_path, &["rm", "--cached", "--", file_path]).await?;
    }
    Ok(format!("Unstaged {file_path}"))
}

pub async fn stage_all(repo_path: &str) -> Result<String, String> {
    run_git(repo_path, &["add", "-A"]).await?;
    Ok("Staged all changes".to_string())
}

pub async fn unstage_all(repo_path: &str) -> Result<String, String> {
    run_git(repo_path, &["reset", "HEAD"]).await?;
    Ok("Unstaged all changes".to_string())
}

pub async fn commit_staged(
    repo_path: &str,
    summary: &str,
    amend: bool,
) -> Result<String, String> {
    let msg = summary.trim();
    if msg.is_empty() && !amend {
        return Err("Enter a short 1-line commit summary.".to_string());
    }
    if amend {
        if msg.is_empty() {
            run_git(repo_path, &["commit", "--amend", "--no-edit"]).await
        } else {
            run_git(repo_path, &["commit", "--amend", "-m", msg]).await
        }
    } else {
        run_git(repo_path, &["commit", "-m", msg]).await
    }
}

pub fn parse_stash_list(raw: &str) -> Vec<LocalStashEntry> {
    raw.lines()
        .filter_map(|line| {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                return None;
            }
            let parts: Vec<&str> = trimmed.split('\x1f').collect();
            if parts.len() < 3 {
                return None;
            }
            Some(LocalStashEntry {
                stash_ref: parts[0].trim().to_string(),
                message: parts[1].trim().to_string(),
                relative_time: parts[2].trim().to_string(),
            })
        })
        .collect()
}

pub async fn list_stashes(repo_path: &str) -> Result<Vec<LocalStashEntry>, String> {
    let out = run_git(repo_path, &["stash", "list", "--pretty=%gd%x1f%s%x1f%cr"])
        .await
        .unwrap_or_default();
    Ok(parse_stash_list_with_blood(&out).await)
}

pub async fn create_stash(
    repo_path: &str,
    message: &str,
    include_untracked: bool,
) -> Result<String, String> {
    let mut args = vec!["stash", "push"];
    if include_untracked {
        args.push("-u");
    }
    let trimmed = message.trim();
    if !trimmed.is_empty() {
        args.push("-m");
        args.push(trimmed);
    }
    run_git(repo_path, &args).await
}

pub async fn apply_stash(repo_path: &str, stash_ref: &str) -> Result<String, String> {
    run_git(repo_path, &["stash", "apply", stash_ref.trim()]).await
}

pub async fn pop_stash(repo_path: &str, stash_ref: &str) -> Result<String, String> {
    run_git(repo_path, &["stash", "pop", stash_ref.trim()]).await
}

pub async fn drop_stash(repo_path: &str, stash_ref: &str) -> Result<String, String> {
    run_git(repo_path, &["stash", "drop", stash_ref.trim()]).await
}

pub fn parse_local_commit_log(raw: &str) -> Vec<LocalCommitItem> {
    raw.lines()
        .filter_map(|line| {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                return None;
            }
            let parts: Vec<&str> = trimmed.split('\x1f').collect();
            if parts.len() < 7 {
                return None;
            }
            let refs = parts[5]
                .split(',')
                .map(|r| r.trim().to_string())
                .filter(|r| !r.is_empty())
                .collect();
            let parent_count = parts[6].split_whitespace().count();
            Some(LocalCommitItem {
                sha: parts[0].trim().to_string(),
                short_sha: parts[1].trim().to_string(),
                summary: parts[2].trim().to_string(),
                author: parts[3].trim().to_string(),
                relative_time: parts[4].trim().to_string(),
                refs,
                is_merge: parent_count > 1,
            })
        })
        .collect()
}

pub async fn list_local_commits(
    repo_path: &str,
    limit: u64,
) -> Result<Vec<LocalCommitItem>, String> {
    let cap = limit.clamp(1, 200).to_string();
    let out = run_git(
        repo_path,
        &[
            "log",
            "-n",
            &cap,
            "--pretty=%H%x1f%h%x1f%s%x1f%an%x1f%cr%x1f%D%x1f%P",
        ],
    )
    .await
    .unwrap_or_default();
    Ok(parse_local_commit_log_with_blood(&out).await)
}

pub async fn get_local_commit_diff(repo_path: &str, sha: &str) -> Result<String, String> {
    run_git(repo_path, &["show", "--stat", "--patch", sha.trim()]).await
}

pub async fn cherry_pick_commit(repo_path: &str, sha: &str) -> Result<String, String> {
    run_git(repo_path, &["cherry-pick", sha.trim()]).await
}

pub async fn resolve_conflict(
    repo_path: &str,
    file_path: &str,
    strategy: &str,
) -> Result<String, String> {
    match strategy {
        "ours" => {
            run_git(repo_path, &["checkout", "--ours", "--", file_path]).await?;
            run_git(repo_path, &["add", "--", file_path]).await?;
            Ok(format!("Resolved {file_path} using ours"))
        }
        "theirs" => {
            run_git(repo_path, &["checkout", "--theirs", "--", file_path]).await?;
            run_git(repo_path, &["add", "--", file_path]).await?;
            Ok(format!("Resolved {file_path} using theirs"))
        }
        "mark_resolved" => {
            run_git(repo_path, &["add", "--", file_path]).await?;
            Ok(format!("Marked {file_path} resolved"))
        }
        _ => Err(format!("Unknown conflict resolution strategy: {strategy}")),
    }
}

pub async fn sync_with_github(repo_path: &str) -> Result<String, String> {
    let _ = run_git(repo_path, &["pull", "--rebase", "--autostash"]).await;
    run_git(repo_path, &["push", "-u", "origin", "HEAD"]).await
}

pub async fn undo_last_save(repo_path: &str) -> Result<String, String> {
    run_git(repo_path, &["reset", "--soft", "HEAD~1"]).await
}

pub async fn create_safe_branch(repo_path: &str, branch_name: &str) -> Result<String, String> {
    let cleaned = branch_name.trim().replace(' ', "-");
    if cleaned.is_empty() {
        return Err("Branch name cannot be empty.".to_string());
    }
    run_git(repo_path, &["checkout", "-b", &cleaned]).await
}

pub async fn list_branches(repo_path: &str) -> Result<Vec<String>, String> {
    let out = run_git(repo_path, &["branch", "--format=%(refname:short)"]).await?;
    Ok(out
        .lines()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect())
}

pub async fn switch_branch(repo_path: &str, branch_name: &str) -> Result<String, String> {
    run_git(repo_path, &["checkout", branch_name.trim()]).await
}

pub fn parse_local_tag_list(raw: &str) -> Vec<LocalTagItem> {
    raw.lines()
        .filter_map(|line| {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                return None;
            }
            let parts: Vec<&str> = trimmed.split('\x1f').collect();
            let name = parts.first()?.trim();
            if name.is_empty() {
                return None;
            }
            Some(LocalTagItem {
                name: name.to_string(),
                short_sha: parts.get(1).copied().unwrap_or("").trim().to_string(),
                message: parts.get(2).copied().unwrap_or("").trim().to_string(),
                date: parts.get(3).copied().unwrap_or("").trim().to_string(),
            })
        })
        .collect()
}

pub async fn list_local_tags(repo_path: &str) -> Result<Vec<LocalTagItem>, String> {
    let out = run_git(
        repo_path,
        &[
            "tag",
            "-l",
            "--sort=-creatordate",
            "--format=%(refname:short)\x1f%(objectname:short)\x1f%(subject)\x1f%(creatordate:short)",
        ],
    )
    .await?;
    Ok(parse_local_tag_list_with_blood(&out).await)
}

pub async fn create_local_tag(
    repo_path: &str,
    tag_name: &str,
    message: Option<&str>,
) -> Result<String, String> {
    let cleaned = tag_name.trim();
    if cleaned.is_empty() || cleaned.contains(char::is_whitespace) {
        return Err("Tag name cannot be empty or contain spaces.".to_string());
    }
    if let Some(msg) = message.map(|m| m.trim()).filter(|m| !m.is_empty()) {
        run_git(repo_path, &["tag", "-a", cleaned, "-m", msg]).await?;
    } else {
        run_git(repo_path, &["tag", cleaned]).await?;
    }
    Ok(format!("Created local tag {cleaned}"))
}

pub async fn push_local_tag(repo_path: &str, tag_name: &str) -> Result<String, String> {
    let cleaned = tag_name.trim();
    if cleaned.is_empty() {
        return Err("Tag name cannot be empty.".to_string());
    }
    run_git(repo_path, &["push", "origin", cleaned]).await?;
    Ok(format!("Pushed tag {cleaned} to origin"))
}

pub async fn delete_local_tag(repo_path: &str, tag_name: &str) -> Result<String, String> {
    let cleaned = tag_name.trim();
    if cleaned.is_empty() {
        return Err("Tag name cannot be empty.".to_string());
    }
    run_git(repo_path, &["tag", "-d", cleaned]).await
}

pub fn parse_worktree_porcelain(raw: &str) -> Vec<LocalWorktreeItem> {
    let mut items: Vec<LocalWorktreeItem> = Vec::new();
    let mut cur: Option<LocalWorktreeItem> = None;

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            if let Some(item) = cur.take() {
                items.push(item);
            }
            continue;
        }
        if let Some(path) = trimmed.strip_prefix("worktree ") {
            if let Some(prev) = cur.take() {
                items.push(prev);
            }
            cur = Some(LocalWorktreeItem {
                path: path.trim().to_string(),
                head_sha: String::new(),
                branch: String::new(),
                is_main: items.is_empty(),
                is_bare: false,
                is_detached: false,
                is_locked: false,
                prunable: false,
            });
        } else if let Some(ref mut item) = cur {
            if let Some(sha) = trimmed.strip_prefix("HEAD ") {
                item.head_sha = sha.trim().chars().take(7).collect();
            } else if let Some(branch) = trimmed.strip_prefix("branch ") {
                let b = branch.trim();
                item.branch = b
                    .strip_prefix("refs/heads/")
                    .unwrap_or(b)
                    .to_string();
            } else if trimmed == "bare" {
                item.is_bare = true;
            } else if trimmed == "detached" {
                item.is_detached = true;
                if item.branch.is_empty() {
                    item.branch = "(detached)".to_string();
                }
            } else if trimmed == "locked" || trimmed.starts_with("locked ") {
                item.is_locked = true;
            } else if trimmed == "prunable" || trimmed.starts_with("prunable ") {
                item.prunable = true;
            }
        }
    }
    if let Some(last) = cur.take() {
        items.push(last);
    }
    items
}

pub async fn list_worktrees(repo_path: &str) -> Result<Vec<LocalWorktreeItem>, String> {
    let out = run_git(repo_path, &["worktree", "list", "--porcelain"]).await?;
    Ok(parse_worktree_porcelain_with_blood(&out).await)
}

pub async fn add_worktree(
    repo_path: &str,
    target_path: &str,
    branch: &str,
    create_branch: bool,
) -> Result<String, String> {
    let tp = target_path.trim();
    let br = branch.trim();
    if tp.is_empty() || br.is_empty() {
        return Err("Worktree path and branch name are required.".to_string());
    }
    if create_branch {
        run_git(repo_path, &["worktree", "add", "-b", br, tp]).await?;
        Ok(format!("Created worktree at {tp} on new branch {br}"))
    } else {
        run_git(repo_path, &["worktree", "add", tp, br]).await?;
        Ok(format!("Created worktree at {tp} on branch {br}"))
    }
}

pub async fn remove_worktree(
    repo_path: &str,
    worktree_path: &str,
    force: bool,
) -> Result<String, String> {
    let wp = worktree_path.trim();
    if wp.is_empty() {
        return Err("Worktree path is required.".to_string());
    }
    if force {
        run_git(repo_path, &["worktree", "remove", "--force", wp]).await?;
    } else {
        run_git(repo_path, &["worktree", "remove", wp]).await?;
    }
    Ok(format!("Removed worktree {wp}"))
}

pub async fn prune_worktrees(repo_path: &str) -> Result<String, String> {
    run_git(repo_path, &["worktree", "prune"]).await?;
    Ok("Pruned stale worktree metadata.".to_string())
}

pub fn parse_remote_list(raw: &str) -> Vec<LocalRemoteItem> {
    let mut order: Vec<String> = Vec::new();
    let mut map: std::collections::HashMap<String, LocalRemoteItem> =
        std::collections::HashMap::new();

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut parts = trimmed.split_whitespace();
        let Some(name) = parts.next() else { continue };
        let Some(url) = parts.next() else { continue };
        let kind = parts.next().unwrap_or("");

        if !map.contains_key(name) {
            order.push(name.to_string());
            map.insert(
                name.to_string(),
                LocalRemoteItem {
                    name: name.to_string(),
                    fetch_url: String::new(),
                    push_url: String::new(),
                },
            );
        }
        if let Some(entry) = map.get_mut(name) {
            if kind.contains("push") {
                entry.push_url = url.to_string();
            } else {
                entry.fetch_url = url.to_string();
            }
        }
    }

    order
        .into_iter()
        .filter_map(|k| map.remove(&k))
        .collect()
}

pub async fn list_remotes(repo_path: &str) -> Result<Vec<LocalRemoteItem>, String> {
    let out = run_git(repo_path, &["remote", "-v"]).await?;
    Ok(parse_remote_list_with_blood(&out).await)
}

pub async fn add_remote(repo_path: &str, name: &str, url: &str) -> Result<String, String> {
    let n = name.trim();
    let u = url.trim();
    if n.is_empty() || u.is_empty() || n.contains(char::is_whitespace) {
        return Err("Valid remote name and URL are required.".to_string());
    }
    run_git(repo_path, &["remote", "add", n, u]).await?;
    Ok(format!("Added remote {n} ({u})"))
}

pub async fn remove_remote(repo_path: &str, name: &str) -> Result<String, String> {
    let n = name.trim();
    if n.is_empty() {
        return Err("Remote name is required.".to_string());
    }
    run_git(repo_path, &["remote", "remove", n]).await?;
    Ok(format!("Removed remote {n}"))
}

pub async fn fetch_all_remotes(repo_path: &str) -> Result<String, String> {
    run_git(repo_path, &["fetch", "--all", "--prune"]).await?;
    Ok("Fetched all remotes (--prune).".to_string())
}

pub async fn pull_with_strategy(
    repo_path: &str,
    remote: &str,
    rebase: bool,
) -> Result<String, String> {
    let r = if remote.trim().is_empty() {
        "origin"
    } else {
        remote.trim()
    };
    if rebase {
        run_git(repo_path, &["pull", "--rebase", r]).await?;
        Ok(format!("Pulled from {r} with --rebase."))
    } else {
        run_git(repo_path, &["pull", "--no-rebase", r]).await?;
        Ok(format!("Pulled from {r} (merge)."))
    }
}

pub async fn discard_file_changes(repo_path: &str, file_path: &str) -> Result<String, String> {
    if run_git(repo_path, &["checkout", "--", file_path]).await.is_err() {
        let full = Path::new(repo_path).join(file_path);
        if full.is_file() {
            std::fs::remove_file(full).map_err(|e| e.to_string())?;
        }
    }
    Ok(format!("Reverted changes to {file_path}"))
}

pub async fn clone_repository(clone_url: &str, parent_dir: &str) -> Result<String, String> {
    let mut cmd = Command::new("git");
    cmd.arg("-C")
        .arg(parent_dir)
        .args(["clone", clone_url])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    let out = cmd.output().await.map_err(|e| e.to_string())?;
    if out.status.success() {
        Ok(format!("Cloned into {parent_dir}"))
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

pub async fn open_in_external_tool(repo_path: &str, tool: &str) -> Result<(), String> {
    let mut cmd = match tool {
        "vscode" => {
            let mut c = Command::new(if cfg!(windows) { "code.cmd" } else { "code" });
            c.arg(repo_path);
            c
        }
        "cursor" => {
            let mut c = Command::new(if cfg!(windows) { "cursor.cmd" } else { "cursor" });
            c.arg(repo_path);
            c
        }
        "antigravity" => {
            let mut c = Command::new(if cfg!(windows) { "agy.cmd" } else { "agy" });
            c.arg(repo_path);
            c
        }
        "terminal" => {
            if cfg!(windows) {
                let mut c = Command::new("wt.exe");
                c.args(["-d", repo_path]);
                c
            } else if cfg!(target_os = "macos") {
                let mut c = Command::new("open");
                c.args(["-a", "Terminal", repo_path]);
                c
            } else {
                let mut c = Command::new("x-terminal-emulator");
                c.current_dir(repo_path);
                c
            }
        }
        _ => {
            if cfg!(windows) {
                let mut c = Command::new("explorer.exe");
                c.arg(repo_path);
                c
            } else if cfg!(target_os = "macos") {
                let mut c = Command::new("open");
                c.arg(repo_path);
                c
            } else {
                let mut c = Command::new("xdg-open");
                c.arg(repo_path);
                c
            }
        }
    };
    cmd.spawn().map_err(|e| format!("Could not launch {tool}: {e}"))?;
    Ok(())
}

async fn run_git_with_stdin(
    repo_path: &str,
    args: &[&str],
    stdin_data: &str,
) -> Result<String, String> {
    if let Some(blood_res) = run_git_action_with_blood(repo_path, args, Some(stdin_data)).await {
        return blood_res;
    }

    let mut cmd = Command::new("git");
    cmd.arg("-C")
        .arg(repo_path)
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);

    let mut child = cmd.spawn().map_err(|e| format!("git failed to spawn: {e}"))?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(stdin_data.as_bytes())
            .await
            .map_err(|e| format!("failed writing patch to git stdin: {e}"))?;
    }
    let out = child
        .wait_with_output()
        .await
        .map_err(|e| format!("git failed: {e}"))?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).to_string())
    } else {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        Err(if !stderr.is_empty() { stderr } else { stdout })
    }
}

fn parse_hunk_range(token: &str) -> (u32, u32) {
    let trimmed = token.trim_start_matches(['-', '+']);
    if let Some((start, count)) = trimmed.split_once(',') {
        (start.parse().unwrap_or(0), count.parse().unwrap_or(0))
    } else {
        (trimmed.parse().unwrap_or(0), 1)
    }
}

fn parse_hunk_header(header: &str) -> (u32, u32, u32, u32) {
    let mut parts = header.split_whitespace();
    let _at = parts.next();
    let old_tok = parts.next().unwrap_or("-0,0");
    let new_tok = parts.next().unwrap_or("+0,0");
    let (old_start, old_lines) = parse_hunk_range(old_tok);
    let (new_start, new_lines) = parse_hunk_range(new_tok);
    (old_start, old_lines, new_start, new_lines)
}

pub fn parse_diff_hunks(raw_diff: &str) -> Vec<LocalDiffHunk> {
    if raw_diff.trim().is_empty() {
        return Vec::new();
    }

    let mut file_header_lines: Vec<&str> = Vec::new();
    let mut hunks: Vec<LocalDiffHunk> = Vec::new();
    let mut current_header: Option<String> = None;
    let mut current_lines: Vec<String> = Vec::new();
    let mut in_hunks = false;

    let flush_hunk = |hunks: &mut Vec<LocalDiffHunk>,
                      file_header: &[&str],
                      header: Option<String>,
                      lines: &mut Vec<String>| {
        if let Some(hdr) = header {
            let (old_start, old_lines, new_start, new_lines) = parse_hunk_header(&hdr);
            let mut additions = 0usize;
            let mut deletions = 0usize;
            for l in lines.iter().skip(1) {
                if l.starts_with('+') && !l.starts_with("+++") {
                    additions += 1;
                } else if l.starts_with('-') && !l.starts_with("---") {
                    deletions += 1;
                }
            }
            let mut patch = String::new();
            for fh in file_header {
                patch.push_str(fh);
                patch.push('\n');
            }
            for hl in lines.iter() {
                patch.push_str(hl);
                patch.push('\n');
            }
            let index = hunks.len();
            hunks.push(LocalDiffHunk {
                index,
                header: hdr,
                old_start,
                old_lines,
                new_start,
                new_lines,
                additions,
                deletions,
                lines: std::mem::take(lines),
                patch,
            });
        }
    };

    for line in raw_diff.lines() {
        if line.starts_with("@@ ") {
            if in_hunks {
                flush_hunk(
                    &mut hunks,
                    &file_header_lines,
                    current_header.take(),
                    &mut current_lines,
                );
            }
            in_hunks = true;
            current_header = Some(line.to_string());
            current_lines.push(line.to_string());
        } else if !in_hunks {
            file_header_lines.push(line);
        } else {
            current_lines.push(line.to_string());
        }
    }

    if in_hunks {
        flush_hunk(
            &mut hunks,
            &file_header_lines,
            current_header.take(),
            &mut current_lines,
        );
    }

    hunks
}

pub async fn get_local_file_hunks(
    repo_path: &str,
    file_path: &str,
) -> Result<LocalFileHunksResponse, String> {
    let unstaged_raw = run_git(repo_path, &["diff", "-U3", "--", file_path])
        .await
        .unwrap_or_default();
    let staged_raw = run_git(repo_path, &["diff", "--cached", "-U3", "--", file_path])
        .await
        .unwrap_or_default();

    let (unstaged, staged) = tokio::join!(
        parse_diff_hunks_with_blood(&unstaged_raw),
        parse_diff_hunks_with_blood(&staged_raw),
    );

    Ok(LocalFileHunksResponse {
        file_path: file_path.to_string(),
        unstaged,
        staged,
    })
}

pub async fn apply_local_hunk(
    repo_path: &str,
    patch: &str,
    mode: &str,
) -> Result<String, String> {
    if patch.trim().is_empty() {
        return Err("Empty hunk patch.".to_string());
    }
    let (args, label): (&[&str], &str) = match mode {
        "stage" => (&["apply", "--cached", "-"], "Staged hunk"),
        "unstage" => (&["apply", "--cached", "-R", "-"], "Unstaged hunk"),
        "discard" => (&["apply", "-R", "-"], "Discarded hunk"),
        _ => return Err(format!("Unsupported hunk mode: {mode}")),
    };
    run_git_with_stdin(repo_path, args, patch).await?;
    Ok(label.to_string())
}

pub fn format_rebase_todo(entries: &[RebasePlanEntry]) -> Result<String, String> {
    if entries.is_empty() {
        return Err("Rebase plan is empty.".to_string());
    }
    let mut lines = Vec::with_capacity(entries.len());
    let mut saw_kept_commit = false;

    for entry in entries {
        let sha = entry.sha.trim();
        if sha.is_empty() || !sha.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err(format!("Invalid commit hash in rebase plan: {sha}"));
        }
        let action = entry.action.trim();
        match action {
            "pick" | "reword" => {
                if action == "reword"
                    && entry
                        .new_message
                        .as_deref()
                        .map(|m| m.trim().is_empty())
                        .unwrap_or(true)
                {
                    return Err(format!(
                        "Commit {} marked as 'reword' requires a non-empty commit message.",
                        &sha[..sha.len().min(7)]
                    ));
                }
                saw_kept_commit = true;
            }
            "squash" | "fixup" => {
                if !saw_kept_commit {
                    return Err(format!(
                        "Cannot '{}' the first kept commit ({}). Pick or reword a parent commit above it.",
                        action,
                        &sha[..sha.len().min(7)]
                    ));
                }
            }
            "drop" => {}
            _ => return Err(format!("Unsupported rebase action: {action}")),
        }
        lines.push(format!("{action} {sha}"));
    }

    Ok(format!("{}\n", lines.join("\n")))
}

fn parse_rebase_commits(raw: &str) -> Vec<LocalRebaseCommitItem> {
    raw.lines()
        .filter_map(|line| {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                return None;
            }
            let parts: Vec<&str> = trimmed.split('\x1f').collect();
            if parts.len() < 5 {
                return None;
            }
            Some(LocalRebaseCommitItem {
                sha: parts[0].to_string(),
                short_sha: parts[1].to_string(),
                summary: parts[2].to_string(),
                author: parts[3].to_string(),
                relative_time: parts[4].to_string(),
            })
        })
        .collect()
}

fn to_posix_path(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

async fn resolve_git_dir(repo_path: &str) -> Result<PathBuf, String> {
    let raw = run_git(repo_path, &["rev-parse", "--git-dir"]).await?;
    let trimmed = raw.trim();
    let p = PathBuf::from(trimmed);
    if p.is_absolute() {
        Ok(p)
    } else {
        Ok(Path::new(repo_path).join(p))
    }
}

pub async fn get_rebase_state(
    repo_path: &str,
    limit: Option<usize>,
) -> Result<LocalRebaseState, String> {
    let git_dir = resolve_git_dir(repo_path).await?;
    let rebase_merge = git_dir.join("rebase-merge");
    let rebase_apply = git_dir.join("rebase-apply");
    let active_dir = if rebase_merge.is_dir() {
        Some(rebase_merge)
    } else if rebase_apply.is_dir() {
        Some(rebase_apply)
    } else {
        None
    };

    let status_raw = run_git(repo_path, &["status", "--porcelain=v1", "-b"])
        .await
        .unwrap_or_default();
    let (_, _, changed_files) = parse_porcelain_status_with_blood(&status_raw).await;
    let conflicted_files: Vec<String> = changed_files
        .into_iter()
        .filter(|f| f.status == "Conflicted")
        .map(|f| f.path)
        .collect();

    if let Some(dir) = active_dir {
        let current_step = std::fs::read_to_string(dir.join("msgnum"))
            .ok()
            .and_then(|s| s.trim().parse::<u32>().ok())
            .unwrap_or(0);
        let total_steps = std::fs::read_to_string(dir.join("end"))
            .ok()
            .and_then(|s| s.trim().parse::<u32>().ok())
            .unwrap_or(0);
        let stopped_sha = std::fs::read_to_string(dir.join("stopped-sha"))
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let onto = std::fs::read_to_string(dir.join("onto"))
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        return Ok(LocalRebaseState {
            in_progress: true,
            current_step,
            total_steps,
            stopped_sha,
            onto,
            conflicted_files,
            upstream_ref: None,
            base_commit: None,
            commits: Vec::new(),
        });
    }

    let max_commits = limit.unwrap_or(15).clamp(1, 50);
    let upstream_ref = run_git(
        repo_path,
        &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"],
    )
    .await
    .ok()
    .map(|s| s.trim().to_string())
    .filter(|s| !s.is_empty());

    let fmt = "%H%x1f%h%x1f%s%x1f%an%x1f%ar";
    let (base_commit, log_raw) = if let Some(ref up) = upstream_ref {
        if let Ok(mb) = run_git(repo_path, &["merge-base", "HEAD", up]).await {
            let base = mb.trim().to_string();
            let range = format!("{base}..HEAD");
            let raw = run_git(
                repo_path,
                &["log", "--reverse", &format!("--pretty=format:{fmt}"), &range],
            )
            .await
            .unwrap_or_default();
            (Some(base), raw)
        } else {
            (None, String::new())
        }
    } else {
        // No upstream tracking branch: show up to `max_commits` recent local commits
        let count_arg = format!("-n{max_commits}");
        let raw = run_git(
            repo_path,
            &["log", "--reverse", &count_arg, &format!("--pretty=format:{fmt}")],
        )
        .await
        .unwrap_or_default();
        let commits_preview = parse_rebase_commits(&raw);
        let base = if let Some(first) = commits_preview.first() {
            run_git(repo_path, &["rev-parse", &format!("{}^", first.sha)])
                .await
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        } else {
            None
        };
        (base, raw)
    };

    let commits = parse_rebase_commits_with_blood(&log_raw)
        .await
        .unwrap_or_else(|| parse_rebase_commits(&log_raw));

    Ok(LocalRebaseState {
        in_progress: false,
        current_step: 0,
        total_steps: 0,
        stopped_sha: None,
        onto: None,
        conflicted_files,
        upstream_ref,
        base_commit,
        commits,
    })
}

pub async fn start_interactive_rebase(
    repo_path: &str,
    base_commit: Option<&str>,
    entries: &[RebasePlanEntry],
) -> Result<String, String> {
    let todo_content = format_rebase_todo_with_blood(entries).await?;

    let unique = format!(
        "githelm-rebase-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    );
    let temp_dir = std::env::temp_dir().join(unique);
    std::fs::create_dir_all(&temp_dir)
        .map_err(|e| format!("Failed creating temp rebase dir: {e}"))?;

    let todo_file = temp_dir.join("git-rebase-todo");
    std::fs::write(&todo_file, &todo_content)
        .map_err(|e| format!("Failed writing rebase todo: {e}"))?;

    // Build ordered editor message queue for reword & squash blocks
    let mut editor_messages: Vec<Option<String>> = Vec::new();
    let mut idx = 0usize;
    while idx < entries.len() {
        let act = entries[idx].action.trim();
        if act == "reword" {
            editor_messages.push(entries[idx].new_message.clone());
            idx += 1;
        } else if act == "squash" {
            let mut custom_msg: Option<String> = None;
            while idx < entries.len()
                && (entries[idx].action.trim() == "squash"
                    || entries[idx].action.trim() == "fixup")
            {
                if entries[idx].action.trim() == "squash" {
                    if let Some(m) = entries[idx].new_message.as_deref() {
                        if !m.trim().is_empty() {
                            custom_msg = Some(m.trim().to_string());
                        }
                    }
                }
                idx += 1;
            }
            editor_messages.push(custom_msg);
        } else {
            idx += 1;
        }
    }

    let native_blood_exe = locate_blood_engine_binary().filter(|p| {
        std::fs::metadata(p)
            .map(|m| m.len() >= 1024)
            .unwrap_or(false)
    });

    let has_custom_messages = editor_messages.iter().any(|m| m.is_some());
    let editor_cmd = if has_custom_messages {
        for (i, msg) in editor_messages.iter().enumerate() {
            if let Some(text) = msg {
                let msg_path = temp_dir.join(format!("msg-{i}.txt"));
                std::fs::write(&msg_path, format!("{text}\n"))
                    .map_err(|e| format!("Failed writing rebase message: {e}"))?;
            }
        }
        let counter_file = temp_dir.join("counter.txt");
        std::fs::write(&counter_file, "0")
            .map_err(|e| format!("Failed writing rebase counter: {e}"))?;

        let dir_posix = to_posix_path(&temp_dir);
        if let Some(ref exe) = native_blood_exe {
            format!("\"{}\" rebase-msg \"{}\"", to_posix_path(exe), dir_posix)
        } else {
            let script_path = temp_dir.join("editor.sh");
            let script = format!(
                "#!/bin/sh\n\
                IDX=$(cat \"{dir_posix}/counter.txt\")\n\
                NEXT=$((IDX + 1))\n\
                printf \"%s\" \"$NEXT\" > \"{dir_posix}/counter.txt\"\n\
                if [ -f \"{dir_posix}/msg-$IDX.txt\" ]; then\n\
                  cp \"{dir_posix}/msg-$IDX.txt\" \"$1\"\n\
                fi\n"
            );
            std::fs::write(&script_path, script)
                .map_err(|e| format!("Failed writing rebase editor script: {e}"))?;
            format!("sh \"{}\"", to_posix_path(&script_path))
        }
    } else {
        "true".to_string()
    };

    let seq_editor = if let Some(ref exe) = native_blood_exe {
        format!(
            "\"{}\" rebase-seq \"{}\"",
            to_posix_path(exe),
            to_posix_path(&todo_file)
        )
    } else {
        format!("cp \"{}\"", to_posix_path(&todo_file))
    };

    let mut cmd = Command::new("git");
    cmd.arg("-C")
        .arg(repo_path)
        .arg("rebase")
        .arg("-i");
    if let Some(base) = base_commit.map(str::trim).filter(|s| !s.is_empty()) {
        cmd.arg(base);
    } else {
        cmd.arg("--root");
    }
    cmd.env("GIT_SEQUENCE_EDITOR", &seq_editor)
        .env("GIT_EDITOR", &editor_cmd)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);

    let out = cmd.output().await.map_err(|e| format!("git rebase failed: {e}"));
    let _ = std::fs::remove_dir_all(&temp_dir);

    let out = out?;
    if out.status.success() {
        Ok("Interactive rebase completed cleanly.".to_string())
    } else {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        let combined = if !stderr.is_empty() { stderr } else { stdout };
        // Check if rebase paused for conflicts (recoverable via Continue/Skip/Abort)
        if let Ok(state) = get_rebase_state(repo_path, Some(1)).await {
            if state.in_progress {
                return Ok(format!(
                    "Rebase paused at step {}/{} — resolve conflicts, then click Continue or Abort.",
                    state.current_step, state.total_steps
                ));
            }
        }
        Err(combined)
    }
}

pub async fn continue_rebase(repo_path: &str) -> Result<String, String> {
    let mut cmd = Command::new("git");
    cmd.arg("-C")
        .arg(repo_path)
        .args(["rebase", "--continue"])
        .env("GIT_EDITOR", "true")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);

    let out = cmd
        .output()
        .await
        .map_err(|e| format!("git rebase --continue failed: {e}"))?;
    if out.status.success() {
        Ok("Rebase continued cleanly.".to_string())
    } else {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        Err(if !stderr.is_empty() { stderr } else { stdout })
    }
}

pub async fn abort_rebase(repo_path: &str) -> Result<String, String> {
    run_git(repo_path, &["rebase", "--abort"]).await?;
    Ok("Rebase aborted and branch restored.".to_string())
}

pub async fn skip_rebase(repo_path: &str) -> Result<String, String> {
    run_git(repo_path, &["rebase", "--skip"]).await?;
    Ok("Skipped conflicting commit in rebase.".to_string())
}

pub async fn batch_fetch_repos(repo_paths: &[String]) -> Vec<BatchRepoOpResult> {
    if let Some(blood_results) = batch_fetch_with_blood(repo_paths).await {
        return blood_results;
    }

    let mut handles = Vec::with_capacity(repo_paths.len());
    for path in repo_paths {
        let p = path.clone();
        handles.push(tokio::spawn(async move {
            let started = std::time::Instant::now();
            match run_git(&p, &["fetch", "--all", "--prune"]).await {
                Ok(out) => {
                    let msg = out.trim();
                    BatchRepoOpResult {
                        target: p,
                        ok: true,
                        message: if msg.is_empty() {
                            "Fetched all remotes".to_string()
                        } else {
                            msg.lines().take(3).collect::<Vec<_>>().join(" | ")
                        },
                        elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
                    }
                }
                Err(e) => BatchRepoOpResult {
                    target: p,
                    ok: false,
                    message: e,
                    elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
                },
            }
        }));
    }

    let mut results = Vec::with_capacity(handles.len());
    for h in handles {
        if let Ok(res) = h.await {
            results.push(res);
        }
    }
    results
}
