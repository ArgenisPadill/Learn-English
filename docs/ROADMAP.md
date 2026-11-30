# Roadmap — Learn English

Levels: A1 Beginner → A2 Basic → B1 Intermediate → B2 Upper-intermediate.
Each level maps to a LinkedIn proficiency equivalent (Elementary → Professional Working).

## Phase 1 — Pilot approved, build started (November 2026)

- Bento + Glass + Minimalist UI, dark/light theme switch.
- Placement test A1–B2 (after the test, the app asks whether to start at the level obtained or from the beginning).
- Level 1 with 5 real lessons (alphabet and sounds, introducing yourself, greetings, numbers, days, work, basic phrases), plus 1 predetermined entry lesson per level A2, B1 and B2.
- Dictionary with 20 words (English–Spanish, searchable, with audio).
- Quick practice (10 questions from lessons already seen, failed questions first).
- Tutor IA chat (Sine) with the failed topics as context.
- Level-up exam: at 100% of the level the optional "level up" button is enabled; the 5-question exam (≥80% to pass) is the only way to change level, with a 24-hour retry after failing.
- Progress in localStorage.
- Frontend TypeScript/React on Cloudflare Pages.
- Backend Rust/Axum + MongoDB Atlas + Gemini API.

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

Phase 1 pilot approved; D0 complete on 29 November 2026 — Gemini, MongoDB Atlas and Cloudflare accounts are ready. The 4-week Phase 1 build started on 29 November 2026. Steps 1–5 are built and verified (QA verdict PASA for each; step 3 in cycle 2); step 6 (transversal: PWA completion, deployment prep, final documentation) is in progress. This repository holds the documentation from day one; code lands here as each piece is built, after the security audit and test validation gate. The real Atlas seed and the live keyed Gemini smoke test are still pending (the Director wires the vault values at runtime).
