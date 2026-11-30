//! `POST /api/ai/chat` y `POST /api/lessons/generate` (ADR §5, §10.1, §11).
//!
//! El backend es el único que habla con Gemini (RF-22). Los dos
//! endpoints pasan por el mismo resguardo, en este orden (ADR §3):
//!
//! 1. Sin clave (`GEMINI_API_KEY` ausente): 503 `ai_unavailable`, sin
//!    tocar la red ni el contador (ADR §11: el backend arranca igual y
//!    el contenido fijo sigue funcionando).
//! 2. Sin cliente de MongoDB: 500 `internal` (sin contador no se puede
//!    proteger el presupuesto diario).
//! 3. Tope por IP y por minuto (B3) y tope global por minuto: 429
//!    `rate_limit_minute` con `Retry-After`.
//! 4. Tope diario global (C15): incremento atómico en `counters`; 429
//!    `rate_limit_daily` con `Retry-After` hasta la medianoche del
//!    Pacífico. El incremento se hace antes de llamar: una llamada
//!    intentada consume presupuesto.
//! 5. Llamada a Gemini con el modelo fijado (`gemini-3.5-flash-lite`,
//!    ADR §8). Un 429 de Gemini se propaga con su `Retry-After` (C18);
//!    sin reintentos en bucle.
//!
//! Privacidad (ADR §11, decisiones A1/B2): el backend no registra ni
//! persiste cuerpos de petición (en especial estos dos endpoints); los
//! errores no llevan cuerpos. `message` es texto libre del usuario y se
//! envía tal cual a Gemini (riesgo aceptado H6: la app no pide datos
//! personales y muestra el aviso visible).
//!
//! `POST /api/ai/chat` responde `{"reply": "..."}` (el frontend acepta
//! también `{message}` o `{text}`, pero el contrato que manda es
//! `{reply}`). `POST /api/lessons/generate` devuelve un documento de
//! lección §9.1 con `"generated": true` e id con prefijo `gen-`, sin
//! escribir en `lessons` (ADR §10.1).

use std::net::SocketAddr;

use axum::{
    extract::{ConnectInfo, State},
    http::header::HeaderMap,
    Json,
};
use futures::TryStreamExt;
use mongodb::bson::Document;
use serde::Deserialize;
use serde_json::Value;
use tracing::error;

use crate::error::ApiError;
use crate::gemini::{
    render_generate_input, render_tutor_input, GeminiError, MODEL_DEFAULT,
};
use crate::lessons::{
    assign_generated_ids, is_valid_level, next_lesson_number, validate_generated_lesson,
};
use crate::ratelimit::{
    caps_for_model, check_and_increment_daily, client_ip, today_counter_id,
};
use crate::state::AppState;

/// El mensaje del tutor no puede superar este largo: un texto libre sin
/// tope quemaría el presupuesto de tokens de entrada (TPM 250K, §8) con
/// un solo mensaje pegado. 4000 caracteres es generoso para un mensaje
/// de chat y no es una regla de producto (el ADR no fija ninguna).
const MAX_CHAT_MESSAGE_CHARS: usize = 4000;

#[derive(Debug, Deserialize)]
pub struct ChatRequest {
    pub level: String,
    #[serde(default)]
    pub failed_topics: Vec<String>,
    pub message: String,
}

#[derive(Debug, Deserialize)]
pub struct GenerateRequest {
    pub level: String,
    pub context: Value,
}

fn validate_chat(body: &ChatRequest) -> Result<(), ApiError> {
    if !is_valid_level(&body.level) {
        return Err(ApiError::bad_request("nivel no válido"));
    }
    if body.message.trim().is_empty() {
        return Err(ApiError::bad_request("el mensaje no puede estar vacío"));
    }
    if body.message.chars().count() > MAX_CHAT_MESSAGE_CHARS {
        return Err(ApiError::bad_request(
            "el mensaje es demasiado largo (máximo 4000 caracteres)",
        ));
    }
    Ok(())
}

fn validate_generate(body: &GenerateRequest) -> Result<(), ApiError> {
    match body.level.as_str() {
        "A1" => Err(ApiError::bad_request(
            "las lecciones de A1 son fijas; la generación bajo demanda es para A2, B1 y B2",
        )),
        "A2" | "B1" | "B2" => {
            if !body.context.is_object() {
                return Err(ApiError::bad_request(
                    "context debe ser un objeto con el resumen del avance",
                ));
            }
            Ok(())
        }
        _ => Err(ApiError::bad_request("nivel no válido")),
    }
}

/// Traducción de errores de Gemini al catálogo del ADR (§5/C10),
/// según la tabla documentada en `gemini.rs`:
/// - `NoApiKey` → 503 `ai_unavailable`.
/// - `RateLimited` → 429, con el `Retry-After` de Gemini cuando lo trae
///   (C18) y uno propio (60 s) cuando no. El código distingue el diario
///   del por minuto por el tamaño del `Retry-After`: más de una hora
///   es el diario; si no, el por minuto.
/// - `Status` 4xx → 500 `internal` (petición mal formada, error nuestro);
///   5xx → 503 `ai_unavailable`. El cuerpo de Gemini nunca se devuelve.
/// - `Http` / `NoText` / `InvalidJson` → 503 `ai_unavailable` (la
///   generación falló; no se sirve contenido inventado).
fn map_gemini_error(error: GeminiError) -> ApiError {
    match error {
        GeminiError::NoApiKey => {
            ApiError::ai_unavailable("la IA no está disponible ahora mismo")
        }
        GeminiError::RateLimited { retry_after } => {
            let secs = retry_after.unwrap_or(60);
            if secs > 3600 {
                ApiError::rate_limit_daily("límite diario de Gemini alcanzado, vuelve mañana")
                    .with_retry_after(secs)
            } else {
                ApiError::rate_limit_minute("demasiadas llamadas a la IA, espera un momento")
                    .with_retry_after(secs)
            }
        }
        GeminiError::Status { status, .. } => {
            if (400..500).contains(&status) {
                ApiError::internal("la IA devolvió una respuesta no válida")
            } else {
                ApiError::ai_unavailable("la IA no está disponible ahora mismo")
            }
        }
        GeminiError::Http(_) | GeminiError::NoText | GeminiError::InvalidJson(_) => {
            ApiError::ai_unavailable("la IA no está disponible ahora mismo")
        }
        GeminiError::InvalidPrompt(message) => {
            ApiError::internal(format!("prompt inválido: {message}"))
        }
    }
}

/// Resguardo común de los dos endpoints de IA (ADR §3): clave, base,
/// topes por IP y global por minuto, y tope diario atómico en `counters`.
/// Devuelve la IP del cliente (para el registro, sin datos personales).
async fn guard_ai_call(
    state: &AppState,
    headers: &HeaderMap,
    peer: Option<SocketAddr>,
) -> Result<String, ApiError> {
    if !state.gemini.is_configured() {
        return Err(ApiError::ai_unavailable(
            "la IA no está disponible ahora mismo",
        ));
    }
    let Some(client) = &state.mongo else {
        return Err(ApiError::internal(
            "la base de datos no está configurada",
        ));
    };
    let ip = client_ip(headers, peer);
    let (daily_cap, minute_cap) = caps_for_model(MODEL_DEFAULT)
        .expect("el modelo fijado siempre tiene topes");
    state
        .rate_limiter
        .check_minute(&format!("ai:{ip}"), minute_cap)
        .map_err(|retry_after| {
            ApiError::rate_limit_minute("demasiadas llamadas a la IA, espera un momento")
                .with_retry_after(retry_after)
        })?;
    state
        .rate_limiter
        .check_minute("ai:global", minute_cap)
        .map_err(|retry_after| {
            ApiError::rate_limit_minute("demasiadas llamadas a la IA, espera un momento")
                .with_retry_after(retry_after)
        })?;
    let (counter_id, date) = today_counter_id(MODEL_DEFAULT)
        .expect("el modelo fijado siempre tiene id de contador");
    let counters = client
        .database(&state.database_name)
        .collection::<Document>("counters");
    check_and_increment_daily(&counters, &counter_id, MODEL_DEFAULT, &date, daily_cap).await?;
    Ok(ip)
}

pub async fn chat_handler(
    State(state): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    payload: Result<Json<ChatRequest>, axum::extract::rejection::JsonRejection>,
) -> Result<Json<Value>, ApiError> {
    let Json(body) = payload
        .map_err(|_| ApiError::bad_request("cuerpo JSON no válido"))?;
    validate_chat(&body)?;
    guard_ai_call(&state, &headers, Some(peer)).await?;
    let input = render_tutor_input(&body.level, &body.failed_topics, &body.message);
    let reply = state
        .gemini
        .chat(
            MODEL_DEFAULT,
            &state.prompts.tutor.system_instruction,
            &input,
        )
        .await
        .map_err(map_gemini_error)?;
    Ok(Json(serde_json::json!({ "reply": reply })))
}

/// Orden mayor de las lecciones fijas de un nivel (para el `order` de la
/// lección generada). 0 si el nivel no tiene lecciones fijas (no debería
/// pasar: A2, B1 y B2 tienen su lección 1 predeterminada).
async fn max_fixed_order(
    state: &AppState,
    level: &str,
) -> Result<u32, ApiError> {
    let client = state
        .mongo
        .as_ref()
        .expect("guard_ai_call ya comprobó que hay cliente");
    let db = client.database(&state.database_name);
    let mut cursor = db
        .collection::<Document>("lessons")
        .find(mongodb::bson::doc! { "level": level })
        .await
        .map_err(|e| {
            error!("POST /api/lessons/generate: no se pudo leer las lecciones: {e}");
            ApiError::internal("no se pudo generar la lección")
        })?;
    let mut max = 0u32;
    loop {
        match cursor.try_next().await {
            Ok(Some(doc)) => {
                if let Ok(order) = doc.get_i32("order") {
                    max = max.max(order as u32);
                }
            }
            Ok(None) => break,
            Err(e) => {
                error!("POST /api/lessons/generate: error al leer el cursor: {e}");
                return Err(ApiError::internal("no se pudo generar la lección"));
            }
        }
    }
    Ok(max)
}

pub async fn generate_handler(
    State(state): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    payload: Result<Json<GenerateRequest>, axum::extract::rejection::JsonRejection>,
) -> Result<Json<Value>, ApiError> {
    let Json(body) = payload
        .map_err(|_| ApiError::bad_request("cuerpo JSON no válido"))?;
    validate_generate(&body)?;
    guard_ai_call(&state, &headers, Some(peer)).await?;
    let format = state
        .prompts
        .generate
        .response_format
        .clone()
        .ok_or_else(|| ApiError::internal("el prompt de generación no trae response_format"))?;
    let input = render_generate_input(&body.level, &body.context);
    let mut lesson = state
        .gemini
        .generate_lesson_json(
            MODEL_DEFAULT,
            &state.prompts.generate.system_instruction,
            &input,
            &format,
        )
        .await
        .map_err(map_gemini_error)?;
    // El modelo puede devolver JSON con la forma equivocada: no se sirve
    // contenido inventado ni incompleto (se registra solo el motivo, sin
    // cuerpos, ADR §11).
    if let Err(problem) = validate_generated_lesson(&lesson) {
        error!("POST /api/lessons/generate: la IA devolvió una lección no válida: {problem}");
        return Err(ApiError::ai_unavailable(
            "la IA no devolvió una lección válida, inténtalo de nuevo",
        ));
    }
    let scores = body.context.get("scores").cloned().unwrap_or(Value::Null);
    let number = next_lesson_number(&body.level, &scores);
    let max_order = max_fixed_order(&state, &body.level).await?;
    assign_generated_ids(&mut lesson, &body.level, number, max_order);
    // La lección generada no se escribe en `lessons` (ADR §10.1).
    Ok(Json(lesson))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn chat_rechaza_nivel_no_valido() {
        let body = ChatRequest {
            level: "C1".to_string(),
            failed_topics: vec![],
            message: "Hello".to_string(),
        };
        assert!(validate_chat(&body).is_err());
    }

    #[test]
    fn chat_rechaza_mensaje_vacio() {
        let body = ChatRequest {
            level: "A1".to_string(),
            failed_topics: vec![],
            message: "   ".to_string(),
        };
        assert!(validate_chat(&body).is_err());
    }

    #[test]
    fn chat_rechaza_mensaje_demasiado_largo() {
        let body = ChatRequest {
            level: "A1".to_string(),
            failed_topics: vec![],
            message: "x".repeat(MAX_CHAT_MESSAGE_CHARS + 1),
        };
        assert!(validate_chat(&body).is_err());
    }

    #[test]
    fn chat_acepta_peticion_valida() {
        let body = ChatRequest {
            level: "A2".to_string(),
            failed_topics: vec!["rutinas y familia".to_string()],
            message: "Hello".to_string(),
        };
        assert!(validate_chat(&body).is_ok());
    }

    #[test]
    fn generate_rechaza_a1() {
        let body = GenerateRequest {
            level: "A1".to_string(),
            context: json!({}),
        };
        assert!(validate_generate(&body).is_err());
    }

    #[test]
    fn generate_rechaza_contexto_no_objeto() {
        let body = GenerateRequest {
            level: "A2".to_string(),
            context: json!("no es un objeto"),
        };
        assert!(validate_generate(&body).is_err());
    }

    #[test]
    fn generate_acepta_a2_b1_b2() {
        for level in ["A2", "B1", "B2"] {
            let body = GenerateRequest {
                level: level.to_string(),
                context: json!({ "failed_topics": [] }),
            };
            assert!(validate_generate(&body).is_ok());
        }
    }

    #[test]
    fn error_de_gemini_429_sin_retry_after_usa_60s() {
        let err = map_gemini_error(GeminiError::RateLimited { retry_after: None });
        assert_eq!(err.code, crate::error::ErrorCode::RateLimitMinute);
        assert_eq!(err.retry_after_secs, Some(60));
    }

    #[test]
    fn error_de_gemini_429_largo_es_diario() {
        let err = map_gemini_error(GeminiError::RateLimited {
            retry_after: Some(20_000),
        });
        assert_eq!(err.code, crate::error::ErrorCode::RateLimitDaily);
        assert_eq!(err.retry_after_secs, Some(20_000));
    }

    #[test]
    fn error_de_gemini_sin_clave_es_503() {
        let err = map_gemini_error(GeminiError::NoApiKey);
        assert_eq!(err.code, crate::error::ErrorCode::AiUnavailable);
    }

    #[test]
    fn error_de_gemini_4xx_es_interno_y_5xx_no_disponible() {
        let err4 = map_gemini_error(GeminiError::Status {
            status: 400,
            retry_after: None,
        });
        assert_eq!(err4.code, crate::error::ErrorCode::Internal);
        let err5 = map_gemini_error(GeminiError::Status {
            status: 500,
            retry_after: None,
        });
        assert_eq!(err5.code, crate::error::ErrorCode::AiUnavailable);
    }

    #[test]
    fn pacific_today_se_usa_en_el_id_del_contador() {
        // La fecha del Pacífico de hoy aparece en el id del contador.
        use crate::ratelimit::pacific_today_and_seconds_until_midnight;
        let (date, _) = pacific_today_and_seconds_until_midnight(std::time::SystemTime::now());
        let (id, id_date) = today_counter_id(MODEL_DEFAULT).expect("id de contador");
        assert_eq!(id_date, date);
        assert!(id.starts_with("gemini-flash-lite-"));
        assert!(id.ends_with(date.as_str()));
    }
}
