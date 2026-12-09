//! Shared-auth authority contract with stock vendor clients (issue #874).
//!
//! A Codex `auth.json` mounted into the router is usually the same file a
//! stock Codex client keeps using. Both sides rotate one refresh-token chain,
//! so every commit has to agree on three things with Codex 0.174:
//!
//! 1. **Locks.** Codex serializes its read → compare → write under
//!    `CODEX_HOME/auth.lock` and then commits under `auth.json.lock` beside
//!    the *resolved* credential file. The router takes the same two locks in
//!    the same order (after its own sidecar locks, which Codex never takes),
//!    so neither side can interleave a commit with the other.
//! 2. **Compare-and-swap.** Inside those locks a rotation is written only when
//!    the stored link is still the one the router exchanged from, which is
//!    exactly what Codex's own `persist_tokens` requires. A file another
//!    client advanced meanwhile is reported as
//!    [`Commit::Superseded`] and never overwritten, so no committed rotation
//!    is lost.
//! 3. **Symlinks.** Writes replace the resolved target, never the link, so a
//!    home that links `auth.json` into a shared directory keeps sharing it.
//!
//! What no file protocol can prevent is two clients *spending* the same
//! refresh token concurrently: Codex holds no cross-process lock across its
//! network exchange. Operators that cannot accept that race name the vendor in
//! `VENDOR_REFRESHED_SUBSCRIPTIONS`; the router then never spends that
//! vendor's refresh token, follows the vendor client's rotations by re-reading
//! the file, and at most asks the configured vendor CLI to refresh itself.

use std::fs::{File, OpenOptions, TryLockError};
use std::io;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use super::{SubscriptionError, SubscriptionProvider, SubscriptionReader, SubscriptionToken};
use crate::credential_store::Commit;

/// Codex's read-modify-write lock, in the unresolved credential home.
pub const CODEX_WRITE_LOCK: &str = "auth.lock";
/// Extension Codex gives its commit lock beside the resolved credential file.
const CODEX_COMMIT_LOCK_EXTENSION: &str = "json.lock";
/// Codex gives up on its commit lock after five seconds; so does the router.
const CODEX_COMMIT_LOCK_TIMEOUT: Duration = Duration::from_secs(5);
/// Codex waits for `auth.lock` without a bound, but holds it only around a
/// local read-compare-write. The router bounds its wait so a wedged client
/// becomes a transient storage failure instead of a stuck request.
const CODEX_WRITE_LOCK_TIMEOUT: Duration = Duration::from_secs(30);
/// Codex polls its commit lock every 10 ms.
const LOCK_POLL: Duration = Duration::from_millis(10);
/// Codex follows at most 40 credential symlinks.
const MAX_LINKS: usize = 40;

/// Follow credential symlinks the way Codex does.
///
/// Relative targets are joined to the link's directory and a missing target
/// resolves to itself, so the router and Codex always derive the same commit
/// lock and replace the same file.
///
/// # Errors
///
/// Returns the I/O error of an unreadable link, or an error for a chain longer
/// than Codex accepts.
pub fn resolve_link(path: &Path) -> io::Result<PathBuf> {
    let mut path = path.to_path_buf();
    for _ in 0..MAX_LINKS {
        match std::fs::symlink_metadata(&path) {
            Ok(metadata) if metadata.file_type().is_symlink() => {
                let target = std::fs::read_link(&path)?;
                path = if target.is_absolute() {
                    target
                } else {
                    path.parent()
                        .ok_or_else(|| io::Error::other("credential link has no parent"))?
                        .join(target)
                };
            }
            Ok(_) => return Ok(path),
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(path),
            Err(error) => return Err(error),
        }
    }
    Err(io::Error::other("too many credential symlinks"))
}

/// Codex's commit lock path for `credential`.
///
/// # Errors
///
/// Returns the error of [`resolve_link`].
pub fn codex_commit_lock_path(credential: &Path) -> io::Result<PathBuf> {
    Ok(resolve_link(credential)?.with_extension(CODEX_COMMIT_LOCK_EXTENSION))
}

/// Codex's two credential locks, held in Codex's order until dropped.
#[derive(Debug)]
pub struct CodexCommitLocks {
    _write: File,
    _commit: File,
}

impl CodexCommitLocks {
    /// Take `auth.lock` in the credential's home, then the resolved file's
    /// `auth.json.lock`, exactly as a stock Codex commit does.
    ///
    /// # Errors
    ///
    /// Returns [`io::ErrorKind::TimedOut`] when a Codex client keeps either
    /// lock longer than Codex itself would wait, or the error of opening one.
    pub fn acquire(credential: &Path) -> io::Result<Self> {
        let home = credential
            .parent()
            .ok_or_else(|| io::Error::other("credential file has no parent"))?;
        let write = lock_polling(&home.join(CODEX_WRITE_LOCK), CODEX_WRITE_LOCK_TIMEOUT)?;
        let commit = lock_polling(
            &codex_commit_lock_path(credential)?,
            CODEX_COMMIT_LOCK_TIMEOUT,
        )?;
        Ok(Self {
            _write: write,
            _commit: commit,
        })
    }
}

fn lock_polling(path: &Path, timeout: Duration) -> io::Result<File> {
    let mut options = OpenOptions::new();
    options.read(true).write(true).create(true).truncate(false);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt as _;
        options.mode(0o600);
    }
    let file = options.open(path)?;
    let deadline = Instant::now() + timeout;
    loop {
        match file.try_lock() {
            Ok(()) => return Ok(file),
            Err(TryLockError::WouldBlock) if Instant::now() < deadline => {
                std::thread::sleep(LOCK_POLL);
            }
            Err(TryLockError::WouldBlock) => {
                return Err(io::Error::new(
                    io::ErrorKind::TimedOut,
                    "a Codex client kept the shared credential locked",
                ));
            }
            Err(TryLockError::Error(error)) => return Err(error),
        }
    }
}

/// The stored token in `document`, as `provider` reads it.
pub(super) fn stored_token(
    document: &serde_json::Value,
    provider: SubscriptionProvider,
) -> Option<SubscriptionToken> {
    serde_json::from_value::<super::RawCredentials>(document.clone())
        .ok()?
        .into_token(provider)
}

/// Decide whether a rotation computed from `expected` may replace `current`.
///
/// `None` means the write may proceed. A store that already holds `fresh`
/// counts as written, so a retried commit is idempotent.
pub(super) fn compare(
    provider: SubscriptionProvider,
    current: Option<SubscriptionToken>,
    expected: &SubscriptionToken,
    fresh: &SubscriptionToken,
) -> Result<Option<Commit>, SubscriptionError> {
    let Some(current) = current else {
        return Err(SubscriptionError::NoToken(format!(
            "the {provider} credential was removed while the router was refreshing it"
        )));
    };
    let same = |a: &SubscriptionToken, b: &SubscriptionToken| {
        a.access_token == b.access_token && a.refresh_token == b.refresh_token
    };
    if same(&current, expected) {
        Ok(None)
    } else if same(&current, fresh) {
        Ok(Some(Commit::Written))
    } else {
        Ok(Some(Commit::Superseded(current)))
    }
}

/// Refusal reported when the vendor client is the only refresher.
pub(crate) fn vendor_refresh_refusal(provider: SubscriptionProvider) -> String {
    format!(
        "refusing to spend the {provider} refresh token because \
         VENDOR_REFRESHED_SUBSCRIPTIONS makes the {provider} client its only refresher"
    )
}

impl SubscriptionReader {
    /// Make the vendor client the only party that spends this credential's
    /// refresh token (`VENDOR_REFRESHED_SUBSCRIPTIONS`).
    ///
    /// The reader still reads, and therefore follows every rotation the vendor
    /// client commits, but refuses to exchange or write the refresh token.
    #[must_use]
    pub const fn with_vendor_refresh(mut self, vendor_refresh: bool) -> Self {
        self.vendor_refresh = vendor_refresh;
        self
    }

    /// Whether the vendor client is this credential's only refresher.
    #[must_use]
    pub const fn vendor_refresh(&self) -> bool {
        self.vendor_refresh
    }

    /// Write a rotation computed from `expected`, unless another client has
    /// committed a different link since.
    ///
    /// Codex credentials are committed under Codex's own locks; see the module
    /// documentation for the whole contract.
    ///
    /// # Errors
    ///
    /// Returns [`SubscriptionError`] when no credential file exists, the
    /// stored credential disappeared, a lock cannot be taken, or the file
    /// cannot be replaced.
    pub fn write_token_if_current(
        &self,
        expected: &SubscriptionToken,
        token: &SubscriptionToken,
    ) -> Result<Commit, SubscriptionError> {
        let path = self.discover_credential_path().ok_or_else(|| {
            SubscriptionError::NoCredentials(format!(
                "No {} credential file to update in {}",
                self.provider,
                self.home.display()
            ))
        })?;
        super::external::write_refreshed_token(&path, self.provider, Some(expected), token)
    }
}

#[cfg(test)]
#[path = "shared_auth_tests.rs"]
mod tests;
