//! Publishing must attest exactly the immutable release source (#696).
#[test]
fn publishing_runs_in_the_tag_context_and_checks_ref_and_digest() {
    let workflow = include_str!("../../.github/workflows/release.yml");
    let (_, dispatch) = workflow
        .split_once("- name: Dispatch publishing with the release tag as source")
        .expect("tagged publishing dispatch step");
    let (dispatch, _) = dispatch
        .split_once("\n  publish-release-artifacts:")
        .expect("end of release preparation job");
    for expected in [
        "actions/workflows/release.yml/dispatches",
        "-f \"ref=v${RELEASE_VERSION}\"",
        "-f 'inputs[release_mode]=publish'",
        "-F return_run_details=true",
        ".workflow_run_id",
    ] {
        assert!(dispatch.contains(expected), "missing {expected}");
    }
    assert!(workflow.contains("github.ref == format('refs/tags/v{0}'"));
    assert!(workflow.contains("--source-ref \"refs/tags/v${RELEASE_VERSION}\""));
    assert!(workflow.contains("--source-digest \"${RELEASE_COMMIT}\""));
}
