use crate::models::{
    CommentItem, DiscussionComment, DiscussionItem, DiscussionsBundle, IssueItem, LabelInfo,
    MilestoneInfo, NotificationItem, WorkflowArtifactItem, WorkflowDefinitionItem,
    WorkflowDispatchSchema, WorkflowJobItem, WorkflowJobLogResponse, WorkflowRunItem,
};
use crate::{blood_engine, AppState};
use tauri::State;

#[tauri::command]
pub async fn list_issues(
    owner: String,
    repo: String,
    state_filter: String,
    state: State<'_, AppState>,
) -> Result<Vec<IssueItem>, String> {
    let tok = state.active_token();
    let key = format!("issues:{owner}/{repo}:{state_filter}");
    match state
        .github
        .list_repo_issues(&owner, &repo, &state_filter, false, tok.as_deref())
        .await
    {
        Ok(list) => {
            state.cache.put(&key, &list);
            Ok(list)
        }
        Err(e) => state.cache.get(&key).ok_or(e),
    }
}

#[tauri::command]
pub async fn get_attention_items(state: State<'_, AppState>) -> Result<Vec<IssueItem>, String> {
    let Some(acc) = state.active_account() else {
        return Ok(Vec::new());
    };
    let key = format!("attention:{}", acc.login);
    match state
        .github
        .list_my_attention_items(&acc.login, &acc.token)
        .await
    {
        Ok(items) => {
            state.cache.put(&key, &items);
            Ok(items)
        }
        Err(e) => state.cache.get(&key).ok_or(e),
    }
}

#[tauri::command]
pub async fn get_issue_thread(
    owner: String,
    repo: String,
    number: u64,
    state: State<'_, AppState>,
) -> Result<Vec<CommentItem>, String> {
    let tok = state.active_token();
    state
        .github
        .get_issue_comments(&owner, &repo, number, tok.as_deref())
        .await
}

#[tauri::command]
pub async fn create_new_issue(
    owner: String,
    repo: String,
    title: String,
    body: String,
    labels: Vec<String>,
    state: State<'_, AppState>,
) -> Result<IssueItem, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to open an issue.".to_string())?;
    state
        .github
        .create_issue(&owner, &repo, &title, &body, &labels, &tok)
        .await
}

#[tauri::command]
pub async fn post_issue_comment(
    owner: String,
    repo: String,
    number: u64,
    body: String,
    state: State<'_, AppState>,
) -> Result<CommentItem, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to comment.".to_string())?;
    state
        .github
        .add_issue_comment(&owner, &repo, number, &body, &tok)
        .await
}

#[tauri::command]
pub async fn toggle_issue_state(
    owner: String,
    repo: String,
    number: u64,
    new_state: String,
    state: State<'_, AppState>,
) -> Result<IssueItem, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to update issue state.".to_string())?;
    state
        .github
        .set_issue_state(&owner, &repo, number, &new_state, &tok)
        .await
}

#[tauri::command]
pub async fn list_repo_labels(
    owner: String,
    repo: String,
    state: State<'_, AppState>,
) -> Result<Vec<LabelInfo>, String> {
    let tok = state.active_token();
    state
        .github
        .list_repo_labels(&owner, &repo, tok.as_deref())
        .await
}

#[tauri::command]
pub async fn update_issue_labels(
    owner: String,
    repo: String,
    number: u64,
    labels: Vec<String>,
    state: State<'_, AppState>,
) -> Result<IssueItem, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to update issue labels.".to_string())?;
    state
        .github
        .set_issue_labels(&owner, &repo, number, &labels, &tok)
        .await
}

#[tauri::command]
pub async fn add_issue_reaction(
    owner: String,
    repo: String,
    number: u64,
    content: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to react.".to_string())?;
    state
        .github
        .add_issue_reaction(&owner, &repo, number, &content, &tok)
        .await
}

#[tauri::command]
pub async fn add_comment_reaction(
    owner: String,
    repo: String,
    comment_id: u64,
    content: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to react.".to_string())?;
    state
        .github
        .add_comment_reaction(&owner, &repo, comment_id, &content, &tok)
        .await
}

#[tauri::command]
pub async fn edit_issue_comment(
    owner: String,
    repo: String,
    comment_id: u64,
    body: String,
    state: State<'_, AppState>,
) -> Result<CommentItem, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to edit comments.".to_string())?;
    state
        .github
        .edit_issue_comment(&owner, &repo, comment_id, &body, &tok)
        .await
}

#[tauri::command]
pub async fn delete_issue_comment(
    owner: String,
    repo: String,
    comment_id: u64,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to delete comments.".to_string())?;
    state
        .github
        .delete_issue_comment(&owner, &repo, comment_id, &tok)
        .await
}

#[tauri::command]
pub async fn list_repo_milestones(
    owner: String,
    repo: String,
    state: State<'_, AppState>,
) -> Result<Vec<MilestoneInfo>, String> {
    let tok = state.active_token();
    state
        .github
        .list_repo_milestones(&owner, &repo, tok.as_deref())
        .await
}

#[tauri::command]
pub async fn list_repo_assignees(
    owner: String,
    repo: String,
    state: State<'_, AppState>,
) -> Result<Vec<String>, String> {
    let tok = state.active_token();
    state
        .github
        .list_repo_assignees(&owner, &repo, tok.as_deref())
        .await
}

#[tauri::command]
pub async fn update_issue_metadata(
    owner: String,
    repo: String,
    number: u64,
    assignees: Option<Vec<String>>,
    milestone: Option<u64>,
    clear_milestone: Option<bool>,
    state: State<'_, AppState>,
) -> Result<IssueItem, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to update issue assignees or milestone.".to_string())?;
    let milestone_opt = if clear_milestone.unwrap_or(false) {
        Some(None)
    } else {
        milestone.map(Some)
    };
    state
        .github
        .update_issue_metadata(&owner, &repo, number, assignees, milestone_opt, &tok)
        .await
}

#[tauri::command]
pub async fn list_repo_discussions(
    owner: String,
    repo: String,
    state: State<'_, AppState>,
) -> Result<DiscussionsBundle, String> {
    let tok = state.active_token().ok_or_else(|| {
        "Sign in to browse GitHub Discussions (GitHub GraphQL requires auth).".to_string()
    })?;
    state
        .github
        .list_repo_discussions(&owner, &repo, &tok)
        .await
}

#[tauri::command]
pub async fn get_discussion_comments(
    owner: String,
    repo: String,
    number: u64,
    state: State<'_, AppState>,
) -> Result<Vec<DiscussionComment>, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to read discussion replies.".to_string())?;
    state
        .github
        .get_discussion_comments(&owner, &repo, number, &tok)
        .await
}

#[tauri::command]
pub async fn create_repo_discussion(
    repo_node_id: String,
    category_id: String,
    title: String,
    body: String,
    state: State<'_, AppState>,
) -> Result<DiscussionItem, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to start a discussion.".to_string())?;
    state
        .github
        .create_discussion(&repo_node_id, &category_id, &title, &body, &tok)
        .await
}

#[tauri::command]
pub async fn reply_to_discussion(
    discussion_id: String,
    body: String,
    state: State<'_, AppState>,
) -> Result<DiscussionComment, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to reply to a discussion.".to_string())?;
    state
        .github
        .add_discussion_comment(&discussion_id, &body, &tok)
        .await
}

#[tauri::command]
pub async fn list_pull_requests(
    owner: String,
    repo: String,
    state_filter: String,
    state: State<'_, AppState>,
) -> Result<Vec<IssueItem>, String> {
    let tok = state.active_token();
    let key = format!("prs:{owner}/{repo}:{state_filter}");
    match state
        .github
        .list_repo_prs(&owner, &repo, &state_filter, tok.as_deref())
        .await
    {
        Ok(list) => {
            state.cache.put(&key, &list);
            Ok(list)
        }
        Err(e) => state.cache.get(&key).ok_or(e),
    }
}

#[tauri::command]
pub async fn get_pull_request_bundle(
    owner: String,
    repo: String,
    number: u64,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let tok = state.active_token();
    let (detail, files, review_comments, issue_comments) = tokio::try_join!(
        state
            .github
            .get_pr_detail(&owner, &repo, number, tok.as_deref()),
        state
            .github
            .list_pr_files(&owner, &repo, number, tok.as_deref()),
        state
            .github
            .list_pr_review_comments(&owner, &repo, number, tok.as_deref()),
        state
            .github
            .get_issue_comments(&owner, &repo, number, tok.as_deref()),
    )?;

    let combined_patch: String = files
        .iter()
        .map(|f| format!("diff --git a/{0} b/{0}\n{1}\n", f.filename, f.patch))
        .collect();
    let (diff_stats, check_runs_res) = tokio::join!(
        blood_engine::analyze_diff_with_blood(&combined_patch),
        state
            .github
            .list_commit_check_runs(&owner, &repo, &detail.head_sha, tok.as_deref()),
    );
    let check_runs = check_runs_res.unwrap_or_default();

    Ok(serde_json::json!({
        "detail": detail,
        "files": files,
        "review_comments": review_comments,
        "issue_comments": issue_comments,
        "diff_stats": diff_stats,
        "check_runs": check_runs,
    }))
}

#[tauri::command]
pub async fn review_pull_request(
    owner: String,
    repo: String,
    number: u64,
    event: String,
    body: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to submit a PR review.".to_string())?;
    state
        .github
        .submit_pr_review(&owner, &repo, number, &event, &body, &tok)
        .await
}

#[tauri::command]
pub async fn comment_on_pr_line(
    owner: String,
    repo: String,
    number: u64,
    path: String,
    line: u64,
    body: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to add inline diff comments.".to_string())?;
    state
        .github
        .add_pr_line_comment(&owner, &repo, number, &path, line, &body, &tok)
        .await
}

#[tauri::command]
pub async fn merge_pull_request(
    owner: String,
    repo: String,
    number: u64,
    merge_method: String,
    commit_title: Option<String>,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to merge pull requests.".to_string())?;
    state
        .github
        .merge_pr(
            &owner,
            &repo,
            number,
            &merge_method,
            commit_title.as_deref(),
            &tok,
        )
        .await
}

#[tauri::command]
pub async fn create_pull_request(
    owner: String,
    repo: String,
    title: String,
    body: String,
    head: String,
    base: String,
    draft: bool,
    state: State<'_, AppState>,
) -> Result<IssueItem, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to open a Pull Request.".to_string())?;
    state
        .github
        .create_pr(&owner, &repo, &title, &body, &head, &base, draft, &tok)
        .await
}

#[tauri::command]
pub async fn list_actions_runs(
    owner: String,
    repo: String,
    state: State<'_, AppState>,
) -> Result<Vec<WorkflowRunItem>, String> {
    let tok = state.active_token();
    state
        .github
        .list_workflow_runs(&owner, &repo, tok.as_deref())
        .await
}

#[tauri::command]
pub async fn get_actions_jobs(
    owner: String,
    repo: String,
    run_id: u64,
    state: State<'_, AppState>,
) -> Result<Vec<WorkflowJobItem>, String> {
    let tok = state.active_token();
    state
        .github
        .list_workflow_jobs(&owner, &repo, run_id, tok.as_deref())
        .await
}

#[tauri::command]
pub async fn rerun_actions_workflow(
    owner: String,
    repo: String,
    run_id: u64,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to re-run automated checks.".to_string())?;
    state.github.rerun_workflow(&owner, &repo, run_id, &tok).await
}

#[tauri::command]
pub async fn get_actions_job_logs(
    owner: String,
    repo: String,
    job_id: u64,
    state: State<'_, AppState>,
) -> Result<WorkflowJobLogResponse, String> {
    let tok = state.active_token();
    state
        .github
        .get_workflow_job_logs(&owner, &repo, job_id, tok.as_deref())
        .await
}

#[tauri::command]
pub async fn list_repo_workflows(
    owner: String,
    repo: String,
    state: State<'_, AppState>,
) -> Result<Vec<WorkflowDefinitionItem>, String> {
    let tok = state.active_token();
    state
        .github
        .list_repo_workflows(&owner, &repo, tok.as_deref())
        .await
}

#[tauri::command]
pub async fn get_workflow_dispatch_inputs(
    owner: String,
    repo: String,
    workflow_path: String,
    git_ref: Option<String>,
    state: State<'_, AppState>,
) -> Result<WorkflowDispatchSchema, String> {
    let tok = state.active_token();
    state
        .github
        .get_workflow_dispatch_schema(
            &owner,
            &repo,
            &workflow_path,
            git_ref.as_deref(),
            tok.as_deref(),
        )
        .await
}

#[tauri::command]
pub async fn dispatch_actions_workflow(
    owner: String,
    repo: String,
    workflow_id: u64,
    git_ref: String,
    inputs: std::collections::HashMap<String, String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to trigger manual workflow runs.".to_string())?;
    state
        .github
        .dispatch_workflow(&owner, &repo, workflow_id, &git_ref, inputs, &tok)
        .await
}

#[tauri::command]
pub async fn cancel_actions_workflow(
    owner: String,
    repo: String,
    run_id: u64,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to cancel workflow runs.".to_string())?;
    state
        .github
        .cancel_workflow_run(&owner, &repo, run_id, &tok)
        .await
}

#[tauri::command]
pub async fn rerun_actions_failed_jobs(
    owner: String,
    repo: String,
    run_id: u64,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to re-run failed jobs.".to_string())?;
    state
        .github
        .rerun_failed_jobs(&owner, &repo, run_id, &tok)
        .await
}

#[tauri::command]
pub async fn list_actions_artifacts(
    owner: String,
    repo: String,
    run_id: u64,
    state: State<'_, AppState>,
) -> Result<Vec<WorkflowArtifactItem>, String> {
    let tok = state.active_token();
    state
        .github
        .list_run_artifacts(&owner, &repo, run_id, tok.as_deref())
        .await
}

#[tauri::command]
pub async fn download_actions_artifact(
    owner: String,
    repo: String,
    artifact_id: u64,
    artifact_name: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to download workflow artifacts.".to_string())?;
    state
        .github
        .download_run_artifact(&owner, &repo, artifact_id, &artifact_name, &tok)
        .await
}

#[tauri::command]
pub async fn get_inbox_notifications(
    state: State<'_, AppState>,
) -> Result<Vec<NotificationItem>, String> {
    let Some(tok) = state.active_token() else {
        return Ok(Vec::new());
    };
    let key = "notifications".to_string();
    match state.github.list_notifications(&tok).await {
        Ok(list) => {
            state.cache.put(&key, &list);
            Ok(list)
        }
        Err(e) => state.cache.get(&key).ok_or(e),
    }
}

#[tauri::command]
pub async fn archive_notification(
    thread_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to archive notifications.".to_string())?;
    state.github.mark_notification_done(&thread_id, &tok).await
}
