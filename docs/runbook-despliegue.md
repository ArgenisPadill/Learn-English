# Runbook — Despliegue a producción (Learn English, Fase 1)

**Dueño:** DevOps Engineer (agente n.º 13). **Puerta:** D4 (no D3).
**Criterios que cubre:** CA-33 (sitio publicado en Firebase Hosting), CA-34
(backend desplegado en un servicio gratis y la app lo usa).
**Fuentes:** ADR §4, §5, §11, §12, §13 (decisión 4); plan D3 §1 (paso 6), §3.

> **D4, no D3.** Este runbook prepara el despliegue; no lo ejecuta.
> La publicación exige dos cosas antes: la puerta de seguridad pasada
> (RNF-03, CA-36) y el sí de Argenis registrado por cada acción (RNF-04,
> CA-37). El script `scripts/deploy.sh` no hace nada sin `--confirm`.

## 1. Orden de despliegue (C21)

**Backend (Railway) antes que frontend (Firebase Hosting) en cada publicación**, porque no
hay negociación de versión que absorba un desajuste. El frontend se despliega
solo cuando `GET https://learn-english-backend-production.up.railway.app/api/health` responde `{"status":"ok","database":"connected"}`.

## 2. Antes de desplegar (checklist D4)

- [ ] Puerta de seguridad pasada: veredicto de Ciberseguridad (n.º 15) sobre
      repo, dependencias y código, sin hallazgos bloqueantes (CA-36, CA-G5).
- [ ] Pruebas en verde: veredicto de QA (n.º 14), cero defectos bloqueantes (CA-G2).
- [ ] Sí de Argenis registrado para esta publicación (RNF-04, CA-37).
- [ ] Repo limpio: `git status` sin cambios pendientes; ninguna clave, cadena de
      conexión, correo, CURP/RFC ni progreso personal en el repo (RNF-02, CA-35).
- [ ] `Cargo.lock` y `package-lock.json` versionados (C19).
- [ ] Contenido sembrado y revisado por Argenis (RF-28).

## 3. Backend en Railway (Trial, luego Free)

Servicio real desde el 30 nov 2026 (ADR §4, nota de supersesión): Railway,
proyecto `zippy-vibrancy`, servicio `learn-english-backend`, región US East
(Virginia), URL https://learn-english-backend-production.up.railway.app.
Render quedó abandonado (la verificación con tarjeta falló 4 veces sin error);
Koyeb, gratis, solo acepta usuarios nuevos de pago. Trial: $5 de crédito,
30 días, sin tarjeta; antes de que termine (~30 dic 2026) hay que cambiar
manualmente a Free y redesplegar.

1. En el dashboard de Railway, el servicio se crea desde el repo
   `ArgenisPadill/Learn-English`, rama `main`, con el `Dockerfile` de la raíz
   (multi-stage Rust → Debian slim). El comando de inicio es
   `./learn-english-backend` (Railway lo pone mal por defecto:
   `./target/release/learn-english-backend`; se corrige en Settings → Deploy).
2. Fijar las variables de entorno **en el dashboard, nunca en el repo**:
   `MONGODB_URI` (cadena de Atlas, baúl `custom.mongodb`), `GEMINI_API_KEY`
   (baúl `custom.gemini`) y `ALLOWED_ORIGIN` (URL pública del frontend:
   `https://learn-english-sine.web.app`). `PORT` lo fija Railway.
3. Esperar a que el despliegue termine (la compilación de Rust tarda ~2 min).
4. Verificar: `curl https://learn-english-backend-production.up.railway.app/api/health` → `{"status":"ok","database":"connected"}`.
5. Anotar la URL pública en el ADR y en el README (ADR §12: nombre y URL del
   servicio se crean al desplegar).

Notas: en Trial no duerme. En Free duerme tras 5–10 min sin tráfico saliente
(el heartbeat del driver de MongoDB cada 10 s puede mantenerlo despierto);
el frontend muestra estado de carga y el timeout es ≥90 s (C13).
**Sin keep-alive en la Fase 1** (ADR §4). El Postgres gratis de Render no se usa
(ni el de Railway: la base de datos es Atlas, RF-25).

El despliegue por script (`scripts/deploy.sh --confirm`) está pendiente de
actualizar al hook de despliegue de Railway; el runbook manual de arriba es el
que vale hasta entonces.

## 4. Frontend en Firebase Hosting

Proyecto real desde el 30 nov 2026 (ADR §4, nota de supersesión):
`learn-english-sine`, URL https://learn-english-sine.web.app, plan Spark
(360 MB/día, suficiente para el piloto). Cloudflare Pages quedó bloqueado
(Turnstile falla en cada carga; login con Google devuelve error OIDC).

Requisitos previos: `firebase-tools` instalado (`npm install -g --prefix
~/.local firebase-tools`, el prefijo global `/usr` no sobrevive a reinicios)
y sesión iniciada (`firebase login --no-localhost` con
`XDG_CONFIG_HOME=~/.config-firebase`; el configstore por defecto falla con
EPERM al guardar el token — ver evidencia de la segunda auditoría).

1. El proyecto ya existe (`learn-english-sine`, creado 30 nov 2026; la CLI no
   pudo añadirle Firebase por un error 411, se añadió desde la consola web).
   El archivo `.firebaserc` apunta a `learn-english-sine` y `firebase.json`
   sirve `frontend/dist` con caché larga en `/assets/**`.
2. Fijar la variable de entorno de build `VITE_API_URL` con la URL pública del
   backend en Railway: `VITE_API_URL=https://learn-english-backend-production.up.railway.app npm run build` en `frontend/`; salida: `frontend/dist`.
   Es variable de build: cambiarla exige reconstruir.
3. Desplegar: `firebase deploy --only hosting` (con el mismo
   `XDG_CONFIG_HOME`). No se usa `wrangler.toml` (era para Pages).
4. Verificar: abrir https://learn-english-sine.web.app, hacer la prueba de
   nivel y comprobar que la app usa el backend (CA-33, CA-34).

## 5. Después de publicar

- Verificación en producción (CA-33, CA-34): sitio abre sin costo, prueba de
  nivel responde, `/api/health` responde `{"status":"ok","database":"connected"}`.
- **El repo pasa de privado a público solo cuando la app esté publicada en su
  servidor y funcionando** (decisión de Argenis, 29 nov 2026 00:29). No antes.
- Anotar en el ADR y en el README: URL del servicio en Railway, URL del proyecto
  en Firebase Hosting, fecha de la publicación y el sí de Argenis (ADR §12).
- Si algo falla en producción: el rollback es redesplegar el commit anterior
  (Railway y Firebase guardan el historial); el contenido sembrado se restaura
  desde Git (la fuente curada es el repo).

## 6. Lo que NO se hace en el despliegue

- No se suben secretos al repo ni a los archivos de configuración (`render.yaml`
  quedó obsoleto con el abandono de Render; las variables viven solo en el
  dashboard de Railway).
- No se despliega el frontend antes que el backend (C21).
- No se publica sin la puerta de seguridad ni sin el sí de Argenis.
- No hay keep-alive en la Fase 1 (si Argenis lo pide después, se añade con su
  propio cambio, ADR §12).
