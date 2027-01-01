use crate::models::AiProviderStatus;
use reqwest::Client;
use std::process::Stdio;
use tokio::process::Command;

async fn probe_cli_version(program: &str, args: &[&str]) -> Option<String> {
    let candidates: Vec<String> = if cfg!(windows) {
        vec![
            format!("{program}.cmd"),
            format!("{program}.exe"),
            program.to_string(),
        ]
    } else {
        vec![program.to_string()]
    };

    for cand in candidates {
        let mut cmd = Command::new(&cand);
        cmd.args(args).stdout(Stdio::piped()).stderr(Stdio::piped());
        #[cfg(windows)]
        cmd.creation_flags(0x08000000);
        if let Ok(out) = cmd.output().await {
            if out.status.success() {
                let s = String::from_utf8_lossy(&out.stdout)
                    .lines()
                    .next()
                    .unwrap_or("installed")
                    .trim()
                    .to_string();
                return Some(if s.is_empty() {
                    "installed".to_string()
                } else {
                    s
                });
            }
        }
    }
    None
}

pub async fn detect_ai_providers(has_github_token: bool, has_custom_key: bool) -> Vec<AiProviderStatus> {
    if let Some(providers) =
        crate::blood_engine::detect_ai_providers_with_blood(has_github_token, has_custom_key).await
    {
        return providers;
    }
    let (claude, codex, agy, ollama) = tokio::join!(
        probe_cli_version("claude", &["--version"]),
        probe_cli_version("codex", &["--version"]),
        probe_cli_version("agy", &["--version"]),
        probe_cli_version("ollama", &["--version"]),
    );

    vec![
        AiProviderStatus {
            id: "claude_cli".to_string(),
            label: "Claude Subscription (Local CLI)".to_string(),
            available: claude.is_some(),
            detail: claude.unwrap_or_else(|| "Install `claude` CLI to use your Claude subscription".to_string()),
            kind: "subscription_cli".to_string(),
        },
        AiProviderStatus {
            id: "codex_cli".to_string(),
            label: "OpenAI Codex Subscription (Local CLI)".to_string(),
            available: codex.is_some(),
            detail: codex.unwrap_or_else(|| "Install `codex` CLI to use your ChatGPT/Codex subscription".to_string()),
            kind: "subscription_cli".to_string(),
        },
        AiProviderStatus {
            id: "agy_cli".to_string(),
            label: "Google Antigravity Subscription (Local CLI)".to_string(),
            available: agy.is_some(),
            detail: agy.unwrap_or_else(|| "Install `agy` CLI to use your Antigravity subscription".to_string()),
            kind: "subscription_cli".to_string(),
        },
        AiProviderStatus {
            id: "github_models".to_string(),
            label: "GitHub Models (Included with GitHub Sign-In)".to_string(),
            available: has_github_token,
            detail: if has_github_token {
                "Ready via your active GitHub login (zero extra API keys)".to_string()
            } else {
                "Sign in to GitHub to unlock zero-key GitHub Models".to_string()
            },
            kind: "github_models".to_string(),
        },
        AiProviderStatus {
            id: "ollama".to_string(),
            label: "Ollama (100% Local & Offline)".to_string(),
            available: ollama.is_some(),
            detail: ollama.unwrap_or_else(|| "Not detected on PATH".to_string()),
            kind: "local".to_string(),
        },
        AiProviderStatus {
            id: "api_key".to_string(),
            label: "Custom OpenAI / Anthropic API Key".to_string(),
            available: has_custom_key,
            detail: if has_custom_key {
                "Custom key configured".to_string()
            } else {
                "Optional fallback in Settings".to_string()
            },
            kind: "api_key".to_string(),
        },
    ]
}

pub async fn run_plain_english_ai(
    preferred: &str,
    prompt: &str,
    github_token: Option<&str>,
    custom_api_key: &str,
) -> Result<(String, String), String> {
    if let Some(res) = crate::blood_engine::run_plain_english_ai_with_blood(
        preferred,
        prompt,
        github_token,
        custom_api_key,
    )
    .await
    {
        return res;
    }
    let providers = detect_ai_providers(github_token.is_some(), !custom_api_key.trim().is_empty()).await;
    let chosen = if preferred != "auto" {
        providers
            .iter()
            .find(|p| p.id == preferred && p.available)
            .map(|p| p.id.clone())
    } else {
        providers
            .iter()
            .find(|p| p.available)
            .map(|p| p.id.clone())
    }
    .ok_or_else(|| {
        "No AI provider active. Sign in to GitHub (for free GitHub Models) or ensure `claude`, `codex`, `agy`, or `ollama` is installed.".to_string()
    })?;

    match chosen.as_str() {
        "claude_cli" => {
            if let Ok(ans) = invoke_cli_prompt("claude", &["-p", prompt]).await {
                return Ok((ans, "Claude Subscription".to_string()));
            }
            if let Some(tok) = github_token {
                let ans = call_github_models(tok, prompt).await?;
                return Ok((ans, "GitHub Models".to_string()));
            }
            Err("Claude CLI invocation failed.".to_string())
        }
        "codex_cli" => {
            if let Ok(ans) = invoke_cli_prompt("codex", &["exec", "--skip-git-repo-check", prompt]).await {
                return Ok((ans, "Codex Subscription".to_string()));
            }
            if let Some(tok) = github_token {
                let ans = call_github_models(tok, prompt).await?;
                return Ok((ans, "GitHub Models".to_string()));
            }
            Err("Codex CLI invocation failed.".to_string())
        }
        "agy_cli" => {
            if let Ok(ans) = invoke_cli_prompt("agy", &["prompt", prompt]).await {
                return Ok((ans, "Antigravity Subscription".to_string()));
            }
            if let Some(tok) = github_token {
                let ans = call_github_models(tok, prompt).await?;
                return Ok((ans, "GitHub Models".to_string()));
            }
            Err("Antigravity CLI invocation failed; sign in to GitHub or pick another provider.".to_string())
        }
        "github_models" => {
            let tok = github_token.ok_or_else(|| "GitHub sign-in required for GitHub Models.".to_string())?;
            let ans = call_github_models(tok, prompt).await?;
            Ok((ans, "GitHub Models".to_string()))
        }
        "ollama" => {
            let ans = call_ollama(prompt).await?;
            Ok((ans, "Local Ollama".to_string()))
        }
        "api_key" => {
            let ans = call_openai_compatible("https://api.openai.com/v1/chat/completions", custom_api_key, "gpt-4o-mini", prompt).await?;
            Ok((ans, "Custom API Key".to_string()))
        }
        _ => Err("Unsupported AI provider".to_string()),
    }
}

async fn invoke_cli_prompt(program: &str, args: &[&str]) -> Result<String, String> {
    let candidates: Vec<String> = if cfg!(windows) {
        vec![
            format!("{program}.cmd"),
            format!("{program}.exe"),
            program.to_string(),
        ]
    } else {
        vec![program.to_string()]
    };

    for cand in candidates {
        let mut cmd = Command::new(&cand);
        cmd.args(args).stdout(Stdio::piped()).stderr(Stdio::piped());
        #[cfg(windows)]
        cmd.creation_flags(0x08000000);
        if let Ok(Ok(out)) = tokio::time::timeout(std::time::Duration::from_secs(45), cmd.output()).await {
            if out.status.success() {
                let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !text.is_empty() {
                    return Ok(text);
                }
            }
        }
    }
    Err(format!("{program} CLI did not return a response"))
}

async fn call_github_models(token: &str, prompt: &str) -> Result<String, String> {
    call_openai_compatible(
        "https://models.inference.ai.azure.com/chat/completions",
        token,
        "gpt-4o-mini",
        prompt,
    )
    .await
}

async fn call_openai_compatible(url: &str, key: &str, model: &str, prompt: &str) -> Result<String, String> {
    let client = Client::builder()
        .user_agent("GitHelm/0.1.0")
        .build()
        .map_err(|e| e.to_string())?;

    let res = client
        .post(url)
        .bearer_auth(key.trim())
        .json(&serde_json::json!({
            "model": model,
            "messages": [
                {
                    "role": "system",
                    "content": "You are GitHelm's plain-English assistant. Explain GitHub repositories, code changes, and failed checks clearly without dense CI/CD jargon, using concise bullet points."
                },
                { "role": "user", "content": prompt }
            ],
            "temperature": 0.2
        }))
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !res.status().is_success() {
        return Err(format!("AI endpoint returned HTTP {}", res.status()));
    }
    let body: serde_json::Value = res.json().await.map_err(|e| e.to_string())?;
    body["choices"][0]["message"]["content"]
        .as_str()
        .map(|s| s.trim().to_string())
        .ok_or_else(|| "Empty AI response".to_string())
}

async fn call_ollama(prompt: &str) -> Result<String, String> {
    let client = Client::new();
    let res = client
        .post("http://127.0.0.1:11434/api/generate")
        .json(&serde_json::json!({
            "model": "llama3.2",
            "prompt": prompt,
            "stream": false
        }))
        .send()
        .await
        .map_err(|e| format!("Could not reach local Ollama on 127.0.0.1:11434: {e}"))?;
    let body: serde_json::Value = res.json().await.map_err(|e| e.to_string())?;
    body["response"]
        .as_str()
        .map(|s| s.trim().to_string())
        .ok_or_else(|| "Empty Ollama response".to_string())
}
