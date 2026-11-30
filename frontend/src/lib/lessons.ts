// Lecciones, examen de subida y generación bajo demanda (ADR §5, §9.1,
// §9.3, §10.1; RF-04–RF-09, RF-21/CA-22).
// El contenido vive en la base y se sirve por la API, nunca quemado en el
// frontend (CA-22). Los endpoints nuevos los construye el Backend después
// de este paso; este archivo se escribe contra el contrato del ADR §5 y
// las respuestas se validan con tolerancia a la forma exacta (ver abajo).

import { apiFetch } from './api';
import type { Level } from './progress';

export interface VocabularyItem {
  en: string;
  es: string;
  // Opcional: las lecciones 1 de A2/B1/B2 del contenido fijo aprobado no
  // traen ejemplo por palabra (solo A1 lo trae); el render lo omite si
  // falta. Las lecciones generadas por IA sí deberían traerlo.
  example?: string;
}

export interface PhraseItem {
  en: string;
  es: string;
}

export interface LessonGrammar {
  rule: string;
  explanation: string;
  example: string;
}

export interface LessonQuestion {
  id: string;
  topic: string;
  question: string;
  options: string[];
  answer: number;
  explanation?: string;
}

export interface Lesson {
  id: string;
  level: Level;
  order: number;
  title: string;
  topics: string[];
  vocabulary: VocabularyItem[];
  phrases: PhraseItem[];
  grammar: LessonGrammar;
  questions: LessonQuestion[];
  /** Solo las lecciones generadas bajo demanda (ADR §10.1). */
  generated?: boolean;
}

export interface LessonSummary {
  id: string;
  title: string;
  order: number;
  level: Level;
  topics: string[];
}

/** Lista de las lecciones fijas (ADR §5: id, title, order, level, topics). */
export function fetchLessons(level?: Level): Promise<LessonSummary[]> {
  const query = level ? `?level=${level}` : '';
  return apiFetch<LessonSummary[]>(`/api/lessons${query}`);
}

/** Una lección fija completa en JSON (ADR §9.1). */
export function fetchLesson(id: string): Promise<Lesson> {
  return apiFetch<Lesson>(`/api/lessons/${encodeURIComponent(id)}`);
}

export interface LevelUpExamQuestion {
  id: string;
  level: Level;
  question: string;
  options: string[];
  answer: number;
}

// La respuesta del examen (ADR §5, C10): las listas son un array JSON
// directo. Se acepta también `{ questions: [...] }` por tolerancia, por
// si el Backend la sirve envuelta; el contrato que manda es el array.
function asQuestionList(value: unknown): LevelUpExamQuestion[] {
  if (Array.isArray(value)) return value as LevelUpExamQuestion[];
  if (
    typeof value === 'object' &&
    value !== null &&
    Array.isArray((value as { questions?: unknown }).questions)
  ) {
    return (value as { questions: LevelUpExamQuestion[] }).questions;
  }
  throw new Error('El examen llegó en un formato que no reconozco.');
}

/**
 * El examen de subida de nivel: 5 preguntas fijas y curadas del nivel
 * indicado (A1, A2 o B1; B2 no tiene examen). No consume cuota de Gemini
 * (ADR §5). El frontend lo puntúa; no hay endpoint de envío.
 */
export async function fetchLevelUpExam(
  level: Level,
): Promise<LevelUpExamQuestion[]> {
  const raw = await apiFetch<unknown>(
    `/api/level-up-exam?level=${encodeURIComponent(level)}`,
  );
  return asQuestionList(raw);
}

export interface GenerateContext {
  /** Temas fallados (etiquetas del contenido, sin datos personales). */
  failed_topics: string[];
  /** Ids de preguntas falladas. */
  failed_questions: string[];
  /** Palabras falladas. */
  failed_words: string[];
  /** Mejores puntuaciones de quiz por lección del nivel. */
  scores: Record<string, number>;
}

export interface GenerateRequest {
  level: Level;
  context: GenerateContext;
}

// La respuesta de generación es un documento de lección en el formato
// §9.1 con `"generated": true` y `id` con prefijo `gen-` (ADR §10.1).
// No se escribe en `lessons`.
/**
 * Genera una lección bajo demanda en el nivel elegido (A2, B1 o B2).
 * Toda lección nueva no predeterminada se basa siempre en el avance del
 * usuario (ADR §10 paso 4): el contexto es el resumen del avance.
 */
export function generateLesson(request: GenerateRequest): Promise<Lesson> {
  return apiFetch<Lesson>('/api/lessons/generate', {
    method: 'POST',
    body: JSON.stringify(request),
  });
}

/**
 * Temas fallados a partir de las preguntas falladas y las lecciones
 * cargadas (para el Tutor IA, ADR §10 paso 6): cada pregunta fallada
 * aporta el `topic` de su lección. Sin duplicados, en orden de aparición.
 */
export function failedTopics(
  failedQuestionIds: string[],
  lessons: Lesson[],
): string[] {
  const byQuestion = new Map<string, string>();
  for (const lesson of lessons) {
    for (const question of lesson.questions) {
      byQuestion.set(question.id, question.topic);
    }
  }
  const topics: string[] = [];
  for (const id of failedQuestionIds) {
    const topic = byQuestion.get(id);
    if (topic && !topics.includes(topic)) topics.push(topic);
  }
  return topics;
}
