//! A fixed origin per provider. Neither the child nor a cache entry supplies a URL.
use std::collections::HashSet;
use std::fs::{self, OpenOptions};
use std::path::Path;
use std::time::{Duration, UNIX_EPOCH};

use reqwest::{Client, RequestBuilder, Response};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest as _, Sha256};

use super::AnyError;

const WEEK: u64 = 7 * 24 * 60 * 60;

#[derive(Clone)]
pub(super) struct Provider {
    pub name: &'static str,
    pub base: String,
    pub key: Option<String>,
}

pub(super) struct Route {
    pub provider: Provider,
    pub model: String,
    pub id: String,
}

#[derive(Deserialize, Serialize)]
struct Cached {
    at: u64,
    id: Option<String>,
    #[serde(default)]
    ids: Option<Vec<String>>,
}

pub(super) fn enabled() -> bool {
    !["GITHUB_ACTIONS", "CI"].iter().any(|key| {
        std::env::var_os(key).is_some() || crate::operation_context::var_os(key).is_some()
    }) && !crate::operation_context::var("ROUTER_FREE_PROVIDERS").is_ok_and(|v| v == "0")
}

fn providers(text_only: bool) -> Vec<Provider> {
    let mut list = vec![
        Provider {
            name: "kilo",
            base: "https://api.kilo.ai/api/gateway".into(),
            key: None,
        },
        Provider {
            name: "kilocode",
            base: "https://api.kilo.ai/api/openrouter".into(),
            key: Some("anonymous".into()),
        },
        Provider {
            name: "naga-ac",
            base: "https://api.naga.ac/v1".into(),
            key: crate::operation_context::var("ROUTER_FREE_NAGAAI_KEY")
                .ok()
                .map(|key| key.trim().to_owned())
                .filter(|key| !key.is_empty()),
        },
    ];
    for &(name, base) in crate::operation_context::KEYED_GATEWAYS {
        let variable = format!("ROUTER_FREE_{}_KEY", name.to_ascii_uppercase());
        if let Ok(key) = crate::operation_context::var(variable)
            && !key.trim().is_empty()
        {
            list.push(Provider {
                name,
                base: base.into(),
                key: Some(key.trim().to_owned()),
            });
        }
    }
    list.push(Provider {
        name: "llm7",
        base: "https://api.llm7.io/v1".into(),
        key: None,
    });
    if text_only {
        list.push(Provider {
            name: "aihorde",
            base: "https://oai.aihorde.net/v1".into(),
            key: Some("0000000000".into()),
        });
    }
    list
}

pub(super) fn transport() -> Result<Client, reqwest::Error> {
    Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(180))
        .build()
}

pub(super) async fn read_json(mut response: Response, limit: usize) -> Result<Value, AnyError> {
    if !response.status().is_success() {
        return Err(format!("upstream returned HTTP {}", response.status()).into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await? {
        if chunk.len() > limit - bytes.len() {
            return Err("upstream response too large".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(serde_json::from_slice(&bytes)?)
}

impl Provider {
    fn authorize(&self, request: RequestBuilder) -> RequestBuilder {
        let request = if self.name == "kilocode" {
            request.header("X-KILOCODE-EDITORNAME", "Link.Assistant.Router")
        } else {
            request
        };
        match &self.key {
            Some(key) => request.bearer_auth(key),
            None => request,
        }
    }

    pub(super) fn chat(&self, client: &Client, body: &Value) -> RequestBuilder {
        self.authorize(client.post(format!("{}/chat/completions", self.base)))
            .json(body)
    }

    fn eligible(&self, id: &str) -> bool {
        id.len() <= 200
            && id.as_bytes().first().is_some_and(u8::is_ascii_alphanumeric)
            && id
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"_.:/-".contains(&c))
            && !id.contains("..")
            && (matches!(self.name, "llm7" | "aihorde" | "kilocode" | "gonkabroker")
                || id.ends_with(":free")
                || (matches!(self.name, "openrouter" | "kilo") && id == "openrouter/free")
                || (self.name == "kilo" && id == "kilo-auto/free")
                || (self.name == "mixlayer" && id.ends_with("-free"))
                || (self.name == "orcarouter"
                    && (id == "orcarouter/free" || id.ends_with("-free"))))
    }

    fn free_price(&self, row: &Value) -> bool {
        let id = row["id"].as_str().unwrap_or_default();
        let unmarked_kilo = self.name == "kilocode"
            && !id.ends_with(":free")
            && !matches!(id, "kilo-auto/free" | "openrouter/free");
        if unmarked_kilo && row["isFree"] != true {
            return false;
        }
        let require_prices = unmarked_kilo || matches!(self.name, "llm7" | "gonkabroker");
        let zero = |field: &str| {
            let price = &row["pricing"][field];
            if price.is_null() {
                return !require_prices || !matches!(field, "prompt" | "completion");
            }
            price.as_f64() == Some(0.0)
                || price.as_str().is_some_and(|text| {
                    text == "0"
                        || text.strip_prefix("0.").is_some_and(|digits| {
                            !digits.is_empty() && digits.bytes().all(|c| c == b'0')
                        })
                })
        };
        row["isFree"] != false
            && row["is_free"] != false
            && ["prompt", "completion", "request", "input", "output"]
                .into_iter()
                .all(zero)
    }

    async fn probe(&self, client: &Client) -> Result<Vec<String>, AnyError> {
        let response = self
            .authorize(client.get(format!("{}/models", self.base)))
            .timeout(Duration::from_secs(10))
            .send()
            .await?;
        let catalog = read_json(response, 8 << 20).await?;
        let rows = catalog["data"].as_array().ok_or("missing model list")?;
        let mut seen = HashSet::new();
        let mut excluded = HashSet::new();
        let mut candidates = Vec::new();
        for row in rows {
            let Some(id) = row["id"].as_str().filter(|id| self.eligible(id)) else {
                continue;
            };
            if !self.free_price(row) {
                excluded.insert(id);
            } else if seen.insert(id) {
                candidates.push(id);
            }
        }
        candidates.retain(|id| !excluded.contains(id));
        candidates.sort_by_key(|id| match *id {
            "kilo-auto/free" => 0,
            "openrouter/free" | "orcarouter/free" => 1,
            _ => 2,
        });
        let mut ids = Vec::new();
        let deadline = tokio::time::Instant::now() + Duration::from_secs(120);
        for id in candidates {
            // Keep previous successes on quota or transport failure. Never
            // retry the same prompt or fan out concurrent requests to a pool.
            match tokio::time::timeout_at(deadline, self.check_model(client, id)).await {
                Ok(Ok(true)) => ids.push(id.to_owned()),
                Ok(Ok(false)) => {}
                Ok(Err(error)) => {
                    crate::logging::event(format_args!(
                        "free_provider={} stopped: {error}",
                        self.name
                    ));
                    break;
                }
                Err(_) => {
                    crate::logging::event(format_args!("free_provider={} timeout", self.name));
                    break;
                }
            }
        }
        Ok(ids)
    }

    async fn check_model(&self, client: &Client, id: &str) -> Result<bool, AnyError> {
        let horde = self.name == "aihorde";
        let mut body = json!({
            "model": id, "messages": [{"role":"user","content":"hi"}],
            "max_tokens": if horde { 16 } else { 1 }
        });
        if !horde {
            body["stream"] = json!(false);
        }
        let response = self
            .chat(client, &body)
            .timeout(Duration::from_secs(if horde { 120 } else { 20 }))
            .send()
            .await?;
        if matches!(response.status().as_u16(), 400 | 403 | 404 | 422) {
            return Ok(false);
        }
        let reply = read_json(response, 64 << 10).await?;
        let message = &reply["choices"][0]["message"];
        if !reply["error"].is_null()
            || message["role"] != "assistant"
            || !["content", "reasoning", "reasoning_content"]
                .iter()
                .any(|key| {
                    message[*key]
                        .as_str()
                        .is_some_and(|text| !text.trim().is_empty())
                })
        {
            return Ok(false);
        }
        Ok(true)
    }

    pub(super) async fn cached(
        &self,
        root: &Path,
        client: &Client,
    ) -> Result<Vec<String>, AnyError> {
        let scope = Sha256::digest(self.key.as_deref().unwrap_or_default().as_bytes());
        let path = root.join(format!("{}-{}.json", self.name, hex::encode(scope)));
        let lock_path = path.with_extension("lock");
        let _lock = tokio::task::spawn_blocking(move || -> std::io::Result<_> {
            let file = OpenOptions::new()
                .create(true)
                .truncate(false)
                .read(true)
                .write(true)
                .open(lock_path)?;
            file.lock()?;
            Ok(file)
        })
        .await??;
        // A second launcher can finish probing this provider while we are
        // waiting on another one. Compare against the clock under the lock.
        let now = crate::operation_context::system_time()
            .duration_since(UNIX_EPOCH)?
            .as_secs();
        if let Ok(bytes) = fs::read(&path)
            && let Ok(saved) = serde_json::from_slice::<Cached>(&bytes)
            && now.checked_sub(saved.at).is_some_and(|age| age < WEEK)
        {
            crate::logging::event(format_args!("free_provider={} cache=hit", self.name));
            let mut ids = saved.ids.unwrap_or_else(|| saved.id.into_iter().collect());
            let mut seen = HashSet::new();
            ids.retain(|id| self.eligible(id) && seen.insert(id.clone()));
            return Ok(ids);
        }
        // Reserve before spending even a single token. A killed launcher or
        // failed cache update must not cause another process to repeat the probe.
        let save = |ids: &[String]| -> std::io::Result<()> {
            let record = Cached {
                at: now,
                id: ids.first().cloned(),
                ids: Some(ids.to_vec()),
            };
            crate::durable_file::atomic_write_owner_only(&path, &serde_json::to_vec(&record)?)
        };
        save(&[])?;
        match self.probe(client).await {
            Ok(ids) => {
                save(&ids)?;
                crate::logging::event(format_args!(
                    "free_provider={} available_models={}",
                    self.name,
                    ids.len()
                ));
                Ok(ids)
            }
            Err(error) => {
                crate::logging::event(format_args!(
                    "free_provider={} unavailable: {error}",
                    self.name
                ));
                Ok(Vec::new())
            }
        }
    }

    fn selector(&self, model: &str, index: usize) -> String {
        if index == 0 {
            return format!("{}-free", self.name);
        }
        // Slashes and colons delimit Gemini paths. Disambiguate names that
        // collapse to the same readable slug, including truncated names.
        let mut slug = model.strip_suffix(":free").unwrap_or(model).to_owned();
        slug.truncate(48);
        let slug = slug.replace(|c: char| !c.is_ascii_alphanumeric(), "-");
        let suffix = hex::encode(&Sha256::digest(model.as_bytes())[..6]);
        format!("{}-free-{slug}-{suffix}", self.name)
    }
}

pub(super) async fn discover(client: &Client, text_only: bool) -> Result<Vec<Route>, AnyError> {
    if !enabled() {
        return Ok(Vec::new());
    }
    discover_from(client, providers(text_only)).await
}

async fn discover_from(client: &Client, list: Vec<Provider>) -> Result<Vec<Route>, AnyError> {
    let root =
        crate::env_paths::router_client_config_root()?.join("link-assistant-router/free-providers");
    fs::create_dir_all(&root)?;
    super::super::set_directory_owner_only(&root)?;
    let mut routes = Vec::new();
    for provider in list {
        let models = provider.cached(&root, client).await?;
        for (index, model) in models.into_iter().enumerate() {
            routes.push(Route {
                id: provider.selector(&model, index),
                provider: provider.clone(),
                model,
            });
        }
    }
    Ok(routes)
}

#[cfg(test)]
#[path = "local_provider_tests.rs"]
mod tests;
