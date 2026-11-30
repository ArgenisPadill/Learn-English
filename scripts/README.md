# Seed — Learn English, Fase 1

Siembra manual del contenido fijo en MongoDB Atlas (ADR §7, contrato C3/C14;
plan D3 §2). Paso manual del runbook: **nunca** auto-seed en arranque.

## Qué siembra

| Fuente (repo) | Colección | Documentos (Fase 1) |
|---|---|---|
| `content/lessons/*.json` | `lessons` | 8 lecciones fijas (5 de A1 + 1 por nivel A2, B1, B2) |
| `content/dictionary/*.json` | `dictionary` | 20 palabras |
| `content/placement.json` | `placement` | 1 documento (prueba de 20 preguntas + 3 juegos de examen) |

El seed **solo toca** esas tres colecciones. También crea (vacías) `drafts`,
`counters`, `progress` y `mistakes` con sus índices (ADR §9.6), pero **nunca**
escribe en ellas: `drafts` la escribe el script de generación por lotes (C11),
`counters` la escribe el backend (§3) y `progress`/`mistakes` quedan reservadas
para la Fase 3 (C4).

## Uso

```bash
# 1. Instalar dependencias del seed (una sola vez)
cd scripts && npm install

# 2. En seco: valida los JSON sin escribir nada (no necesita MONGODB_URI)
node scripts/seed.mjs --dry-run
# o el envoltorio del runbook:
./scripts/seed.sh --dry-run

# 3. Real: valida, respalda y siembra en Atlas (necesita MONGODB_URI)
./scripts/seed.sh --apply
# equivale a: node scripts/seed.mjs --dry-run && node scripts/seed.mjs --apply
```

`MONGODB_URI` se lee del entorno o de `backend/.env` (la carga
`scripts/seed.sh`; valor del baúl seguro, `custom.mongodb`). **Nunca** se
imprime ni se escribe en ningún archivo.

## Reglas del seed (contrato C3/C14)

1. **Valida todo antes de conectar.** Si un documento es inválido, el seed
   falla (exit 1) sin escribir nada: ni siquiera abre la conexión a Atlas.
   La validación es `scripts/validate.mjs` (sin dependencias): campos
   obligatorios, exactamente 5 preguntas por lección, `topic` de cada pregunta
   dentro de `topics` de su lección (C1), `answer` dentro del rango de
   `options`, 20 preguntas en placement (5 por nivel, en orden ascendente),
   `scoring` con los valores cerrados (80%, escalera), 3 juegos de examen
   (A1, A2, B1; B2 no tiene), preguntas de examen distintas de las de la
   prueba, regla de homónimos del diccionario (C6).
2. **Respalda antes de escribir** (R4): vuelca `lessons`, `dictionary` y
   `placement` a `backups/seed-<fecha>.json`. El borrado de huérfanos es
   reversible desde Git (la fuente curada es el repo). Desactivar solo con
   `--no-backup` (no recomendado). `backups/` no debe subirse al repo.
3. **Idempotente por `id`**: cada documento se escribe con `replaceOne` +
   `upsert`. Volver a correr el seed con el mismo contenido no duplica nada.
4. **Borrado de huérfanos**: borra los documentos cuyo `id` ya no existe en
   la fuente curada e informa de los borrados. **Excepción de seguridad**: si
   la fuente de una colección está vacía (contenido todavía por curar), no se
   borra nada de esa colección: una siembra parcial nunca borra lo que ya hay.
5. **Base de datos**: `MONGODB_DB` si está definida; si no, la base de la
   propia URI; si la URI no trae base, `learn-english` (por defecto). El
   backend debe usar la misma base (mismo criterio).

## Verificación (Base de datos, 29 nov 2026)

- **Contenido real**: `node scripts/validate.mjs` y `node scripts/seed.mjs
  --dry-run` sobre `content/` → **válido, 8 lecciones + 20 palabras + 1
  placement = 29 documentos, 0 errores, 0 avisos**.
- **Batería unitaria** (TEST ONLY, `/tmp/seed-test/run-tests.sh`): **16/16** —
  set válido aceptado; 6 sets inválidos rechazados con el error concreto
  (topic fuera de `topics`, 4 preguntas, `answer` fuera de rango, `title`
  ausente, id duplicado, examen que reutiliza pregunta de la prueba);
  regresión C6 (`monday`/`Monday` pasa, id que no es la palabra falla);
  `validate.mjs` solo; modo real sin `MONGODB_URI` → exit 2, con set inválido
  → exit 1 (la validación va antes de la conexión); URI inalcanzable → exit 2
  con la pista de access list (skill `mongodb`); envoltorio `seed.sh`.
- **Extremo a extremo** (TEST ONLY, `/tmp/seed-test/e2e/run-e2e.mjs`,
  `mongodb-memory-server`, mongod 7.0.24 real en memoria; el binario,
  ~82 MB, se descarga una vez a `~/.cache/mongodb-binaries`): **23/23** —
  siembra del contenido real, 7 colecciones, índices §9.6, conteos 8/20/1,
  respaldo previo, idempotencia de estado (el documento sembrado es idéntico
  a la fuente), borrado de huérfanos (lección, palabra y placement falso,
  nombrados en el informe), set inválido que no escribe nada, restauración.
  **Nota**: la 2ª siembra informa «8 modificados» porque `replaceOne`
  reescribe documentos idénticos; el estado es idéntico y no hay duplicados.
  El mongod de pruebas guarda sus datos en `~/.cache/mongo-mem-data`
  (no en `/tmp`: el tmpfs de 512 MB se llenaba y fallaba con ENOSPC).
- **Pendiente**: la primera siembra real en Atlas (la hace el Director con
  la `MONGODB_URI` del baúl); el seed valida antes de conectar, así que un
  fallo ahí no escribe nada.

## Códigos de salida

| Código | Significado |
|---|---|
| 0 | OK (en seco: válido; en real: sembrado y conteos verificados) |
| 1 | Error de validación (no se escribió nada) |
| 2 | Error de configuración o de conexión (falta `MONGODB_URI`, Atlas no responde) |

## Orden de siembra (plan D3 §2)

1. Contenido curado por Geek y revisado por Argenis (paso 0.2).
2. Seed en seco (validación sin escribir).
3. Seed real en local contra Atlas.
4. Verificación por listado: 8 lecciones, 20 palabras, 1 documento de
   placement con 20 preguntas y 3 juegos de 5.
5. `GET /api/lessons`, `/api/dictionary` y `/api/placement` devuelven lo
   sembrado.
