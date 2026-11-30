# Runbook — Arranque local (Learn English, Fase 1)

**Dueño:** DevOps Engineer (agente n.º 13). **Paso D3:** 1 (cimientos).
**Criterios que cubre:** CA-25 (el README permite arrancar el backend en local),
CA-G3 (el sitio arranca con las instrucciones del README sin intervención manual).
**Fuentes:** ADR §0, §4, §5, §7, §11; plan D3 §1 (paso 1) y §2.

## 1. Qué se arranca

| Pieza | Dónde corre | Puerto | Comando |
|---|---|---|---|
| Backend (Rust + Axum) | `backend/` | 3000 (`PORT`) | `cargo run` |
| Frontend (TypeScript + React + Vite) | `frontend/` | 5173 (Vite) | `npm run dev` |
| Base de datos | Atlas, clúster `learn-english` (M0 gratis) | — | No corre en local; el backend se conecta por `MONGODB_URI` |

El frontend conoce la URL del backend por `VITE_API_URL` (ADR §5, C12);
en local vale `http://localhost:3000`. El origen CORS en desarrollo es
`http://localhost:5173` (ADR §11, C19: el origen incluye el puerto).

## 2. Prerrequisitos

Correr primero `./scripts/check-prereqs.sh`. Lo que comprueba:

- **Node.js 18+ y npm** — el frontend usa Vite. (Esta máquina trae Node 24.)
- **Rust (cargo/rustc)** — el backend es Rust + Axum. Si falta, instalar con
  rustup: `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh`
  y reabrir la terminal. Render compila Rust en la nube, así que en local
  solo hace falta para desarrollar y probar.
- **git**.
- **`backend/.env`** — ver §3.
- **Contenido curado** — 8 archivos JSON en `content/lessons/` (paso 0.2 del
  plan D3; lo cura Geek y lo revisa Argenis antes de sembrar).

El script no instala nada: si falta algo, dice cómo instalarlo.

## 3. Variables de entorno (secretos)

Nunca van al repo (RNF-02). Copiar la plantilla y rellenar con los valores del
baúl seguro (los tiene el Director; `custom.mongodb` para `MONGODB_URI`,
`custom.gemini` para `GEMINI_API_KEY`):

```sh
cp backend/.env.example backend/.env
# Editar backend/.env: MONGODB_URI y GEMINI_API_KEY. No subirlo nunca.
```

- `MONGODB_URI` — cadena de Atlas del clúster `learn-english`.
- `GEMINI_API_KEY` — clave de Google AI Studio, proyecto "Default Gemini Project".
  El backend arranca sin ella, pero `/api/ai/chat` responde `503` (ADR §11).
- `PORT` — puerto local del backend, por defecto 3000. En Render lo fija Render.

## 4. Arranque

```sh
./scripts/check-prereqs.sh   # una vez, antes de arrancar
./scripts/dev.sh             # backend + frontend juntos (Ctrl+C para parar)
# o por separado:
./scripts/dev.sh --backend-only
./scripts/dev.sh --frontend-only
```

Comprobar que todo está arriba:

```sh
curl http://localhost:3000/api/health
# Esperado: {"status":"ok","database":"connected"} (profundo: incluye ping a Atlas; 503 si Atlas cae o si no hay MONGODB_URI, C13)
```

Abrir el frontend en `http://localhost:5173`.

## 5. Seed (siembra) — manual, nunca en arranque

El seed es un paso manual del runbook (ADR §7, C14): el arranque nunca escribe
en la base. La implementación (`scripts/seed.mjs`) está entregada y validada
(29 documentos, 0 errores en seco); el envoltorio es `./scripts/seed.sh`.

```sh
./scripts/seed.sh --dry-run   # valida los JSON sin escribir nada
./scripts/seed.sh --apply     # valida y escribe en Atlas (clúster learn-english)
```

Contrato del seed (ADR §7, C3): valida cada JSON contra su esquema y **falla
sin escribir nada** si un documento es inválido; borra los documentos cuyo `id`
ya no existe en la fuente curada e informa de los borrados en su salida.
Total a sembrar: 29 documentos (8 lecciones + 20 palabras + 1 prueba con sus
3 juegos de examen). Orden: (1) contenido curado y revisado por Argenis;
(2) seed en seco; (3) seed real; (4) verificación por listado;
(5) `GET /api/lessons`, `/api/dictionary` y `/api/placement` devuelven lo sembrado.
**Respaldo antes del primer seed:** Base de datos exporta el estado previo de
las colecciones (si existe); el borrado de huérfanos es reversible desde Git.

## 6. Notas de desarrollo local

- **Arranque en frío:** solo afecta a Render en producción (30–60 s tras
  15 min sin tráfico, ADR §4). En local no hay sueño: el backend responde al
  instante. El frontend muestra estado de carga en la primera llamada a la API
  (no un error) y el timeout de la primera llamada es ≥90 s (C13).
- **Sin keep-alive en la Fase 1** (ADR §4, opción a): aceptado.
- **Caché:** las respuestas de la API llevan `Cache-Control: no-store` (C20);
  tras cada seed, verificar que la API devuelve lo nuevo.
- **Progreso:** vive solo en localStorage (RF-14). No hay endpoint de progreso
  en la Fase 1 (ADR §5); nada del progreso sale del navegador.

## 7. Problemas habituales

| Síntoma | Causa probable | Qué hacer |
|---|---|---|
| `cargo: command not found` | Sin toolchain de Rust | Instalar con rustup (ver §2) y reabrir la terminal |
| `FALTA backend/.env` | Sin variables de entorno | Copiar `backend/.env.example` y rellenar desde el baúl (ver §3) |
| `/api/health` responde `503` | Atlas no responde | Revisar `MONGODB_URI` y la conexión; el backend falla rápido si Atlas cae (ADR §7) |
| El frontend no llega al backend | `VITE_API_URL` mal puesta | Debe ser `http://localhost:3000` en local; reiniciar `npm run dev` tras cambiarla (es variable de build) |
| Puerto en uso | Otro proceso en 3000 o 5173 | Parar el proceso anterior o cambiar `PORT` (backend) |
| `seed.sh --dry-run` falla | Un JSON es inválido | Corregir el JSON de origen; el seed no escribe nada si algo es inválido (ADR §7, C3) |
