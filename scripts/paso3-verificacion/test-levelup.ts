// Pruebas de la lógica pura de levelup.ts (paso 3). Se ejecuta en Node
// con un localStorage en memoria (la app real usa el del navegador).
import {
  bestScore,
  formatRemaining,
  levelPercent,
  levelUpButtonState,
  masteredLessonIds,
  passLevelUp,
  failLevelUp,
  recordQuizResult,
  sessionsOfLevel,
  updateProgress,
} from '/home/hatch/workspace/learn-english-app/frontend/src/lib/levelup';
import { loadProgress, saveProgress, type Progress } from '/home/hatch/workspace/learn-english-app/frontend/src/lib/progress';

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? 'OK  ' : 'FALLO'} ${name}: ${JSON.stringify(actual)} (esperado ${JSON.stringify(expected)})`);
  if (!ok) failures++;
}

function fresh(): Progress {
  return {
    level: 'A1',
    placement_result: null,
    completed_lessons: [],
    quiz_scores: {},
    failed_words: [],
    failed_questions: [],
    level_up_blocked_until: null,
    sessions_per_level: {},
  };
}

// 1) % con 4 dominadas = 80%.
let p = fresh();
for (const id of ['l1-alfabeto', 'l2-saludos', 'l3-numeros', 'l4-dias']) {
  p = recordQuizResult(p, id, 'A1', 80, []);
}
check('4 dominadas = 80%', levelPercent(p, 'A1'), 80);
check('dominadas', masteredLessonIds(p, 'A1'), ['l1-alfabeto', 'l2-saludos', 'l3-numeros', 'l4-dias']);

// 2) 5 dominadas = 100%; 6 dominadas no lo bajan ni lo suben más.
p = recordQuizResult(p, 'l5-trabajo', 'A1', 100, []);
check('5 dominadas = 100%', levelPercent(p, 'A1'), 100);
p = recordQuizResult(p, 'gen-a2-x', 'A2', 90, []);
check('6ª dominada (otro nivel) no afecta A1', levelPercent(p, 'A1'), 100);
check('sesiones A1 tras 5 lecciones', sessionsOfLevel(p, 'A1'), 5);

// 3) Se toma la mejor puntuación, no la última (el % solo sube).
let q = fresh();
q = recordQuizResult(q, 'l1-alfabeto', 'A1', 90, []);
q = recordQuizResult(q, 'l1-alfabeto', 'A1', 60, []);
check('mejor puntuación 90 tras reintento de 60', bestScore(q, 'l1-alfabeto'), 90);
check('sigue dominada tras reintento bajo', levelPercent(q, 'A1'), 20);
q = recordQuizResult(q, 'l1-alfabeto', 'A1', 70, []);
check('mejor sigue 90 tras 70', bestScore(q, 'l1-alfabeto'), 90);

// 4) recordQuizResult solo cuenta sesión la primera vez.
let r = fresh();
r = recordQuizResult(r, 'l1-alfabeto', 'A1', 100, []);
r = recordQuizResult(r, 'l1-alfabeto', 'A1', 100, []);
r = recordQuizResult(r, 'l1-alfabeto', 'A1', 80, []);
check('sesiones = 1 tras 3 intentos de la misma lección', sessionsOfLevel(r, 'A1'), 1);
check('lección completada una sola vez', r.completed_lessons, ['l1-alfabeto']);

// 5) Botón «subir nivel»: estados.
let p80 = fresh();
for (const id of ['l1-alfabeto', 'l2-saludos', 'l3-numeros', 'l4-dias']) {
  p80 = recordQuizResult(p80, id, 'A1', 80, []);
}
check('botón deshabilitado al 80%', levelUpButtonState(p80, 'A1').state, 'disabled');
check('botón al 80% muestra el %', levelUpButtonState(p80, 'A1'), { state: 'disabled', percent: 80 });
check('botón habilitado al 100%', levelUpButtonState(
  { ...p, level_up_blocked_until: null }, 'A1').state, 'enabled');
const blocked = { ...p, level_up_blocked_until: new Date(Date.now() + 14 * 3600_000 + 32 * 60_000).toISOString() };
check('botón bloqueado con tiempo restante', levelUpButtonState(blocked, 'A1').state, 'blocked');
check('botón ausente en B2', levelUpButtonState(p, 'B2').state, 'hidden');
check('formatRemaining 14 h 32 min', formatRemaining((14 * 60 + 32) * 60_000), '14 h 32 min');
check('formatRemaining < 1 min', formatRemaining(30_000), 'menos de 1 minuto');
check('formatRemaining 45 min', formatRemaining(45 * 60_000), '45 min');

// 6) passLevelUp: sube A1 → A2 y limpia el bloqueo.
const after = passLevelUp({ ...p, level_up_blocked_until: blocked.level_up_blocked_until }, 'A1');
check('passLevelUp sube a A2', after.level, 'A2');
check('passLevelUp limpia bloqueo', after.level_up_blocked_until, null);

// 7) failLevelUp: bloqueo +24 h desde ahora (tolerancia 60 s).
const before = Date.now();
const failed = failLevelUp(fresh());
const blockedUntil = new Date(failed.level_up_blocked_until ?? '').getTime();
const deltaH = (blockedUntil - before) / 3600_000;
check('failLevelUp bloquea ~24 h', Math.abs(deltaH - 24) < 1 / 60, true);
check('failLevelUp no cambia el nivel', failed.level, 'A1');

// 8) updateProgress persiste en localStorage (mock en memoria).
saveProgress(fresh());
const saved = updateProgress((progress) => recordQuizResult(progress, 'l1-alfabeto', 'A1', 100, []));
check('updateProgress guarda y devuelve', bestScore(saved, 'l1-alfabeto'), 100);
check('loadProgress lee lo guardado', bestScore(loadProgress(), 'l1-alfabeto'), 100);

// 9) Preguntas falladas sin duplicados.
let s = fresh();
s = recordQuizResult(s, 'l1-alfabeto', 'A1', 60, ['q1', 'q2']);
s = recordQuizResult(s, 'l1-alfabeto', 'A1', 100, ['q2', 'q3']);
check('falladas sin duplicados', s.failed_questions, ['q1', 'q2', 'q3']);

console.log(failures === 0 ? '\nTODAS LAS PRUEBAS PASARON' : `\n${failures} PRUEBAS FALLARON`);
process.exit(failures === 0 ? 0 : 1);
