//! Endpoint builders shared by clients and the server route contract.

use super::{RouteClass, RouteId, ServiceKind, route_specs};

#[must_use]
pub fn endpoint_base(origin: &str, service: ServiceKind) -> String {
    format!(
        "{}{}",
        origin.trim_end_matches('/'),
        service_base_path(service)
    )
}

#[must_use]
pub const fn service_base_path(service: ServiceKind) -> &'static str {
    match service {
        ServiceKind::Anthropic => "/api/services/anthropic",
        ServiceKind::OpenAi => "/api/services/openai/v1",
        ServiceKind::Codex => "/api/services/codex/v1",
        ServiceKind::Qwen => "/api/services/qwen/v1",
        ServiceKind::Gemini => "/api/services/gemini",
        ServiceKind::Vertex => "/api/services/vertex/v1",
        ServiceKind::Bedrock => "/api/services/bedrock",
        ServiceKind::GitHub => "/api/services/github/api/v3",
        ServiceKind::Git => "/api/services/github/git",
        ServiceKind::ActivityPub => "/api/services/activitypub",
    }
}

#[must_use]
pub fn management_endpoint(origin: &str, id: RouteId) -> String {
    let template = route_specs()
        .iter()
        .find(|spec| spec.id == id && spec.class == RouteClass::Management)
        .map(|spec| spec.template)
        .expect("management endpoint requested for a non-management route");
    assert!(
        !template.contains('{'),
        "parameterized management endpoints require explicit substitution"
    );
    format!("{}{}", origin.trim_end_matches('/'), template)
}
