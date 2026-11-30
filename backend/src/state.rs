//! Estado compartido de la aplicación.
//!
//! `mongo` es `None` cuando `MONGODB_URI` no está configurada: el backend
//! arranca degradado y `GET /api/health` responde 503 (ADR §7/C14). Cuando
//! hay URI, el cliente se crea y se verifica con un ping al arrancar; si
//! Atlas no responde, el backend no arranca (fallo rápido).
//!
//! `database_name` es el nombre de la base con el criterio del seed
//! (`MONGODB_DB` > base de la URI > `"learn-english"`); los endpoints que
//! leen colecciones lo usan para no asumir el nombre.
//!
//! `gemini` es el cliente de la Interactions API (ADR §8): guarda la
//! clave solo en memoria y responde 503 sin ella (ADR §11). `prompts`
//! son los dos prompts validados al arrancar (`Prompts::load()` falla
//! rápido si un JSON trae un modelo distinto al fijado). `rate_limiter`
//! guarda las ventanas por minuto en memoria (ADR §3); el contador
//! diario vive en Atlas, no aquí.

use crate::gemini::{GeminiClient, Prompts};
use crate::ratelimit::RateLimiter;

#[derive(Debug, Clone)]
pub struct AppState {
    pub mongo: Option<mongodb::Client>,
    pub database_name: String,
    pub gemini: GeminiClient,
    pub prompts: Prompts,
    pub rate_limiter: RateLimiter,
}
