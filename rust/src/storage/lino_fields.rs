//! Typed accessors over the fields of a decoded Links Notation record.
//!
//! Split from `associative.rs` to keep that file within the repository's
//! 1000-line limit.

use lino_objects_codec::LinoValue;

pub(super) fn object_field<'a>(
    value: &'a LinoValue,
    key: &str,
    context: &str,
) -> Result<&'a LinoValue, String> {
    optional_object_field(value, key, context)?.ok_or_else(|| format!("{context} is missing {key}"))
}

fn optional_object_field<'a>(
    value: &'a LinoValue,
    key: &str,
    context: &str,
) -> Result<Option<&'a LinoValue>, String> {
    let LinoValue::Object(fields) = value else {
        return Err(format!("{context} must be an object"));
    };
    Ok(fields
        .iter()
        .find_map(|(field, value)| (field == key).then_some(value)))
}

pub(super) fn expect_string_field<'a>(
    value: &'a LinoValue,
    key: &str,
    context: &str,
) -> Result<&'a str, String> {
    match object_field(value, key, context)? {
        LinoValue::String(value) => Ok(value),
        _ => Err(format!("{context}.{key} must be a string")),
    }
}

pub(super) fn expect_i64_field(value: &LinoValue, key: &str, context: &str) -> Result<i64, String> {
    match object_field(value, key, context)? {
        LinoValue::Int(value) => Ok(*value),
        _ => Err(format!("{context}.{key} must be an integer")),
    }
}

pub(super) fn expect_bool_field(
    value: &LinoValue,
    key: &str,
    context: &str,
) -> Result<bool, String> {
    match object_field(value, key, context)? {
        LinoValue::Bool(value) => Ok(*value),
        _ => Err(format!("{context}.{key} must be a boolean")),
    }
}

pub(super) fn optional_bool_field(
    value: &LinoValue,
    key: &str,
    context: &str,
) -> Result<Option<bool>, String> {
    match optional_object_field(value, key, context)? {
        None => Ok(None),
        Some(LinoValue::Bool(value)) => Ok(Some(*value)),
        _ => Err(format!("{context}.{key} must be a boolean")),
    }
}

pub(super) fn expect_u64_field(value: &LinoValue, key: &str, context: &str) -> Result<u64, String> {
    expect_string_field(value, key, context)?
        .parse()
        .map_err(|error| format!("{context}.{key} is invalid: {error}"))
}

/// Split a repository allow-list; empty remains unrestricted for old stores
/// (issue #262).
pub(super) fn split_repository_list(joined: &str) -> Vec<String> {
    joined
        .split(',')
        .map(str::trim)
        .filter(|entry| !entry.is_empty())
        .map(str::to_string)
        .collect()
}

pub(super) fn optional_string_field(
    value: &LinoValue,
    key: &str,
    context: &str,
) -> Result<Option<String>, String> {
    match optional_object_field(value, key, context)? {
        None | Some(LinoValue::Null) => Ok(None),
        Some(LinoValue::String(value)) => Ok(Some(value.clone())),
        _ => Err(format!("{context}.{key} must be a string or null")),
    }
}

pub(super) fn optional_u64_field(
    value: &LinoValue,
    key: &str,
    context: &str,
) -> Result<Option<u64>, String> {
    let LinoValue::Object(fields) = value else {
        return Err(format!("{context} must be an object"));
    };
    let Some(value) = fields
        .iter()
        .find_map(|(field, value)| (field == key).then_some(value))
    else {
        return Ok(None);
    };
    match value {
        LinoValue::Null => Ok(None),
        LinoValue::String(value) => value
            .parse()
            .map(Some)
            .map_err(|error| format!("{context}.{key} is invalid: {error}")),
        _ => Err(format!("{context}.{key} must be a string or null")),
    }
}

pub(super) fn optional_i64_string_field(
    value: &LinoValue,
    key: &str,
    context: &str,
) -> Result<Option<i64>, String> {
    let LinoValue::Object(fields) = value else {
        return Err(format!("{context} must be an object"));
    };
    let Some(value) = fields
        .iter()
        .find_map(|(field, value)| (field == key).then_some(value))
    else {
        return Ok(None);
    };
    match value {
        LinoValue::Null => Ok(None),
        LinoValue::String(value) => value
            .parse()
            .map(Some)
            .map_err(|error| format!("{context}.{key} is invalid: {error}")),
        _ => Err(format!("{context}.{key} must be a string or null")),
    }
}
