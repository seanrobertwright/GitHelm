use crate::blood_engine;
use crate::models::AiProviderStatus;

pub async fn detect_ai_providers(
    has_github_token: bool,
    has_custom_key: bool,
) -> Vec<AiProviderStatus> {
    blood_engine::detect_ai_providers_with_blood(has_github_token, has_custom_key)
        .await
        .unwrap_or_default()
}

pub async fn run_plain_english_ai(
    preferred: &str,
    prompt: &str,
    github_token: Option<&str>,
    custom_api_key: &str,
) -> Result<(String, String), String> {
    blood_engine::run_plain_english_ai_with_blood(preferred, prompt, github_token, custom_api_key)
        .await
        .unwrap_or_else(|| Err("Blood engine unavailable for AI orchestration.".to_string()))
}
