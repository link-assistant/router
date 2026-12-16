//! Synthetic contention tests for the shared-auth contract (issue #874).
//!
//! A thread plays a stock Codex client: it takes `auth.lock` and the resolved
//! `auth.json.lock` exactly as Codex 0.174 commits, and rotates the credential
//! through the same symlinked file the router reads.

use std::path::Path;

use super::*;
use crate::credential_store::CredentialStore;

fn token(access: &str, refresh: &str) -> SubscriptionToken {
    SubscriptionToken {
        access_token: access.into(),
        refresh_token: Some(refresh.into()),
        expires_at_ms: None,
        account_id: None,
        resource_url: None,
    }
}

/// The Codex layout, including fields the router does not model.
fn codex_document(access: &str, refresh: &str) -> Vec<u8> {
    let document = serde_json::json!({
        "auth_mode": "chatgpt",
        "tokens": {
            "id_token": "id-1",
            "access_token": access,
            "refresh_token": refresh,
            "account_id": "acct_1",
        },
        "last_refresh": "2026-08-11T11:31:03Z",
    });
    serde_json::to_vec_pretty(&document).expect("serialize")
}

fn stored(path: &Path) -> serde_json::Value {
    serde_json::from_slice(&std::fs::read(path).expect("read credential")).expect("json")
}

/// A Codex home whose `auth.json` is a relative symlink into a shared
/// directory, as when several homes share one login. Returns the home and the
/// shared file.
#[cfg(unix)]
fn linked_home(
    root: &Path,
    access: &str,
    refresh: &str,
) -> (std::path::PathBuf, std::path::PathBuf) {
    let home = root.join("home");
    let shared = root.join("shared");
    std::fs::create_dir_all(&home).expect("home");
    std::fs::create_dir_all(&shared).expect("shared");
    let file = shared.join("auth.json");
    std::fs::write(&file, codex_document(access, refresh)).expect("seed");
    std::os::unix::fs::symlink("../shared/auth.json", home.join("auth.json")).expect("link");
    (home, file)
}

/// Rotate `file` the way Codex saves: a temporary file renamed over the
/// resolved target.
fn codex_save(file: &Path, access: &str, refresh: &str) {
    let temporary = file.with_extension("json.codex-tmp");
    std::fs::write(&temporary, codex_document(access, refresh)).expect("temp");
    std::fs::rename(&temporary, file).expect("rename");
}

#[cfg(unix)]
#[test]
fn links_resolve_like_codex_does() {
    let root = tempfile::tempdir().expect("root");
    let (home, file) = linked_home(root.path(), "a", "r");
    let absolute = root.path().join("absolute.json");
    std::os::unix::fs::symlink(home.join("auth.json"), &absolute).expect("link");

    let resolved = resolve_link(&home.join("auth.json")).expect("relative");
    assert_eq!(resolved, home.join("../shared/auth.json"));
    assert_eq!(resolve_link(&absolute).expect("chain"), resolved);
    let missing = root.path().join("missing.json");
    assert_eq!(resolve_link(&missing).expect("missing"), missing);

    let lock = codex_commit_lock_path(&home.join("auth.json")).expect("lock path");
    assert_eq!(lock, home.join("../shared/auth.json.lock"));
    assert_eq!(
        std::fs::canonicalize(resolved).expect("canonical"),
        std::fs::canonicalize(file).expect("canonical")
    );
}

#[cfg(unix)]
#[test]
fn a_current_rotation_is_written_through_the_shared_link() {
    let root = tempfile::tempdir().expect("root");
    let (home, file) = linked_home(root.path(), "access-1", "refresh-1");
    let reader = SubscriptionReader::new(SubscriptionProvider::Codex, &home);

    let commit = reader
        .write_token_if_current(
            &token("access-1", "refresh-1"),
            &token("access-2", "refresh-2"),
        )
        .expect("commit");

    assert_eq!(commit, Commit::Written);
    let link = std::fs::symlink_metadata(home.join("auth.json")).expect("link metadata");
    assert!(link.file_type().is_symlink(), "the shared link is kept");
    let written = stored(&file);
    assert_eq!(written["tokens"]["refresh_token"], "refresh-2");
    assert_eq!(written["tokens"]["id_token"], "id-1");
    assert_eq!(written["auth_mode"], "chatgpt");

    // Retrying the same commit is idempotent rather than a conflict.
    let retried = reader
        .write_token_if_current(
            &token("access-1", "refresh-1"),
            &token("access-2", "refresh-2"),
        )
        .expect("retry");
    assert_eq!(retried, Commit::Written);
}

/// The race from issue #874: stock Codex commits a rotation while the router
/// holds a rotation computed from the link Codex just replaced. The router
/// must wait for Codex's locks and then keep Codex's rotation.
#[cfg(unix)]
#[test]
fn a_stale_rotation_waits_for_codex_and_never_overwrites_it() {
    let root = tempfile::tempdir().expect("root");
    let (home, file) = linked_home(root.path(), "access-1", "refresh-1");
    let reader = SubscriptionReader::new(SubscriptionProvider::Codex, &home);

    let (locked, wait_locked) = std::sync::mpsc::channel();
    let codex_home = home.clone();
    let codex_file = file.clone();
    let codex = std::thread::spawn(move || {
        let open = |path: std::path::PathBuf| {
            std::fs::OpenOptions::new()
                .read(true)
                .write(true)
                .create(true)
                .truncate(false)
                .open(path)
                .expect("open lock")
        };
        let write_lock = open(codex_home.join(CODEX_WRITE_LOCK));
        write_lock.lock().expect("auth.lock");
        let commit_lock = open(codex_file.with_extension("json.lock"));
        commit_lock.lock().expect("auth.json.lock");
        locked.send(()).expect("signal");
        // Hold the locks across the save, as Codex's persist_tokens does.
        std::thread::sleep(std::time::Duration::from_millis(200));
        codex_save(&codex_file, "access-codex", "refresh-codex");
        drop(commit_lock);
        drop(write_lock);
    });
    wait_locked.recv().expect("codex holds its locks");

    let commit = reader
        .write_token_if_current(
            &token("access-1", "refresh-1"),
            &token("access-2", "refresh-2"),
        )
        .expect("commit");
    codex.join().expect("codex thread");

    let Commit::Superseded(current) = commit else {
        panic!("a rotation Codex committed first was overwritten: {commit:?}");
    };
    assert_eq!(current.access_token, "access-codex");
    assert_eq!(current.refresh_token.as_deref(), Some("refresh-codex"));
    let kept = stored(&file);
    assert_eq!(kept["tokens"]["refresh_token"], "refresh-codex");
    let link = std::fs::symlink_metadata(home.join("auth.json")).expect("link metadata");
    assert!(link.file_type().is_symlink(), "the shared link is kept");
}

/// Two router clients holding the same baseline: exactly one rotation lands
/// and the other is told which link superseded it.
#[cfg(unix)]
#[test]
fn two_clients_contending_on_one_rotating_file_lose_no_rotation() {
    let root = tempfile::tempdir().expect("root");
    let (home, file) = linked_home(root.path(), "access-1", "refresh-1");

    let commits: Vec<Commit> = std::thread::scope(|scope| {
        // Array mapping starts both contenders before either join.
        let handles = ["a", "b"].map(|client| {
            let reader = SubscriptionReader::new(SubscriptionProvider::Codex, &home);
            scope.spawn(move || {
                let fresh = token(&format!("access-{client}"), &format!("refresh-{client}"));
                reader
                    .write_token_if_current(&token("access-1", "refresh-1"), &fresh)
                    .expect("commit")
            })
        });
        handles
            .into_iter()
            .map(|handle| handle.join().expect("client"))
            .collect()
    });

    let written = commits
        .iter()
        .filter(|commit| **commit == Commit::Written)
        .count();
    assert_eq!(written, 1, "exactly one rotation lands: {commits:?}");
    let winner = stored(&file)["tokens"]["refresh_token"]
        .as_str()
        .expect("refresh token")
        .to_string();
    for commit in &commits {
        if let Commit::Superseded(current) = commit {
            assert_eq!(current.refresh_token.as_deref(), Some(winner.as_str()));
        }
    }
}

#[test]
fn a_vendor_refreshed_reader_follows_but_never_spends_the_chain() {
    let home = tempfile::tempdir().expect("home");
    let file = home.path().join("auth.json");
    std::fs::write(&file, codex_document("access-1", "refresh-1")).expect("seed");
    let reader =
        SubscriptionReader::new(SubscriptionProvider::Codex, home.path()).with_vendor_refresh(true);
    let current = token("access-1", "refresh-1");
    let fresh = token("access-2", "refresh-2");

    assert!(reader.vendor_refresh());
    let refusal = reader.prepare_refresh(&current).expect_err("no exchange");
    assert!(
        refusal.contains("VENDOR_REFRESHED_SUBSCRIPTIONS"),
        "{refusal}"
    );
    assert!(reader.persist(&fresh).is_err());
    assert!(reader.persist_if_current(&current, &fresh).is_err());
    assert_eq!(stored(&file)["tokens"]["refresh_token"], "refresh-1");

    // The vendor client's rotation is still followed.
    codex_save(&file, "access-codex", "refresh-codex");
    let followed = reader.reload().expect("reload");
    assert_eq!(followed.refresh_token.as_deref(), Some("refresh-codex"));
}

#[test]
fn rotation_does_not_recreate_a_removed_credential() {
    let home = tempfile::tempdir().unwrap();
    let reader = SubscriptionReader::new(SubscriptionProvider::Codex, home.path());
    let old = token("access-1", "refresh-1");
    let new = token("access-2", "refresh-2");
    assert!(matches!(
        reader.write_token_if_current(&old, &new),
        Err(SubscriptionError::NoCredentials(_))
    ));
    assert!(!home.path().join(".codex/auth.json").exists());
}
