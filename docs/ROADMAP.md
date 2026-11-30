# Roadmap — Learn English

Levels: A1 Beginner → A2 Basic → B1 Intermediate → B2 Upper-intermediate.
Each level maps to a LinkedIn proficiency equivalent (Elementary → Professional Working).

## Phase 1 — Published and live (30 November 2026)

- Bento + Glass + Minimalist UI, dark/light theme switch.
- Placement test A1–B2 (after the test, the app asks whether to start at the level obtained or from the beginning).
- Level A1 with 5 real lessons (alphabet and sounds, introducing yourself, greetings, numbers, days, work, basic phrases), plus 1 predetermined entry lesson per level A2, B1 and B2.
- Dictionary with 20 words (English–Spanish, searchable, with audio).
- Quick practice (10 questions from lessons already seen, failed questions first).
- Tutor IA chat (Sine) with the failed topics as context.
- Level-up exam: at 100% of the level the optional "level up" button is enabled; the 5-question exam (≥80% to pass) is the only way to change level, with a 24-hour retry after failing.
- Progress in localStorage.
- Frontend TypeScript/React on Firebase Hosting — live at https://learn-english-sine.web.app.
- Backend Rust/Axum on Railway (https://learn-english-backend-production.up.railway.app) + MongoDB Atlas + Gemini API.

## Phase 2 — Planned

- Voice and pronunciation: listen and repeat.
- Interview role-play.
- Writing correction with explanations in Spanish.

## Phase 3 — Planned

- Achievements, medals, streaks with freeze, XP and ranks.
- Daily challenge, PWA notifications.
- Spaced repetition.
- Personal dictionary of missed words.

## Phase 4 — Planned (portfolio)

- Progress dashboard.
- Full offline mode.
- OpenAPI documentation.
- Automated tests, Docker, CI/CD with GitHub Actions.
- Complete documentation and a 1-minute demo video.

## Status

Phase 1 published and live on 30 November 2026: app at https://learn-english-sine.web.app, backend on Railway, Atlas seeded (8 lessons, 20 dictionary words, placement test), Gemini answering live. This repository is public since 30 November 2026 (verified clean of secrets across all commits); license to be decided.
