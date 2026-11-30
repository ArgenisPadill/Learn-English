//! `GET /api/dictionary` (+ `?q=…`) (ADR §5, §9.2, §9.6; RF-10; C20, C2).
//!
//! El diccionario inglés-español de la Fase 1: las 20 palabras fijas y
//! curadas, servidas desde la colección `dictionary`, sembrada desde los
//! JSON versionados (ADR §7). Se sirve el array directo, sin envoltorio
//! (ADR §5, C10); el `_id` de MongoDB se quita de cada palabra.
//!
//! - Sin `q`: devuelve las 20 palabras, ordenadas por `id`.
//! - Con `q`: `q` es una subcadena insensible a mayúsculas en `en` y en
//!   `es` (corrección C20). Se implementa con expresiones regulares, sin
//!   índice de texto (corrección C2: un índice de texto de MongoDB busca
//!   por palabra completa y no sirve para subcadenas; con 20 documentos
//!   no hace falta). La `q` se escapa antes de usarla como regex para
//!   que se busque literalmente y un carácter especial (por ejemplo `(`)
//!   no rompa la consulta ni cambie su sentido.
//! - Sin coincidencias: array vacío, no 404.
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
use tracing::error;

use crate::error::ApiError;
use crate::ratelimit::client_ip;
use crate::state::AppState;

#[derive(Debug, Deserialize)]
pub struct DictionaryQuery {
    pub q: Option<String>,
}

/// Escapa los metacaracteres de una expresión regular para que la cadena
/// se busque literalmente como subcadena.
pub fn escape_regex(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        if matches!(
            ch,
            '\\' | '.' | '^' | '$' | '|' | '?' | '*' | '+' | '(' | ')' | '[' | ']' | '{' | '}'
        ) {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

/// Filtro MongoDB para la búsqueda del diccionario: sin `q` (o con `q`
/// vacía) no filtra nada; con `q`, subcadena insensible a mayúsculas en
/// `en` o en `es`, con la `q` escapada para buscarla literalmente.
pub fn dictionary_filter(q: Option<&str>) -> Document {
    let Some(raw) = q else {
        return doc! {};
    };
    let query = raw.trim();
    if query.is_empty() {
        return doc! {};
    }
    let pattern = escape_regex(query);
    doc! {
        "$or": [
            { "en": { "$regex": &pattern, "$options": "i" } },
            { "es": { "$regex": &pattern, "$options": "i" } },
        ],
    }
}

pub async fn handler(
    State(state): State<AppState>,
    axum::extract::ConnectInfo(peer): axum::extract::ConnectInfo<std::net::SocketAddr>,
    headers: axum::http::header::HeaderMap,
    Query(query): Query<DictionaryQuery>,
) -> Result<Json<Vec<Value>>, ApiError> {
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
    let filter = dictionary_filter(query.q.as_deref());
    let mut cursor = db
        .collection::<Document>("dictionary")
        .find(filter)
        .sort(doc! { "id": 1 })
        .await
        .map_err(|e| {
            error!("GET /api/dictionary: no se pudo leer el diccionario: {e}");
            ApiError::internal("no se pudo leer el diccionario")
        })?;
    let mut words = Vec::new();
    loop {
        match cursor.try_next().await {
            Ok(Some(mut doc)) => {
                doc.remove("_id");
                words.push(
                    serde_json::to_value(&doc).map_err(|e| {
                        error!("GET /api/dictionary: no se pudo serializar una palabra: {e}");
                        ApiError::internal("no se pudo leer el diccionario")
                    })?,
                );
            }
            Ok(None) => break,
            Err(e) => {
                error!("GET /api/dictionary: error al leer el cursor: {e}");
                return Err(ApiError::internal("no se pudo leer el diccionario"));
            }
        }
    }
    Ok(Json(words))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn escape_deja_intacto_el_texto_plano() {
        assert_eq!(escape_regex("monday"), "monday");
        assert_eq!(escape_regex("manzana"), "manzana");
    }

    #[test]
    fn escape_escapa_los_metacaracteres() {
        assert_eq!(escape_regex("a(b"), "a\\(b");
        assert_eq!(escape_regex("a.b*c+d?e"), "a\\.b\\*c\\+d\\?e");
        assert_eq!(escape_regex("[hola]"), "\\[hola\\]");
        assert_eq!(escape_regex("a|b^c$d"), "a\\|b\\^c\\$d");
        assert_eq!(escape_regex("a\\b"), "a\\\\b");
    }

    #[test]
    fn filtro_sin_q_no_filtra() {
        assert_eq!(dictionary_filter(None), doc! {});
        assert_eq!(dictionary_filter(Some("")), doc! {});
        assert_eq!(dictionary_filter(Some("   ")), doc! {});
    }

    #[test]
    fn filtro_con_q_busca_en_en_y_es() {
        let filter = dictionary_filter(Some("monday"));
        let expected = doc! {
            "$or": [
                { "en": { "$regex": "monday", "$options": "i" } },
                { "es": { "$regex": "monday", "$options": "i" } },
            ],
        };
        assert_eq!(filter, expected);
    }

    #[test]
    fn filtro_con_q_escapa_los_metacaracteres() {
        let filter = dictionary_filter(Some("a(b"));
        let expected = doc! {
            "$or": [
                { "en": { "$regex": "a\\(b", "$options": "i" } },
                { "es": { "$regex": "a\\(b", "$options": "i" } },
            ],
        };
        assert_eq!(filter, expected);
    }

    #[test]
    fn filtro_recorta_los_espacios() {
        let filter = dictionary_filter(Some("  lunes  "));
        let expected = doc! {
            "$or": [
                { "en": { "$regex": "lunes", "$options": "i" } },
                { "es": { "$regex": "lunes", "$options": "i" } },
            ],
        };
        assert_eq!(filter, expected);
    }
}
