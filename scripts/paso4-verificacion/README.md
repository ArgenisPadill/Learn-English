# Verificación del paso 4 (diccionario)

Pruebas del cliente del diccionario (`test-dictionary.ts`): la URL que se
pide a la API (`/api/dictionary`, `?q=` codificado), la tolerancia a la
forma de la respuesta (array directo o `{ words }`) y la forma de las 20
palabras sembradas contra el tipo `DictionaryWord` (id/en/es/level/
lessons, ids únicos, apple → manzana en l1-alfabeto, monday → lunes en
l4-dias). El filtrado por subcadena insensible a mayúsculas lo hace el
backend (C20); el cliente solo pide con `?q=`.

Uso (desde la raíz de la app):

```
npx --prefix frontend esbuild scripts/paso4-verificacion/test-dictionary.ts --bundle --platform=node --format=esm --outfile=/tmp/dictionary-test.mjs --log-level=error --define:import.meta.env.VITE_API_URL='"http://localhost:3000"' && node --import "$PWD/scripts/paso4-verificacion/setup.mjs" /tmp/dictionary-test.mjs
```

El E2E en vivo (mongod local + seed + backend) se hace contra el
endpoint real del Backend: `GET /api/dictionary` (20), `?q=manzana` (1),
`?q=MON` (insensible a mayúsculas), `?q=zzz` (0).
