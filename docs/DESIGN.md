# Design — Learn English

## Style

- **Bento UI** as the base: a modular grid of boxes in different sizes — level, streak, next lesson, progress — all visible without endless scrolling.
- **Soft Glassmorphism** as an accent: only header, lesson cards, and modals. Subtle translucent layers, never on all text.
- **Minimalist** as the base: remove noise, legibility first.
- **Claymorphism touch** only on game / achievement buttons: rounded and playful for EdTech, not across the whole site, so the portfolio still looks professional.
- **No Neumorphism**: it breaks accessibility and tires the eyes when reading fast.
- **Ethical engagement**: positive dopamine micro-interactions (button → check on a correct answer), streak, XP, progress ring, next lesson ready.

## Themes

Dark is the primary theme, light is the secondary. A visible toggle in the header switches between them, with animation, saving the preference in localStorage and respecting the system preference on first visit.

The approved palette is Sine's (ADR §6, visual proposal approved 29 November 2026): eye blue `#1B6B7A`, plumage charcoal `#0F3D47`, belly ice `#DCE9ED`, beak orange `#E86A24`. In the dark theme the teal and orange are lightened for contrast (`#3AA7BA`, `#F07F3C`). The exact tokens live in `frontend/src/index.css`.

### Dark (primary)

| Role | Color | Hex |
|---|---|---|
| Background | Deep teal-black | `#0C1418` |
| Cards | Dark teal surface | `#132127` |
| Secondary surface | Dark teal | `#1A2E36` |
| Accent (primary actions) | Lightened teal | `#3AA7BA` |
| Accent (highlight) | Lightened orange | `#F07F3C` |
| Text | Pale mint-white | `#E9F4EE` |
| Muted text | Muted teal-gray | `#8AA5AE` |

### Light (secondary)

| Role | Color | Hex |
|---|---|---|
| Background | Pale ice | `#F2F6F7` |
| Cards | White | `#FFFFFF` |
| Secondary surface | Belly ice | `#DCE9ED` |
| Accent (primary actions) | Eye blue | `#1B6B7A` |
| Accent (highlight) | Beak orange | `#E86A24` |
| Text | Dark teal ink | `#14242E` |
| Muted text | Muted teal-gray | `#5B707A` |

## 60-30-10 rule

- 60% main color, 30% secondary color, 10% accent.
- Dark: 60% `#0C1418` (background) / 30% `#132127` + `#1A2E36` (cards) / 10% `#3AA7BA` + `#F07F3C` (actions and accents).
- Light: 60% `#F2F6F7` (background) / 30% `#FFFFFF` + `#DCE9ED` (cards) / 10% `#1B6B7A` + `#E86A24` (actions and accents).

## Reference images

Visual references for the dashboard and lesson screens were produced during design exploration (November 2026). The approved palette is Sine's (above); the earlier warm charcoal + amber palette (`#1C1917` / `#F59E0B`) is pending Argenis's decision on whether the app returns to it. Earlier explorations (indigo accent, midnight blue + cyan) were discarded.
