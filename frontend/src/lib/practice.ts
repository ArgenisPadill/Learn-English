// Práctica rápida (ADR §5, §9.5, §10 paso 6; RF-12/CA-12, RF-13/CA-13).
// 10 preguntas de las lecciones ya vistas, con las falladas primero
// (corrección C9: la selección la hace el backend; el frontend solo pide
// con `?lessons=…&failed=…`). La práctica es repaso, no lección: no toca
// `quiz_scores`, `completed_lessons` ni las sesiones (ADR §9.5). Lo que
// sí hace es cerrar el bucle de repaso (CA-13): lo acertado sale de
// `failed_questions` y lo fallado entra (sin duplicados).

import { apiFetch } from './api';
import { levelOfLessonId } from './levelup';
import type { LessonQuestion } from './lessons';
import type { Level, Progress } from './progress';

/** Preguntas de la práctica: la misma forma que las de lección (§9.1). */
export type PracticeQuestion = LessonQuestion;

/**
 * Lecciones completadas del nivel de trabajo. La práctica solo usa
 * lecciones ya vistas (CA-12): nunca se practica con una lección nueva.
 */
export function practiceLessons(progress: Progress, level: Level): string[] {
  return progress.completed_lessons.filter(
    (id) => levelOfLessonId(id) === level,
  );
}

// La respuesta de práctica (ADR §5, C10): las listas son un array JSON
// directo. Se acepta también `{ questions: [...] }` por tolerancia, por
// si el Backend la sirve envuelta; el contrato que manda es el array.
function asQuestionList(value: unknown): PracticeQuestion[] {
  if (Array.isArray(value)) return value as PracticeQuestion[];
  if (
    typeof value === 'object' &&
    value !== null &&
    Array.isArray((value as { questions?: unknown }).questions)
  ) {
    return (value as { questions: PracticeQuestion[] }).questions;
  }
  throw new Error('La práctica llegó en un formato que no reconozco.');
}

/**
 * La práctica rápida: hasta 10 preguntas de las lecciones indicadas,
 * con las falladas primero (ADR §5, C9). Si hay menos de 10
 * disponibles, el endpoint devuelve las que hay (el frontend lo sabe
 * por la longitud del array). `failed` trae los ids de las preguntas
 * falladas de localStorage; los ids que no pertenecen a las lecciones
 * indicadas no están en el grupo y el backend los ignora.
 */
export async function fetchPractice(
  lessons: string[],
  failed: string[],
): Promise<PracticeQuestion[]> {
  const params = new URLSearchParams();
  params.set('lessons', lessons.join(','));
  if (failed.length > 0) params.set('failed', failed.join(','));
  const raw = await apiFetch<unknown>(`/api/practice?${params.toString()}`);
  return asQuestionList(raw);
}

/**
 * Aplica el resultado de una práctica al progreso. Devuelve el progreso
 * nuevo (no muta el que recibe). Las preguntas acertadas salen de
 * `failed_questions` (ya no hay que repasarlas); las falladas entran
 * (sin duplicados) para que vuelvan en el repaso siguiente (CA-13).
 * No toca puntuaciones, lecciones completadas ni sesiones: la práctica
 * es repaso, no contenido del nivel (ADR §9.5).
 */
export function applyPracticeResult(
  progress: Progress,
  correctQuestionIds: string[],
  failedQuestionIds: string[],
): Progress {
  const correct = new Set(correctQuestionIds);
  const failed = new Set([
    ...progress.failed_questions.filter((id) => !correct.has(id)),
    ...failedQuestionIds.filter((id) => !correct.has(id)),
  ]);
  return { ...progress, failed_questions: [...failed] };
}
