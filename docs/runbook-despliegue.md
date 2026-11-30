# Runbook — Despliegue a producción (Learn English, Fase 1)

**Dueño:** DevOps Engineer (agente n.º 13). **Puerta:** D4 (no D3).
**Criterios que cubre:** CA-33 (sitio publicado en Cloudflare Pages), CA-34
(backend desplegado en un servicio gratis y la app lo usa).
**Fuentes:** ADR §4, §5, §11, §12, §13 (decisión 4); plan D3 §1 (paso 6), §3.

> **D4, no D3.** Este runbook prepara el despliegue; no lo ejecuta.
> La publicación exige dos cosas antes: la puerta de seguridad pasada
> (RNF-03, CA-36) y el sí de Argenis registrado por cada acción (RNF-04,
> CA-37). El script `scripts/deploy.sh` no hace nada sin `--confirm`.

## 1. Orden de despliegue (C21)

**Backend (Render) antes que frontend (Pages) en cada publicación**, porque no
hay negociación de versión que absorba un desajuste. El frontend se despliega
solo cuando `GET <RENDER_BACKEND_URL>/api/health` responde `{"status":"ok","database":"connected"}`.

## 2. Antes de desplegar (checklist D4)

- [ ] Puerta de seguridad pasada: veredicto de Ciberseguridad (n.º 15) sobre
      repo, dependencias y código, sin hallazgos bloqueantes (CA-36, CA-G5).
- [ ] Pruebas en verde: veredicto de QA (n.º 14), cero defectos bloqueantes (CA-G2).
- [ ] Sí de Argenis registrado para esta publicación (RNF-04, CA-37).
- [ ] Repo limpio: `git status` sin cambios pendientes; ninguna clave, cadena de
      conexión, correo, CURP/RFC ni progreso personal en el repo (RNF-02, CA-35).
- [ ] `Cargo.lock` y `package-lock.json` versionados (C19).
- [ ] Contenido sembrado y revisado por Argenis (RF-28).

## 3. Backend en Render (servicio web gratis)

Servicio elegido por el ADR §4: Render, plan gratis permanente, sin tarjeta
(750 h/mes, 512 MB RAM). Fly.io y Cloud Run están descartados (exigen tarjeta
o mueren a los 7 días).

1. En el dashboard de Render, crear el servicio web desde el repo
   `ArgenisPadill/Learn-English`, rama `main`, sincronizando el Blueprint
   `render.yaml` (o conectar el repo y dejar que Render lo detecte).
2. Fijar las variables de entorno **en el dashboard, nunca en el repo**:
   `MONGODB_URI` (cadena de Atlas, baúl `custom.mongodb`) y `GEMINI_API_KEY`
   (baúl `custom.gemini`). `PORT` lo fija Render.
3. Esperar a que el despliegue termine (la compilación de Rust tarda minutos).
4. Verificar: `curl https://<tu-servicio>.onrender.com/api/health` → `{"status":"ok","database":"connected"}`.
5. Anotar la URL pública en el ADR y en el README (ADR §12: nombre y URL del
   servicio se crean al desplegar).

Notas: el servicio se duerme tras 15 min sin tráfico y tarda ~30–60 s en
despertar; el frontend muestra estado de carga y el timeout es ≥90 s (C13).
**Sin keep-alive en la Fase 1** (ADR §4). El Postgres gratis de Render no se usa.

Alternativa por script: con `RENDER_DEPLOY_HOOK` (URL del hook de despliegue,
en el entorno, nunca en el repo), `scripts/deploy.sh --confirm` dispara el
despliegue y espera a `/api/health` antes de seguir.

## 4. Frontend en Cloudflare Pages

1. En el dashboard de Cloudflare, crear el proyecto Pages `learn-english`
   (nombre propuesto; se confirma al crearlo y se anota en el ADR y el README).
2. Fijar la variable de entorno de build `VITE_API_URL` con la URL pública del
   backend en Render (ADR §5, C12). Es variable de build: cambiarla exige
   reconstruir.
3. Build: `npm run build` en `frontend/`; salida: `frontend/dist`.
   O por script: `scripts/deploy.sh --confirm` (despliega con wrangler;
   necesita `CLOUDFLARE_API_TOKEN` y `CLOUDFLARE_ACCOUNT_ID` en el entorno).
4. Verificar: abrir el sitio de Pages, hacer la prueba de nivel y comprobar
   que la app usa el backend (CA-33, CA-34).

## 5. Después de publicar

- Verificación en producción (CA-33, CA-34): sitio abre sin costo, prueba de
  nivel responde, `/api/health` responde `{"status":"ok","database":"connected"}`.
- **El repo pasa de privado a público solo cuando la app esté publicada en su
  servidor y funcionando** (decisión de Argenis, 29 nov 2026 00:29). No antes.
- Anotar en el ADR y en el README: URL del servicio en Render, URL del proyecto
  en Pages, fecha de la publicación y el sí de Argenis (ADR §12).
- Si algo falla en producción: el rollback es redesplegar el commit anterior
  (Render y Pages guardan el historial); el contenido sembrado se restaura
  desde Git (la fuente curada es el repo).

## 6. Lo que NO se hace en el despliegue

- No se suben secretos al repo ni a los archivos de configuración (`render.yaml`
  lleva `sync: false` en `MONGODB_URI` y `GEMINI_API_KEY`).
- No se despliega el frontend antes que el backend (C21).
- No se publica sin la puerta de seguridad ni sin el sí de Argenis.
- No hay keep-alive en la Fase 1 (si Argenis lo pide después, se añade con su
  propio cambio, ADR §12).
