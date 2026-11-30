# Verificación QA del wrapper de GA4 (`lib/analytics.ts`)

Pruebas del wrapper con `window.gtag` simulado (QA 30 nov 2026). Sin
runner de tests en el frontend (no hay vitest/jest en `package.json`):
se sigue el mismo patrón que las suites de los pasos 3/4/5 (esbuild +
node). No hace falta jsdom: `analytics.ts` solo toca `window` dentro
de cada función, así que el test pone un `window` simulado en
`globalThis` antes de llamar.

Uso (desde la raíz de la app):

```sh
npx --prefix frontend esbuild scripts/qa-analytics/test-analytics.ts --bundle --platform=node --format=esm --outfile=/tmp/analytics-test.mjs --log-level=error && node /tmp/analytics-test.mjs
```

Resultado esperado: `TODAS LAS PRUEBAS PASARON` (17 comprobaciones).

Cubre: (a) con gtag presente, las 9 funciones llaman a
`gtag('event', <nombre>, <parámetros>)` con el nombre y los parámetros
exactos (`chat_message` sin parámetros, solo conteo); (b) con gtag
ausente, no hace nada y no lanza; (c) si gtag lanza, el error no se
propaga; (d) gtag no-función también es no-op; (e) sin `window`, no
lanza. También comprueba `GA_MEASUREMENT_ID === 'G-NYQKYLTP0Z'`.
