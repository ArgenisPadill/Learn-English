//! Rate limiting del backend (ADR §3, correcciones B3 y C15).
//!
//! Tres límites, en este orden (el primero que se agota responde 429):
//!
//! 1. **Tope por IP y por minuto** (B3): cada IP puede hacer como máximo el
//!    tope por minuto del modelo (Flash-Lite 12/min, Flash 4/min) en los
//!    endpoints de IA. La IP sale del encabezado `X-Forwarded-For` (proxy
//!    de confianza de Render); sin él, de la conexión TCP (desarrollo
//!    local). El presupuesto diario sigue siendo global.
//! 2. **Tope global por minuto**: el 80% del RPM verificado del modelo.
//! 3. **Tope diario global**: el 80% de la RPD verificada del modelo
//!    (Flash-Lite 400/día, Flash 16/día), con el contador persistido en
//!    Atlas (colección `counters`, un documento por modelo y día), no en
//!    memoria: sobrevive a los reinicios y al sueño de Render.
//!
//! Los topes por minuto (1 y 2) viven en memoria: una ventana de 60 s por
//! clave; un reinicio los resetea, y el contador diario (3) sigue siendo
//! el que protege el presupuesto de verdad. El contador diario se
//! incrementa de forma atómica (`find_one_and_update` con filtro
//! `count < tope`): si dos llamadas llegan a la vez, solo una pasa el
//! tope; el incremento se hace antes de llamar a Gemini (una llamada
//! intentada consume presupuesto, aunque Gemini falle después).
//!
//! El día del contador se corta a medianoche, hora del Pacífico (igual
//! que la RPD de Gemini, §8): la fecha se calcula a mano (sin crates de
//! zona horaria) con la regla de EE. UU. — el horario de verano empieza
//! el segundo domingo de marzo (10:00 UTC) y termina el primer domingo
//! de noviembre (09:00 UTC).
//!
//! **Resguardo de contenido:** los endpoints de solo lectura llevan un
//! tope general de 120 llamadas/minuto por IP contra bucles accidentales
//! (ADR §3). No gasta cuota de Gemini.

use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use axum::http::header::HeaderMap;
use mongodb::bson::{doc, Document};
use mongodb::Collection;

use crate::error::ApiError;
use crate::gemini::{counter_id, MODEL_DEFAULT, MODEL_FALLBACK};

/// Tope diario del 80% para Flash-Lite 3.x (500 RPD verificados, §8/C16).
pub const FLASH_LITE_DAILY_CAP: u32 = 400;
/// Tope por minuto del 80% para Flash-Lite 3.x (15 RPM verificados).
pub const FLASH_LITE_MINUTE_CAP: u32 = 12;
/// Tope diario del 80% para Flash (20 RPD verificados).
pub const FLASH_DAILY_CAP: u32 = 16;
/// Tope por minuto del 80% para Flash (5 RPM verificados).
pub const FLASH_MINUTE_CAP: u32 = 4;
/// Resguardo general de los endpoints de contenido: 120/min por IP.
pub const CONTENT_GUARD_PER_MINUTE: u32 = 120;

/// Topes (diario, por minuto) del modelo. `None` para modelos no fijados.
pub fn caps_for_model(model: &str) -> Option<(u32, u32)> {
    match model {
        MODEL_DEFAULT => Some((FLASH_LITE_DAILY_CAP, FLASH_LITE_MINUTE_CAP)),
        MODEL_FALLBACK => Some((FLASH_DAILY_CAP, FLASH_MINUTE_CAP)),
        _ => None,
    }
}

// ---------------------------------------------------------------------------
// Fecha del Pacífico (cálculo manual, sin crates de zona horaria)
// ---------------------------------------------------------------------------

/// Días desde la época Unix (1970-01-01) hasta la fecha civil dada.
fn days_from_civil(y: i32, m: u32, d: u32) -> i64 {
    let y = if m <= 2 { y - 1 } else { y } as i64;
    let era = y.div_euclid(400);
    let yoe = y.rem_euclid(400);
    let mp = if m > 2 { m - 3 } else { m + 9 } as i64;
    let doy = (153 * mp + 2) / 5 + d as i64 - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// Fecha civil (año, mes, día) de unos días desde la época Unix.
fn civil_from_days(z: i64) -> (i32, u32, u32) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y } as i32, m, d)
}

/// Día del mes de la n-ésima ocurrencia de un día de la semana (0 =
/// domingo) en un mes dado.
fn nth_weekday_of_month(year: i32, month: u32, weekday: u32, n: u32) -> u32 {
    let first_days = days_from_civil(year, month, 1);
    // 1970-01-01 fue jueves; en numeración domingo=0, jueves=4.
    let first_weekday = (first_days + 4).rem_euclid(7) as u32;
    let first = 1 + (weekday + 7 - first_weekday) % 7;
    first + (n - 1) * 7
}

/// Desplazamiento del Pacífico respecto a UTC, en segundos, para un
/// instante dado: -7 h en horario de verano, -8 h en invierno.
/// El horario de verano empieza el segundo domingo de marzo a las 10:00
/// UTC (2:00 PST) y termina el primer domingo de noviembre a las 09:00
/// UTC (2:00 PDT).
fn pacific_offset_secs(utc_secs: i64) -> i64 {
    let days = utc_secs.div_euclid(86_400);
    let (year, _, _) = civil_from_days(days);
    let dst_start =
        days_from_civil(year, 3, nth_weekday_of_month(year, 3, 0, 2)) * 86_400 + 10 * 3600;
    let dst_end =
        days_from_civil(year, 11, nth_weekday_of_month(year, 11, 0, 1)) * 86_400 + 9 * 3600;
    if utc_secs >= dst_start && utc_secs < dst_end {
        -7 * 3600
    } else {
        -8 * 3600
    }
}

/// Fecha de hoy en hora del Pacífico (`YYYY-MM-DD`) y segundos hasta la
/// medianoche del Pacífico siguiente, para el instante dado.
pub fn pacific_today_and_seconds_until_midnight(
    now: SystemTime,
) -> (String, u64) {
    let utc_secs = now
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let offset = pacific_offset_secs(utc_secs);
    let pacific_secs = utc_secs + offset;
    let days = pacific_secs.div_euclid(86_400);
    let (y, m, d) = civil_from_days(days);
    let date = format!("{y:04}-{m:02}-{d:02}");
    let secs_since_midnight = pacific_secs.rem_euclid(86_400);
    let until = (86_400 - secs_since_midnight) as u64;
    (date, until)
}

// ---------------------------------------------------------------------------
// IP del cliente
// ---------------------------------------------------------------------------

/// IP del cliente para los topes por IP: la primera entrada de
/// `X-Forwarded-For` (proxy de confianza de Render, ADR §3/B3); sin ese
/// encabezado, la IP de la conexión TCP (desarrollo local).
pub fn client_ip(headers: &HeaderMap, peer: Option<SocketAddr>) -> String {
    if let Some(forwarded) = headers.get("x-forwarded-for") {
        if let Ok(value) = forwarded.to_str() {
            if let Some(first) = value.split(',').next() {
                let first = first.trim();
                if !first.is_empty() {
                    return first.to_string();
                }
            }
        }
    }
    match peer {
        Some(addr) => addr.ip().to_string(),
        None => "unknown".to_string(),
    }
}

// ---------------------------------------------------------------------------
// Limitador por minuto (en memoria)
// ---------------------------------------------------------------------------

/// Topes por minuto con ventanas fijas de 60 s por clave. `Clone` para
/// guardarlo en `AppState` (el mapa vive detrás de un `Arc`).
#[derive(Debug, Clone)]
pub struct RateLimiter {
    minute: Arc<Mutex<HashMap<String, (Instant, u32)>>>,
}

impl RateLimiter {
    pub fn new() -> Self {
        Self {
            minute: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// Una llamada más en la ventana de 1 minuto de `key`, con tope
    /// `limit`. `Ok` si cabe; `Err(segundos hasta el fin de la ventana)`
    /// si se agota.
    pub fn check_minute(&self, key: &str, limit: u32) -> Result<(), u64> {
        let now = Instant::now();
        let mut map = self.minute.lock().unwrap_or_else(|e| e.into_inner());
        let entry = map.entry(key.to_string()).or_insert((now, 0));
        if now.duration_since(entry.0) >= Duration::from_secs(60) {
            *entry = (now, 1);
            return Ok(());
        }
        if entry.1 < limit {
            entry.1 += 1;
            Ok(())
        } else {
            Err(60 - now.duration_since(entry.0).as_secs())
        }
    }

    /// Resguardo de los endpoints de contenido: 120/min por IP (ADR §3).
    pub fn check_content_guard(&self, ip: &str) -> Result<(), u64> {
        self.check_minute(&format!("content:{ip}"), CONTENT_GUARD_PER_MINUTE)
    }
}

// ---------------------------------------------------------------------------
// Contador diario en Atlas (corrección C15)
// ---------------------------------------------------------------------------

/// Incrementa el contador diario del modelo en `counters` de forma
/// atómica y falla si el presupuesto diario ya está agotado.
///
/// El documento se crea si no existe (`$setOnInsert` con `count: 0`)
/// antes del incremento atómico: así el `find_one_and_update` con el
/// filtro `count < tope` solo devuelve `None` cuando el tope está
/// agotado de verdad (un `upsert` con el filtro `$lt` intentaría
/// insertar un duplicado cuando el documento ya existe al tope).
/// Devuelve `Ok(())` cuando la llamada cabe (ya contada) o `Err` 429
/// diario con `Retry-After` hasta la medianoche del Pacífico.
pub async fn check_and_increment_daily(
    counters: &Collection<Document>,
    counter_id: &str,
    model: &str,
    date: &str,
    cap: u32,
) -> Result<(), ApiError> {
    // El documento del día existe o se crea con count 0 (idempotente;
    // el índice único sobre `id` lo crea el seed, ADR §9.6).
    if let Err(e) = counters
        .update_one(
            doc! { "id": counter_id },
            doc! { "$setOnInsert": { "model": model, "date": date, "count": 0i64 } },
        )
        .with_options(
            mongodb::options::UpdateOptions::builder()
                .upsert(true)
                .build(),
        )
        .await
    {
        tracing::error!("counters: no se pudo asegurar el documento diario: {e}");
        return Err(ApiError::internal(
            "no se pudo comprobar el límite diario de IA",
        ));
    }
    let filter = doc! { "id": counter_id, "count": { "$lt": cap as i64 } };
    let update = doc! { "$inc": { "count": 1i64 } };
    match counters
        .find_one_and_update(filter, update)
        .await
    {
        Ok(Some(_)) => Ok(()),
        Ok(None) => {
            let (_, until) =
                pacific_today_and_seconds_until_midnight(SystemTime::now());
            Err(ApiError::rate_limit_daily(
                "límite diario de IA alcanzado, vuelve mañana",
            )
            .with_retry_after(until))
        }
        Err(e) => {
            tracing::error!("counters: no se pudo incrementar el contador diario: {e}");
            Err(ApiError::internal(
                "no se pudo comprobar el límite diario de IA",
            ))
        }
    }
}

/// Id del contador diario del modelo por defecto para hoy (Pacífico).
/// `None` no puede pasar con el modelo fijado; se devuelve `Option`
/// porque `counter_id` solo conoce los dos modelos fijados.
pub fn today_counter_id(model: &str) -> Option<(String, String)> {
    let (date, _) = pacific_today_and_seconds_until_midnight(SystemTime::now());
    counter_id(model, &date).map(|id| (id, date))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn system_time_at(y: i32, mo: u32, d: u32, h: u32, mi: u32, s: u32) -> SystemTime {
        let days = days_from_civil(y, mo, d);
        UNIX_EPOCH + Duration::from_secs((days * 86_400 + h as i64 * 3600 + mi as i64 * 60 + s as i64) as u64)
    }

    #[test]
    fn fecha_civil_ida_y_vuelta() {
        for (y, m, d) in [(1970, 1, 1), (2026, 11, 29), (2026, 2, 28), (2024, 2, 29), (2000, 3, 1)] {
            let days = days_from_civil(y, m, d);
            assert_eq!(civil_from_days(days), (y, m, d));
        }
    }

    #[test]
    fn pacifico_invierno_utc_menos_ocho() {
        // 2026-11-29 04:00 UTC = 2026-11-28 20:00 PST; hasta medianoche: 4 h.
        let (date, until) =
            pacific_today_and_seconds_until_midnight(system_time_at(2026, 11, 29, 4, 0, 0));
        assert_eq!(date, "2026-11-28");
        assert_eq!(until, 4 * 3600);
    }

    #[test]
    fn pacifico_medianoche_exacta() {
        // 2026-11-30 08:00 UTC = 2026-11-30 00:00 PST; hasta medianoche: 24 h.
        let (date, until) =
            pacific_today_and_seconds_until_midnight(system_time_at(2026, 11, 30, 8, 0, 0));
        assert_eq!(date, "2026-11-30");
        assert_eq!(until, 24 * 3600);
    }

    #[test]
    fn pacifico_verano_utc_menos_siete() {
        // 2026-06-15 12:00 UTC = 2026-06-15 05:00 PDT; hasta medianoche: 19 h.
        let (date, until) =
            pacific_today_and_seconds_until_midnight(system_time_at(2026, 6, 15, 12, 0, 0));
        assert_eq!(date, "2026-06-15");
        assert_eq!(until, 19 * 3600);
    }

    #[test]
    fn horario_de_verano_empieza_segundo_domingo_de_marzo() {
        // 2026: el segundo domingo de marzo es el 8. Antes de las 10:00 UTC
        // sigue siendo PST (-8); a partir de las 10:00 UTC es PDT (-7).
        let (before, _) =
            pacific_today_and_seconds_until_midnight(system_time_at(2026, 3, 8, 9, 59, 59));
        let (after, _) =
            pacific_today_and_seconds_until_midnight(system_time_at(2026, 3, 8, 10, 0, 0));
        assert_eq!(before, "2026-03-08");
        assert_eq!(after, "2026-03-08");
        // La diferencia está en el desplazamiento: 09:59 UTC = 01:59 PST
        // (hasta medianoche: 22 h 1 s); 10:00 UTC = 03:00 PDT (21 h).
        let (_, until_before) =
            pacific_today_and_seconds_until_midnight(system_time_at(2026, 3, 8, 9, 59, 59));
        let (_, until_after) =
            pacific_today_and_seconds_until_midnight(system_time_at(2026, 3, 8, 10, 0, 0));
        assert_eq!(until_before, 22 * 3600 + 1);
        assert_eq!(until_after, 21 * 3600);
    }

    #[test]
    fn horario_de_verano_termina_primer_domingo_de_noviembre() {
        // 2026: el primer domingo de noviembre es el 1. Antes de las 09:00
        // UTC sigue siendo PDT (-7); a partir de las 09:00 UTC es PST (-8).
        let (_, until_before) =
            pacific_today_and_seconds_until_midnight(system_time_at(2026, 11, 1, 8, 59, 59));
        let (_, until_after) =
            pacific_today_and_seconds_until_midnight(system_time_at(2026, 11, 1, 9, 0, 0));
        // 08:59 UTC = 01:59 PDT (hasta medianoche: 22 h 1 s);
        // 09:00 UTC = 01:00 PST (hasta medianoche: 23 h).
        assert_eq!(until_before, 22 * 3600 + 1);
        assert_eq!(until_after, 23 * 3600);
    }

    #[test]
    fn ventana_por_minuto_permite_hasta_el_tope_y_luego_niega() {
        let limiter = RateLimiter::new();
        for _ in 0..3 {
            assert!(limiter.check_minute("clave", 3).is_ok());
        }
        let denied = limiter.check_minute("clave", 3);
        assert!(denied.is_err());
        assert!((1..=60).contains(&denied.unwrap_err()));
        // Otra clave no se ve afectada.
        assert!(limiter.check_minute("otra", 3).is_ok());
    }

    #[test]
    fn ip_del_cliente_prefiere_x_forwarded_for() {
        let mut headers = HeaderMap::new();
        headers.insert(
            "x-forwarded-for",
            "203.0.113.7, 198.51.100.2".parse().unwrap(),
        );
        let peer: SocketAddr = "127.0.0.1:54321".parse().unwrap();
        assert_eq!(client_ip(&headers, Some(peer)), "203.0.113.7");
        let empty = HeaderMap::new();
        assert_eq!(client_ip(&empty, Some(peer)), "127.0.0.1");
        assert_eq!(client_ip(&empty, None), "unknown");
    }

    /// Contador diario contra un mongod local. Ignorado por defecto:
    /// `MONGODB_TEST_URI=mongodb://127.0.0.1:27017/learn-english-test cargo test -- --ignored`.
    /// No toca Gemini: solo la colección `counters`.
    #[tokio::test]
    #[ignore]
    async fn contador_diario_atomico_contra_mongod_local() {
        let uri = std::env::var("MONGODB_TEST_URI")
            .unwrap_or_else(|_| "mongodb://127.0.0.1:27017/learn-english-test".to_string());
        let client = mongodb::Client::with_uri_str(&uri)
            .await
            .expect("mongod local no disponible");
        let counters = client
            .database("learn-english-test")
            .collection::<Document>("counters");
        let id = "gemini-test-2026-11-30";
        counters
            .delete_one(doc! { "id": id })
            .await
            .expect("limpieza previa");
        // Tope 2: las dos primeras pasan, la tercera es 429 diario.
        assert!(check_and_increment_daily(&counters, id, "test-model", "2026-11-30", 2)
            .await
            .is_ok());
        assert!(check_and_increment_daily(&counters, id, "test-model", "2026-11-30", 2)
            .await
            .is_ok());
        let denied = check_and_increment_daily(&counters, id, "test-model", "2026-11-30", 2).await;
        assert!(denied.is_err());
        let err = denied.unwrap_err();
        assert_eq!(err.code, crate::error::ErrorCode::RateLimitDaily);
        assert!(err.retry_after_secs.is_some());
        let doc = counters
            .find_one(doc! { "id": id })
            .await
            .expect("lectura")
            .expect("el documento existe");
        assert_eq!(doc.get_i64("count"), Ok(2));
        counters.delete_one(doc! { "id": id }).await.expect("limpieza");
    }
}
