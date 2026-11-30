// Diccionario EN–ES (ADR §5, §9.2; RF-10/CA-10, RF-11/CA-11).
// El contenido vive en la base y se sirve por la API, nunca quemado en el
// frontend (CA-22). La búsqueda es por subcadena insensible a mayúsculas
// en `en` y `es` (C20); sin `q` devuelve las 20 palabras.

import { apiFetch } from './api';
import type { Level } from './progress';

export interface DictionaryWord {
  id: string;
  en: string;
  es: string;
  // Opcional por tolerancia: el contenido fijo aprobado trae ejemplo en
  // las 20 palabras, pero el render lo omite si falta.
  example?: string;
  level: Level;
  lessons?: string[];
}

// La respuesta del diccionario (ADR §5, C10): las listas son un array
// JSON directo. Se acepta también `{ words: [...] }` por tolerancia, por
// si el Backend la sirve envuelta; el contrato que manda es el array.
function asWordList(value: unknown): DictionaryWord[] {
  if (Array.isArray(value)) return value as DictionaryWord[];
  if (
    typeof value === 'object' &&
    value !== null &&
    Array.isArray((value as { words?: unknown }).words)
  ) {
    return (value as { words: DictionaryWord[] }).words;
  }
  throw new Error('El diccionario llegó en un formato que no reconozco.');
}

/**
 * Las 20 palabras del diccionario. Con `q`, el backend filtra por
 * subcadena insensible a mayúsculas en inglés y en español (C20); sin
 * `q` devuelve las 20.
 */
export async function fetchDictionary(
  q?: string,
): Promise<DictionaryWord[]> {
  const query = q ? `?q=${encodeURIComponent(q)}` : '';
  const raw = await apiFetch<unknown>(`/api/dictionary${query}`);
  return asWordList(raw);
}
