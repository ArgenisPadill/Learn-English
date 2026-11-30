# Learn English

Learn English the adaptive way: a free, personal English-learning site for Spanish speakers, modeled on [Gongbu Coreano](https://gongbu-coreano.web.app/).

No sign-up. No personal data. Your progress stays in your browser.

## What it is

- **Placement test** (A1–B2, CEFR) that sets your starting level.
- **Level 1 with 5 real lessons**: alphabet and sounds, introducing yourself, greetings, numbers, days, work, basic phrases. Each lesson has vocabulary, phrases, grammar with examples, audio, and 5 questions.
- **Dictionary**: searchable English–Spanish, with audio (20 words in the prototype).
- **Quick practice**: 10 questions from lessons you have already seen.
- **Word of the day**.
- **Adaptive learning**: the site reads your history (what you got wrong, what you already master) and generates the next lesson a little harder, with review of what you missed. You level up when you master a level (80% or more in 2 quizzes in a row).
- **Progress in localStorage**: no account, no server-side profile. If you clear your browser data, progress is lost — same as the model site.

## Tech stack

| Layer | Choice |
|---|---|
| Frontend | TypeScript + React + Vite + Tailwind CSS, installable PWA |
| Backend | Rust + Axum + Tokio, REST API |
| Database | MongoDB Atlas, free M0 (512 MB) |
| AI | Gemini API, free tier (Flash / Flash-Lite) |
| Hosting | Cloudflare Pages (frontend), free cloud tier (backend) |
| Cost | $0 |

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full architecture.

## Design

Bento UI + soft Glassmorphism + Minimalist. Dark theme first, with a light theme toggle. See [docs/DESIGN.md](docs/DESIGN.md).

- **Dark (primary)**: background warm charcoal `#1C1917`, cards `#292524`, accent amber `#F59E0B`, text warm white `#FAFAF9`.
- **Light (secondary)**: background warm white `#FAFAF9`, cards warm gray `#F5F5F4`, accent amber `#F59E0B`.
- **60-30-10 rule**: 60% main color, 30% secondary, 10% accent.

Visual proposal approved 29 November 2026: Sine (the penguin mascot) is the in-app tutor in several poses and scenarios; the palette follows her colors, with the charcoal + amber palette above still under review.

## Content model

Hybrid: a curated fixed base (verified lessons in JSON files, fast and free) + AI-generated drafts. Nothing AI-generated is published without human review — the AI can invent slang or explain grammar wrong, so every generated lesson, quiz, or word of the day is reviewed and corrected first, then published as fixed content.

## Privacy and security

- The site collects **no personal data**: no name, no email, no account.
- Learning history stays in your browser (localStorage). Only a summary (level, failed topics) is ever sent to the AI — never personal data.
- API keys live in `.env` and are **never committed** to this repository (see `.gitignore`).
- **Nothing is published without a security audit and test validation first.** Every release is checked for secrets or sensitive data in the repo, dependencies without malware or backdoors, and passing tests. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Roadmap

See [docs/ROADMAP.md](docs/ROADMAP.md).

- **Phase 1** (in preparation): placement test, Level 1 with 5 lessons, dictionary, quick practice, progress in localStorage, frontend on Cloudflare Pages, Rust backend, MongoDB Atlas, Gemini API.
- **Phase 2**: voice and pronunciation, listen and repeat, interview role-play, writing correction with explanations in Spanish.
- **Phase 3**: achievements, medals, streaks, XP and ranks, daily challenge, PWA notifications, spaced repetition, personal dictionary of missed words.
- **Phase 4**: progress dashboard, full offline mode, OpenAPI, automated tests, Docker, CI/CD with GitHub Actions, full documentation and a 1-minute demo video.

## Status

Phase 1 pilot approved; D0 complete on 29 November 2026 — all three accounts are ready: Gemini API key, MongoDB Atlas (project + active M0 cluster) and Cloudflare (Workers Free). The 4-week Phase 1 build started on 29 November 2026. There is no runnable code in this repository yet — the documentation is kept in sync with the project from day one, so the plan, architecture, and design live here before the first line of code.

## Getting started

Setup instructions will be added with the first code drop (Phase 1). Planned: `npm install`, `npm run dev` for the frontend; `cargo run` for the backend; copy `.env.example` to `.env` and add your own Gemini API key (never commit it).

## License

To be decided.
