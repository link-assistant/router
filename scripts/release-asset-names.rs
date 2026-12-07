//! Asset inventory for the current Router release matrix.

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
