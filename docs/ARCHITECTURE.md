# Architecture — Learn English

## Overview

```
Browser (PWA, TypeScript + React)
  │  localStorage: level, lessons done, scores, mistakes
  │  REST API
  ▼
Backend (Rust + Axum + Tokio)
  │  REST endpoints (9 routes): health, lessons, lessons/{id}, placement,
  │  level-up exam, dictionary, practice, AI chat, lesson generation
  │  (no progress endpoint in Fase 1, ADR §5)
  │  Secure proxy for the Gemini API key + rate limiting
  ▼
MongoDB Atlas (free M0, 512 MB)
  Collections in use: lessons / dictionary / placement / drafts / counters
  Reserved (created empty, not used in Fase 1): progress / mistakes

Gemini API (free Flash / Flash-Lite)
  Generates lesson / quiz drafts in a fixed JSON format.
  Drafts are reviewed by a human and only then published as fixed content.
```

## Frontend

- TypeScript + React + Vite + Tailwind CSS.
- Installable PWA, responsive, accessible.
- Bento UI + soft Glassmorphism + Minimalist (see `DESIGN.md`).
- Dark theme first (Sine palette, ADR §6), light theme toggle, preference saved in localStorage, respects the system preference on first visit.
- Progress, level, and history live in localStorage (5–10 MB). IndexedDB if it grows.

## Backend

- Rust with Axum + Tokio, official MongoDB driver.
- REST API: health, lessons, placement, dictionary, practice, level-up exam, AI chat, lesson generation. No progress endpoint in Fase 1 (ADR §5).
- The Gemini API key is proxied through the backend so it never reaches the browser. Rate limiting on AI calls.
- Exact model (ADR §8, fixed in D3 step 3): default `gemini-3.5-flash-lite`, fallback `gemini-3.8-flash`, via the Interactions API (`POST /v1beta/interactions`, header `Api-Revision: 2026-05-20`). Prompts live in `backend/prompts/`; the Gemini client in `backend/src/gemini.rs`; batch generation in `scripts/batch-generate.mjs`.
- Development runs locally; production runs on Render (free tier, decided in ADR §4; Fly.io and Cloud Run were discarded). Free tiers sleep when idle — that is expected.

## Data

- MongoDB Atlas, free M0 (512 MB), no card, always on.
- Collections in use (ADR §9):
  - `lessons`: curated fixed lessons (8 in Fase 1: 5 of A1 + 1 entry lesson per level A2, B1, B2).
  - `dictionary`: 20 curated words, English–Spanish.
  - `placement`: the placement test document (20 questions, 5 per level, with `scoring`) plus the 3 level-up exam sets (`level_up_exams`).
  - `drafts`: AI-generated drafts pending human review.
  - `counters`: one document per model/day for the persisted rate-limit counter.
- Collections reserved (ADR §9): `progress` and `mistakes` are created empty in Atlas but are **not used in Fase 1** — progress lives only in localStorage (RF-14). The app reads lessons from the database; it never writes user progress to it.
- Lesson documents are JSON: vocabulary, phrases, grammar with example, audio reference, 5 questions.

## Adaptive cycle

1. Placement test → level (A1–B2, CEFR). After the test the app asks whether to start at the level obtained or from the beginning ("level 0" = start from zero, before Level 1); choosing the obtained level makes the content follow that level.
2. Lesson for that level: in A1 the fixed lessons L1–L5 in order; above A1 the predetermined entry lesson of the level, then lessons the AI prepares from the user's progress (see step 4 and ADR §10.1).
3. Quiz → results saved.
4. The AI reads the history (what failed, what is mastered) and generates the next lesson slightly harder, with review of what failed.
5. Level up (RF-08/CA-08, ADR §10): progress is measured as a percentage of the level — a lesson counts as mastered when its best quiz score is ≥80%, and 100% means at least 5 mastered lessons. At 100% the optional "level up" button is enabled; the level-up exam (5 fixed questions of the current level, ≥80% to pass) is the only way to change level — fail and you can retry 24 hours later.
6. Generation happens in batches and is cached locally — not one API call per word. Free-tier limits verified in AI Studio on 29 November 2026 (ADR §8): Flash 20/day, 5/min; Flash-Lite 3.x 500/day, 15/min. The backend enforces 80% of each verified limit (Flash 16/day, 4/min; Flash-Lite 3.x 400/day, 12/min).

## Content model (hybrid)

- **Fixed base**: verified lessons in JSON files. Fast, free, no API call per visit.
- **AI drafts**: Gemini generates a draft lesson / quiz in a fixed format (vocabulary, phrases, grammar, examples, questions).
- **Human review**: nothing generated is published alone. Every draft is reviewed, corrected if wrong, and only then published as fixed content. AI can invent slang or explain grammar badly — review is the safeguard.

## Privacy

- No accounts, no names, no emails, no personal data of any kind.
- Learning history stays in the browser. What goes to the AI is the structured summary (working level, failed topics) plus the message the user writes in the tutor chat, sent as-is; the app never asks for personal data, the chat shows a visible warning not to write it, and the backend does not log or persist request bodies (ADR §11).
- No progress data is uploaded to GitHub or to any server as personal data.

## Analytics (GA4)

- Propiedad «Learn English» (566311447), flujo web «Learn English web» (`https://learn-english-sine.web.app`), medición mejorada activada. ID de medición `G-NYQKYLTP0Z`.
- Etiqueta `gtag.js` en `frontend/index.html` (script async de `googletagmanager.com` + `gtag('config', 'G-NYQKYLTP0Z')`).
- La app es una SPA con navegación por estado (sin react-router): la medición mejorada solo registra la carga inicial, así que `App.tsx` manda un `screen_view` (`screen_name` = vista: `home`, `placement`, `lessons`, `lesson`, `progress`, `tutor`, `levelup`, `level-complete`, `dictionary`, `practice`) cada vez que cambia la vista.
- Wrapper tipado en `frontend/src/lib/analytics.ts`. **Regla dura:** si `window.gtag` no existe (ad-blocker, sin conexión, script bloqueado), el wrapper no hace nada y nunca rompe la app (cada llamada va en `try/catch` y comprueba `typeof window.gtag === 'function'`).
- Eventos (nombres exactos, `snake_case`):

  | Evento | Parámetros | Dónde se engancha |
  |---|---|---|
  | `placement_completed` | `level` (A1–B2) | `PlacementTest.tsx`, al pulsar «Ver mi resultado» |
  | `lesson_started` | `level`, `lesson_id` | `LessonView.tsx`, al cargar una lección fija (`loadById`) o generada (`openGenerated`) |
  | `lesson_completed` | `level`, `lesson_id`, `quiz_score`, `quiz_passed` | `LessonView.tsx` (`finishQuiz`); `quiz_passed` = mejor puntaje de la lección ≥80% |
  | `level_up_exam` | `level`, `result` (`passed`/`failed`) | `LevelUpExamView.tsx` (`submit`) |
  | `dictionary_search` | `term` (tal como se escribió) | `DictionaryView.tsx` (`load`), una vez por búsqueda ejecutada (debounce 300 ms); la carga inicial sin término no se registra |
  | `practice_completed` | `total`, `correct` | `PracticeView.tsx` (`finish`) |
  | `chat_message` | — (solo conteo) | `TutorChat.tsx` (`send`), un evento por mensaje enviado |
  | `ai_unavailable` | `source: "chat"` | `TutorChat.tsx`, cuando el fallo del chat es `ai_unavailable` o 503 |

- **Privacidad:** nunca se envía texto de mensajes, datos personales ni identificadores de usuario. Solo contadores y etiquetas del contenido (nivel, id de lección, puntaje). La única excepción es `dictionary_search`, que manda el término buscado tal como se escribió, por decisión expresa de Argenis (es contenido de aprendizaje, no un dato personal).
- Decisión registrada en el ADR §14 (30 nov 2026, orden de Argenis). **Pendiente:** no existe aún un RF nuevo de analítica (los requerimientos son de Geek).

## Security rules

- API keys go in `.env`, never in the repo. `.gitignore` blocks `.env` and all secret files.
- No credentials, connection strings, tokens, or personal identifiers (no CURP/RFC, no emails, no phone numbers, no addresses) anywhere in the repository.
- Dependencies are checked for malware and backdoors before use.
- **Release gate**: nothing is published without a security audit and test validation first. The audit checks for secrets or sensitive data in the repo, clean dependencies, and no backdoors. Tests must pass before publishing. This applies to the first release and every release after.
