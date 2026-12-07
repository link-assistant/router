//! Index metadata reported by Docker Buildx for a release reference.

pub fn manifest_digest(raw: &str) -> Result<String, String> {
    let manifest: serde_json::Value = serde_json::from_str(raw)
        .map_err(|error| format!("invalid image manifest: {error}"))?;
    manifest["digest"]
        .as_str()
        .filter(|digest| {
            digest.strip_prefix("sha256:").is_some_and(|hex| {
                hex.len() == 64 && hex.bytes().all(|byte| byte.is_ascii_hexdigit())
            })
        })
        .map(str::to_owned)
        .ok_or_else(|| "invalid or missing image digest".to_string())
}
