use crate::blood_engine::scan_roots_with_blood;
use crate::models::{
    LocalCommitItem, LocalFileChange, LocalRemoteItem, LocalRepoStatus, LocalStashEntry,
    LocalTagItem, LocalWorktreeItem,
};
use std::path::Path;
use std::process::Stdio;
use tokio::process::Command;

async fn run_git(repo_path: &str, args: &[&str]) -> Result<String, String> {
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
    let (discovered, scan_ms, used_blood) = scan_roots_with_blood(roots).await;
    let mut results = Vec::with_capacity(discovered.len());

    for repo in discovered {
        let status_raw = run_git(&repo.path, &["status", "--porcelain=v1", "-b"])
            .await
            .unwrap_or_default();
        let (ahead, behind, changed_files) = parse_porcelain_status(&status_raw);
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
    Ok(parse_stash_list(&out))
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
    Ok(parse_local_commit_log(&out))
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
    Ok(parse_local_tag_list(&out))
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
    Ok(parse_worktree_porcelain(&out))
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
    Ok(parse_remote_list(&out))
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
