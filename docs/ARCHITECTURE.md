# Architecture — Learn English

## Overview

```
Browser (PWA, TypeScript + React)
  │  localStorage: level, lessons done, scores, mistakes
  │  REST API
  ▼
Backend (Rust + Axum + Tokio)
  │  REST endpoints: lessons, dictionary, practice, progress
  │  Secure proxy for the Gemini API key + rate limiting
  ▼
MongoDB Atlas (free M0, 512 MB)
  Collections: lessons / progress / mistakes

Gemini API (free Flash / Flash-Lite)
  Generates lesson / quiz / word-of-the-day drafts in a fixed JSON format.
  Drafts are reviewed by a human and only then published as fixed content.
```

## Frontend

- TypeScript + React + Vite + Tailwind CSS.
- Installable PWA, responsive, accessible.
- Bento UI + soft Glassmorphism + Minimalist (see `DESIGN.md`).
- Dark theme first (warm charcoal + amber), light theme toggle, preference saved in localStorage, respects the system preference on first visit.
- Progress, level, and history live in localStorage (5–10 MB). IndexedDB if it grows.

## Backend

- Rust with Axum + Tokio, official MongoDB driver.
- REST API: lessons, dictionary, practice, progress.
- The Gemini API key is proxied through the backend so it never reaches the browser. Rate limiting on AI calls.
- Development runs locally; production runs on a free cloud tier (Fly.io / Render / Cloud Run). Free tiers sleep when idle — that is expected.

## Data

- MongoDB Atlas, free M0 (512 MB), no card, always on.
- Collections:
  - `lessons`: curated lessons and AI-generated drafts (after review).
  - `progress`: level, completed lessons, quiz scores (server copy; the browser copy in localStorage is the source of truth for the learner).
  - `mistakes`: failed words and questions, for spaced review.
- Lesson documents are JSON: vocabulary, phrases, grammar with example, audio reference, 5 questions.

## Adaptive cycle

1. Placement test → level (A1–B2, CEFR).
2. Lesson generated for that level.
3. Quiz → results saved.
4. The AI reads the history (what failed, what is mastered) and generates the next lesson slightly harder, with review of what failed.
5. Level up at 80% or more in 2 quizzes in a row.
6. Generation happens in batches and is cached locally — not one API call per word. Free-tier limits (Flash ~20/day, Flash-Lite ~500/day) are respected by design.

## Content model (hybrid)

- **Fixed base**: verified lessons in JSON files. Fast, free, no API call per visit.
- **AI drafts**: Gemini generates a draft lesson / quiz / word of the day in a fixed format (vocabulary, phrases, grammar, examples, questions).
- **Human review**: nothing generated is published alone. Every draft is reviewed, corrected if wrong, and only then published as fixed content. AI can invent slang or explain grammar badly — review is the safeguard.

## Privacy

- No accounts, no names, no emails, no personal data of any kind.
- Learning history stays in the browser. Only a summary (level, failed topics) is sent to the AI.
- No progress data is uploaded to GitHub or to any server as personal data.

## Security rules

- API keys go in `.env`, never in the repo. `.gitignore` blocks `.env` and all secret files.
- No credentials, connection strings, tokens, or personal identifiers (no CURP/RFC, no emails, no phone numbers, no addresses) anywhere in the repository.
- Dependencies are checked for malware and backdoors before use.
- **Release gate**: nothing is published without a security audit and test validation first. The audit checks for secrets or sensitive data in the repo, clean dependencies, and no backdoors. Tests must pass before publishing. This applies to the first release and every release after.
