//! Shared interpretation of GitHub release metadata for delivery and recovery.

/// A prepared prerelease or draft still requires final publication.
pub fn is_stable_release(release: &serde_json::Value) -> bool {
    release["draft"] == false && release["prerelease"] == false
}

/// Asset names required by the current native and integration publishing workflow.
pub fn required_release_assets(version: &str) -> Vec<String> {
    ["linux-amd64", "linux-arm64", "darwin-amd64", "darwin-arm64"]
        .into_iter()
        .flat_map(|platform| {
            ["tar.gz", "cdx.json", "sha256"]
                .into_iter()
                .map(move |extension| {
                    format!("link-assistant-router-{version}-{platform}.{extension}")
                })
        })
        .chain([
            format!("link-assistant-router-{version}.tgz"),
            format!("link_assistant_router-{version}-py3-none-any.whl"),
            format!("link_assistant_router-{version}.tar.gz"),
            format!("router-contracts-{version}.tar.gz"),
            format!("router-integrations-{version}.sha256"),
        ])
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_an_explicitly_stable_release_counts_as_published() {
        assert!(is_stable_release(
            &json!({"draft": false, "prerelease": false})
        ));
        assert!(!is_stable_release(
            &json!({"draft": false, "prerelease": true})
        ));
        assert!(!is_stable_release(
            &json!({"draft": true, "prerelease": false})
        ));
        assert!(!is_stable_release(&json!({})));
    }
}
