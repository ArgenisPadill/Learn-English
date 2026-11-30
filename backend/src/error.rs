//! Catálogo mínimo de errores de la API (ADR §5, corrección C10).
//!
//! Forma de las respuestas de error:
//! `{ "error": { "code": "...", "message": "..." } }`
//! con el código HTTP correspondiente. El frontend distingue el `429` diario
//! del por minuto por el `code` (el `Retry-After` solo da el tiempo).
//!
//! El catálogo es mínimo: los cinco códigos del ADR más `internal` (500)
//! para fallos inesperados. No se inventan más códigos sin enmendar el ADR.

use axum::{
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    RateLimitDaily,
    RateLimitMinute,
    AiUnavailable,
    BadRequest,
    NotFound,
    Internal,
}

impl ErrorCode {
    pub fn status(&self) -> StatusCode {
        match self {
            ErrorCode::RateLimitDaily | ErrorCode::RateLimitMinute => {
                StatusCode::TOO_MANY_REQUESTS
            }
            ErrorCode::AiUnavailable => StatusCode::SERVICE_UNAVAILABLE,
            ErrorCode::BadRequest => StatusCode::BAD_REQUEST,
            ErrorCode::NotFound => StatusCode::NOT_FOUND,
            ErrorCode::Internal => StatusCode::INTERNAL_SERVER_ERROR,
        }
    }
}

#[derive(Debug)]
pub struct ApiError {
    pub code: ErrorCode,
    pub message: String,
    /// Segundos para `Retry-After` (solo en los 429 de rate limit, ADR §3).
    pub retry_after_secs: Option<u64>,
}

// Constructores del catálogo (ADR §5/C10). En el paso 1 solo se usa
// `not_found` (fallback del router); el resto lo usan los endpoints de los
// pasos 2 y 3 (rate limit, IA, validación).
#[allow(dead_code)]
impl ApiError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            retry_after_secs: None,
        }
    }

    /// Añade el `Retry-After` (en segundos) a un error 429.
    pub fn with_retry_after(mut self, secs: u64) -> Self {
        self.retry_after_secs = Some(secs);
        self
    }

    pub fn bad_request(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::BadRequest, message)
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::NotFound, message)
    }

    pub fn ai_unavailable(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::AiUnavailable, message)
    }

    pub fn rate_limit_daily(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::RateLimitDaily, message)
    }

    pub fn rate_limit_minute(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::RateLimitMinute, message)
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::Internal, message)
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let status = self.code.status();
        let body = serde_json::json!({
            "error": {
                "code": self.code,
                "message": self.message,
            }
        });
        let mut response = (status, Json(body)).into_response();
        if let Some(secs) = self.retry_after_secs {
            if let Ok(value) = axum::http::HeaderValue::from_str(&secs.to_string()) {
                response
                    .headers_mut()
                    .insert(axum::http::header::RETRY_AFTER, value);
            }
        }
        response
    }
}

/// Respuesta para cualquier ruta que no existe: 404 con el catálogo.
pub async fn not_found_handler() -> ApiError {
    ApiError::not_found("ruta no encontrada")
}
