// Diccionario EN–ES (RF-10/CA-10, RF-11/CA-11; ADR §5, §9.2).
// Se sirve por `GET /api/dictionary` (+ `?q=…`, subcadena insensible a
// mayúsculas en inglés y en español, C20); sin `q` devuelve las 20
// palabras. Cada palabra muestra su traducción, su audio con la voz del
// navegador y la lección o lecciones que la enseñan (campo `lessons`).

import { useEffect, useRef, useState } from 'react';
import { fetchDictionary, type DictionaryWord } from '../lib/dictionary';
import { fetchLessons } from '../lib/lessons';
import { ApiError } from '../lib/api';
import { trackDictionarySearch } from '../lib/analytics';
import { speak } from '../lib/speech';

// La búsqueda consulta la API con el `q` actual, con un pequeño retraso
// para no pedir en cada tecla (el resguardo de contenido es 120/min).
const SEARCH_DEBOUNCE_MS = 300;

export function DictionaryView({
  onOpenLesson,
}: {
  onOpenLesson: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [phase, setPhase] = useState<'loading' | 'error' | 'ready'>(
    'loading',
  );
  const [searching, setSearching] = useState(false);
  const [words, setWords] = useState<DictionaryWord[]>([]);
  const [errorMessage, setErrorMessage] = useState('');
  const [audioUnavailable, setAudioUnavailable] = useState(false);
  const [lessonTitles, setLessonTitles] = useState<Record<string, string>>(
    {},
  );
  const requestId = useRef(0);

  // Títulos de las lecciones para el enlace de cada palabra (si falla, se
  // muestra el id de la lección, que sigue siendo un enlace válido).
  useEffect(() => {
    let alive = true;
    fetchLessons()
      .then((list) => {
        if (!alive) return;
        const titles: Record<string, string> = {};
        for (const item of list) titles[item.id] = item.title;
        setLessonTitles(titles);
      })
      .catch(() => {
        if (alive) setLessonTitles({});
      });
    return () => {
      alive = false;
    };
  }, []);

  const load = (q: string) => {
    const id = ++requestId.current;
    setErrorMessage('');
    // Una búsqueda ejecutada (con debounce, no por tecla): se manda el
    // término tal como se escribió. La carga inicial (q === '') no es
    // una búsqueda y no se registra.
    if (q !== '') trackDictionarySearch(q);
    fetchDictionary(q === '' ? undefined : q)
      .then((list) => {
        if (id !== requestId.current) return;
        setWords(list);
        setPhase('ready');
        setSearching(false);
      })
      .catch((error: unknown) => {
        if (id !== requestId.current) return;
        setErrorMessage(
          error instanceof ApiError
            ? error.message
            : 'No se pudo cargar el diccionario. Revisa tu conexión.',
        );
        setPhase('error');
        setSearching(false);
      });
  };

  // Primera carga: las 20 palabras (sin `q`).
  useEffect(() => {
    load('');
    // Solo al montar: las búsquedas van por el efecto de `query`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Búsqueda con retraso: cada cambio de `query` vuelve a pedir a la API.
  useEffect(() => {
    if (phase === 'loading') return;
    setSearching(true);
    const timer = window.setTimeout(() => load(query.trim()), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const playAudio = (text: string) => {
    if (!speak(text, 'en-US')) setAudioUnavailable(true);
  };

  const clearSearch = () => {
    setQuery('');
  };

  if (phase === 'loading') {
    return (
      <section className="card mx-auto max-w-2xl p-6" aria-label="Diccionario">
        <h1 className="text-2xl font-bold">Diccionario</h1>
        <p className="mt-2 text-muted">Cargando las palabras…</p>
      </section>
    );
  }

  if (phase === 'error') {
    return (
      <section className="card mx-auto max-w-2xl p-6" aria-label="Diccionario">
        <h1 className="text-2xl font-bold">Diccionario</h1>
        <p className="mt-2 text-muted">{errorMessage}</p>
        <button
          type="button"
          onClick={() => {
            setPhase('loading');
            load(query.trim());
          }}
          className="mt-4 rounded-xl bg-teal px-6 py-3 font-semibold text-white hover:bg-teal-bright"
        >
          Intentar de nuevo
        </button>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-2xl" aria-label="Diccionario">
      <h1 className="text-2xl font-bold">Diccionario</h1>
      <p className="mt-1 text-muted">
        Las 20 palabras de tus lecciones, en inglés y en español. Busca por
        texto en cualquiera de los dos idiomas.
      </p>
      <div className="mt-4">
        <label htmlFor="dictionary-search" className="text-sm font-semibold">
          Buscar palabra
        </label>
        <input
          id="dictionary-search"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Escribe en inglés o en español…"
          autoComplete="off"
          className="mt-1 w-full rounded-xl border border-line bg-surface px-4 py-3 text-ink placeholder:text-muted focus:border-teal focus:outline-none"
        />
      </div>
      {audioUnavailable && (
        <p className="mt-3 text-sm text-muted" role="note">
          Tu navegador no tiene voz disponible, así que el audio no suena.
          El resto del diccionario funciona igual.
        </p>
      )}
      <p className="mt-4 text-sm text-muted" role="status">
        {searching
          ? 'Buscando…'
          : query.trim() === ''
            ? `${words.length} palabras`
            : words.length === 0
              ? `Sin resultados para «${query.trim()}»`
              : `${words.length} ${words.length === 1 ? 'resultado' : 'resultados'} para «${query.trim()}»`}
      </p>
      {words.length === 0 && query.trim() !== '' ? (
        <div className="card mt-4 p-5">
          <p className="text-muted">
            Ninguna palabra coincide con «{query.trim()}». Prueba con otra
            palabra o revisa la ortografía.
          </p>
          <button
            type="button"
            onClick={clearSearch}
            className="mt-3 rounded-xl border border-line px-5 py-2 font-semibold hover:bg-surface-2"
          >
            Ver las 20 palabras
          </button>
        </div>
      ) : (
        <ul className="mt-4 flex flex-col gap-3">
          {words.map((word) => (
            <li key={word.id} className="card px-5 py-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-lg font-bold">{word.en}</p>
                  <p className="text-muted">{word.es}</p>
                </div>
                <button
                  type="button"
                  onClick={() => playAudio(word.en)}
                  aria-label={`Escuchar ${word.en}`}
                  className="shrink-0 rounded-xl border border-line px-4 py-2 text-sm font-semibold hover:bg-surface-2"
                >
                  Escuchar
                </button>
              </div>
              {word.example && (
                <p className="mt-2 text-sm">
                  <span className="italic">“{word.example}”</span>{' '}
                  <button
                    type="button"
                    onClick={() => playAudio(word.example as string)}
                    aria-label={`Escuchar el ejemplo de ${word.en}`}
                    className="text-sm font-semibold text-teal hover:underline"
                  >
                    Escuchar ejemplo
                  </button>
                </p>
              )}
              {word.lessons && word.lessons.length > 0 && (
                <p className="mt-2 text-sm text-muted">
                  En la lección:{' '}
                  {word.lessons.map((lessonId, index) => (
                    <span key={lessonId}>
                      {index > 0 && ', '}
                      <button
                        type="button"
                        onClick={() => onOpenLesson(lessonId)}
                        className="font-semibold text-teal hover:underline"
                      >
                        {lessonTitles[lessonId] ?? lessonId}
                      </button>
                    </span>
                  ))}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
