//! Cliente de Gemini (Interactions API) para Learn English, Fase 1.
//!
//! D3, paso 3 (Ingeniero de IA, agente n.º 18). Este módulo es la única
//! pieza que habla con Gemini; el Backend lo usa desde los endpoints
//! `POST /api/ai/chat` y `POST /api/lessons/generate` (ADR §5) y el script
//! local de lotes lee los mismos prompts de `backend/prompts/`.
//!
//! # Modelo fijado (ADR §8, anotado 30 nov 2026)
//!
//! - Por defecto: `gemini-3.5-flash-lite` — código exacto de endpoint de la
//!   página oficial de modelos de Google
//!   (https://ai.google.dev/gemini-api/docs/models, consultada 30 nov 2026)
//!   para el nombre «Gemini 3.5 Flash-Lite» verificado en AI Studio el
//!   29 nov 2026 (15 RPM / 500 RPD, registro C16). Google redirige además
//!   `gemini-2.5-flash` (obsoleto desde el 1 dic 2026) a este mismo modelo.
//! - Alternativa: `gemini-3.8-flash` — código exacto para «Gemini 3.8
//!   Flash» (el Flash estable más nuevo; 5 RPM / 20 RPD en C16).
//! - Topes del 80% (ADR §3, confirmados): Flash-Lite 3.x 400/día y 12/min;
//!   Flash 16/día y 4/min. El contador diario vive en Atlas (`counters`)
//!   y lo gestiona el Backend, no este módulo: aquí solo están las claves
//!   (`model_key`, `counter_id`) para que el contador use el mismo formato
//!   que el script de lotes (`gemini-flash-lite-YYYY-MM-DD`, fecha del día
//!   en hora del Pacífico, que es cuando se reinicia la RPD).
//!
//! # API elegida: Interactions (no generateContent)
//!
//! La documentación oficial de generación de texto
//! (https://ai.google.dev/gemini-api/docs/text-generation, consultada
//! 30 nov 2026) presenta la Interactions API como la vía actual para
//! proyectos nuevos: `POST /v1beta/interactions`, cabecera
//! `x-goog-api-key`, cabecera `Api-Revision: 2026-05-20`, cuerpo
//! `{ "model", "input", "system_instruction", ... }`. La respuesta trae el
//! texto en `steps` (pasos `model_output`, campo `content[].text`) o en
//! `output_text`. La skill `gemini-api` (CLI oficial de Google, activada
//! para el Ingeniero de IA) usa esta misma API. La salida JSON
//! estructurada se pide con `response_format: { "type": "text",
//! "mime_type": "application/json", "schema": {...} }` (guía oficial de
//! migración de Interactions, mayo 2026). La API `generateContent`
//! (`POST /v1beta/models/{model}:generateContent`) sigue documentada y
//! funcionaría, pero no es la vía que Google recomienda para proyectos
//! nuevos; si algún día hiciera falta cambiar, el transporte vive en una
//! sola función (`call`) y las cadenas de modelo son las mismas.
//!
//! # Privacidad (ADR §11, decisiones A1/B2)
//!
//! - Este módulo NUNCA registra ni persiste cuerpos de petición ni de
//!   respuesta: los errores no llevan el cuerpo (ni siquiera el de
//!   Gemini), y no hay ningún `tracing!` con `input`, `message` ni con
//!   la clave. El `Display` de `GeminiError::Http` incluye la descripción
//!   de red de reqwest (URL pública + causa), nunca un cuerpo.
//! - Cada llamada envía `"store": false`: Google no guarda la interacción
//!   en el servidor (documentado en la skill `gemini-api`).
//! - El tutor recibe `message` (texto libre del usuario) tal cual: la
//!   Fase 1 no filtra datos personales del texto libre (riesgo aceptado
//!   H6); la app no pide datos personales y muestra el aviso visible
//!   (decisión A1).
//!
//! # Errores y su traducción (la hace el Backend, aquí solo el tipo)
//!
//! - `NoApiKey` → 503 `ai_unavailable` (sin clave, el backend arranca y
//!   los endpoints de IA responden 503, ADR §11).
//! - `RateLimited { retry_after }` → 429, sin reintentos en bucle; el
//!   Backend lo propaga con el `Retry-After` de Gemini cuando lo trae
//!   (C18) y con uno calculado por él cuando no.
//! - `Status { status: 4xx (no 429) }` → 500 `internal` (es un error
//!   nuestro: petición mal formada); `5xx` → 503 `ai_unavailable`.
//!   El cuerpo de Gemini nunca se devuelve al cliente.
//! - `NoText` / `InvalidJson` → 503 `ai_unavailable` (la generación
//!   falló; no se sirve contenido inventado).
//!
//! # Prompts
//!
//! Los prompts viven como datos en `backend/prompts/` (`tutor.json` y
//! `generate.json`) y se incrustan en el binario con `include_str!`:
//! una sola fuente de verdad (el script de lotes lee los mismos JSON
//! desde disco). `Prompts::load()` los valida al arrancar: el modelo
//! que traen debe ser exactamente el fijado aquí (si alguien cambia la
//! cadena en un JSON sin cambiar la constante y el ADR, el arranque
//! falla con un error claro en vez de llamar a un modelo distinto).
//! El contenido generado NO lleva `id`, `order` ni ids de pregunta: los
//! asigna quien llama (el endpoint genera `gen-{nivel}-{n}`; el script
//! de lotes asigna el id final al publicar).
//!
//! # Cableado (lo hace el Backend, no este módulo)
//!
//! - Añadir `mod gemini;` en `backend/src/main.rs`.
//! - Guardar un `GeminiClient` en `AppState` (construido con
//!   `Config.gemini_api_key`) y usar `Prompts::load()` al arrancar.
//! - Contar cada llamada en `counters` (C15) y aplicar el tope por IP
//!   (B3) antes de llamar a este cliente.

use std::fmt;
use std::time::Duration;

use reqwest::{header::HeaderMap, StatusCode};
use serde::Deserialize;

// ---------------------------------------------------------------------------
// Constantes fijadas (ADR §8)
// ---------------------------------------------------------------------------

/// Base de la API de Gemini (Interactions). Sin barra final.
pub const GEMINI_API_BASE: &str = "https://generativelanguage.googleapis.com/v1beta";

/// Revisión de la Interactions API que usa el esquema nuevo (`steps`).
/// Documentada en https://ai.google.dev/gemini-api/docs/text-generation.
pub const GEMINI_API_REVISION: &str = "2026-05-20";

/// Modelo por defecto: «Gemini 3.5 Flash-Lite» (AI Studio, 15 RPM / 500 RPD).
pub const MODEL_DEFAULT: &str = "gemini-3.5-flash-lite";

/// Modelo alternativo: «Gemini 3.8 Flash» (AI Studio, 5 RPM / 20 RPD).
pub const MODEL_FALLBACK: &str = "gemini-3.8-flash";

/// Tiempo máximo de una llamada a Gemini (la generación puede ser lenta).
const REQUEST_TIMEOUT_SECS: u64 = 120;

// ---------------------------------------------------------------------------
// Errores
// ---------------------------------------------------------------------------

/// Error del cliente de Gemini. Ninguna variante lleva cuerpos de petición
/// ni de respuesta (privacidad, ADR §11): el Backend los traduce al
/// catálogo de errores (§5/C10) sin exponer detalles de Gemini al cliente.
#[derive(Debug)]
pub enum GeminiError {
    /// No hay clave configurada (GEMINI_API_KEY ausente o vacía).
    NoApiKey,
    /// Error de red o de transporte (la descripción de reqwest lleva la
    /// URL pública y la causa; nunca un cuerpo).
    Http(reqwest::Error),
    /// Gemini devolvió un estado no exitoso distinto de 429.
    Status { status: u16, retry_after: Option<u64> },
    /// Gemini devolvió 429: sin reintentos; se propaga el Retry-After.
    RateLimited { retry_after: Option<u64> },
    /// La respuesta no trajo texto utilizable.
    NoText,
    /// El texto de la respuesta no era JSON válido (generación).
    InvalidJson(String),
    /// Un archivo de prompt es inválido (modelo distinto al fijado,
    /// campos vacíos, plantilla sin sus marcadores).
    InvalidPrompt(String),
}

impl fmt::Display for GeminiError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            GeminiError::NoApiKey => write!(f, "GEMINI_API_KEY no configurada"),
            GeminiError::Http(e) => write!(f, "error de red al llamar a Gemini: {e}"),
            GeminiError::Status { status, retry_after } => write!(
                f,
                "Gemini devolvió el estado {status}{}",
                retry_after.map_or(String::new(), |r| format!(" (Retry-After: {r} s)"))
            ),
            GeminiError::RateLimited { retry_after } => write!(
                f,
                "Gemini devolvió 429 (límite alcanzado){}",
                retry_after.map_or(String::new(), |r| format!(" (Retry-After: {r} s)"))
            ),
            GeminiError::NoText => write!(f, "la respuesta de Gemini no trajo texto"),
            GeminiError::InvalidJson(e) => write!(f, "la respuesta de Gemini no era JSON válido: {e}"),
            GeminiError::InvalidPrompt(e) => write!(f, "prompt inválido: {e}"),
        }
    }
}

impl std::error::Error for GeminiError {}

// ---------------------------------------------------------------------------
// Prompts (datos en backend/prompts/, incrustados en el binario)
// ---------------------------------------------------------------------------

const TUTOR_PROMPT_JSON: &str = include_str!("../prompts/tutor.json");
const GENERATE_PROMPT_JSON: &str = include_str!("../prompts/generate.json");

/// Un archivo de prompt (`backend/prompts/*.json`). Los campos `rules` y
/// `source` son documentación; el cliente usa `system_instruction`,
/// `input_template`, `model_default`/`model_fallback` y `response_format`.
/// `id`, `version`, `kind` y `fields` son metadatos del archivo: se
/// deserializan y se validan por presencia en el JSON, pero el cliente no
/// los lee (por eso el `allow(dead_code)`).
#[derive(Debug, Clone, Deserialize)]
#[allow(dead_code)]
pub struct PromptFile {
    pub id: String,
    pub version: u32,
    pub kind: String,
    pub model_default: String,
    pub model_fallback: String,
    pub system_instruction: String,
    pub input_template: String,
    #[serde(default)]
    pub response_format: Option<serde_json::Value>,
    #[serde(default)]
    pub fields: Vec<String>,
    #[serde(default)]
    pub rules: Vec<String>,
}

/// Los dos prompts de la Fase 1, cargados y validados juntos.
#[derive(Debug, Clone)]
pub struct Prompts {
    pub tutor: PromptFile,
    pub generate: PromptFile,
}

impl Prompts {
    /// Carga y valida los dos prompts incrustados. Falla si alguno trae
    /// un modelo distinto al fijado en las constantes (ADR §8).
    pub fn load() -> Result<Self, GeminiError> {
        let tutor = load_prompt_file(TUTOR_PROMPT_JSON, "tutor")?;
        let generate = load_prompt_file(GENERATE_PROMPT_JSON, "generate")?;
        Ok(Self { tutor, generate })
    }
}

fn load_prompt_file(json: &str, name: &str) -> Result<PromptFile, GeminiError> {
    let file: PromptFile = serde_json::from_str(json)
        .map_err(|e| GeminiError::InvalidPrompt(format!("prompt {name}: JSON inválido — {e}")))?;
    validate_prompt_file(&file, name)?;
    Ok(file)
}

fn validate_prompt_file(file: &PromptFile, name: &str) -> Result<(), GeminiError> {
    let bad = |msg: String| GeminiError::InvalidPrompt(format!("prompt {name}: {msg}"));
    if file.model_default != MODEL_DEFAULT {
        return Err(bad(format!(
            "model_default es {}, debe ser {MODEL_DEFAULT}",
            file.model_default
        )));
    }
    if file.model_fallback != MODEL_FALLBACK {
        return Err(bad(format!(
            "model_fallback es {}, debe ser {MODEL_FALLBACK}",
            file.model_fallback
        )));
    }
    if file.system_instruction.trim().is_empty() {
        return Err(bad("system_instruction vacío".to_string()));
    }
    if file.input_template.trim().is_empty() {
        return Err(bad("input_template vacío".to_string()));
    }
    // Cada plantilla debe contener sus marcadores: el render los sustituye.
    let expected: &[&str] = match name {
        "tutor" => &["{level}", "{failed_topics}", "{message}"],
        "generate" => &["{level}", "{context}"],
        _ => &[],
    };
    for marker in expected {
        if !file.input_template.contains(marker) {
            return Err(bad(format!("input_template no contiene el marcador {marker}")));
        }
    }
    Ok(())
}

/// Construye el `input` del tutor a partir de los campos de
/// `POST /api/ai/chat` (ADR §5). `failed_topics` son etiquetas de temas
/// del contenido (sin datos personales); `message` es texto libre del
/// usuario y se pasa tal cual (H6).
pub fn render_tutor_input(level: &str, failed_topics: &[String], message: &str) -> String {
    let topics = if failed_topics.is_empty() {
        "ninguno".to_string()
    } else {
        failed_topics.join(", ")
    };
    format!("Working level: {level}\nFailed topics: {topics}\nStudent message: {message}")
}

/// Construye el `input` de generación a partir del resumen del avance
/// (`POST /api/lessons/generate`, ADR §5/§10.1). `context` es el objeto
/// JSON con nivel, temas y preguntas falladas, palabras falladas y
/// puntuaciones; se pasa tal cual, sin añadir datos personales (la app
/// no tiene ninguno, RF-02).
pub fn render_generate_input(level: &str, context: &serde_json::Value) -> String {
    format!(
        "Level: {level}\nProgress summary (JSON): {context}\n\nGenerate the next lesson for this level, based on the progress summary: review failed topics and words, keep the difficulty one small step above what the student already masters."
    )
}

// ---------------------------------------------------------------------------
// Contador diario (claves; el Backend lo lee y escribe en `counters`)
// ---------------------------------------------------------------------------

/// Clave corta del modelo para el contador (`gemini-{clave}-{fecha}`).
/// Devuelve `None` para modelos que no son los dos fijados: el Backend
/// solo llama con `MODEL_DEFAULT` o `MODEL_FALLBACK`.
pub fn model_key(model: &str) -> Option<&'static str> {
    match model {
        MODEL_DEFAULT => Some("flash-lite"),
        MODEL_FALLBACK => Some("flash"),
        _ => None,
    }
}

/// Id del documento del contador diario en `counters` (ADR §3/C15):
/// `gemini-flash-lite-2026-11-30` o `gemini-flash-2026-11-30`. La fecha
/// es el día en hora del Pacífico (la RPD se reinicia a medianoche del
/// Pacífico); quien llama pasa la fecha ya calculada.
pub fn counter_id(model: &str, pacific_date_yyyy_mm_dd: &str) -> Option<String> {
    model_key(model).map(|key| format!("gemini-{key}-{pacific_date_yyyy_mm_dd}"))
}

// ---------------------------------------------------------------------------
// Cliente
// ---------------------------------------------------------------------------

/// Cliente de Gemini (Interactions API). Guarda la clave solo en memoria;
/// nunca la registra ni la escribe en ningún archivo. Sin clave, cada
/// llamada devuelve `NoApiKey` sin tocar la red (el backend arranca
/// degradado y los endpoints de IA responden 503, ADR §11).
#[derive(Debug, Clone)]
pub struct GeminiClient {
    http: reqwest::Client,
    api_key: Option<String>,
    base_url: String,
}

impl GeminiClient {
    /// Cliente contra la API oficial (`GEMINI_API_BASE`). `api_key` es
    /// `None` cuando GEMINI_API_KEY no está configurada.
    pub fn new(api_key: Option<String>) -> Self {
        Self::with_base_url(api_key, GEMINI_API_BASE)
    }

    /// Como `new`, pero contra otra base (las pruebas usan un servidor
    /// simulado local; nunca contra la API real).
    pub fn with_base_url(api_key: Option<String>, base_url: impl Into<String>) -> Self {
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(REQUEST_TIMEOUT_SECS))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            http,
            api_key,
            base_url: base_url.into(),
        }
    }

    /// `true` cuando hay clave no vacía (el Backend lo usa para el aviso
    /// de arranque; el valor nunca se registra).
    pub fn is_configured(&self) -> bool {
        self.api_key
            .as_deref()
            .map(|k| !k.trim().is_empty())
            .unwrap_or(false)
    }

    /// Chat del tutor (texto plano). `model` es `MODEL_DEFAULT` o
    /// `MODEL_FALLBACK`; `system_instruction` e `input` salen del prompt
    /// cargado (`Prompts::load()` + `render_tutor_input`).
    pub async fn chat(
        &self,
        model: &str,
        system_instruction: &str,
        input: &str,
    ) -> Result<String, GeminiError> {
        let body = interaction_body(model, system_instruction, input, None);
        let response = self.call(body).await?;
        extract_text(&response)
    }

    /// Generación de lección (JSON estructurado, ADR §9.1 sin id/order).
    /// `response_format` es el del prompt de generación; el texto de la
    /// respuesta se valida como JSON antes de devolverse (si no es JSON,
    /// `InvalidJson`: no se sirve contenido inventado).
    pub async fn generate_lesson_json(
        &self,
        model: &str,
        system_instruction: &str,
        input: &str,
        response_format: &serde_json::Value,
    ) -> Result<serde_json::Value, GeminiError> {
        let body = interaction_body(model, system_instruction, input, Some(response_format));
        let response = self.call(body).await?;
        let text = extract_text(&response)?;
        let json_text = extract_json_text(&text);
        serde_json::from_str(json_text).map_err(|e| GeminiError::InvalidJson(e.to_string()))
    }

    /// Una llamada a la Interactions API. Sin reintentos: un 429 se
    /// devuelve como `RateLimited` y lo propaga quien llama (C18).
    async fn call(&self, body: serde_json::Value) -> Result<serde_json::Value, GeminiError> {
        let key = match self.api_key.as_deref().filter(|k| !k.trim().is_empty()) {
            Some(k) => k.to_string(),
            None => return Err(GeminiError::NoApiKey),
        };
        let url = format!("{}/interactions", self.base_url);
        let response = self
            .http
            .post(&url)
            .header("x-goog-api-key", key)
            .header("Api-Revision", GEMINI_API_REVISION)
            .json(&body)
            .send()
            .await
            .map_err(GeminiError::Http)?;
        let status = response.status();
        let retry_after = parse_retry_after(response.headers());
        if status == StatusCode::TOO_MANY_REQUESTS {
            return Err(GeminiError::RateLimited { retry_after });
        }
        if !status.is_success() {
            return Err(GeminiError::Status {
                status: status.as_u16(),
                retry_after,
            });
        }
        response
            .json::<serde_json::Value>()
            .await
            .map_err(GeminiError::Http)
    }
}

// ---------------------------------------------------------------------------
// Funciones puras (probables sin red)
// ---------------------------------------------------------------------------

/// Cuerpo de una interacción. `"store": false` en todas las llamadas:
/// Google no guarda la interacción en el servidor (privacidad, A1).
pub fn interaction_body(
    model: &str,
    system_instruction: &str,
    input: &str,
    response_format: Option<&serde_json::Value>,
) -> serde_json::Value {
    let mut body = serde_json::json!({
        "model": model,
        "input": input,
        "system_instruction": system_instruction,
        "store": false,
    });
    if let Some(format) = response_format {
        body["response_format"] = format.clone();
    }
    body
}

/// Extrae el texto de una respuesta de la Interactions API:
/// 1) los pasos `model_output` de `steps` (sus `content[].text`,
///    concatenados); 2) si no hay ninguno, `output_text`.
/// Si no hay texto utilizable, `NoText`.
pub fn extract_text(response: &serde_json::Value) -> Result<String, GeminiError> {
    if let Some(steps) = response.get("steps").and_then(|s| s.as_array()) {
        let mut out = String::new();
        for step in steps {
            if step.get("type").and_then(|t| t.as_str()) != Some("model_output") {
                continue;
            }
            if let Some(content) = step.get("content").and_then(|c| c.as_array()) {
                for part in content {
                    if let Some(text) = part.get("text").and_then(|t| t.as_str()) {
                        out.push_str(text);
                    }
                }
            }
        }
        if !out.trim().is_empty() {
            return Ok(out);
        }
    }
    if let Some(text) = response.get("output_text").and_then(|t| t.as_str()) {
        if !text.trim().is_empty() {
            return Ok(text.to_string());
        }
    }
    Err(GeminiError::NoText)
}

/// Quita las cercas de código (```json … ```) si el modelo las puso
/// pese a que `response_format` pide JSON puro. No inventa nada: si el
/// texto no es JSON tras quitarlas, `serde_json` falla en quien llama.
pub fn extract_json_text(text: &str) -> &str {
    let trimmed = text.trim();
    let Some(after_fence) = trimmed.strip_prefix("```") else {
        return trimmed;
    };
    let after_lang = after_fence.trim_start();
    let after_lang = after_lang
        .strip_prefix("json")
        .or_else(|| after_lang.strip_prefix("JSON"))
        .unwrap_or(after_lang);
    let after_lang = after_lang.trim_start();
    match after_lang.rfind("```") {
        Some(end) => after_lang[..end].trim(),
        None => after_lang.trim(),
    }
}

/// Lee `Retry-After` (segundos) de las cabeceras de una respuesta.
/// Gemini lo envía en segundos; si viniera como fecha HTTP (o no fuera
/// numérico) devuelve `None` y quien llama calcula su propio valor (C18).
pub fn parse_retry_after(headers: &HeaderMap) -> Option<u64> {
    headers
        .get(reqwest::header::RETRY_AFTER)?
        .to_str()
        .ok()?
        .trim()
        .parse()
        .ok()
}

// ---------------------------------------------------------------------------
// Pruebas (sin llamadas reales: HTTP simulado con un servidor local)
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::Body, http::HeaderValue, routing::post, Json, Router};
    use std::sync::{Arc, Mutex};
    use tokio::net::TcpListener;

    /// Lo que el servidor simulado vio en la petición (para afirmar que
    /// el cliente envía la clave, la revisión y `store: false`).
    #[derive(Default, Debug)]
    struct Seen {
        api_key: Option<String>,
        api_revision: Option<String>,
        store: Option<bool>,
        model: Option<String>,
    }

    /// Arranca un servidor local que responde siempre lo mismo en
    /// `POST /v1beta/interactions` y devuelve su base URL + lo visto.
    async fn spawn_mock(
        status: StatusCode,
        retry_after: Option<&'static str>,
        body: serde_json::Value,
    ) -> (String, Arc<Mutex<Seen>>) {
        let seen = Arc::new(Mutex::new(Seen::default()));
        let seen_in_handler = Arc::clone(&seen);
        let body = Arc::new(body);
        let app = Router::new().route(
            "/v1beta/interactions",
            post(move |headers: HeaderMap, Json(payload): Json<serde_json::Value>| {
                let seen = Arc::clone(&seen_in_handler);
                let body = Arc::clone(&body);
                async move {
                    {
                        let mut s = seen.lock().unwrap();
                        s.api_key = headers
                            .get("x-goog-api-key")
                            .and_then(|v| v.to_str().ok())
                            .map(|v| v.to_string());
                        s.api_revision = headers
                            .get("Api-Revision")
                            .and_then(|v| v.to_str().ok())
                            .map(|v| v.to_string());
                        s.store = payload.get("store").and_then(|v| v.as_bool());
                        s.model = payload
                            .get("model")
                            .and_then(|v| v.as_str())
                            .map(|v| v.to_string());
                    }
                    let mut resp = axum::response::Response::new(Body::from(
                        serde_json::to_string(&*body).unwrap(),
                    ));
                    *resp.status_mut() = status;
                    if let Some(ra) = retry_after {
                        resp.headers_mut().insert(
                            reqwest::header::RETRY_AFTER,
                            HeaderValue::from_static(ra),
                        );
                    }
                    resp.headers_mut().insert(
                        axum::http::header::CONTENT_TYPE,
                        HeaderValue::from_static("application/json"),
                    );
                    resp
                }
            }),
        );
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });
        (format!("http://{addr}/v1beta"), seen)
    }

    fn steps_fixture(text: &str) -> serde_json::Value {
        serde_json::json!({
            "steps": [
                { "type": "reasoning", "content": [{ "text": "esto no es salida" }] },
                { "type": "model_output", "content": [{ "text": text }] },
                { "type": "model_output", "content": [{ "text": " (segunda parte)" }] }
            ]
        })
    }

    /// Respuesta con un solo paso `model_output` (para JSON: el texto
    /// debe ser exactamente el documento, sin sufijos).
    fn single_step_fixture(text: &str) -> serde_json::Value {
        serde_json::json!({
            "steps": [
                { "type": "model_output", "content": [{ "text": text }] }
            ]
        })
    }

    #[test]
    fn interaction_body_shape() {
        let body = interaction_body(MODEL_DEFAULT, "instr", "hola", None);
        assert_eq!(body["model"], MODEL_DEFAULT);
        assert_eq!(body["input"], "hola");
        assert_eq!(body["system_instruction"], "instr");
        assert_eq!(body["store"], false);
        assert!(body.get("response_format").is_none());

        let fmt = serde_json::json!({ "type": "text", "mime_type": "application/json" });
        let body = interaction_body(MODEL_DEFAULT, "instr", "hola", Some(&fmt));
        assert_eq!(body["response_format"], fmt);
    }

    #[test]
    fn extract_text_joins_model_output_steps() {
        let text = extract_text(&steps_fixture("Hola")).unwrap();
        assert_eq!(text, "Hola (segunda parte)");
    }

    #[test]
    fn extract_text_falls_back_to_output_text() {
        let resp = serde_json::json!({ "output_text": "texto directo" });
        assert_eq!(extract_text(&resp).unwrap(), "texto directo");
    }

    #[test]
    fn extract_text_errors_when_no_text() {
        assert!(matches!(extract_text(&serde_json::json!({})), Err(GeminiError::NoText)));
        let only_reasoning = serde_json::json!({
            "steps": [{ "type": "reasoning", "content": [{ "text": "nada útil" }] }]
        });
        assert!(matches!(
            extract_text(&only_reasoning),
            Err(GeminiError::NoText)
        ));
    }

    #[test]
    fn extract_json_text_strips_fences() {
        assert_eq!(extract_json_text("  {\"a\":1}  "), "{\"a\":1}");
        assert_eq!(
            extract_json_text("```json\n{\"a\":1}\n```"),
            "{\"a\":1}"
        );
        assert_eq!(extract_json_text("```\n{\"a\":1}\n```"), "{\"a\":1}");
        assert_eq!(extract_json_text("```JSON\n{\"a\":1}\n```"), "{\"a\":1}");
    }

    #[test]
    fn parse_retry_after_reads_seconds() {
        let mut headers = HeaderMap::new();
        assert_eq!(parse_retry_after(&headers), None);
        headers.insert(
            reqwest::header::RETRY_AFTER,
            HeaderValue::from_static("120"),
        );
        assert_eq!(parse_retry_after(&headers), Some(120));
        headers.insert(
            reqwest::header::RETRY_AFTER,
            HeaderValue::from_static("abc"),
        );
        assert_eq!(parse_retry_after(&headers), None);
    }

    #[test]
    fn counter_id_format() {
        assert_eq!(
            counter_id(MODEL_DEFAULT, "2026-11-30").as_deref(),
            Some("gemini-flash-lite-2026-11-30")
        );
        assert_eq!(
            counter_id(MODEL_FALLBACK, "2026-11-30").as_deref(),
            Some("gemini-flash-2026-11-30")
        );
        assert_eq!(model_key(MODEL_DEFAULT), Some("flash-lite"));
        assert_eq!(model_key(MODEL_FALLBACK), Some("flash"));
        assert_eq!(model_key("gemini-4-neon"), None);
        assert_eq!(counter_id("gemini-4-neon", "2026-11-30"), None);
    }

    #[test]
    fn prompts_load_and_match_constants() {
        let prompts = Prompts::load().unwrap();
        assert_eq!(prompts.tutor.model_default, MODEL_DEFAULT);
        assert_eq!(prompts.tutor.model_fallback, MODEL_FALLBACK);
        assert_eq!(prompts.generate.model_default, MODEL_DEFAULT);
        assert_eq!(prompts.generate.model_fallback, MODEL_FALLBACK);
        assert!(prompts.generate.response_format.is_some());
        assert!(prompts.tutor.response_format.is_none());
        assert!(prompts.tutor.system_instruction.contains("Sine"));
        assert!(prompts
            .generate
            .system_instruction
            .contains("Return only the lesson JSON object"));
    }

    #[test]
    fn prompt_validation_rejects_wrong_model() {
        let mut file = Prompts::load().unwrap().tutor;
        file.model_default = "gemini-4-neon".to_string();
        assert!(matches!(
            validate_prompt_file(&file, "tutor"),
            Err(GeminiError::InvalidPrompt(_))
        ));
    }

    #[test]
    fn render_tutor_input_uses_fields() {
        let out = render_tutor_input(
            "A2",
            &["greetings".to_string(), "numbers".to_string()],
            "Hello, how are you?",
        );
        assert!(out.contains("A2"));
        assert!(out.contains("greetings, numbers"));
        assert!(out.contains("Hello, how are you?"));

        let out = render_tutor_input("A1", &[], "Hi");
        assert!(out.contains("ninguno"));
    }

    #[test]
    fn render_generate_input_embeds_context() {
        let ctx = serde_json::json!({ "failed_topics": ["past tense"], "level": "A2" });
        let out = render_generate_input("A2", &ctx);
        assert!(out.contains("A2"));
        assert!(out.contains("past tense"));
    }

    #[tokio::test]
    async fn chat_returns_text_on_200() {
        let (base, seen) = spawn_mock(StatusCode::OK, None, steps_fixture("Hello, student!")).await;
        let client = GeminiClient::with_base_url(Some("test-key".to_string()), base);
        let out = client
            .chat(MODEL_DEFAULT, "instr", "Hi")
            .await
            .unwrap();
        assert_eq!(out, "Hello, student! (segunda parte)");
        let s = seen.lock().unwrap();
        assert_eq!(s.api_key.as_deref(), Some("test-key"));
        assert_eq!(s.api_revision.as_deref(), Some(GEMINI_API_REVISION));
        assert_eq!(s.store, Some(false));
        assert_eq!(s.model.as_deref(), Some(MODEL_DEFAULT));
    }

    #[tokio::test]
    async fn chat_returns_rate_limited_on_429() {
        let (base, _seen) =
            spawn_mock(StatusCode::TOO_MANY_REQUESTS, Some("120"), serde_json::json!({})).await;
        let client = GeminiClient::with_base_url(Some("test-key".to_string()), base);
        let err = client.chat(MODEL_DEFAULT, "instr", "Hi").await.unwrap_err();
        assert!(matches!(
            err,
            GeminiError::RateLimited { retry_after: Some(120) }
        ));
    }

    #[tokio::test]
    async fn chat_returns_status_on_400() {
        let (base, _seen) =
            spawn_mock(StatusCode::BAD_REQUEST, None, serde_json::json!({})).await;
        let client = GeminiClient::with_base_url(Some("test-key".to_string()), base);
        let err = client.chat(MODEL_DEFAULT, "instr", "Hi").await.unwrap_err();
        assert!(matches!(
            err,
            GeminiError::Status { status: 400, .. }
        ));
    }

    #[tokio::test]
    async fn chat_without_key_returns_no_api_key_without_http() {
        // Puerto cerrado: si el cliente intentara llamar, fallaría con
        // Http, no con NoApiKey. La comprobación es antes de la red.
        let client = GeminiClient::with_base_url(None, "http://127.0.0.1:9/v1beta");
        assert!(!client.is_configured());
        let err = client.chat(MODEL_DEFAULT, "instr", "Hi").await.unwrap_err();
        assert!(matches!(err, GeminiError::NoApiKey));
    }

    #[tokio::test]
    async fn generate_lesson_json_parses_json() {
        let lesson = serde_json::json!({
            "level": "A2",
            "title": "My routine",
            "topics": ["daily routine"],
            "vocabulary": [],
            "phrases": [],
            "grammar": { "rule": "r", "explanation": "e", "example": "x" },
            "questions": []
        });
        let (base, seen) = spawn_mock(
            StatusCode::OK,
            None,
            single_step_fixture(&serde_json::to_string(&lesson).unwrap()),
        )
        .await;
        let client = GeminiClient::with_base_url(Some("test-key".to_string()), base);
        let fmt = serde_json::json!({ "type": "text", "mime_type": "application/json" });
        let out = client
            .generate_lesson_json(MODEL_DEFAULT, "instr", "input", &fmt)
            .await
            .unwrap();
        assert_eq!(out["title"], "My routine");
        assert_eq!(out["level"], "A2");
        let s = seen.lock().unwrap();
        assert_eq!(s.model.as_deref(), Some(MODEL_DEFAULT));
    }

    #[tokio::test]
    async fn generate_lesson_json_rejects_invalid_json() {
        let (base, _seen) =
            spawn_mock(StatusCode::OK, None, steps_fixture("esto no es JSON")).await;
        let client = GeminiClient::with_base_url(Some("test-key".to_string()), base);
        let fmt = serde_json::json!({ "type": "text", "mime_type": "application/json" });
        let err = client
            .generate_lesson_json(MODEL_DEFAULT, "instr", "input", &fmt)
            .await
            .unwrap_err();
        assert!(matches!(err, GeminiError::InvalidJson(_)));
    }
}
