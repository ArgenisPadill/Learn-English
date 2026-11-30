// Pruebas del cliente del diccionario (paso 4): la URL que se pide a la
// API, la tolerancia a la forma de la respuesta y la forma de las 20
// palabras sembradas contra el tipo DictionaryWord.
// Uso (desde la raíz de la app):
//   npx --prefix frontend esbuild scripts/paso4-verificacion/test-dictionary.ts --bundle --platform=node --format=esm --outfile=/tmp/dictionary-test.mjs --log-level=error --define:import.meta.env.VITE_API_URL='"http://localhost:3000"' && node --import "$PWD/scripts/paso4-verificacion/setup.mjs" /tmp/dictionary-test.mjs

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fetchDictionary, type DictionaryWord } from '../../frontend/src/lib/dictionary';

let passed = 0;
let failed = 0;

function check(name: string, ok: boolean, detail = ''): void {
  if (ok) {
    passed += 1;
    console.log(`  OK ${name}`);
  } else {
    failed += 1;
    console.log(`  FALLO ${name} ${detail}`);
  }
}

// Las 20 palabras sembradas (fuente curada del seed).
const dir = join(process.cwd(), 'content', 'dictionary');
const seeded: DictionaryWord[] = readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as DictionaryWord);

// Un fetch simulado que devuelve las palabras sembradas y anota la URL.
let lastUrl = '';
let responseMode: 'array' | 'wrapper' | 'garbage' = 'array';
(globalThis as Record<string, unknown>).fetch = async (url: string) => {
  lastUrl = url;
  const body =
    responseMode === 'array'
      ? seeded
      : responseMode === 'wrapper'
        ? { words: seeded }
        : { nada: true };
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => body,
  };
};

// Sin `q`: las 20 palabras, con la forma del contrato (§9.2).
const all = await fetchDictionary();
check('sin q devuelve las 20 palabras', all.length === 20, `(${all.length})`);
check(
  'sin q no añade query a la URL',
  lastUrl === 'http://localhost:3000/api/dictionary',
  `(${lastUrl})`,
);
check(
  'cada palabra trae id/en/es/level/lessons',
  all.every(
    (w) =>
      typeof w.id === 'string' &&
      typeof w.en === 'string' &&
      typeof w.es === 'string' &&
      w.level === 'A1' &&
      Array.isArray(w.lessons) &&
      w.lessons.length > 0,
  ),
);
check(
  'ids únicos',
  new Set(all.map((w) => w.id)).size === 20,
);
check(
  'apple → manzana, lección l1-alfabeto',
  all.some(
    (w) => w.id === 'apple' && w.es === 'manzana' && w.lessons?.includes('l1-alfabeto'),
  ),
);
check(
  'monday → lunes, lección l4-dias',
  all.some(
    (w) => w.id === 'monday' && w.es === 'lunes' && w.lessons?.includes('l4-dias'),
  ),
);

// Con `q`: la URL lleva el parámetro codificado.
await fetchDictionary('manzana');
check(
  'con q la URL lleva ?q= codificado',
  lastUrl === 'http://localhost:3000/api/dictionary?q=manzana',
  `(${lastUrl})`,
);
await fetchDictionary('Buenos días');
check(
  'con q con espacios la URL va codificada',
  lastUrl === 'http://localhost:3000/api/dictionary?q=Buenos%20d%C3%ADas',
  `(${lastUrl})`,
);

// Tolerancia: la respuesta envuelta en { words } también se acepta.
responseMode = 'wrapper';
const wrapped = await fetchDictionary();
check('respuesta envuelta { words } se acepta', wrapped.length === 20);

// Formato desconocido: se rechaza con error claro.
responseMode = 'garbage';
let threw = false;
try {
  await fetchDictionary();
} catch (error) {
  threw = error instanceof Error && error.message.includes('no reconozco');
}
check('formato desconocido lanza error claro', threw);

console.log(`\n${passed} pasadas, ${failed} fallos.`);
if (failed > 0) {
  console.log('HAY FALLOS');
  process.exit(1);
} else {
  console.log('TODAS LAS PRUEBAS PASARON');
}
