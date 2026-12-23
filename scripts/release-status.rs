//! Shared interpretation of GitHub release metadata for delivery and recovery.

/// A prepared prerelease or draft still requires final publication.
pub fn is_stable_release(release: &serde_json::Value) -> bool {
    release["draft"] == false && release["prerelease"] == false
}

/// Match the positive safe integer byte count required by release recovery.
pub fn complete_upload(asset: &serde_json::Value) -> bool {
    asset["state"] == "uploaded"
        && matches!(asset["size"].as_u64(), Some(1..=9_007_199_254_740_991))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn upload_requires_a_byte_count() {
        for size in [json!(null), json!("1"), json!(0), json!(1.5), json!(-1)] {
            assert!(!complete_upload(&json!({"state": "uploaded", "size": size})));
        }
        assert!(!complete_upload(&json!({"state": "starter", "size": 1})));
        assert!(complete_upload(&json!({"state": "uploaded", "size": 1})));
    }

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
