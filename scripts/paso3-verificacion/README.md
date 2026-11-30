# Verificación del paso 3 (Nivel 1 + ciclo adaptativo)

Pruebas de la lógica pura de `levelup.ts` y comprobación de contrato de
los parsers de `lessons.ts` contra los JSON reales de `content/`.
No forman parte de la app; solo se usan para verificar el paso 3.

## Pruebas de levelup.ts (26 casos)

```sh
cd ~/workspace/learn-english-app
npx --prefix frontend esbuild scripts/paso3-verificacion/test-levelup.ts --bundle \
  --platform=node --format=esm \
  --outfile=/tmp/levelup-test.mjs --log-level=error
node --import "$PWD/scripts/paso3-verificacion/setup.mjs" /tmp/levelup-test.mjs
```

(Los comandos se ejecutan desde la raíz de la app; `npx --prefix frontend`
usa el esbuild del frontend.)

Cubre: 4 dominadas = 80%, 5 = 100%, más sesiones no lo bajan, se toma la
mejor puntuación (no la última), `recordQuizResult` solo cuenta sesión la
primera vez, bloqueo +24 h y `formatRemaining`, `passLevelUp` al siguiente
nivel, preguntas falladas sin duplicados. Resultado esperado:
`TODAS LAS PRUEBAS PASARON`.

## Comprobación de contrato

```sh
python3 scripts/paso3-verificacion/contract-check.py
```

Verifica la forma §9.1 de las 8 lecciones (5 preguntas, `answer` en
rango), los exámenes de subida de `placement.json` (A1/A2/B1 × 5,
distintos de la prueba de nivel), el scoring (80% / mín. 5 por nivel) y
las 20 palabras del diccionario. Resultado esperado: `CONTRATO OK`.

Nota: el vocabulario de las lecciones 1 de A2/B1/B2 no trae `example`
(solo A1 lo trae); por eso `VocabularyItem.example` es opcional en
`src/lib/lessons.ts` y `LessonView` lo omite si falta.
