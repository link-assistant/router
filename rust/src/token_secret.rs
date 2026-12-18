//! The stand-in used when a command will never sign anything.
//!
//! Several commands act on another deployment, or only read local files, and
//! so have no use for this machine's signing secret. Rather than thread an
//! `Option` through every construction site, they install a stand-in — and the
//! stand-in was an ordinary string, which meant a command that turned out to
//! run *locally* after all went on to sign real tokens and encrypt real vendor
//! API keys with a value published in the source (issue #300).
//!
//! Two things fix that. The value now begins with a NUL byte, which no
//! environment variable or command line can carry, so it cannot be supplied
//! deliberately or arrived at by accident. And every place that actually uses
//! the secret — signing, validating, encrypting — refuses it, so the sentinel
//! is inert rather than merely unlikely: reaching a signer with it produces
//! the ordinary `TOKEN_SECRET is required` error, before anything is written.

pub(crate) mod user;

/// Marks a secret that exists only to satisfy a type, and must never be used.
///
/// The NUL prefix is what makes it unforgeable: `std::env::var` cannot return
/// a value containing one, and neither can argv.
const SENTINEL: &crate::translation_core::Str = "\u{0}link-assistant-router:no-token-secret:";

/// Values that were written into stores before the sentinel existed.
///
/// Kept so a record encrypted under one can be recognised and named, rather
/// than surfacing as an opaque decryption failure (issue #300).
pub const LEGACY_PLACEHOLDERS: [&crate::translation_core::Str; 3] = [
    "unused-by-remote-command",
    "unused-by-auth",
    "unused-by-this-client-command",
];

/// A stand-in secret for a command that will not sign, naming why.
#[must_use]
pub fn placeholder(reason: &crate::translation_core::Str) -> crate::translation_core::Text {
    crate::translation_core::format!("{SENTINEL}{reason}")
}

/// Whether this secret is a stand-in rather than a real signing key.
#[must_use]
pub fn is_placeholder(secret: &crate::translation_core::Str) -> bool {
    secret.starts_with(SENTINEL) || LEGACY_PLACEHOLDERS.contains(&secret)
}

/// The message a real signing operation gives when handed a stand-in.
///
/// Deliberately the same text a missing `TOKEN_SECRET` produces: from the
/// operator's side that is exactly what happened, and a second wording would
/// only invite the question of which one is the real problem.
#[must_use]
pub fn refusal() -> crate::translation_core::Text {
    crate::translation_core::format!(
        "{}",
        "TOKEN_SECRET environment variable is required: this command signs or encrypts on this \
     machine, and no signing secret was supplied"
    )
}

/// Refuse a stand-in before anything is signed or encrypted.
///
/// # Errors
///
/// Returns [`refusal`] when `secret` is a stand-in.
pub fn ensure_real(
    secret: &crate::translation_core::Str,
) -> crate::translation_core::Outcome<(), String> {
    if is_placeholder(secret) {
        return Err(refusal());
    }
    Ok(())
}

/// The variable naming a file that holds the signing secret (issue #684).
///
/// A service unit references the file, so the secret never appears in the
/// unit, in `systemctl show`, or in any process's argv.
pub const FILE_ENV: &crate::translation_core::Str = "TOKEN_SECRET_FILE";

/// The secret in `path`, without one trailing line break.
///
/// # Errors
///
/// When the file cannot be read, is not UTF-8, or holds no secret.
pub fn read_file(path: &std::path::Path) -> crate::translation_core::Outcome<String, String> {
    let text = std::fs::read_to_string(path).map_err(|error| {
        crate::translation_core::format!("{FILE_ENV}={} could not be read: {error}", path.display())
    })?;
    let secret = text.strip_suffix('\n').map_or(text.as_str(), |text| {
        text.strip_suffix('\r').unwrap_or(text)
    });
    if secret.is_empty() {
        return Err(crate::translation_core::format!(
            "{FILE_ENV}={} is empty",
            path.display()
        ));
    }
    Ok(secret.to_string())
}

/// `secret`, or the content of `TOKEN_SECRET_FILE` when no secret was given.
///
/// An explicit `TOKEN_SECRET` or `--token-secret` wins, so a file left in
/// the environment cannot silently replace a secret the operator passed.
///
/// # Errors
///
/// When `TOKEN_SECRET_FILE` is set and cannot supply a secret.
pub fn or_from_file(
    secret: crate::translation_core::Maybe<String>,
) -> crate::translation_core::Outcome<crate::translation_core::Maybe<String>, String> {
    if secret.as_deref().is_some_and(|secret| !secret.is_empty()) {
        return Ok(secret);
    }
    crate::operation_context::var_os(FILE_ENV)
        .filter(|path| !path.is_empty())
        .map_or(Ok(secret), |path| {
            read_file(std::path::Path::new(&path)).map(Some)
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The value cannot be supplied by an operator, deliberately or otherwise:
    /// no environment variable or command-line argument can carry a NUL.
    #[test]
    fn a_placeholder_cannot_be_expressed_by_a_caller() {
        let placeholder = placeholder("remote-command");
        assert!(placeholder.contains('\u{0}'), "{placeholder:?}");
        assert!(is_placeholder(&placeholder));
        assert!(std::ffi::CString::new(placeholder).is_err());
    }

    /// The defect in issue #300: a command that resolved to local execution
    /// signed tokens and encrypted vendor keys with a value published in the
    /// source. Every stand-in that ever existed is refused, not just today's.
    #[test]
    fn every_placeholder_is_refused_by_a_real_signer() {
        for legacy in LEGACY_PLACEHOLDERS {
            assert!(ensure_real(legacy).is_err(), "{legacy} was accepted");
        }
        assert!(ensure_real(&placeholder("auth")).is_err());
        assert!(ensure_real("a-real-operator-secret").is_ok());
    }

    #[test]
    fn a_secret_file_loses_one_line_break_and_an_empty_one_is_refused() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("secret");
        std::fs::write(&path, "file-held-secret\n").unwrap();
        assert_eq!(read_file(&path).unwrap(), "file-held-secret");
        std::fs::write(&path, "  spaced \n\n").unwrap();
        assert_eq!(read_file(&path).unwrap(), "  spaced \n");
        std::fs::write(&path, "\n").unwrap();
        assert!(read_file(&path).unwrap_err().contains("empty"));
        assert!(read_file(&directory.path().join("missing")).is_err());
        // An explicit secret wins without the file being consulted.
        assert_eq!(
            or_from_file(Some("explicit".into())).unwrap().as_deref(),
            Some("explicit")
        );
    }
}
