//! Local Discord IPC only. Adapted from Yorumi's MIT presence integration.
use crate::state::AppState;
use discord_rich_presence::{activity, DiscordIpc, DiscordIpcClient};
use ruvie_core::{
    db::Database,
    error::{ApiError, CoreError},
};
use serde::Deserialize;
use std::sync::{Arc, Mutex};
use tauri::State;
#[derive(Default)]
struct ClientSlot {
    client: Option<DiscordIpcClient>,
    application_id: String,
}
#[derive(Default, Clone)]
pub struct DiscordState(Arc<Mutex<ClientSlot>>);
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Presence {
    title: String,
    kind: String,
    state: String,
    cover: Option<String>,
    started_at: Option<i64>,
}
fn text(value: &str) -> String {
    value
        .chars()
        .filter(|c| !c.is_control())
        .scan(0usize, |bytes, c| {
            *bytes += c.len_utf8();
            Some((*bytes, c))
        })
        .take_while(|(bytes, _)| *bytes <= 120)
        .map(|(_, c)| c)
        .collect()
}
pub fn valid_application_id(id: &str) -> bool {
    (17..=22).contains(&id.len()) && id.bytes().all(|c| c.is_ascii_digit())
}
fn ready_response(opcode: u32, value: &serde_json::Value) -> bool {
    opcode == 1 && value["evt"] == "READY"
}
fn connect_checked(client: &mut DiscordIpcClient, id: &str) -> &'static str {
    if client.connect_ipc().is_err() {
        return "not_running";
    }
    if client
        .send(serde_json::json!({"v":1,"client_id":id}), 0)
        .is_err()
    {
        return "not_running";
    }
    match client.recv() {
        Ok((op, value)) if ready_response(op, &value) => "connected",
        _ => "rejected",
    }
}
fn send(db: &Database, state: &DiscordState, input: Option<Presence>) -> Result<String, CoreError> {
    let mut slot = state
        .0
        .lock()
        .map_err(|_| CoreError::Internal("Discord connection unavailable".into()))?;
    let settings = db.get_settings()?;
    if input.is_none() || !settings.discord_presence_enabled || settings.incognito_mode {
        if let Some(mut client) = slot.client.take() {
            let _ = client.clear_activity();
            let _ = client.close();
        }
        return Ok("inactive".into());
    }
    let id = settings.discord_application_id.trim();
    if !valid_application_id(id) {
        return Ok("needs_setup".into());
    }
    if slot.application_id != id {
        if let Some(mut old) = slot.client.take() {
            let _ = old.clear_activity();
            let _ = old.close();
        }
        slot.application_id = id.into();
    }
    if slot.client.is_none() {
        let mut client = DiscordIpcClient::new(id);
        let connected = connect_checked(&mut client, id);
        if connected != "connected" {
            return Ok(connected.into());
        }
        slot.client = Some(client);
    }
    let p = input.unwrap();
    let details = text(&format!(
        "{} {}",
        if p.kind == "reading" {
            "Reading"
        } else {
            "Watching"
        },
        p.title
    ));
    let status = text(&p.state);
    let mut act = activity::Activity::new()
        .activity_type(activity::ActivityType::Watching)
        .details(&details)
        .state(&status);
    if let Some(cover) = p.cover.as_deref().filter(|cover| {
        url::Url::parse(cover).is_ok_and(|u| {
            u.scheme() == "https"
                && matches!(u.host_str(), Some("s4.anilist.co" | "image.tmdb.org"))
        })
    }) {
        act = act.assets(
            activity::Assets::new()
                .large_image(cover)
                .large_text(text(&p.title)),
        );
    }
    if let Some(start) = p.started_at.filter(|v| *v > 0) {
        act = act.timestamps(activity::Timestamps::new().start(start));
    }
    let client = slot.client.as_mut().unwrap();
    let accepted = client.set_activity(act).is_ok()
        && client
            .recv()
            .is_ok_and(|(op, value)| op == 1 && value["evt"] != "ERROR");
    if !accepted {
        slot.client = None;
        return Ok("not_running".into());
    }
    Ok("connected".into())
}
#[tauri::command]
pub async fn discord_presence(
    input: Option<Presence>,
    state: State<'_, AppState>,
    discord: State<'_, DiscordState>,
) -> Result<String, ApiError> {
    let db = state.db.clone();
    let discord = discord.inner().clone();
    tauri::async_runtime::spawn_blocking(move || send(&db, &discord, input))
        .await
        .map_err(|_| CoreError::Internal("Discord worker unavailable".into()))?
        .map_err(ApiError::from)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_ids_and_utf8_limits() {
        assert!(ready_response(1, &serde_json::json!({"evt":"READY"})));
        assert!(!ready_response(2, &serde_json::json!({"evt":"ERROR"})));
        assert!(valid_application_id("123456789012345678"));
        assert!(!valid_application_id("not-a-token"));
        assert!(!valid_application_id("123/45678901234567"));
        let clipped = text(&"猫".repeat(100));
        assert_eq!(clipped.len(), 120);
        assert_eq!(text("Hello\nworld"), "Helloworld");
    }
}

pub fn clear(state: &DiscordState) {
    if let Ok(mut slot) = state.0.lock() {
        if let Some(mut client) = slot.client.take() {
            let _ = client.clear_activity();
            let _ = client.close();
        }
    }
}

#[cfg(test)]
mod privacy_tests {
    use super::*;
    #[test]
    fn private_and_disabled_sessions_never_connect_to_discord() {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::open(dir.path().join("privacy.db")).unwrap();
        let state = DiscordState::default();
        let input = || {
            Some(Presence {
                title: "Private title".into(),
                kind: "watching".into(),
                state: "Playing".into(),
                cover: None,
                started_at: None,
            })
        };
        assert_eq!(send(&db, &state, input()).unwrap(), "inactive");
        let mut settings = db.get_settings().unwrap();
        settings.discord_presence_enabled = true;
        settings.incognito_mode = true;
        db.update_settings(&settings).unwrap();
        assert_eq!(send(&db, &state, input()).unwrap(), "inactive");
        assert!(state.0.lock().unwrap().client.is_none());
    }
}

/// Checks the local Discord handshake without publishing a title or any activity.
#[tauri::command]
pub async fn discord_probe(state: State<'_, AppState>) -> Result<String, ApiError> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<String, CoreError> {
        let settings = db.get_settings()?;
        if settings.incognito_mode {
            return Ok("inactive".into());
        }
        let id = settings.discord_application_id.trim();
        if !valid_application_id(id) {
            return Ok("needs_setup".into());
        }
        let mut client = DiscordIpcClient::new(id);
        let connected = connect_checked(&mut client, id);
        let _ = client.close();
        Ok(connected.into())
    })
    .await
    .map_err(|_| CoreError::Internal("Discord worker unavailable".into()))?
    .map_err(ApiError::from)
}
