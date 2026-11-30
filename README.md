# Learn English

Learn English the adaptive way: a free, personal English-learning site for Spanish speakers, modeled on [Gongbu Coreano](https://gongbu-coreano.web.app/).

No sign-up. No personal data. Your progress stays in your browser.

**Live:** [https://learn-english-sine.web.app](https://learn-english-sine.web.app) (frontend on Firebase Hosting, backend on Railway) — published 30 November 2026. **Repo:** public since 30 November 2026; license to be decided.

## What it is

- **Placement test** (A1–B2, CEFR) that sets your starting level. After the test the app asks whether to start at the level you got or from the beginning; if you choose your level, the content is generated for that level (each level has 1 predetermined entry lesson: A1's is "The alphabet and its sounds").
- **Level A1 with 5 real lessons**: alphabet and sounds, introducing yourself, greetings, numbers, days, work, basic phrases. Each lesson has vocabulary, phrases, grammar with examples, audio, and 5 questions.
- **Tutor IA (Sine)**: a chat tutor that answers in English and explains grammar in Spanish when needed, with the failed topics as context. The chat shows a visible warning not to write personal data; the app never asks for any.
- **Dictionary**: searchable English–Spanish, with audio (20 words in the prototype).
- **Quick practice**: 10 questions from lessons you have already seen.
- **Adaptive learning**: the site reads your history (what you got wrong, what you already master) and generates the next lesson a little harder, with review of what you missed. Progress is measured as a percentage of the level: a lesson counts as mastered when its best quiz score is ≥80%, and 100% means at least 5 mastered lessons. At 100% the optional "level up" button is enabled; the level-up exam (5 fixed questions of the current level, ≥80% to pass) is the only way to change level — fail and you can retry 24 hours later.
- **Progress in localStorage**: no account, no server-side profile. If you clear your browser data, progress is lost — same as the model site.

## Tech stack

| Layer | Choice |
|---|---|
| Frontend | TypeScript + React + Vite + Tailwind CSS, installable PWA |
| Backend | Rust + Axum + Tokio, REST API |
| Database | MongoDB Atlas, free M0 (512 MB) |
| AI | Gemini API, free tier — default model `gemini-3.5-flash-lite`, fallback `gemini-3.8-flash` (Interactions API), 80% of the verified free limits (ADR §8) |
| Hosting | Firebase Hosting (frontend, https://learn-english-sine.web.app), Railway (backend, https://learn-english-backend-production.up.railway.app) — live since 30 Nov 2026 |
| Cost | $0 |

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full architecture.

## Design

Bento UI + soft Glassmorphism + Minimalist. Dark theme first, with a light theme toggle. See [docs/DESIGN.md](docs/DESIGN.md).

The approved palette (ADR §6, visual proposal approved 29 November 2026) follows Sine, the penguin tutor: eye blue `#1B6B7A`, plumage charcoal `#0F3D47`, belly ice `#DCE9ED`, beak orange `#E86A24`. In the dark theme the teal and orange are lightened for contrast (`#3AA7BA`, `#F07F3C`).

- **Dark (primary)**: background `#0C1418`, cards `#132127`, teal `#3AA7BA`, orange `#F07F3C`, text `#E9F4EE`.
- **Light (secondary)**: background `#F2F6F7`, cards `#FFFFFF`, teal `#1B6B7A`, orange `#E86A24`, text `#14242E`.
- **60-30-10 rule**: 60% main color, 30% secondary, 10% accent.

Sine is the in-app tutor in several poses and scenarios. The earlier warm charcoal + amber palette (`#1C1917` / `#F59E0B`) is still pending Argenis's decision on whether the app returns to it.

## Content model

Hybrid: a curated fixed base (verified lessons in JSON files, fast and free) + AI-generated drafts. Nothing AI-generated is published without human review — the AI can invent slang or explain grammar wrong, so every generated lesson or quiz is reviewed and corrected first, then published as fixed content.

## Privacy and security

- The site collects **no personal data**: no name, no email, no account.
- Learning history stays in your browser (localStorage). What goes to the AI is the structured summary (working level, failed topics) plus the message you write in the tutor chat, sent as-is; the app never asks for personal data, the chat warns you not to write it, and the backend does not log or persist request bodies (ADR §11).
- API keys live in `.env` and are **never committed** to this repository (see `.gitignore`).
- **Nothing is published without a security audit and test validation first.** Every release is checked for secrets or sensitive data in the repo, dependencies without malware or backdoors, and passing tests. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Roadmap

See [docs/ROADMAP.md](docs/ROADMAP.md).

- **Phase 1** (in progress — build started 29 November 2026; steps 2–5 delivered and verified, step 6 in progress): placement test, Level 1 with 5 lessons, entry lesson per level (A2, B1, B2), dictionary, quick practice, tutor chat, level-up exam, progress in localStorage, frontend on Cloudflare Pages, Rust backend, MongoDB Atlas, Gemini API.
- **Phase 2**: voice and pronunciation, listen and repeat, interview role-play, writing correction with explanations in Spanish.
- **Phase 3**: achievements, medals, streaks, XP and ranks, daily challenge, PWA notifications, spaced repetition, personal dictionary of missed words.
- **Phase 4**: progress dashboard, full offline mode, OpenAPI, automated tests, Docker, CI/CD with GitHub Actions, full documentation and a 1-minute demo video.

## Status

Phase 1 pilot approved; D0 complete on 29 November 2026 — all three accounts are ready: Gemini API key, MongoDB Atlas (project + active M0 cluster) and Cloudflare (Workers Free). The 4-week Phase 1 build started on 29 November 2026. Steps 1–5 are done and verified (QA verdict PASA for each; step 3 in cycle 2): step 1 foundations (Rust + Axum backend skeleton with a deep `GET /api/health`, TypeScript + React + Vite frontend scaffolding with the Sine palette and PWA shell, MongoDB schema with a validating seed script, fixed content as versioned JSON — 8 lessons, 20 dictionary words, 1 placement document, 29 documents in total); step 2 placement test as a full vertical; step 3 Level 1 + adaptive cycle + live AI + level-up; step 4 dictionary (endpoint + screen); step 5 quick practice (endpoint + screen, review loop with failed questions first). Step 6 (transversal: PWA completion, deployment prep, final documentation) is in progress. The real Atlas seed and the live keyed Gemini smoke test are still pending (the Director wires the vault values at runtime). See the runbooks below for how to run it.

## Getting started

See [docs/runbook-arranque-local.md](docs/runbook-arranque-local.md) for the full local startup runbook.

```sh
cp backend/.env.example backend/.env   # fill MONGODB_URI and GEMINI_API_KEY from the secure vault; never commit .env
./scripts/check-prereqs.sh             # Node 18+, cargo, git, backend/.env, content
./scripts/dev.sh                       # backend on :3000 + frontend on :5173
./scripts/seed.sh --dry-run            # validate the 29 content documents without writing
./scripts/seed.sh --apply              # validate and seed Atlas (manual runbook step, never on boot)
```

- Frontend: `cd frontend && npm install && npm run dev` (http://localhost:5173), `npm run build` for the production build.
- Backend: `cd backend && cargo run` (http://localhost:3000); `curl http://localhost:3000/api/health` returns `{"status":"ok","database":"connected"}` when Atlas is up (503 without `MONGODB_URI`).

Deployment (D4, not D3): see [docs/runbook-despliegue.md](docs/runbook-despliegue.md).

## License

To be decided.
