// Prueba de nivel (RF-01/CA-01, RF-03/CA-03; ADR §5, §9.3 y §10 paso 1).
// La prueba se sirve por `GET /api/placement` (documento `placement-a1-b2`:
// 20 preguntas, 5 por nivel, orden ascendente, con el campo `scoring`).
// La regla de asignación vive en el documento y la aplica el frontend
// (corrección C8): el nivel asignado es el más alto con ≥80% en sus
// preguntas, siempre que también haya ≥80% en todos los niveles inferiores
// (escalera); si A1 queda por debajo del 80%, el nivel es A1.

import { apiFetch } from './api';
import { LEVELS, type Level } from './progress';

export interface PlacementQuestion {
  id: string;
  level: Level;
  question: string;
  options: string[];
  answer: number;
}

export interface PlacementScoring {
  method: string;
  threshold_percent: number;
  min_questions_per_level: number;
  monotonic: boolean;
  levels: Level[];
}

export interface PlacementDoc {
  id: string;
  questions: PlacementQuestion[];
  scoring: PlacementScoring;
}

/** La prueba de nivel desde la API (el contenido vive en la base, CA-22). */
export function fetchPlacement(): Promise<PlacementDoc> {
  return apiFetch<PlacementDoc>('/api/placement');
}

export interface LevelScore {
  correct: number;
  total: number;
}

/**
 * Aciertos por nivel a partir de las respuestas del usuario
 * (`questionId` → índice de la opción elegida).
 */
export function scoreByLevel(
  answers: Record<string, number>,
  questions: PlacementQuestion[],
): Record<Level, LevelScore> {
  const scores: Record<Level, LevelScore> = {
    A1: { correct: 0, total: 0 },
    A2: { correct: 0, total: 0 },
    B1: { correct: 0, total: 0 },
    B2: { correct: 0, total: 0 },
  };
  for (const q of questions) {
    const score = scores[q.level];
    score.total += 1;
    if (answers[q.id] === q.answer) score.correct += 1;
  }
  return scores;
}

/**
 * Regla de asignación con escalera (propuesta de placement, §2; ADR §10
 * paso 1). Recorre los niveles de abajo arriba: el nivel asignado es el
 * más alto con porcentaje ≥ umbral, siempre que todos los inferiores
 * también lo tengan; si A1 queda por debajo del umbral, el nivel es A1.
 * El umbral se lee del campo `scoring` del documento (80 en la Fase 1).
 */
export function assignLevel(
  scores: Record<Level, LevelScore>,
  thresholdPercent: number,
): Level {
  let assigned: Level = 'A1';
  for (const level of LEVELS) {
    const score = scores[level];
    const percent =
      score.total === 0 ? 0 : (score.correct / score.total) * 100;
    if (percent >= thresholdPercent) {
      assigned = level;
    } else {
      break;
    }
  }
  return assigned;
}

// Lecciones 1 predeterminadas por nivel (ADR §10 paso 3): cada nivel tiene
// 1 lección predeterminada que sirve de inicio y de prueba de arranque.
// A1 → L1 existente; A2, B1 y B2 → las 3 lecciones 1 nuevas curadas
// (verificadas por el Director 29 nov 2026 21:15). Los títulos se muestran
// en Inicio como «próxima lección»; las lecciones en sí se sirven por la
// API en el paso 3, así que aquí solo va el título, no el contenido.
export const FIRST_LESSON_BY_LEVEL: Record<
  Level,
  { id: string; title: string }
> = {
  A1: { id: 'l1-alfabeto', title: 'El alfabeto y sus sonidos' },
  A2: { id: 'a2-l1-rutina-familia', title: 'Mi rutina y mi familia' },
  B1: {
    id: 'b1-l1-opiniones-viajes',
    title: 'Opiniones y experiencias de viaje',
  },
  B2: {
    id: 'b2-l1-debates-entrevistas',
    title: 'Debates y entrevistas de trabajo',
  },
};
