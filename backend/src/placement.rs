//! `GET /api/placement`: la prueba de nivel fija (ADR §5, §9.3; RF-01).
//!
//! Sirve el documento `placement-a1-b2` de la colección `placement` tal
//! como lo dejó el seed (20 preguntas, 5 por nivel, orden ascendente, con
//! el campo `scoring` y los 3 juegos de exámenes de subida). Es el recurso
//! directo, sin envoltorio (ADR §5, C10): el frontend aplica la regla de
//! asignación del campo `scoring` (ADR §10 paso 1).
//!
//! - Sin cliente de MongoDB (sin `MONGODB_URI`): 500 `internal`, porque la
//!   base no está configurada; el catálogo del ADR no tiene un código para
//!   «base no disponible» y no se inventa ninguno.
//! - Documento ausente (base sin sembrar): 404 `not_found`.
//! - Resguardo de contenido (ADR §3): 120 llamadas/minuto por IP.
//! - El `_id` de MongoDB se quita: el cliente no lo necesita y el esquema
//!   del ADR §9.3 no lo trae.

use axum::{extract::State, Json};
use tracing::error;

use crate::error::ApiError;
use crate::ratelimit::client_ip;
use crate::state::AppState;

/// Id del documento de la prueba de nivel (ADR §9.3; `content/placement.json`).
const PLACEMENT_ID: &str = "placement-a1-b2";

pub async fn handler(
    State(state): State<AppState>,
    axum::extract::ConnectInfo(peer): axum::extract::ConnectInfo<std::net::SocketAddr>,
    headers: axum::http::header::HeaderMap,
) -> Result<Json<serde_json::Value>, ApiError> {
    let ip = client_ip(&headers, Some(peer));
    state
        .rate_limiter
        .check_content_guard(&ip)
        .map_err(|retry_after| {
            ApiError::rate_limit_minute("demasiadas peticiones, espera un momento")
                .with_retry_after(retry_after)
        })?;
    let Some(client) = &state.mongo else {
        return Err(ApiError::internal(
            "la base de datos no está configurada",
        ));
    };
    let db = client.database(&state.database_name);
    let doc = db
        .collection::<mongodb::bson::Document>("placement")
        .find_one(mongodb::bson::doc! { "id": PLACEMENT_ID })
        .await;
    let mut doc = match doc {
        Ok(Some(doc)) => doc,
        Ok(None) => {
            return Err(ApiError::not_found("prueba de nivel no encontrada"));
        }
        Err(e) => {
            // El detalle del error queda en el registro del servidor; al
            // cliente solo le llega el mensaje genérico (ADR §11: no se
            // filtran detalles internos).
            error!("GET /api/placement: no se pudo leer la prueba: {e}");
            return Err(ApiError::internal(
                "no se pudo leer la prueba de nivel",
            ));
        }
    };
    doc.remove("_id");
    serde_json::to_value(&doc)
        .map(Json)
        .map_err(|e| {
            error!("GET /api/placement: no se pudo serializar el documento: {e}");
            ApiError::internal("no se pudo leer la prueba de nivel")
        })
}
