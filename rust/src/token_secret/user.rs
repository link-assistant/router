//! Per-user signing key for manual installations.
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};

fn path() -> Result<PathBuf, String> {
    Ok(crate::env_paths::router_client_config_root()?
        .join("link-assistant-router")
        .join("secret"))
}

fn inspect(path: &Path, directory: bool) -> Result<bool, String> {
    let metadata = match path.symlink_metadata() {
        Ok(value) => value,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(false),
        Err(error) => return Err(format!("{}: {error}", path.display())),
    };
    if (directory && !metadata.is_dir()) || (!directory && !metadata.is_file()) {
        return Err(format!("unsafe Router secret path: {}", path.display()));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt as _;
        let mask = if directory { 0o022 } else { 0o077 };
        if metadata.uid() != rustix::process::geteuid().as_raw() || metadata.mode() & mask != 0 {
            return Err(format!(
                "check ownership and permissions on {} (directory 700, secret 600)",
                path.display()
            ));
        }
    }
    Ok(true)
}

fn read(path: &Path) -> Result<Option<String>, String> {
    if !inspect(path.parent().expect("application directory"), true)? || !inspect(path, false)? {
        return Ok(None);
    }
    let value = super::read_file(path)?;
    if value.len() != 64 || !value.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err(format!(
            "invalid Router secret at {}: restore the original 64 hexadecimal characters",
            path.display()
        ));
    }
    Ok(Some(value))
}

fn publish(path: &Path, replace: bool) -> Result<String, String> {
    let directory = path.parent().expect("application directory");
    let mut builder = std::fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt as _;
        builder.mode(0o700);
    }
    builder
        .recursive(true)
        .create(directory)
        .map_err(|e| e.to_string())?;
    inspect(directory, true)?;
    if inspect(path, false)? && !replace {
        return read(path)?.ok_or_else(|| "Router secret disappeared".into());
    }
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    let value = hex::encode(bytes);
    let mut file = tempfile::NamedTempFile::new_in(directory).map_err(|e| e.to_string())?;
    writeln!(file, "{value}").map_err(|e| e.to_string())?;
    file.as_file().sync_all().map_err(|e| e.to_string())?;
    if replace {
        file.persist(path).map_err(|e| e.error.to_string())?;
    } else if let Err(error) = file.persist_noclobber(path) {
        if error.error.kind() != ErrorKind::AlreadyExists {
            return Err(error.error.to_string());
        }
        return read(path)?.ok_or_else(|| "Router secret disappeared".into());
    }
    Ok(value)
}

pub fn existing() -> Result<Option<String>, String> {
    let Ok(path) = path() else { return Ok(None) };
    read(&path)
}

pub fn prepare(cli: &mut crate::cli::Cli, create: bool) -> Result<(), String> {
    if cli.token_secret.is_some()
        || crate::operation_context::var_os(super::FILE_ENV).is_some_and(|s| !s.is_empty())
    {
        return Ok(());
    }
    cli.token_secret = if create {
        let path = path()?;
        let key = publish(&path, false).map_err(|e| format!("{}: {e}", path.display()))?;
        tracing::debug!(path = %path.display(), "Using per-user Router secret");
        Some(key)
    } else {
        existing()?
    };
    Ok(())
}

pub fn manage(replace: bool) -> Result<PathBuf, String> {
    if ["TOKEN_SECRET", super::FILE_ENV]
        .iter()
        .any(|name| crate::operation_context::var_os(name).is_some_and(|s| !s.is_empty()))
    {
        return Err("unset TOKEN_SECRET and TOKEN_SECRET_FILE to manage the default key".into());
    }
    let path = path()?;
    publish(&path, replace)?;
    Ok(path)
}

// A saved bootstrap token is eligible only while its issuing local listener
// holds the file open with a shared lock. Explicit selections never consult it.
pub fn hold_admin(
    port: u16,
    issued: Option<&str>,
    manager: &crate::token::TokenManager,
) -> Result<Option<std::fs::File>, String> {
    let path = path()?.with_file_name(format!("local-admin-{port}"));
    let exists = inspect(&path, false)?;
    let file = if let Some(token) = issued {
        let mut temp =
            tempfile::NamedTempFile::new_in(path.parent().unwrap()).map_err(|e| e.to_string())?;
        writeln!(temp, "{token}").map_err(|e| e.to_string())?;
        temp.persist(&path).map_err(|e| e.error.to_string())?
    } else if exists
        && manager
            .validate_admin_token(&super::read_file(&path)?)
            .is_ok()
    {
        std::fs::File::open(&path).map_err(|e| e.to_string())?
    } else {
        return Ok(None);
    };
    file.try_lock_shared().map_err(|e| e.to_string())?;
    Ok(Some(file))
}

pub fn local_admin(server: &crate::managed_server::ResolvedServer) -> Option<String> {
    if server.source != "already-running local server"
        || server.token.is_some()
        || server.management_url != server.base_url
    {
        return None;
    }
    let port = server
        .base_url
        .strip_prefix("http://127.0.0.1:")?
        .parse::<u16>()
        .ok()?;
    let path = path().ok()?.with_file_name(format!("local-admin-{port}"));
    if !inspect(path.parent()?, true).ok()? || !inspect(&path, false).ok()? {
        return None;
    }
    let mut file = std::fs::File::options()
        .read(true)
        .write(true)
        .open(path)
        .ok()?;
    if !matches!(file.try_lock(), Err(std::fs::TryLockError::WouldBlock)) {
        return None;
    }
    let mut token = String::new();
    std::io::Read::read_to_string(&mut file, &mut token).ok()?;
    Some(token.trim_end().to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn concurrent_generation_reuses_one_complete_key_until_explicit_rotation() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join("router/secret");
        std::thread::scope(|scope| {
            let other = scope.spawn(|| publish(&path, false).unwrap());
            let first = publish(&path, false).unwrap();
            assert_eq!(first, other.join().unwrap());
            assert_eq!(first.len(), 64);
            assert_eq!(read(&path).unwrap().unwrap(), first);
            assert_ne!(publish(&path, true).unwrap(), first);
        });
        std::fs::write(&path, "broken").unwrap();
        assert!(publish(&path, false).is_err());
        assert_eq!(std::fs::read_to_string(path).unwrap(), "broken");
    }

    #[test]
    fn key_management_respects_explicit_deployments_and_the_config_root() {
        let home = tempfile::tempdir().unwrap();
        let root = home.path().join("custom");
        let mut context = crate::operation_context::OperationContext::isolated(home.path());
        context.set_env("XDG_CONFIG_HOME", root.as_os_str());
        context.set_env("TOKEN_SECRET", "");
        context.set_env(crate::token_secret::FILE_ENV, "");
        let saved = context.scope(|| manage(false).unwrap());
        assert_eq!(saved, root.join("link-assistant-router/secret"));
        let original = std::fs::read(&saved).unwrap();
        for name in ["TOKEN_SECRET", crate::token_secret::FILE_ENV] {
            context.set_env(name, "explicit");
            context.scope(|| {
                assert!(manage(false).is_err());
                assert!(manage(true).is_err());
            });
            context.set_env(name, "");
            assert_eq!(std::fs::read(&saved).unwrap(), original);
        }
    }

    #[test]
    fn launcher_requires_the_live_matching_listener_and_no_explicit_token() {
        let home = tempfile::tempdir().unwrap();
        crate::operation_context::OperationContext::isolated(home.path()).scope(|| {
            let key = publish(&path().unwrap(), false).unwrap();
            let manager = crate::token::TokenManager::new(&key);
            let token = manager.issue_admin_token(1, "test").unwrap();
            let mut server = crate::managed_server::ResolvedServer::at(
                "http://127.0.0.1:8080",
                None,
                "already-running local server",
            );
            assert!(hold_admin(8080, None, &manager).unwrap().is_none());
            assert!(local_admin(&server).is_none());
            let lock = hold_admin(8080, Some(&token), &manager).unwrap().unwrap();
            assert_eq!(local_admin(&server).as_ref(), Some(&token));
            server.token = Some("explicit".into());
            assert!(local_admin(&server).is_none());
            server.token = None;
            server.management_url = "https://other.invalid".into();
            assert!(local_admin(&server).is_none());
            server.management_url.clone_from(&server.base_url);
            drop(lock);
            assert!(local_admin(&server).is_none());
            let other = crate::token::TokenManager::new("other-deployment");
            assert!(hold_admin(8080, None, &other).unwrap().is_none());
            let _restart = hold_admin(8080, None, &manager).unwrap().unwrap();
            assert_eq!(local_admin(&server).as_ref(), Some(&token));
        });
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlinks_and_exposed_keys() {
        use std::os::unix::fs::{PermissionsExt as _, symlink};
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join("secret");
        publish(&path, false).unwrap();
        assert_eq!(path.metadata().unwrap().permissions().mode() & 0o777, 0o600);
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).unwrap();
        assert!(read(&path).is_err());
        let link = home.path().join("link");
        symlink(&path, &link).unwrap();
        assert!(publish(&link, true).is_err());
    }
}
