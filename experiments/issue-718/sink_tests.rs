//! Compile the actual sink and its unit tests without the monolithic libtest.
pub use link_assistant_router::login_url;
pub use link_assistant_router::translation_core;

#[path = "../../rust/src/logging/redaction.rs"]
pub(crate) mod redaction;
mod logging {
    pub(crate) use crate::redaction;
}
#[path = "../../rust/src/operational_log.rs"]
mod operational_log;
