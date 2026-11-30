# Backend — Learn English, Fase 1

Rust + Axum + Tokio, API REST (ADR §0, §5).

**Dueño:** Desarrollador Backend (agente n.º 7). **Revisión:** Tech Lead (n.º 6).
**Estado (pasos 1–5, verificados):** esqueleto y los 9 endpoints entregados y verificados (`cargo build` limpio, sin avisos; `cargo test` 66 pasadas + 1 ignorada; los 9 endpoints verificados en vivo contra mongod local). No hay endpoint de progreso en la Fase 1 (ADR §5). El backend arranca sin `GEMINI_API_KEY` y `/api/ai/chat` responde `503` (ADR §11).

Variables de entorno: ver `backend/.env.example` (copiar a `backend/.env`, nunca
subir al repo, RNF-02). Arranque local: ver `docs/runbook-arranque-local.md`.

## Qué hay (pasos 1–5)

- `GET /api/health` profundo: ping a Atlas; `200 { "status": "ok", "database": "connected" }` si responde, `503` si la base cae o si no hay `MONGODB_URI` (ADR §5/C13).
- `GET /api/placement`: el documento de la prueba de nivel directo, sin `_id` (paso 2); resguardo de 120/min por IP (ADR §3).
- `GET /api/lessons` (lista, opcional `?level=`) y `GET /api/lessons/{id}` (lección completa, `example` de vocabulario opcional) — paso 3.
- `GET /api/level-up-exam?level=…`: array directo de las 5 preguntas del examen de subida del nivel (B2 o nivel inválido → 400) — paso 3.
- `GET /api/dictionary` (+ `?q=`): las 20 palabras como array directo; `q` es subcadena insensible a mayúsculas en `en` y `es`, con metacaracteres escapados; sin `q` devuelve las 20; sin coincidencias, array vacío (paso 4).
- `GET /api/practice?lessons=…&failed=…`: hasta 10 preguntas de las lecciones indicadas, falladas primero en el orden del parámetro, luego el resto mezclado; menos de 10 → las que haya; sin `lessons` → 400; lección desconocida se ignora (paso 5).
- `POST /api/ai/chat` y `POST /api/lessons/generate` (paso 3): proxy a Gemini con el módulo `src/gemini.rs` (modelo por defecto `gemini-3.5-flash-lite`, alternativa `gemini-3.8-flash`, API Interactions `POST /v1beta/interactions`; `store: false` en cada llamada; sin registro ni persistencia de cuerpos de petición); sin clave responden `503` `ai_unavailable`; el mensaje del chat tiene un tope de 4000 caracteres (400 si se supera).
- Rate limiting (ADR §3, `src/ratelimit.rs`): 80% de la cuota verificada — Flash-Lite 400/día y 12/min, Flash 16/día y 4/min; tope por IP igual al tope por minuto del modelo; contador diario persistido en Atlas (colección `counters`, un documento por modelo y día, fecha del Pacífico); el contador se incrementa ANTES de llamar a Gemini; resguardo general de 120 llamadas/minuto por IP en todos los endpoints de contenido; el `Retry-After` de Gemini se propaga (429 propio >3600 s → `rate_limit_daily`, si no → `rate_limit_minute`; 60 s propio si Gemini no trae ninguno).
- Catálogo de errores (ADR §5/C10): `rate_limit_daily`, `rate_limit_minute`, `ai_unavailable`, `bad_request`, `not_found` (más `internal` para fallos inesperados). Forma: `{ "error": { "code": "...", "message": "..." } }`.
- `Cache-Control: no-store` en todas las respuestas de la API (C20).
- CORS solo con el origen del frontend (`http://localhost:5173` en desarrollo; la URL de Cloudflare Pages se fija al desplegar, C19).
- Sin clave, los endpoints de IA responden 503 (ADR §11); sin URI, el backend arranca degradado. Si hay URI pero Atlas no responde al arrancar, el backend no arranca (fallo rápido, ADR §7/C14).
- Prompts en `backend/prompts/` (`tutor.json`, `generate.json`); generación por lotes en `scripts/batch-generate.mjs` (borradores en `drafts`, revisión antes de publicar, RF-28).

## Verificar

```bash
cargo test
# 66 pasadas + 1 ignorada (el test ignorado del contador atómico se ejecuta
# aparte contra mongod local y pasa).

cargo run
# Sin MONGODB_URI: 503 porque la base no está configurada.
curl -i http://127.0.0.1:3000/api/health
# Con MONGODB_URI real y Atlas arriba: 200 { "status": "ok", "database": "connected" }.

# CORS (origen de desarrollo permitido):
curl -i -H 'Origin: http://localhost:5173' http://127.0.0.1:3000/api/health
# Cualquier ruta que no existe: 404 con el catálogo de errores.
curl -i http://127.0.0.1:3000/api/lo-que-sea
```

`Cargo.lock` se versiona en el repo (C19); no hay versiones flotantes. La
integración con Gemini (paso 3) está entregada y verificada: `src/gemini.rs`
(17 pruebas), prompts en `backend/prompts/` y generación por lotes en
`scripts/batch-generate.mjs`; la prueba en vivo con la clave real es trabajo
del Director (baúl `custom.gemini`).
