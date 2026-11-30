// Avance del nivel y subida de nivel (ADR §9.5, §10 paso 7; RF-08/CA-08;
// revisión de subida de nivel con sesiones ilimitadas, 29 nov 2026).
//
// % del nivel = 100 × min(lecciones del nivel con mejor quiz ≥80%, 5) ÷ 5.
// El 5 es el umbral de preparación, no un total: 100% = al menos 5
// lecciones dominadas. El % solo sube (se toma la mejor puntuación, no la
// última). El 100% significa «listo para presentar el examen», no subida
// de nivel por sí mismo: el examen es la única puerta de cambio de nivel.
// Una sesión es una lección completada (quiz hecho al menos una vez); los
// reintentos no son sesiones nuevas.

import { LEVELS, loadProgress, saveProgress, type Level, type Progress } from './progress';

/** Umbral de dominio por lección y por examen: 80% (una sola regla). */
export const MASTERY_PERCENT = 80;

/** Lecciones dominadas para el %: 5 (umbral de preparación, no total). */
export const MASTERY_THRESHOLD = 5;

/** Bloqueo tras reprobar el examen: 24 horas corridas. */
export const LEVEL_UP_BLOCK_MS = 24 * 60 * 60 * 1000;

/**
 * Nivel de una lección a partir de su `id` (convención de ids del ADR
 * §9.1 y §10.1, estable): `l1-…`…`l5-…` son A1; `a2-l1-…`, `b1-l1-…`,
 * `b2-l1-…` son su nivel; `gen-a2-…`, `gen-b1-…`, `gen-b2-…` son
 * generadas de ese nivel.
 */
export function levelOfLessonId(id: string): Level | null {
  if (id.startsWith('gen-')) {
    const level = id.slice(4, 6).toUpperCase();
    return level === 'A2' || level === 'B1' || level === 'B2' ? level : null;
  }
  const prefix = id.slice(0, 2).toUpperCase();
  if (prefix === 'A2' || prefix === 'B1' || prefix === 'B2') return prefix;
  if (/^L[1-5]-/.test(id.toUpperCase())) return 'A1';
  return null;
}

/** Mejor puntuación de quiz de una lección, o null si nunca se hizo. */
export function bestScore(progress: Progress, lessonId: string): number | null {
  const scores = progress.quiz_scores[lessonId];
  if (!scores || scores.length === 0) return null;
  return Math.max(...scores);
}

/** Ids de lecciones dominadas (mejor quiz ≥80%) en un nivel. */
export function masteredLessonIds(progress: Progress, level: Level): string[] {
  return Object.keys(progress.quiz_scores).filter((lessonId) => {
    if (levelOfLessonId(lessonId) !== level) return false;
    const best = bestScore(progress, lessonId);
    return best !== null && best >= MASTERY_PERCENT;
  });
}

/** % del nivel: 100 × min(dominadas, 5) ÷ 5. */
export function levelPercent(progress: Progress, level: Level): number {
  const mastered = masteredLessonIds(progress, level).length;
  return Math.round((100 * Math.min(mastered, MASTERY_THRESHOLD)) / MASTERY_THRESHOLD);
}

/** Sesiones hechas en un nivel (lecciones completadas, no reintentos). */
export function sessionsOfLevel(progress: Progress, level: Level): number {
  return progress.sessions_per_level[level] ?? 0;
}

export type LevelUpButtonState =
  | { state: 'hidden' }
  | { state: 'disabled'; percent: number }
  | { state: 'enabled'; percent: number }
  | { state: 'blocked'; percent: number; blockedUntil: Date };

/**
 * Estado del botón «subir nivel» (ADR §10 paso 7). En B2 no hay botón
 * (es el nivel más alto). Por debajo del 100%, visible pero deshabilitado
 * mostrando el %; al 100% y sin bloqueo, habilitado; al 100% y bloqueado,
 * deshabilitado mostrando el tiempo restante.
 */
export function levelUpButtonState(
  progress: Progress,
  level: Level,
  now: Date = new Date(),
): LevelUpButtonState {
  if (level === 'B2') return { state: 'hidden' };
  const percent = levelPercent(progress, level);
  if (percent < 100) return { state: 'disabled', percent };
  if (progress.level_up_blocked_until) {
    const until = new Date(progress.level_up_blocked_until);
    if (!Number.isNaN(until.getTime()) && until.getTime() > now.getTime()) {
      return { state: 'blocked', percent, blockedUntil: until };
    }
  }
  return { state: 'enabled', percent };
}

/** Tiempo restante en formato «14 h 32 min» / «45 min» / «menos de 1 minuto». */
export function formatRemaining(ms: number): string {
  if (ms < 60_000) return 'menos de 1 minuto';
  const totalMinutes = Math.ceil(ms / 60_000);
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
}

/**
 * Registra el resultado de un quiz de lección. Devuelve el progreso nuevo
 * (no muta el que recibe). Añade la puntuación al historial (se toma la
 * mejor, no la última); si es la primera vez que se completa el quiz de
 * esa lección, la marca completada y cuenta una sesión en su nivel; las
 * preguntas falladas se añaden a `failed_questions` (sin duplicados).
 */
export function recordQuizResult(
  progress: Progress,
  lessonId: string,
  level: Level,
  scorePercent: number,
  failedQuestionIds: string[],
): Progress {
  const alreadyCompleted = progress.completed_lessons.includes(lessonId);
  const next: Progress = {
    ...progress,
    completed_lessons: alreadyCompleted
      ? progress.completed_lessons
      : [...progress.completed_lessons, lessonId],
    quiz_scores: {
      ...progress.quiz_scores,
      [lessonId]: [...(progress.quiz_scores[lessonId] ?? []), scorePercent],
    },
    failed_questions: Array.from(
      new Set([...progress.failed_questions, ...failedQuestionIds]),
    ),
    sessions_per_level: alreadyCompleted
      ? progress.sessions_per_level
      : {
          ...progress.sessions_per_level,
          [level]: (progress.sessions_per_level[level] ?? 0) + 1,
        },
  };
  return next;
}

/**
 * Al aprobar el examen de subida: el nivel de trabajo pasa al siguiente.
 * El % del nivel nuevo se calcula desde cero (sus lecciones aún no tienen
 * puntuaciones); el historial queda (las puntuaciones van por id de
 * lección y `sessions_per_level` guarda cuántas sesiones tomó subir).
 */
export function passLevelUp(progress: Progress, level: Level): Progress {
  const index = LEVELS.indexOf(level);
  const nextLevel = LEVELS[index + 1];
  if (!nextLevel) return progress;
  return { ...progress, level: nextLevel, level_up_blocked_until: null };
}

/**
 * Al reprobar el examen: bloqueo de 24 h corridas desde el intento
 * fallado (el reloj se reinicia con cada reprobado, ADR §9.5).
 */
export function failLevelUp(progress: Progress, now: Date = new Date()): Progress {
  return {
    ...progress,
    level_up_blocked_until: new Date(
      now.getTime() + LEVEL_UP_BLOCK_MS,
    ).toISOString(),
  };
}

/** Carga el progreso, aplica un cambio y lo guarda. Devuelve el nuevo. */
export function updateProgress(
  change: (progress: Progress) => Progress,
): Progress {
  const next = change(loadProgress());
  saveProgress(next);
  return next;
}
