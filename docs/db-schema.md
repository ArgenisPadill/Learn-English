# Esquema en Atlas — Learn English, Fase 1

Base de datos en MongoDB Atlas, clúster `learn-english` (M0 gratis, D0
completo 29 nov 2026 19:52). Fuente: ADR §7 y §9 (aprobado por Argenis
29 nov 2026 21:12, D2 cerrada).

## Base de datos

Nombre: **`learn-english`** (por defecto). El seed lo resuelve así:
`MONGODB_DB` si está definida; si no, la base de la propia `MONGODB_URI`;
si la URI no trae base, `learn-english`. El backend debe usar el mismo
criterio y la misma base. La cadena de conexión vive en `backend/.env`
(valor del baúl seguro, `custom.mongodb`); nunca va al repo (RNF-02).

## Colecciones

| Colección | Uso en Fase 1 | Quién escribe |
|---|---|---|
| `lessons` | Lectura: las 8 lecciones fijas (5 de A1 + 1 por nivel A2, B1, B2) | Seed; publicación de borradores aprobados |
| `dictionary` | Lectura: las 20 palabras | Seed |
| `placement` | Lectura: la prueba de nivel (1 documento) | Seed |
| `drafts` | Borradores generados por Gemini pendientes de revisión | Script local de generación por lotes (C11) |
| `counters` | Contador diario de llamadas a Gemini por modelo y día (§3): `{ id: "gemini-flash-2026-11-29", model, date, count }` | Backend (una por llamada) |
| `progress` | Ninguno en Fase 1. Se crea vacía (C4); ni el seed ni la app escriben en ella | — (reservada, Fase 3) |
| `mistakes` | Ninguno en Fase 1. Se crea vacía (C4) | — (reservada, Fase 3) |

El seed **solo escribe** en `lessons`, `dictionary` y `placement`. Crea las
siete colecciones (las vacías, vacías) y sus índices en cada corrida.

## Índices (ADR §9.6)

| Colección | Índices |
|---|---|
| `lessons` | único sobre `id`; sobre `order` (listado en orden, `GET /api/lessons`) |
| `dictionary` | único sobre `id`. Sin índice de texto: la búsqueda es por subcadena insensible a mayúsculas en `en` y `es` (C20), con expresiones regulares; un índice de texto busca por palabra completa y no sirve para subcadenas (con 20 documentos no hace falta) |
| `placement` | único sobre `id` |
| `drafts` | único sobre `id`; sobre `status` (la cola de revisión lista borradores por estado) |
| `counters` | único sobre `id` |
| `progress`, `mistakes` | ninguno (además del `_id` por defecto) |

Nota de la skill `mongodb-query-optimizer` (activada para Base de datos solo
como referencia; su MCP no está configurado): con 8 lecciones, 20 palabras y
1 documento de placement, ningún índice compuesto aporta nada — las consultas
de la Fase 1 son por `id` (único), por `order` y por `status`, ya cubiertas.
Si en una fase posterior crecen las colecciones o aparecen consultas por
`level` o por `lessons`, se revisan los índices entonces. La skill no
sustituye la siembra ni la validación.

Límites del M0 (skill `mongodb`, Gotchas): 512 MB incluyendo índices,
500 conexiones, ~100 ops/s. Con 29 documentos y 7 índices, la Fase 1 está
muy por debajo de esos límites.

Regla de homónimos C6 (corrección 29 nov 2026, al convertir el contenido
fijo): el `id` es la palabra en inglés en minúsculas y la comparación es
insensible a mayúsculas — `en` guarda la ortografía natural («Monday»,
«Tuesday») y su `id` es «monday», «tuesday». Antes el validador comparaba
sensible a mayúsculas y «monday»/«Monday» fallaba; el contenido era correcto,
el validador no.

## Formatos (ADR §9)

- **Lección** (§9.1): `id` único y estable, `level` (A1–B2), `order` (entero
  ≥ 1, único por nivel), `title`, `topics` (array no vacío), `vocabulary`
  (`en` + `es`, `example` opcional), `phrases` (`en` + `es`), `grammar`
  (`rule`, `explanation`, `example`), `questions` (exactamente 5; cada una
  con `id`, `topic` dentro de `topics` — C1 —, `question`, `options` con al
  menos 2 opciones, `answer` como índice dentro del rango, `explanation`
  opcional). El audio no se guarda: lo genera la voz del navegador (RF-06).
- **Palabra** (§9.2): `id` = palabra en inglés en minúsculas; homónimo con
  sufijo (`bank-river` / `bank-money`, C6); `en`, `es`, `level`, `example`
  opcional, `lessons` opcional (ids de lecciones que la enseñan, deben
  existir en la siembra).
- **Placement** (§9.3): un documento con `id`, `scoring` (valores exactos
  cerrados: `mastery_per_level`, 80%, mínimo 5 por nivel, monotónico,
  niveles A1–B2), `questions` (exactamente 20: 5 por nivel, en orden
  ascendente; cada una con `level`, sin `topic`) y `level_up_exams` (3 juegos
  de 5: A1, A2, B1 — B2 no tiene examen —; cada pregunta con `level` igual a
  la clave del juego; preguntas distintas de las de la prueba, sin reutilizar
  ni id ni texto).
- **Borrador** (§9.4): `id`, `kind` (`lesson` en Fase 1), `status`
  (`draft` | `approved` | `rejected`), `content` (documento de lección §9.1),
  `created_by`, `reviewed_by`, `created_at`, `reviewed_at`. La lección
  publicada toma su `id` de `content.id`.

## Contrato del seed (ADR §7, C3/C14; plan D3 §2)

1. Valida cada JSON contra su esquema y **falla sin escribir nada** si un
   documento es inválido (la validación corre antes de conectar a Atlas).
2. Idempotente por `id` (`replaceOne` + `upsert`).
3. Borra los documentos cuyo `id` ya no existe en la fuente curada e informa
   de los borrados. Excepción de seguridad: si la fuente de una colección
   está vacía, no se borra nada de esa colección.
4. Respalda `lessons`, `dictionary` y `placement` antes de escribir
   (`backups/seed-<fecha>.json`; no se sube al repo).
5. Paso manual del runbook (`scripts/seed.sh`); nunca auto-seed en arranque.
6. Total a sembrar en la Fase 1: **29 documentos** (8 + 20 + 1).

## Verificación

```bash
# En seco (sin Atlas, sin MONGODB_URI): valida los JSON y reporta conteos
node scripts/seed.mjs --dry-run
# Real (con MONGODB_URI en el entorno o en backend/.env)
./scripts/seed.sh --apply
```

Después de sembrar: listado en Atlas con 8 lecciones, 20 palabras y 1
documento de placement (20 preguntas + 3 juegos de 5); `GET /api/lessons`,
`/api/dictionary` y `/api/placement` devuelven lo sembrado (plan D3 §2).
