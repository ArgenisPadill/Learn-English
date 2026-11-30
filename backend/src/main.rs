//! Learn English — backend Rust + Axum (Fase 1, pasos 3–4: Nivel 1 + ciclo
//! adaptativo y diccionario).
//!
//! En este paso el esqueleto es `GET /api/health` (profundo, ADR §5/C13),
//! el catálogo mínimo de errores (ADR §5/C10), `Cache-Control: no-store` en
//! las respuestas (C20), CORS con el origen de desarrollo (C19),
//! `GET /api/placement` (la prueba de nivel fija, ADR §5/§9.3),
//! `GET /api/lessons` y `GET /api/lessons/{id}` (las lecciones fijas,
//! ADR §5/§9.1), `GET /api/level-up-exam` (el examen de subida,
//! ADR §5/§9.3) y los dos endpoints de IA, `POST /api/ai/chat` y
//! `POST /api/lessons/generate` (ADR §5/§10.1), detrás del rate limit
//! del 80% (ADR §3, B3, C15). En el paso 4 se añade
//! `GET /api/dictionary` (+ `?q=`, ADR §5/§9.2, C20). En el paso 5 se
//! añade `GET /api/practice?lessons=…&failed=…` (ADR §5/§9.1, C9).
//! No hay endpoint de progreso (ADR §5:
//! queda fuera de la Fase 1). Sin clave de Gemini, los endpoints de IA
//! responden 503 y el contenido fijo sigue funcionando (ADR §11).

mod ai;
mod config;
mod dictionary;
mod error;
mod gemini;
mod health;
mod lessons;
mod levelup;
mod placement;
mod practice;
mod ratelimit;
mod state;

use std::net::SocketAddr;
use std::time::Duration;

use axum::{
    http::{HeaderValue, Method},
    middleware,
    routing::{get, post},
    Router,
};
use tokio::time::timeout;
use tower_http::cors::{AllowOrigin, CorsLayer};
use tracing::{error, info, warn};

use config::Config;
use state::AppState;

/// Tiempo máximo del ping a Atlas al arrancar (fallo rápido, ADR §7/C14).
const STARTUP_PING_TIMEOUT_SECS: u64 = 10;

#[tokio::main]
async fn main() {
    // Nivel de registro: RUST_LOG si está fijado; si no, `info` (sin RUST_LOG
    // el filtro por defecto de EnvFilter solo mostraría errores y el arranque
    // quedaría mudo: ni el aviso de MONGODB_URI ausente ni el puerto).
    let filter = tracing_subscriber::EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info"));
    tracing_subscriber::fmt().with_env_filter(filter).init();

    let config = Config::from_env();

    // MongoDB: si hay URI, ping al arrancar; si Atlas no responde, fallo rápido.
    let mongo = match config.mongodb_uri.as_deref() {
        Some(uri) => match build_client(uri).await {
            Ok(client) => {
                info!("MongoDB Atlas: ping al arrancar correcto");
                Some(client)
            }
            Err(message) => {
                error!("MongoDB Atlas no responde al arrancar (MONGODB_URI configurada): {message}; fallo rápido");
                std::process::exit(1);
            }
        },
        None => {
            warn!("MONGODB_URI no configurada: el backend arranca degradado (GET /api/health responderá 503 hasta que se configure)");
            None
        }
    };

    // Los prompts se cargan y validan al arrancar: el modelo que traen
    // debe ser exactamente el fijado en ADR §8; si alguien cambia la
    // cadena en un JSON sin cambiar la constante, el arranque falla con
    // un error claro en vez de llamar a un modelo distinto.
    let prompts = match gemini::Prompts::load() {
        Ok(prompts) => prompts,
        Err(message) => {
            error!("No se pudieron cargar los prompts de Gemini: {message}; fallo rápido");
            std::process::exit(1);
        }
    };

    // La clave de Gemini es opcional al arrancar: sin ella los endpoints
    // de IA responden 503, pero el contenido fijo sigue funcionando
    // (ADR §11). Su valor nunca se registra.
    let gemini_client = gemini::GeminiClient::new(config.gemini_api_key.clone());
    if gemini_client.is_configured() {
        info!("GEMINI_API_KEY configurada (su valor nunca se registra)");
    } else {
        warn!("GEMINI_API_KEY no configurada: los endpoints de IA responderán 503 (ADR §11)");
    }

    let state = AppState {
        mongo,
        database_name: config.database_name.clone(),
        gemini: gemini_client,
        prompts,
        rate_limiter: ratelimit::RateLimiter::new(),
    };

    let app = Router::new()
        .route("/api/health", get(health::handler))
        .route("/api/placement", get(placement::handler))
        .route("/api/lessons", get(lessons::list_handler))
        .route("/api/lessons/{id}", get(lessons::detail_handler))
        .route("/api/level-up-exam", get(levelup::handler))
        .route("/api/dictionary", get(dictionary::handler))
        .route("/api/practice", get(practice::handler))
        .route("/api/ai/chat", post(ai::chat_handler))
        .route("/api/lessons/generate", post(ai::generate_handler))
        .fallback(error::not_found_handler)
        .layer(middleware::from_fn(no_store))
        .layer(cors_layer(&config))
        .with_state(state);

    let addr = SocketAddr::new(config.host, config.port);
    info!(
        "Learn English backend escuchando en {addr} (origen permitido por CORS: {})",
        config.allowed_origin
    );
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("no se pudo enlazar el puerto");
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await
    .expect("el servidor falló");
}

/// Crea el cliente de MongoDB y verifica con un ping que Atlas responde.
async fn build_client(uri: &str) -> Result<mongodb::Client, String> {
    let client = mongodb::Client::with_uri_str(uri)
        .await
        .map_err(|e| format!("no se pudo crear el cliente de MongoDB: {e}"))?;
    let admin = client.database("admin");
    let ping = admin.run_command(mongodb::bson::doc! { "ping": 1 });
    match timeout(Duration::from_secs(STARTUP_PING_TIMEOUT_SECS), ping).await {
        Ok(Ok(_)) => Ok(client),
        Ok(Err(e)) => Err(format!("ping a Atlas falló: {e}")),
        Err(_) => Err(format!(
            "ping a Atlas agotó el tiempo ({STARTUP_PING_TIMEOUT_SECS} s)"
        )),
    }
}

/// `Cache-Control: no-store` en todas las respuestas de la API (ADR §5/C20):
/// la PWA/service worker no debe servir contenido obsoleto tras un seed nuevo.
async fn no_store(
    req: axum::extract::Request,
    next: middleware::Next,
) -> axum::response::Response {
    let mut response = next.run(req).await;
    response.headers_mut().insert(
        axum::http::header::CACHE_CONTROL,
        HeaderValue::from_static("no-store"),
    );
    response
}

/// CORS (ADR §11/C19): solo el origen del frontend. En desarrollo es
/// `http://localhost:5173` (el origen incluye el puerto); en producción es la
/// URL de Cloudflare Pages y se fija con `ALLOWED_ORIGIN` al desplegar (D4).
fn cors_layer(config: &Config) -> CorsLayer {
    let origin: HeaderValue = config
        .allowed_origin
        .parse()
        .expect("ALLOWED_ORIGIN no es un origen válido");
    CorsLayer::new()
        .allow_origin(AllowOrigin::exact(origin))
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers([axum::http::header::CONTENT_TYPE])
        .max_age(Duration::from_secs(600))
}
