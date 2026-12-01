//! The dual-write [`TokenStore`] used to mirror one store into another.
//!
//! Split from `storage.rs` to keep that file within the repository's
//! 1000-line limit.

use std::collections::HashMap;
use std::sync::Arc;

use super::{RecordUpdate, RequestAdmission, StorageError, TokenRecord, TokenStore};

/// Dual-write store: every mutation goes to *both* primary and secondary;
/// reads consult the primary first, falling back to the secondary on miss.
///
/// Used for [`crate::config::StoragePolicy::Both`] so the text and binary files stay in
/// sync. The configured order is `text` (primary) → `binary` (secondary).
pub struct DualTokenStore {
    pub primary: Arc<dyn TokenStore>,
    pub secondary: Arc<dyn TokenStore>,
}

impl TokenStore for DualTokenStore {
    fn list(&self) -> Result<Vec<TokenRecord>, StorageError> {
        let mut by_id: HashMap<String, TokenRecord> = HashMap::new();
        for rec in self.primary.list()? {
            by_id.insert(rec.id.clone(), rec);
        }
        for rec in self.secondary.list()? {
            by_id.entry(rec.id.clone()).or_insert(rec);
        }
        Ok(by_id.into_values().collect())
    }

    fn get(&self, id: &str) -> Result<Option<TokenRecord>, StorageError> {
        if let Some(rec) = self.primary.get(id)? {
            return Ok(Some(rec));
        }
        self.secondary.get(id)
    }

    fn put(&self, record: TokenRecord) -> Result<(), StorageError> {
        self.primary.put(record.clone())?;
        self.secondary.put(record)?;
        Ok(())
    }

    fn delete(&self, id: &str) -> Result<bool, StorageError> {
        let a = self.primary.delete(id)?;
        let b = self.secondary.delete(id)?;
        Ok(a || b)
    }

    fn try_consume_request(&self, id: &str) -> Result<bool, StorageError> {
        if !self.primary.try_consume_request(id)? {
            return Ok(false);
        }
        self.secondary.try_consume_request(id)
    }

    fn try_admit_request_reserving(
        &self,
        id: &str,
        now: i64,
        reserve: u64,
    ) -> Result<RequestAdmission, StorageError> {
        let admission = self.primary.try_admit_request_reserving(id, now, reserve)?;
        if admission != RequestAdmission::Admitted {
            return Ok(admission);
        }
        self.secondary.try_admit_request_reserving(id, now, reserve)
    }

    fn record_token_usage(&self, id: &str, tokens: u64) -> Result<(), StorageError> {
        self.primary.record_token_usage(id, tokens)?;
        self.secondary.record_token_usage(id, tokens)
    }

    fn settle_token_usage(&self, id: &str, reserved: u64, actual: u64) -> Result<(), StorageError> {
        self.primary.settle_token_usage(id, reserved, actual)?;
        self.secondary.settle_token_usage(id, reserved, actual)
    }

    /// Decide on the primary's copy and mirror the result into the secondary,
    /// so the operation (and whatever it records about its decision) runs once.
    /// A record only the secondary holds is updated there.
    fn update_record(&self, id: &str, operation: RecordUpdate<'_>) -> Result<(), StorageError> {
        let mut present = false;
        let mut mirrored = None;
        self.primary
            .update_record(id, &mut |record: Option<&mut TokenRecord>| {
                let Some(record) = record else {
                    return false;
                };
                present = true;
                let changed = operation(Some(&mut *record));
                if changed {
                    mirrored = Some(record.clone());
                }
                changed
            })?;
        if !present {
            return self.secondary.update_record(id, operation);
        }
        match mirrored {
            Some(record) => self.secondary.put(record),
            None => Ok(()),
        }
    }

    fn renew_run_lease(
        &self,
        id: &str,
        now: i64,
        ttl_seconds: i64,
    ) -> Result<Option<i64>, StorageError> {
        let primary = self.primary.renew_run_lease(id, now, ttl_seconds)?;
        let secondary = self.secondary.renew_run_lease(id, now, ttl_seconds)?;
        Ok(primary.or(secondary))
    }
}
