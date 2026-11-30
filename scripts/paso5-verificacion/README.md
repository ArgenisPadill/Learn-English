# Verificación del paso 5 (práctica rápida)

Pruebas del cliente de práctica (`test-practice.ts`): la URL que se pide
a la API (`?lessons=…&failed=…`, con comas), la tolerancia a la forma de
la respuesta (array directo o `{ questions }`), la lógica pura de
`applyPracticeResult` (cierra el bucle de repaso, CA-13: lo acertado sale
de `failed_questions`, lo fallado entra sin duplicados, sin tocar
puntuaciones, lecciones ni sesiones) y el contrato del grupo de
preguntas contra los JSON reales de `content/` (8 lecciones × 5
preguntas, ids únicos, `answer` en rango).

## Pruebas de practice.ts

```sh
cd ~/workspace/learn-english-app
npx --prefix frontend esbuild scripts/paso5-verificacion/test-practice.ts --bundle \
  --platform=node --format=esm \
  --outfile=/tmp/practice-test.mjs --log-level=error \
  --define:import.meta.env.VITE_API_URL='"http://localhost:3000"' \
&& node --import "$PWD/scripts/paso5-verificacion/setup.mjs" /tmp/practice-test.mjs
```

(Los comandos se ejecutan desde la raíz de la app; `npx --prefix frontend`
usa el esbuild del frontend. El `--define` de `VITE_API_URL` es necesario
porque `api.ts` lo lee con `import.meta.env`.) Resultado esperado:
`TODAS LAS PRUEBAS PASARON`.

## E2E en vivo

Contra el endpoint real del Backend (`GET /api/practice`, lo construye
el Backend en paralelo): con mongod local + seed + backend, `?lessons=`
con las lecciones completadas devuelve hasta 10 preguntas, con las
falladas primero (`?failed=`); sin `lessons` responde 400; si hay menos
de 10 disponibles, devuelve las que hay.
