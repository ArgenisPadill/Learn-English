// Progreso en localStorage (ADR §9.5, RF-14/CA-14).
// Clave versionada `learn-english-progress-v1`. Nada de esto sale del
// navegador: el backend nunca lo toca y no hay endpoint de progreso (ADR §5).
// Si el JSON guardado está corrupto, se vuelve a los valores por defecto
// (no se rompe la app por un dato viejo).

export type Level = 'A1' | 'A2' | 'B1' | 'B2';

export const LEVELS: Level[] = ['A1', 'A2', 'B1', 'B2'];

export function isLevel(value: unknown): value is Level {
  return (
    value === 'A1' || value === 'A2' || value === 'B1' || value === 'B2'
  );
}

export interface Progress {
  /** Nivel de trabajo: el nivel del contenido que se estudia. */
  level: Level;
  completed_lessons: string[];
  quiz_scores: Record<string, number[]>;
  failed_words: string[];
  failed_questions: string[];
  /** Nivel asignado por la última prueba de nivel; null si aún no se hizo. */
  placement_result: Level | null;
  level_up_blocked_until: string | null;
  sessions_per_level: Partial<Record<Level, number>>;
}

export const PROGRESS_KEY = 'learn-english-progress-v1';

export function defaultProgress(): Progress {
  return {
    level: 'A1',
    completed_lessons: [],
    quiz_scores: {},
    failed_words: [],
    failed_questions: [],
    placement_result: null,
    level_up_blocked_until: null,
    sessions_per_level: {},
  };
}

function mergeProgress(saved: unknown): Progress {
  const base = defaultProgress();
  if (typeof saved !== 'object' || saved === null) return base;
  const s = saved as Partial<Progress>;
  return {
    level: isLevel(s.level) ? s.level : base.level,
    completed_lessons: Array.isArray(s.completed_lessons)
      ? s.completed_lessons.filter((v): v is string => typeof v === 'string')
      : base.completed_lessons,
    quiz_scores:
      typeof s.quiz_scores === 'object' && s.quiz_scores !== null
        ? (s.quiz_scores as Record<string, number[]>)
        : base.quiz_scores,
    failed_words: Array.isArray(s.failed_words)
      ? s.failed_words.filter((v): v is string => typeof v === 'string')
      : base.failed_words,
    failed_questions: Array.isArray(s.failed_questions)
      ? s.failed_questions.filter((v): v is string => typeof v === 'string')
      : base.failed_questions,
    placement_result: isLevel(s.placement_result)
      ? s.placement_result
      : base.placement_result,
    level_up_blocked_until:
      typeof s.level_up_blocked_until === 'string'
        ? s.level_up_blocked_until
        : base.level_up_blocked_until,
    sessions_per_level:
      typeof s.sessions_per_level === 'object' &&
      s.sessions_per_level !== null
        ? (s.sessions_per_level as Partial<Record<Level, number>>)
        : base.sessions_per_level,
  };
}

/** Lee el progreso guardado (o el valor por defecto si no hay nada). */
export function loadProgress(): Progress {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (!raw) return defaultProgress();
    return mergeProgress(JSON.parse(raw) as unknown);
  } catch {
    return defaultProgress();
  }
}

/** Guarda el progreso completo (se sobrescribe la clave entera). */
export function saveProgress(progress: Progress): void {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    // Sin localStorage, el progreso solo dura esta sesión.
  }
}
