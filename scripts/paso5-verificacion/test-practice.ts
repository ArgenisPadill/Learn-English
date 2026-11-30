// Pruebas de la práctica rápida (paso 5): la URL que se pide a la API
// (`?lessons=…&failed=…`), la tolerancia a la forma de la respuesta, la
// lógica pura de `applyPracticeResult` (cierra el bucle de repaso,
// CA-13) y el contrato del grupo de preguntas contra los JSON reales
// de `content/` (cada lección trae 5 preguntas con ids únicos y
// `answer` en rango, así que la práctica de 10 tiene de dónde sacar).
// Uso (desde la raíz de la app):
//   npx --prefix frontend esbuild scripts/paso5-verificacion/test-practice.ts --bundle --platform=node --format=esm --outfile=/tmp/practice-test.mjs --log-level=error --define:import.meta.env.VITE_API_URL='"http://localhost:3000"' && node --import "$PWD/scripts/paso5-verificacion/setup.mjs" /tmp/practice-test.mjs

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  applyPracticeResult,
  fetchPractice,
  practiceLessons,
  type PracticeQuestion,
} from '../../frontend/src/lib/practice';
import {
  defaultProgress,
  type Progress,
} from '../../frontend/src/lib/progress';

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

// Las preguntas sembradas (fuente curada del seed): 8 lecciones, 5
// preguntas cada una.
const dir = join(process.cwd(), 'content', 'lessons');
const seeded: PracticeQuestion[] = readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) =>
    (
      JSON.parse(readFileSync(join(dir, f), 'utf8')) as {
        questions: PracticeQuestion[];
      }
    ).questions,
  )
  .flat();

// Un fetch simulado que devuelve las preguntas sembradas y anota la URL.
let lastUrl = '';
let responseMode: 'array' | 'wrapper' | 'garbage' = 'array';
(globalThis as Record<string, unknown>).fetch = async (url: string) => {
  lastUrl = url;
  const body =
    responseMode === 'array'
      ? seeded
      : responseMode === 'wrapper'
        ? { questions: seeded }
        : { nada: true };
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => body,
  };
};

// --- Cliente: URL y tolerancia ---

const all = await fetchPractice(
  ['l1-alfabeto', 'l2-saludos'],
  ['l1-q3', 'l2-q1'],
);
check(
  'lessons y failed van en la URL, con comas',
  lastUrl ===
    'http://localhost:3000/api/practice?lessons=l1-alfabeto%2Cl2-saludos&failed=l1-q3%2Cl2-q1',
  `(${lastUrl})`,
);
check('array directo se acepta', all.length === 40, `(${all.length})`);

responseMode = 'wrapper';
const wrapped = await fetchPractice(['l1-alfabeto'], []);
check(
  'sin failed no añade el parámetro failed',
  lastUrl === 'http://localhost:3000/api/practice?lessons=l1-alfabeto',
  `(${lastUrl})`,
);
check('{ questions } se acepta', wrapped.length === 40);

responseMode = 'garbage';
let threw = false;
try {
  await fetchPractice(['l1-alfabeto'], []);
} catch (error) {
  threw = error instanceof Error && /formato/.test(error.message);
}
check('formato desconocido lanza error claro', threw);

responseMode = 'array';

// --- applyPracticeResult: cierra el bucle de repaso (CA-13) ---

function withFailed(failed: string[]): Progress {
  return { ...defaultProgress(), failed_questions: failed };
}

const cleared = applyPracticeResult(withFailed(['l1-q3', 'l2-q1']), ['l1-q3'], []);
check(
  'lo acertado sale de failed_questions',
  cleared.failed_questions.length === 1 &&
    cleared.failed_questions[0] === 'l2-q1',
  `(${cleared.failed_questions.join(',')})`,
);

const added = applyPracticeResult(withFailed(['l1-q3']), [], ['l2-q2', 'l1-q3']);
check(
  'lo fallado entra sin duplicados',
  added.failed_questions.length === 2 &&
    added.failed_questions.includes('l1-q3') &&
    added.failed_questions.includes('l2-q2'),
  `(${added.failed_questions.join(',')})`,
);

const before = withFailed(['l1-q3']);
before.quiz_scores = { 'l1-alfabeto': [80] };
before.completed_lessons = ['l1-alfabeto'];
before.sessions_per_level = { A1: 1 };
const kept = applyPracticeResult(before, ['l1-q3'], ['l1-q4']);
check(
  'no toca puntuaciones, lecciones ni sesiones',
  kept.quiz_scores['l1-alfabeto']?.[0] === 80 &&
    kept.completed_lessons.length === 1 &&
    kept.sessions_per_level.A1 === 1,
);
check(
  'no muta el progreso que recibe',
  before.failed_questions.length === 1 &&
    before.failed_questions[0] === 'l1-q3',
);

const empty = applyPracticeResult(defaultProgress(), [], []);
check('con progreso vacío sigue vacío', empty.failed_questions.length === 0);

// --- practiceLessons: solo lecciones ya vistas del nivel (CA-12) ---

const prog = defaultProgress();
prog.completed_lessons = ['l1-alfabeto', 'l2-saludos', 'a2-l1-rutina-familia'];
check(
  'A1 solo trae sus lecciones completadas',
  JSON.stringify(practiceLessons(prog, 'A1')) ===
    JSON.stringify(['l1-alfabeto', 'l2-saludos']),
  `(${practiceLessons(prog, 'A1').join(',')})`,
);
check(
  'A2 solo trae su lección 1',
  JSON.stringify(practiceLessons(prog, 'A2')) ===
    JSON.stringify(['a2-l1-rutina-familia']),
);
check(
  'sin completadas no hay práctica',
  practiceLessons(defaultProgress(), 'A1').length === 0,
);

// --- Contrato: el grupo de preguntas sembradas ---

check('8 lecciones × 5 preguntas = 40', seeded.length === 40, `(${seeded.length})`);
check(
  'ids únicos en todo el grupo',
  new Set(seeded.map((q) => q.id)).size === 40,
);
check(
  'cada pregunta trae topic, question, 4 opciones y answer en rango',
  seeded.every(
    (q) =>
      typeof q.topic === 'string' &&
      q.topic.length > 0 &&
      typeof q.question === 'string' &&
      q.question.length > 0 &&
      q.options.length === 4 &&
      q.answer >= 0 &&
      q.answer < q.options.length,
  ),
);
check(
  'A1 con 5 lecciones completadas da 25 preguntas (sobra para 10)',
  seeded.filter((q) => /^l[1-5]-q/.test(q.id)).length === 25,
);

console.log(
  failed === 0
    ? `\n${passed} pasadas, 0 fallos.\nTODAS LAS PRUEBAS PASARON`
    : `\n${passed} pasadas, ${failed} fallos.\nHAY FALLOS`,
);
if (failed > 0) process.exit(1);
