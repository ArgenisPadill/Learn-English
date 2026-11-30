// Pruebas del wrapper de GA4 (lib/analytics.ts) — QA 30 nov 2026.
//
// Sin runner de tests en el frontend (package.json no trae vitest/jest):
// se sigue el mismo patrón que las suites de los pasos 3/4/5 (esbuild +
// node). `analytics.ts` solo toca `window` dentro de cada función, así
// que basta con poner un `window` simulado en `globalThis` antes de
// llamar: no hace falta jsdom ni DOM real.
//
// Uso (desde la raíz de la app):
//   npx --prefix frontend esbuild scripts/qa-analytics/test-analytics.ts --bundle --platform=node --format=esm --outfile=/tmp/analytics-test.mjs --log-level=error && node /tmp/analytics-test.mjs
//
// Cubre: (a) con gtag presente se llama con el nombre y los parámetros
// correctos en las 9 funciones; (b) con gtag ausente no hace nada y no
// lanza; (c) si gtag lanza, el error no se propaga; (d) gtag no-función
// también es no-op; (e) sin `window` no lanza.

import {
  GA_MEASUREMENT_ID,
  trackAiUnavailable,
  trackChatMessage,
  trackDictionarySearch,
  trackLessonCompleted,
  trackLessonStarted,
  trackLevelUpExam,
  trackPlacementCompleted,
  trackPracticeCompleted,
  trackScreenView,
} from '../../frontend/src/lib/analytics';

let failures = 0;
function check(name: string, actual: unknown, expected: unknown): void {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? 'OK  ' : 'FALLO'} ${name}: ${JSON.stringify(actual)} (esperado ${JSON.stringify(expected)})`);
  if (!ok) failures++;
}
function checkThrowsNot(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`OK   ${name}: no lanza`);
  } catch (e) {
    failures++;
    console.log(`FALLO ${name}: lanzó ${e instanceof Error ? e.message : String(e)}`);
  }
}

type GtagCall = unknown[];
const calls: GtagCall[] = [];
const win = globalThis as unknown as { window?: { gtag?: unknown } };

function setGtag(gtag: unknown): void {
  win.window = { gtag };
  calls.length = 0;
}

// (a) gtag presente: nombre y parámetros exactos en las 9 funciones.
setGtag((...args: unknown[]) => {
  calls.push(args);
});
trackScreenView('lessons');
trackPlacementCompleted('B1');
trackLessonStarted({ level: 'A1', lesson_id: 'l1-alfabeto' });
trackLessonCompleted({ level: 'A1', lesson_id: 'l1-alfabeto', quiz_score: 80, quiz_passed: true });
trackLevelUpExam({ level: 'A1', result: 'passed' });
trackDictionarySearch('apple');
trackPracticeCompleted({ total: 10, correct: 7 });
trackChatMessage();
trackAiUnavailable({ source: 'chat' });
check('ID de medición', GA_MEASUREMENT_ID, 'G-NYQKYLTP0Z');
check('9 llamadas con gtag presente', calls.length, 9);
check('screen_view', calls[0], ['event', 'screen_view', { screen_name: 'lessons' }]);
check('placement_completed', calls[1], ['event', 'placement_completed', { level: 'B1' }]);
check('lesson_started', calls[2], ['event', 'lesson_started', { level: 'A1', lesson_id: 'l1-alfabeto' }]);
check('lesson_completed', calls[3], ['event', 'lesson_completed', { level: 'A1', lesson_id: 'l1-alfabeto', quiz_score: 80, quiz_passed: true }]);
check('level_up_exam passed', calls[4], ['event', 'level_up_exam', { level: 'A1', result: 'passed' }]);
check('dictionary_search', calls[5], ['event', 'dictionary_search', { term: 'apple' }]);
check('practice_completed', calls[6], ['event', 'practice_completed', { total: 10, correct: 7 }]);
check('chat_message sin parámetros (solo conteo)', calls[7], ['event', 'chat_message']);
check('ai_unavailable', calls[8], ['event', 'ai_unavailable', { source: 'chat' }]);

// (b) gtag ausente: no hace nada y no lanza.
setGtag(undefined);
checkThrowsNot('sin gtag: las 9 funciones no lanzan', () => {
  trackScreenView('home');
  trackPlacementCompleted('A1');
  trackLessonStarted({ level: 'A1', lesson_id: 'l1-alfabeto' });
  trackLessonCompleted({ level: 'A1', lesson_id: 'l1-alfabeto', quiz_score: 40, quiz_passed: false });
  trackLevelUpExam({ level: 'A1', result: 'failed' });
  trackDictionarySearch('cat');
  trackPracticeCompleted({ total: 5, correct: 5 });
  trackChatMessage();
  trackAiUnavailable({ source: 'chat' });
});
check('sin gtag: 0 llamadas', calls.length, 0);

// (c) gtag lanza: el error no se propaga.
setGtag(() => {
  throw new Error('gtag roto');
});
checkThrowsNot('gtag que lanza: no propaga', () => {
  trackScreenView('home');
  trackChatMessage();
  trackPlacementCompleted('A2');
});

// (d) gtag no es función: no-op silencioso.
setGtag('no-soy-una-funcion');
checkThrowsNot('gtag no-función: no lanza', () => {
  trackScreenView('home');
  trackChatMessage();
});
check('gtag no-función: 0 llamadas', calls.length, 0);

// (e) sin `window`: no lanza.
delete win.window;
checkThrowsNot('sin window: no lanza', () => {
  trackScreenView('home');
  trackChatMessage();
  trackDictionarySearch('dog');
});

if (failures === 0) {
  console.log('\nTODAS LAS PRUEBAS PASARON');
} else {
  console.log(`\n${failures} FALLO(S)`);
  process.exit(1);
}
