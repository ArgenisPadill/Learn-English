// Google Analytics 4 (GA4) — wrapper tipado para los eventos de Learn English.
//
// Propiedad «Learn English» (566311447), flujo web «Learn English web»
// (https://learn-english-sine.web.app), medición mejorada activada.
// ID de medición: G-NYQKYLTP0Z (la etiqueta gtag.js vive en index.html).
//
// REGLA DURA: si `window.gtag` no existe (ad-blocker, sin conexión,
// script bloqueado), el wrapper NO hace nada y NUNCA rompe la app.
// Cada llamada va envuelta en try/catch y comprueba
// `typeof window.gtag === 'function'` antes de llamar.
//
// PRIVACIDAD: no se envía nunca texto de mensajes, datos personales ni
// identificadores de usuario. Solo contadores y etiquetas del contenido
// (nivel, id de lección, puntaje). La única excepción parcial es
// `dictionary_search`, que manda el término buscado tal como se escribió,
// por decisión expresa de Argenis (es contenido de aprendizaje, no un
// dato personal; el usuario lo teclea en el buscador del diccionario).

import type { Level } from './progress';

/** ID de medición de GA4 de la propiedad «Learn English». */
export const GA_MEASUREMENT_ID = 'G-NYQKYLTP0Z';

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    dataLayer?: unknown[];
  }
}

type EventParams = Record<string, string | number | boolean>;

/** Envío genérico: no-op silencioso si gtag no está disponible. */
function sendEvent(name: string, params?: EventParams): void {
  try {
    if (typeof window === 'undefined') return;
    if (typeof window.gtag !== 'function') return;
    if (params === undefined) {
      window.gtag('event', name);
    } else {
      window.gtag('event', name, params);
    }
  } catch {
    // La analítica nunca rompe la app.
  }
}

/**
 * Vista de pantalla manual. La app es una SPA con navegación por estado
 * (sin react-router): la medición mejorada solo registra la carga
 * inicial, así que App.tsx dispara un `screen_view` cada vez que cambia
 * la vista. Se usa `screen_view` (no `page_view`) para no duplicar el
 * page_view inicial de la medición mejorada.
 */
export function trackScreenView(screenName: string): void {
  sendEvent('screen_view', { screen_name: screenName });
}

/** Prueba de nivel terminada, con el nivel obtenido (A1–B2). */
export function trackPlacementCompleted(level: Level): void {
  sendEvent('placement_completed', { level });
}

/** Lección abierta/iniciada (fija o generada). */
export function trackLessonStarted(params: {
  level: Level;
  lesson_id: string;
}): void {
  sendEvent('lesson_started', params);
}

/**
 * Lección completada (quiz terminado). `quiz_score` es el puntaje de
 * este intento; `quiz_passed` es si el MEJOR puntaje de la lección es
 * ≥80% (umbral de dominio, MASTERY_PERCENT en lib/levelup.ts).
 */
export function trackLessonCompleted(params: {
  level: Level;
  lesson_id: string;
  quiz_score: number;
  quiz_passed: boolean;
}): void {
  sendEvent('lesson_completed', params);
}

/** Examen de subida de nivel terminado: «passed» o «failed». */
export function trackLevelUpExam(params: {
  level: Level;
  result: 'passed' | 'failed';
}): void {
  sendEvent('level_up_exam', params);
}

/**
 * Búsqueda en el diccionario, con el término tal como se escribió.
 * Se dispara una vez por búsqueda ejecutada (con debounce de 300 ms),
 * no por cada tecla.
 */
export function trackDictionarySearch(term: string): void {
  sendEvent('dictionary_search', { term });
}

/** Sesión de práctica rápida terminada. */
export function trackPracticeCompleted(params: {
  total: number;
  correct: number;
}): void {
  sendEvent('practice_completed', params);
}

/**
 * Un evento por cada mensaje que el usuario envía a Sine, SIN el texto
 * (solo conteo). El texto del mensaje nunca sale hacia GA4.
 */
export function trackChatMessage(): void {
  sendEvent('chat_message');
}

/** La IA no respondió en el chat (fallo etiquetado `ai_unavailable`). */
export function trackAiUnavailable(params: { source: 'chat' }): void {
  sendEvent('ai_unavailable', params);
}
