//! `GET /api/health`: salud del backend (ADR §5, corrección C13).
//!
//! Es profundo: incluye un ping a Atlas y responde `503` si la base cae.
//! Sirve también para comprobar que el backend despertó tras el sueño de
//! Render (ADR §4).
//!
//! - 200 `{ "status": "ok", "database": "connected" }` cuando Atlas responde.
//! - 503 `{ "status": "error", "database": "unavailable" }` cuando no hay
//!   cliente de MongoDB (sin `MONGODB_URI`) o el ping falla o agota el tiempo.

use std::time::Duration;

use axum::{extract::State, http::StatusCode, Json};
use serde_json::{json, Value};
use tokio::time::timeout;

use crate::state::AppState;

pub async fn handler(State(state): State<AppState>) -> (StatusCode, Json<Value>) {
    match &state.mongo {
        None => (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "status": "error", "database": "unavailable" })),
        ),
        Some(client) => {
            let admin = client.database("admin");
            let ping = admin.run_command(mongodb::bson::doc! { "ping": 1 });
            match timeout(Duration::from_secs(5), ping).await {
                Ok(Ok(_)) => (
                    StatusCode::OK,
                    Json(json!({ "status": "ok", "database": "connected" })),
                ),
                _ => (
                    StatusCode::SERVICE_UNAVAILABLE,
                    Json(json!({ "status": "error", "database": "unavailable" })),
                ),
            }
        }
    }
}
