//! `GET /api/level-up-exam?level=…` (ADR §5, §9.3, §10 paso 7; RF-08).
//!
//! El examen de subida de nivel: las 5 preguntas fijas y curadas del
//! nivel indicado (A1, A2 o B1; B2 no tiene examen porque es el nivel más
//! alto). Las preguntas viven en el documento de `placement`, campo
//! `level_up_exams`, y son distintas de las de la prueba de nivel. Se
//! devuelve el array directo de 5 preguntas (ADR §5, C10); el frontend
//! puntúa el examen (≥80% aprueba) y actualiza localStorage; no hay
//! endpoint de envío y no consume cuota de Gemini.
//!
//! - `level` ausente o no válido: 400 `bad_request` (B2 se rechaza con
//!   un mensaje que lo dice).
//! - Sin cliente de MongoDB: 500 `internal`, como `GET /api/placement`.
//! - Documento o juego de examen ausente: 404 `not_found`.
//! - Resguardo de contenido (ADR §3): 120 llamadas/minuto por IP.

use axum::{
    extract::{Query, State},
    Json,
};
use serde::Deserialize;
use serde_json::Value;
use tracing::error;

use crate::error::ApiError;
use crate::ratelimit::client_ip;
use crate::state::AppState;

#[derive(Debug, Deserialize)]
pub struct LevelUpExamQuery {
    pub level: Option<String>,
}

pub async fn handler(
    State(state): State<AppState>,
    axum::extract::ConnectInfo(peer): axum::extract::ConnectInfo<std::net::SocketAddr>,
    headers: axum::http::header::HeaderMap,
    Query(query): Query<LevelUpExamQuery>,
) -> Result<Json<Value>, ApiError> {
    let ip = client_ip(&headers, Some(peer));
    state
        .rate_limiter
        .check_content_guard(&ip)
        .map_err(|retry_after| {
            ApiError::rate_limit_minute("demasiadas peticiones, espera un momento")
                .with_retry_after(retry_after)
        })?;
    let level = query.level.as_deref().unwrap_or("").trim();
    if level.is_empty() {
        return Err(ApiError::bad_request(
            "falta el parámetro level (A1, A2 o B1)",
        ));
    }
    if level == "B2" {
        return Err(ApiError::bad_request(
            "B2 no tiene examen de subida: es el nivel más alto",
        ));
    }
    if !["A1", "A2", "B1"].contains(&level) {
        return Err(ApiError::bad_request("nivel no válido"));
    }
    let Some(client) = &state.mongo else {
        return Err(ApiError::internal(
            "la base de datos no está configurada",
        ));
    };
    let db = client.database(&state.database_name);
    let doc = db
        .collection::<mongodb::bson::Document>("placement")
        .find_one(mongodb::bson::doc! { "id": "placement-a1-b2" })
        .await
        .map_err(|e| {
            error!("GET /api/level-up-exam: no se pudo leer la prueba: {e}");
            ApiError::internal("no se pudo leer el examen de subida")
        })?
        .ok_or_else(|| ApiError::not_found("prueba de nivel no encontrada"))?;
    let exams = doc
        .get("level_up_exams")
        .and_then(|v| v.as_document())
        .ok_or_else(|| ApiError::not_found("exámenes de subida no encontrados"))?;
    let questions = exams
        .get(level)
        .cloned()
        .ok_or_else(|| ApiError::not_found("examen de subida no encontrado"))?;
    serde_json::to_value(&questions)
        .map(Json)
        .map_err(|e| {
            error!("GET /api/level-up-exam: no se pudo serializar el examen: {e}");
            ApiError::internal("no se pudo leer el examen de subida")
        })
}
