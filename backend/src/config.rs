//! Configuración del backend, leída del entorno.
//!
//! - `HOST` / `PORT`: dónde escucha el servidor (por defecto 127.0.0.1:3000).
//! - `MONGODB_URI`: cadena de conexión de Atlas (clúster `learn-english`).
//!   Opcional al arrancar: sin ella el backend arranca degradado y
//!   `GET /api/health` responde 503 hasta que se configure (ADR §7/C14).
//! - `GEMINI_API_KEY`: clave de Gemini. Opcional: sin ella el backend arranca
//!   igual y los endpoints de IA responden 503 (ADR §11).
//! - `ALLOWED_ORIGIN`: origen del frontend permitido por CORS (por defecto
//!   `http://localhost:5173`, ADR §11/C19). En producción es la URL de
//!   Cloudflare Pages y se fija al desplegar (D4).
//!
//! Los valores reales nunca van en archivos: `.env` solo existe en local y
//! está en `.gitignore`; en Render las variables se fijan en el panel.

use std::net::IpAddr;

#[derive(Debug, Clone)]
pub struct Config {
    pub host: IpAddr,
    pub port: u16,
    pub mongodb_uri: Option<String>,
    pub gemini_api_key: Option<String>,
    pub allowed_origin: String,
    /// Nombre de la base de datos, con el mismo criterio que el seed
    /// (`scripts/seed.mjs`, función `dbNameFrom`): `MONGODB_DB` > base de
    /// la URI > `"learn-english"` (ADR §7; observación del Tech Lead, paso 1).
    pub database_name: String,
}

/// Resuelve el nombre de la base de datos con el criterio del seed:
/// `MONGODB_DB` (o su equivalente `env_db`) > base de la URI > `"learn-english"`.
/// Función pura (sin leer el entorno) para poder probarla.
pub fn resolve_database_name(
    mongodb_uri: Option<&str>,
    env_db: Option<&str>,
) -> String {
    if let Some(db) = env_db.filter(|v| !v.trim().is_empty()) {
        return db.trim().to_string();
    }
    if let Some(uri) = mongodb_uri {
        if let Some(db) = db_name_from_uri(uri) {
            return db;
        }
    }
    "learn-english".to_string()
}

/// Base de datos de una URI de MongoDB: el segmento de ruta tras el host,
/// hasta `?` o `#`, sin la barra inicial. `None` si la URI no trae base.
fn db_name_from_uri(uri: &str) -> Option<String> {
    let after_scheme = uri.split("://").nth(1)?;
    let path = after_scheme.split('/').nth(1)?;
    let raw = path.split(['?', '#']).next()?;
    if raw.is_empty() {
        return None;
    }
    Some(percent_decode(raw))
}

/// Decodificación mínima de `%XX` (la URI puede traer la base codificada).
fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(n) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(n);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

impl Config {
    pub fn from_env() -> Self {
        // `.env` solo existe en desarrollo local; si no hay archivo, no pasa nada.
        let _ = dotenvy::dotenv();

        let host = std::env::var("HOST")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(IpAddr::from([127, 0, 0, 1]));

        let port = std::env::var("PORT")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(3000);

        let mongodb_uri = std::env::var("MONGODB_URI")
            .ok()
            .filter(|v| !v.trim().is_empty());

        let gemini_api_key = std::env::var("GEMINI_API_KEY")
            .ok()
            .filter(|v| !v.trim().is_empty());

        let allowed_origin = std::env::var("ALLOWED_ORIGIN")
            .ok()
            .filter(|v| !v.trim().is_empty())
            .unwrap_or_else(|| "http://localhost:5173".to_string());

        let database_name = resolve_database_name(
            mongodb_uri.as_deref(),
            std::env::var("MONGODB_DB").ok().as_deref(),
        );

        Self {
            host,
            port,
            mongodb_uri,
            gemini_api_key,
            allowed_origin,
            database_name,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mongodb_db_manda_sobre_la_uri() {
        assert_eq!(
            resolve_database_name(
                Some("mongodb://127.0.0.1:27017/de-la-uri"),
                Some("de-env")
            ),
            "de-env"
        );
    }

    #[test]
    fn base_de_la_uri_cuando_no_hay_env() {
        assert_eq!(
            resolve_database_name(
                Some("mongodb://127.0.0.1:27017/learn-english"),
                None
            ),
            "learn-english"
        );
    }

    #[test]
    fn uri_srv_con_opciones() {
        assert_eq!(
            resolve_database_name(
                Some("mongodb+srv://u:p@cluster.example.net/mi-base?retryWrites=true&w=majority"),
                None
            ),
            "mi-base"
        );
    }

    #[test]
    fn uri_sin_base_usa_el_defecto() {
        assert_eq!(
            resolve_database_name(Some("mongodb://127.0.0.1:27017/"), None),
            "learn-english"
        );
        assert_eq!(
            resolve_database_name(Some("mongodb://127.0.0.1:27017"), None),
            "learn-english"
        );
    }

    #[test]
    fn sin_uri_usa_el_defecto() {
        assert_eq!(resolve_database_name(None, None), "learn-english");
    }

    #[test]
    fn base_codificada_se_decodifica() {
        assert_eq!(
            resolve_database_name(
                Some("mongodb://127.0.0.1:27017/mi%2Dbase"),
                None
            ),
            "mi-base"
        );
    }
}
