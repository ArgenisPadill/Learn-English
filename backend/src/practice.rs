//! `GET /api/practice?lessons=…&failed=…` (ADR §5, §9.1, §10; RF-12; C9).
//!
//! La práctica rápida de la Fase 1: 10 preguntas tomadas de las
//! preguntas de las lecciones indicadas, priorizando las falladas
//! (corrección C9). Las preguntas se sirven tal como están guardadas
//! en las lecciones (`id`, `topic`, `question`, `options`, `answer`,
//! `explanation` opcional), sin envoltorio (ADR §5, C10).
//!
//! - `lessons` (obligatorio): ids de lección separados por coma, por
//!   ejemplo `l1-alfabeto,l2-saludos`. Sin `lessons` (o vacío):
//!   `400` (ADR §5).
//! - `failed` (opcional): ids de las preguntas falladas, separados por
//!   coma, como `lessons` (ADR §5). Solo se honran las falladas que
//!   pertenecen a las lecciones indicadas; las demás se ignoran (la
//!   piscina de preguntas es solo la de esas lecciones).
//! - Selección: falladas primero (en el orden en que vienen en el
//!   parámetro), luego el resto aleatorio hasta 10; si hay menos de 10
//!   disponibles, devuelve las que hay (el frontend lo sabe por la
//!   longitud del array, C9).
//! - Id de lección desconocido: se ignora (no aporta preguntas). Si
//!   ninguna de las lecciones pedidas existe, la piscina está vacía y
//!   se devuelve `[]` (200), igual que el diccionario sin coincidencias
//!   y que la regla «menos de 10, devuelve las que hay» (C9).
//! - Sin cliente de MongoDB (sin `MONGODB_URI`): 500 `internal`, como
//!   los demás endpoints de contenido (el catálogo no tiene un código
//!   para «base no disponible» y no se inventa ninguno).
//! - Resguardo de contenido (ADR §3): 120 llamadas/minuto por IP.

use axum::{
    extract::{Query, State},
    Json,
};
use futures::TryStreamExt;
use mongodb::bson::{doc, Document};
use serde::Deserialize;
use serde_json::Value;
use std::time::{SystemTime, UNIX_EPOCH};
use tracing::error;

use crate::error::ApiError;
use crate::ratelimit::client_ip;
use crate::state::AppState;

/// Máximo de preguntas que sirve la práctica rápida (RF-12).
pub const PRACTICE_MAX_QUESTIONS: usize = 10;

#[derive(Debug, Deserialize)]
pub struct PracticeQuery {
    pub lessons: Option<String>,
    pub failed: Option<String>,
}

/// Una lista de ids separados por coma: recorta espacios, quita
/// vacíos y duplicados, en el orden en que vienen.
pub fn parse_id_list(param: Option<&str>) -> Vec<String> {
    let Some(raw) = param else {
        return Vec::new();
    };
    let mut out: Vec<String> = Vec::new();
    for part in raw.split(',') {
        let id = part.trim();
        if !id.is_empty() && !out.iter().any(|x| x == id) {
            out.push(id.to_string());
        }
    }
    out
}

/// Mezcla Fisher-Yates con un xorshift64 sembrado por el llamador (sin
/// dependencia nueva: la mezcla es trivial y la semilla explícita hace
/// la selección determinista en pruebas).
fn shuffle_with_seed<T>(items: &mut [T], mut seed: u64) {
    if seed == 0 {
        seed = 1;
    }
    let mut state = seed;
    let mut next = move || {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        state
    };
    let len = items.len();
    if len < 2 {
        return;
    }
    for i in (1..len).rev() {
        let j = (next() % (i as u64 + 1)) as usize;
        items.swap(i, j);
    }
}

/// Selección de la práctica (C9): las falladas primero (en el orden
/// del parámetro, solo las que están en la piscina, sin duplicados) y
/// luego el resto mezclado, hasta `limit`. Si la piscina tiene menos
/// de `limit`, devuelve lo que hay. Función pura con semilla explícita
/// para que las pruebas sean deterministas.
pub fn select_practice_questions(
    pool: &[Value],
    failed_ids: &[String],
    limit: usize,
    seed: u64,
) -> Vec<Value> {
    let mut selected: Vec<Value> = Vec::new();
    let mut used: Vec<&str> = Vec::new();
    for id in failed_ids {
        if let Some(q) = pool.iter().find(|q| {
            q.get("id").and_then(|v| v.as_str()) == Some(id.as_str())
        }) {
            if !used.contains(&id.as_str()) {
                used.push(id.as_str());
                selected.push(q.clone());
            }
        }
    }
    let mut rest: Vec<Value> = pool
        .iter()
        .filter(|q| {
            let id = q.get("id").and_then(|v| v.as_str()).unwrap_or("");
            !used.contains(&id)
        })
        .cloned()
        .collect();
    shuffle_with_seed(&mut rest, seed);
    for q in rest {
        if selected.len() >= limit {
            break;
        }
        selected.push(q);
    }
    selected
}

pub async fn handler(
    State(state): State<AppState>,
    axum::extract::ConnectInfo(peer): axum::extract::ConnectInfo<std::net::SocketAddr>,
    headers: axum::http::header::HeaderMap,
    Query(query): Query<PracticeQuery>,
) -> Result<Json<Vec<Value>>, ApiError> {
    let ip = client_ip(&headers, Some(peer));
    state
        .rate_limiter
        .check_content_guard(&ip)
        .map_err(|retry_after| {
            ApiError::rate_limit_minute("demasiadas peticiones, espera un momento")
                .with_retry_after(retry_after)
        })?;
    let lesson_ids = parse_id_list(query.lessons.as_deref());
    if lesson_ids.is_empty() {
        return Err(ApiError::bad_request(
            "indica al menos una lección (?lessons=l1-alfabeto,l2-saludos)",
        ));
    }
    let Some(client) = &state.mongo else {
        return Err(ApiError::internal(
            "la base de datos no está configurada",
        ));
    };
    let db = client.database(&state.database_name);
    let mut cursor = db
        .collection::<Document>("lessons")
        .find(doc! { "id": { "$in": &lesson_ids } })
        .sort(doc! { "order": 1 })
        .await
        .map_err(|e| {
            error!("GET /api/practice: no se pudo leer las lecciones: {e}");
            ApiError::internal("no se pudo leer las lecciones")
        })?;
    let mut pool: Vec<Value> = Vec::new();
    loop {
        match cursor.try_next().await {
            Ok(Some(doc)) => {
                let Some(questions) = doc.get("questions").and_then(|q| q.as_array()) else {
                    continue;
                };
                for q in questions {
                    if let Ok(value) = serde_json::to_value(q) {
                        pool.push(value);
                    }
                }
            }
            Ok(None) => break,
            Err(e) => {
                error!("GET /api/practice: error al leer el cursor: {e}");
                return Err(ApiError::internal("no se pudo leer las lecciones"));
            }
        }
    }
    let failed_ids = parse_id_list(query.failed.as_deref());
    let seed = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0);
    let selected = select_practice_questions(&pool, &failed_ids, PRACTICE_MAX_QUESTIONS, seed);
    Ok(Json(selected))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn question(id: &str) -> Value {
        json!({
            "id": id,
            "topic": "tema",
            "question": format!("Pregunta {id}?"),
            "options": ["a", "b", "c", "d"],
            "answer": 1
        })
    }

    fn pool(ids: &[&str]) -> Vec<Value> {
        ids.iter().map(|id| question(id)).collect()
    }

    #[test]
    fn parse_lista_vacia() {
        assert!(parse_id_list(None).is_empty());
        assert!(parse_id_list(Some("")).is_empty());
        assert!(parse_id_list(Some("   ")).is_empty());
        assert!(parse_id_list(Some(" , , ")).is_empty());
    }

    #[test]
    fn parse_recorta_y_quita_duplicados() {
        assert_eq!(
            parse_id_list(Some("l1-alfabeto, l2-saludos ,l1-alfabeto,, l3-numeros")),
            vec!["l1-alfabeto", "l2-saludos", "l3-numeros"]
        );
    }

    #[test]
    fn seleccion_falladas_primero_en_orden_del_parametro() {
        let pool = pool(&["l1-q1", "l1-q2", "l1-q3", "l2-q1", "l2-q2"]);
        let selected = select_practice_questions(
            &pool,
            &["l2-q2".to_string(), "l1-q1".to_string()],
            10,
            42,
        );
        let ids: Vec<&str> = selected
            .iter()
            .map(|q| q["id"].as_str().unwrap())
            .collect();
        assert_eq!(&ids[..2], ["l2-q2", "l1-q1"]);
        assert_eq!(ids.len(), 5);
    }

    #[test]
    fn seleccion_respeta_el_limite_de_diez() {
        let ids: Vec<String> = (1..=15).map(|i| format!("l1-q{i}")).collect();
        let pool: Vec<Value> = ids.iter().map(|id| question(id)).collect();
        let selected = select_practice_questions(&pool, &[], 10, 7);
        assert_eq!(selected.len(), 10);
    }

    #[test]
    fn seleccion_con_menos_de_diez_devuelve_las_que_hay() {
        let pool = pool(&["l1-q1", "l1-q2", "l1-q3"]);
        let selected = select_practice_questions(&pool, &[], 10, 7);
        assert_eq!(selected.len(), 3);
    }

    #[test]
    fn seleccion_ignora_falladas_fuera_de_la_piscina() {
        let pool = pool(&["l1-q1", "l1-q2"]);
        let selected = select_practice_questions(
            &pool,
            &["l9-q9".to_string(), "l1-q2".to_string()],
            10,
            7,
        );
        let ids: Vec<&str> = selected
            .iter()
            .map(|q| q["id"].as_str().unwrap())
            .collect();
        assert_eq!(ids[0], "l1-q2");
        assert_eq!(ids.len(), 2);
    }

    #[test]
    fn seleccion_no_duplica_una_fallada_repetida() {
        let pool = pool(&["l1-q1", "l1-q2"]);
        let selected = select_practice_questions(
            &pool,
            &["l1-q1".to_string(), "l1-q1".to_string()],
            10,
            7,
        );
        assert_eq!(selected.len(), 2);
        assert_eq!(selected[0]["id"], json!("l1-q1"));
    }

    #[test]
    fn seleccion_con_piscina_vacia_devuelve_vacio() {
        let selected = select_practice_questions(&[], &["l1-q1".to_string()], 10, 7);
        assert!(selected.is_empty());
    }

    #[test]
    fn mezcla_determinista_con_la_misma_semilla() {
        let pool = pool(&["l1-q1", "l1-q2", "l1-q3", "l1-q4", "l1-q5", "l1-q6"]);
        let first = select_practice_questions(&pool, &[], 10, 123);
        let second = select_practice_questions(&pool, &[], 10, 123);
        assert_eq!(first, second);
        // Y es una permutación de la piscina (nada se pierde ni se duplica).
        let mut ids: Vec<&str> = first
            .iter()
            .map(|q| q["id"].as_str().unwrap())
            .collect();
        ids.sort_unstable();
        assert_eq!(
            ids,
            vec!["l1-q1", "l1-q2", "l1-q3", "l1-q4", "l1-q5", "l1-q6"]
        );
    }
}
