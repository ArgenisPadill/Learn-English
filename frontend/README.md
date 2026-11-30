# Frontend — Learn English, Fase 1

TypeScript 5.8 + React 19 + Vite 6 + Tailwind v4 + `vite-plugin-pwa`, PWA instalable, responsive (ADR §0).

**Dueño:** Web Developer (agente n.º 8). **Revisión:** Tech Lead (n.º 6).
**Estado (pasos 1–5, verificados):** andamiaje y las 5 piezas entregados y verificados (`npm run typecheck` y `npm run build` limpios; veredicto de QA PASA en los pasos 2–5). Paleta de Sine (ADR §6): ojos `#1B6B7A`, plumaje `#0F3D47`, panza `#DCE9ED`, pico `#E86A24` (en el tema oscuro, teal `#3AA7BA` y naranja `#F07F3C`). La URL del backend se conoce por la variable de entorno de build `VITE_API_URL` (ADR §5, corrección C12); en local apunta a `http://localhost:3000`.

## Qué hay (pasos 1–5)

- Andamiaje (paso 1): `src/main.tsx`, `src/App.tsx`, `src/index.css` (tokens de la paleta, regla 60-30-10, `.card` Bento y `.glass` solo para header, tarjetas de lección y modales), `src/theme.ts` (preferencia en `learn-english-theme`, tema del sistema al primer uso, script anti-parpadeo en `index.html`), `src/lib/api.ts` (base por `VITE_API_URL`, timeout de primera llamada 90 s, ping a `GET /api/health` al arrancar, catálogo de errores).
- PWA: manifiesto (`lang: es`, `standalone`, `theme_color #0f3d47`, iconos 192/512/maskable generados del retrato oficial de Sine) y service worker con `NetworkOnly` para `/api/*` (las respuestas llevan `no-store`, C20); precache solo del shell (14 entradas).
- Sine: solo los 6 assets de la propuesta visual aprobada en `public/assets/sine/` (5 poses webp + `tutor-sine.jpg`); el shell usa el retrato como avatar y `sine-waving.webp` en la bienvenida. Nada inventado.
- Navegación completa (pasos 2–5): Inicio, Lecciones, Progreso, Tutor IA, Prueba de nivel, Diccionario y Práctica; no queda ninguna sección pendiente en la Fase 1.
- Prueba de nivel (paso 2): `PlacementTest.tsx` (20 preguntas, una pasada, orden ascendente) + `src/lib/placement.ts` (regla de escalera con el umbral leído del documento, no quemado) y la pregunta tras la prueba (empezar en el nivel obtenido o desde el principio).
- Nivel 1 y ciclo adaptativo (paso 3): `LessonView.tsx`, `LessonsListView.tsx`, `ProgressView.tsx` (aviso permanente de pérdida de progreso, % del nivel, sesiones del nivel, repaso de lo fallado), `LevelUpButton.tsx` (visible pero deshabilitado por debajo del 100% mostrando el %, habilitado al 100%, bloqueado con el tiempo restante, ausente en B2), `LevelCompleteView.tsx`, `LevelUpExamView.tsx`, `TutorChat.tsx` (aviso visible de no escribir datos personales) y las libs `lessons.ts`, `levelup.ts` (26/26 pruebas de subida de nivel en `scripts/paso3-verificacion/`), `tutor.ts`, `speech.ts` (voz del navegador, RF-06).
- Diccionario (paso 4): `DictionaryView.tsx` (buscador EN–ES con `?q=`, audio por palabra y por ejemplo, enlace a la lección de origen) + `src/lib/dictionary.ts`; pruebas 10/10 en `scripts/paso4-verificacion/`.
- Práctica rápida (paso 5): `PracticeView.tsx` (hasta 10 preguntas, falladas primero, retroalimentación inmediata, resumen, «Practicar lo fallado» desde Progreso) + `src/lib/practice.ts` (`applyPracticeResult`: lo acertado sale de `failed_questions`, lo fallado entra sin duplicados, sin tocar puntuaciones, lecciones ni sesiones); pruebas 17/17 en `scripts/paso5-verificacion/`.
- El progreso vive solo en localStorage (`learn-english-progress-v1`, ADR §9.5); no hay endpoint de progreso (ADR §5).

## Arranque y verificación

```sh
cd frontend
npm install
npm run dev       # http://localhost:5173
npm run typecheck # tsc estricto, limpio
npm run build     # tsc + vite build → dist/ con sw.js, workbox y manifiesto
npm run preview   # sirve dist/ en :4173
```

Arranque local completo (backend + frontend): ver `docs/runbook-arranque-local.md`.
