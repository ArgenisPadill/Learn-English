//! `GET /api/lessons` y `GET /api/lessons/{id}` (ADR §5, §9.1; RF-21, RF-26).
//!
//! Las lecciones fijas viven en la colección `lessons`, sembradas desde
//! los JSON versionados (ADR §7). Se sirve el recurso directo, sin
//! envoltorio (ADR §5, C10); el `_id` de MongoDB se quita. El listado
//! devuelve solo `id`, `title`, `order`, `level` y `topics`, ordenado por
//! `order`; con `?level=A1` filtra por nivel.
//!
//! - Sin cliente de MongoDB (sin `MONGODB_URI`): 500 `internal`, como
//!   `GET /api/placement` (el catálogo no tiene un código para «base no
//!   disponible» y no se inventa ninguno).
//! - Lección inexistente: 404 `not_found`.
//! - Resguardo de contenido (ADR §3): 120 llamadas/minuto por IP.
//!
//! Este módulo también valida el documento de una lección generada bajo
//! demanda (ADR §10.1) antes de servirlo: el modelo puede devolver JSON
//! con la forma equivocada y no se sirve contenido inventado ni
//! incompleto. La validación es la misma del contrato del seed (campos
//! obligatorios, exactamente 5 preguntas, `topic` de cada pregunta dentro
//! de `topics` de la lección, `answer` dentro del rango de `options`),
//! más los conteos exactos del prompt de generación (10 palabras,
//! 5 frases, 4 opciones por pregunta).

use axum::{
    extract::{Path, Query, State},
    Json,
};
use futures::TryStreamExt;
use serde::Deserialize;
use serde_json::Value;
use tracing::error;

use crate::error::ApiError;
use crate::ratelimit::client_ip;
use crate::state::AppState;

/// Niveles válidos de la Fase 1 (ADR §9.3).
pub const LEVELS: [&str; 4] = ["A1", "A2", "B1", "B2"];

/// ¿Es un nivel válido de la Fase 1?
pub fn is_valid_level(level: &str) -> bool {
    LEVELS.contains(&level)
}

#[derive(Debug, Deserialize)]
pub struct LessonListQuery {
    pub level: Option<String>,
}

/// Resumen de una lección fija para `GET /api/lessons` (ADR §5).
#[derive(Debug, serde::Serialize, Deserialize)]
pub struct LessonSummary {
    pub id: String,
    pub title: String,
    pub order: u32,
    pub level: String,
    pub topics: Vec<String>,
}

fn content_guard(state: &AppState, headers: &axum::http::header::HeaderMap, peer: Option<std::net::SocketAddr>) -> Result<(), ApiError> {
    let ip = client_ip(headers, peer);
    state
        .rate_limiter
        .check_content_guard(&ip)
        .map_err(|retry_after| {
            ApiError::rate_limit_minute("demasiadas peticiones, espera un momento")
                .with_retry_after(retry_after)
        })
}

pub async fn list_handler(
    State(state): State<AppState>,
    axum::extract::ConnectInfo(peer): axum::extract::ConnectInfo<std::net::SocketAddr>,
    headers: axum::http::header::HeaderMap,
    Query(query): Query<LessonListQuery>,
) -> Result<Json<Vec<LessonSummary>>, ApiError> {
    content_guard(&state, &headers, Some(peer))?;
    if let Some(level) = &query.level {
        if !is_valid_level(level) {
            return Err(ApiError::bad_request("nivel no válido"));
        }
    }
    let Some(client) = &state.mongo else {
        return Err(ApiError::internal(
            "la base de datos no está configurada",
        ));
    };
    let db = client.database(&state.database_name);
    let filter = match &query.level {
        Some(level) => mongodb::bson::doc! { "level": level },
        None => mongodb::bson::doc! {},
    };
    let mut cursor = db
        .collection::<mongodb::bson::Document>("lessons")
        .find(filter)
        .sort(mongodb::bson::doc! { "order": 1 })
        .await
        .map_err(|e| {
            error!("GET /api/lessons: no se pudo leer las lecciones: {e}");
            ApiError::internal("no se pudo leer las lecciones")
        })?;
    let mut summaries = Vec::new();
    loop {
        match cursor.try_next().await {
            Ok(Some(doc)) => {
                let summary: LessonSummary = mongodb::bson::from_document(doc)
                    .map_err(|e| {
                        error!("GET /api/lessons: documento con forma no válida: {e}");
                        ApiError::internal("no se pudo leer las lecciones")
                    })?;
                summaries.push(summary);
            }
            Ok(None) => break,
            Err(e) => {
                error!("GET /api/lessons: error al leer el cursor: {e}");
                return Err(ApiError::internal("no se pudo leer las lecciones"));
            }
        }
    }
    Ok(Json(summaries))
}

pub async fn detail_handler(
    State(state): State<AppState>,
    axum::extract::ConnectInfo(peer): axum::extract::ConnectInfo<std::net::SocketAddr>,
    headers: axum::http::header::HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    content_guard(&state, &headers, Some(peer))?;
    if id.trim().is_empty() {
        return Err(ApiError::bad_request("id de lección no válido"));
    }
    let Some(client) = &state.mongo else {
        return Err(ApiError::internal(
            "la base de datos no está configurada",
        ));
    };
    let db = client.database(&state.database_name);
    let mut doc = db
        .collection::<mongodb::bson::Document>("lessons")
        .find_one(mongodb::bson::doc! { "id": &id })
        .await
        .map_err(|e| {
            error!("GET /api/lessons/{id}: no se pudo leer la lección: {e}");
            ApiError::internal("no se pudo leer la lección")
        })?
        .ok_or_else(|| ApiError::not_found("lección no encontrada"))?;
    doc.remove("_id");
    serde_json::to_value(&doc).map(Json).map_err(|e| {
        error!("GET /api/lessons/{id}: no se pudo serializar la lección: {e}");
        ApiError::internal("no se pudo leer la lección")
    })
}

// ---------------------------------------------------------------------------
// Validación de una lección generada (ADR §10.1)
// ---------------------------------------------------------------------------

fn non_empty_string(value: &Value) -> bool {
    value.as_str().map(|s| !s.trim().is_empty()).unwrap_or(false)
}

fn string_array(value: &Value) -> Option<Vec<&str>> {
    let arr = value.as_array()?;
    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        out.push(item.as_str()?);
    }
    Some(out)
}

/// Valida un documento de lección generado por Gemini (formato §9.1 sin
/// `id` ni `order`: los asigna quien llama). Devuelve el primer problema
/// encontrado, en español. No se valida el `id` ni el `order` porque el
/// modelo no debe traerlos; si los trae, se sobrescriben al asignarlos.
pub fn validate_generated_lesson(value: &Value) -> Result<(), String> {
    let doc = value
        .as_object()
        .ok_or_else(|| "la lección generada no es un objeto JSON".to_string())?;
    let level = doc
        .get("level")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "la lección generada no trae level".to_string())?;
    if !["A2", "B1", "B2"].contains(&level) {
        return Err(format!(
            "la lección generada trae level {level}, debe ser A2, B1 o B2"
        ));
    }
    if !doc.get("title").map(non_empty_string).unwrap_or(false) {
        return Err("la lección generada no trae title".to_string());
    }
    let topics = string_array(doc.get("topics").unwrap_or(&Value::Null))
        .ok_or_else(|| "la lección generada no trae topics".to_string())?;
    if topics.is_empty() || topics.iter().any(|t| t.trim().is_empty()) {
        return Err("la lección generada trae topics vacíos".to_string());
    }
    let vocabulary = doc
        .get("vocabulary")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "la lección generada no trae vocabulary".to_string())?;
    if vocabulary.len() != 10 {
        return Err(format!(
            "la lección generada trae {} palabras, deben ser 10",
            vocabulary.len()
        ));
    }
    for (i, item) in vocabulary.iter().enumerate() {
        let obj = item
            .as_object()
            .ok_or_else(|| format!("vocabulary[{i}] no es un objeto"))?;
        if !obj.get("en").map(non_empty_string).unwrap_or(false)
            || !obj.get("es").map(non_empty_string).unwrap_or(false)
        {
            return Err(format!("vocabulary[{i}] no trae en/es"));
        }
        if let Some(example) = obj.get("example") {
            if !example.is_string() {
                return Err(format!("vocabulary[{i}].example no es texto"));
            }
        }
    }
    let phrases = doc
        .get("phrases")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "la lección generada no trae phrases".to_string())?;
    if phrases.len() != 5 {
        return Err(format!(
            "la lección generada trae {} frases, deben ser 5",
            phrases.len()
        ));
    }
    for (i, item) in phrases.iter().enumerate() {
        let obj = item
            .as_object()
            .ok_or_else(|| format!("phrases[{i}] no es un objeto"))?;
        if !obj.get("en").map(non_empty_string).unwrap_or(false)
            || !obj.get("es").map(non_empty_string).unwrap_or(false)
        {
            return Err(format!("phrases[{i}] no trae en/es"));
        }
    }
    let grammar = doc
        .get("grammar")
        .and_then(|v| v.as_object())
        .ok_or_else(|| "la lección generada no trae grammar".to_string())?;
    for field in ["rule", "explanation", "example"] {
        if !grammar.get(field).map(non_empty_string).unwrap_or(false) {
            return Err(format!("grammar no trae {field}"));
        }
    }
    let questions = doc
        .get("questions")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "la lección generada no trae questions".to_string())?;
    if questions.len() != 5 {
        return Err(format!(
            "la lección generada trae {} preguntas, deben ser 5",
            questions.len()
        ));
    }
    for (i, item) in questions.iter().enumerate() {
        let obj = item
            .as_object()
            .ok_or_else(|| format!("questions[{i}] no es un objeto"))?;
        let topic = obj
            .get("topic")
            .and_then(|v| v.as_str())
            .ok_or_else(|| format!("questions[{i}] no trae topic"))?;
        if !topics.contains(&topic) {
            return Err(format!(
                "questions[{i}] trae topic {topic}, fuera de topics de la lección"
            ));
        }
        if !obj.get("question").map(non_empty_string).unwrap_or(false) {
            return Err(format!("questions[{i}] no trae question"));
        }
        let options = obj
            .get("options")
            .and_then(|v| v.as_array())
            .ok_or_else(|| format!("questions[{i}] no trae options"))?;
        if options.len() != 4 {
            return Err(format!(
                "questions[{i}] trae {} opciones, deben ser 4",
                options.len()
            ));
        }
        if options.iter().any(|o| !non_empty_string(o)) {
            return Err(format!("questions[{i}] trae opciones vacías"));
        }
        let answer = obj
            .get("answer")
            .and_then(|v| v.as_u64())
            .ok_or_else(|| format!("questions[{i}] no trae answer"))?;
        if answer >= options.len() as u64 {
            return Err(format!(
                "questions[{i}] trae answer fuera de rango"
            ));
        }
        if let Some(explanation) = obj.get("explanation") {
            if !explanation.is_string() {
                return Err(format!("questions[{i}].explanation no es texto"));
            }
        }
    }
    Ok(())
}

/// Número de la siguiente lección generada de un nivel, a partir de las
/// puntuaciones de quiz del contexto (`scores`: id de lección →
/// puntuación). La lección 1 de cada nivel es la fija predeterminada,
/// así que la primera generada es siempre la 2: el número nunca baja
/// de 2. Las lecciones del nivel se reconocen por su prefijo
/// (`a2-…`, `gen-a2-…`).
pub fn next_lesson_number(level: &str, scores: &Value) -> u32 {
    let prefix = level.to_lowercase();
    let generated_prefix = format!("gen-{prefix}-");
    let fixed_prefix = format!("{prefix}-");
    let count = scores
        .as_object()
        .map(|obj| {
            obj.keys()
                .filter(|k| k.starts_with(&fixed_prefix) || k.starts_with(&generated_prefix))
                .count()
        })
        .unwrap_or(0);
    (count as u32 + 1).max(2)
}

/// Asigna a un documento de lección generado su `id`, su `order`, la
/// marca `"generated": true` y los ids de sus preguntas (`<id>-q1…q5`).
/// El `order` es el orden global de la lección dentro del nivel: el de
/// la última fija del nivel más su posición entre las generadas.
pub fn assign_generated_ids(
    doc: &mut Value,
    level: &str,
    lesson_number: u32,
    max_fixed_order: u32,
) {
    let id = format!("gen-{}-{lesson_number}", level.to_lowercase());
    doc["id"] = Value::String(id.clone());
    doc["order"] = Value::from(max_fixed_order + lesson_number - 1);
    doc["generated"] = Value::Bool(true);
    if let Some(questions) = doc.get_mut("questions").and_then(|q| q.as_array_mut()) {
        for (i, question) in questions.iter_mut().enumerate() {
            question["id"] = Value::String(format!("{id}-q{}", i + 1));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn valid_generated() -> Value {
        json!({
            "level": "A2",
            "title": "Mi rutina",
            "topics": ["rutinas y familia"],
            "vocabulary": (0..10).map(|i| json!({"en": format!("word{i}"), "es": format!("palabra{i}")})).collect::<Vec<_>>(),
            "phrases": (0..5).map(|i| json!({"en": format!("phrase{i}"), "es": format!("frase{i}")})).collect::<Vec<_>>(),
            "grammar": {"rule": "Regla.", "explanation": "Explicación.", "example": "Ejemplo."},
            "questions": (0..5).map(|i| json!({
                "topic": "rutinas y familia",
                "question": format!("Pregunta {i}?"),
                "options": ["a", "b", "c", "d"],
                "answer": 1
            })).collect::<Vec<_>>(),
        })
    }

    #[test]
    fn leccion_generada_valida_pasa() {
        assert!(validate_generated_lesson(&valid_generated()).is_ok());
    }

    #[test]
    fn leccion_generada_con_nueve_palabras_falla() {
        let mut doc = valid_generated();
        doc["vocabulary"].as_array_mut().unwrap().pop();
        assert!(validate_generated_lesson(&doc).is_err());
    }

    #[test]
    fn leccion_generada_con_topic_fuera_falla() {
        let mut doc = valid_generated();
        doc["questions"][0]["topic"] = json!("otro tema");
        assert!(validate_generated_lesson(&doc).is_err());
    }

    #[test]
    fn leccion_generada_con_respuesta_fuera_de_rango_falla() {
        let mut doc = valid_generated();
        doc["questions"][0]["answer"] = json!(4);
        assert!(validate_generated_lesson(&doc).is_err());
    }

    #[test]
    fn leccion_generada_con_tres_opciones_falla() {
        let mut doc = valid_generated();
        doc["questions"][0]["options"] = json!(["a", "b", "c"]);
        assert!(validate_generated_lesson(&doc).is_err());
    }

    #[test]
    fn leccion_generada_de_a1_falla() {
        let mut doc = valid_generated();
        doc["level"] = json!("A1");
        assert!(validate_generated_lesson(&doc).is_err());
    }

    #[test]
    fn numero_de_leccion_desde_puntuaciones() {
        // Sin puntuaciones, la primera generada es la 2 (la 1 es la fija).
        assert_eq!(next_lesson_number("A2", &json!({})), 2);
        // Con la fija hecha (1 lección), la siguiente es la 2.
        assert_eq!(
            next_lesson_number("A2", &json!({"a2-l1-rutina-familia": 80})),
            2
        );
        // Con la fija y una generada hechas (2 lecciones), la siguiente es la 3.
        assert_eq!(
            next_lesson_number(
                "A2",
                &json!({"a2-l1-rutina-familia": 80, "gen-a2-2": 90})
            ),
            3
        );
        // Las puntuaciones de otro nivel no cuentan.
        assert_eq!(
            next_lesson_number("B1", &json!({"a2-l1-rutina-familia": 80})),
            2
        );
    }

    #[test]
    fn asignar_ids_a_leccion_generada() {
        let mut doc = valid_generated();
        assign_generated_ids(&mut doc, "A2", 2, 6);
        assert_eq!(doc["id"], json!("gen-a2-2"));
        assert_eq!(doc["order"], json!(7));
        assert_eq!(doc["generated"], json!(true));
        assert_eq!(doc["questions"][0]["id"], json!("gen-a2-2-q1"));
        assert_eq!(doc["questions"][4]["id"], json!("gen-a2-2-q5"));
    }
}
