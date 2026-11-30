// Chat del Tutor IA (ADR §5, §11; RF-09, RF-31/CA-32; decisión A1 de
// Argenis: limitar los datos personales en el chat).
// El backend es el único que habla con Gemini, por el proxy
// `POST /api/ai/chat`. Se mandan los campos estructurados `level` (nivel
// de trabajo) y `failed_topics` (etiquetas de temas del contenido, sin
// datos personales) más el `message` en texto libre, que se envía tal cual
// a Gemini. La app no pide datos personales y avisa en el chat (A1); el
// backend no registra ni persiste cuerpos de petición.
//
// La respuesta del tutor no está fijada en el ADR §5: se acepta
// `{ reply }`, `{ message }` o `{ text }` (o una cadena directa), que son
// las formas habituales de un proxy de chat. Si el Backend la sirve de
// otra forma, este archivo se ajusta entonces — no se inventa el contrato,
// se tolera.

import { ApiError, apiFetch } from './api';
import type { Level } from './progress';

export interface TutorRequest {
  level: Level;
  failed_topics: string[];
  message: string;
}

function asReply(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null) {
    const body = value as Record<string, unknown>;
    for (const key of ['reply', 'message', 'text']) {
      if (typeof body[key] === 'string') return body[key] as string;
    }
  }
  throw new Error('La respuesta del tutor llegó en un formato que no reconozco.');
}

/** Envía un mensaje al Tutor IA (Sine) y devuelve su respuesta. */
export async function sendTutorMessage(request: TutorRequest): Promise<string> {
  const raw = await apiFetch<unknown>('/api/ai/chat', {
    method: 'POST',
    body: JSON.stringify(request),
  });
  return asReply(raw);
}

/** Mensaje para el usuario cuando el tutor no responde (ADR §3). */
export function tutorErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'rate_limit_daily') {
      return 'Límite diario alcanzado, vuelve mañana.';
    }
    if (error.code === 'rate_limit_minute') {
      return 'Demasiadas preguntas seguidas. Espera un minuto e inténtalo de nuevo.';
    }
    if (error.code === 'ai_unavailable' || error.status === 503) {
      return 'La IA no está disponible ahora mismo. Inténtalo más tarde; el resto de la app sigue funcionando.';
    }
    return error.message;
  }
  return 'No se pudo enviar tu mensaje. Revisa tu conexión.';
}
