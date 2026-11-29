# Design — Learn English

## Style

- **Bento UI** as the base: a modular grid of boxes in different sizes — level, streak, next lesson, word of the day, progress — all visible without endless scrolling.
- **Soft Glassmorphism** as an accent: only header, lesson cards, and modals. Subtle translucent layers, never on all text.
- **Minimalist** as the base: remove noise, legibility first.
- **Claymorphism touch** only on game / achievement buttons: rounded and playful for EdTech, not across the whole site, so the portfolio still looks professional.
- **No Neumorphism**: it breaks accessibility and tires the eyes when reading fast.
- **Ethical engagement**: positive dopamine micro-interactions (button → check on a correct answer), streak, XP, progress ring, next lesson ready.

## Themes

Dark is the primary theme, light is the secondary. A visible toggle in the header switches between them, with animation, saving the preference in localStorage and respecting the system preference on first visit.

### Dark (primary)

| Role | Color | Hex |
|---|---|---|
| Background | Warm charcoal | `#1C1917` |
| Cards | Warm dark gray | `#292524` |
| Accent | Amber | `#F59E0B` |
| Text | Warm white | `#FAFAF9` |

### Light (secondary)

| Role | Color | Hex |
|---|---|---|
| Background | Warm white | `#FAFAF9` |
| Cards | Warm gray | `#F5F5F4` |
| Accent | Amber | `#F59E0B` |
| Text | Warm charcoal | `#1C1917` |

## 60-30-10 rule

- 60% main color, 30% secondary color, 10% accent.
- Dark: 60% `#1C1917` (background) / 30% `#292524` (cards) / 10% amber `#F59E0B` (buttons and accents).
- Light: 60% `#FAFAF9` (background) / 30% `#F5F5F4` (cards) / 10% amber `#F59E0B` (buttons and accents).

## Reference images

Visual references for the dashboard and lesson screens were produced during design exploration (November 2026). The final palette is the one above; earlier explorations (indigo accent, midnight blue + cyan) were discarded.
