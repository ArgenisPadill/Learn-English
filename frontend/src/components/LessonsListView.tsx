// Lista de lecciones del nivel de trabajo (RF-04/CA-04; ADR §1, §5).
// Se sirve por `GET /api/lessons?level=…`. Cada lección muestra su
// estado: no empezada, en curso o dominada (mejor quiz ≥80%). Para los
// niveles por encima de A1 solo hay 1 lección fija (la predeterminada);
// las siguientes se generan bajo demanda según el avance (ADR §10.1).

import { useEffect, useState } from 'react';
import { fetchLessons, type LessonSummary } from '../lib/lessons';
import { ApiError } from '../lib/api';
import { bestScore } from '../lib/levelup';
import { loadProgress, type Level } from '../lib/progress';

export function LessonsListView({
  level,
  onOpenLesson,
}: {
  level: Level;
  onOpenLesson: (id: string) => void;
}) {
  const [phase, setPhase] = useState<'loading' | 'error' | 'ready'>('loading');
  const [lessons, setLessons] = useState<LessonSummary[]>([]);
  const [errorMessage, setErrorMessage] = useState('');

  const load = () => {
    setPhase('loading');
    setErrorMessage('');
    fetchLessons(level)
      .then((list) => {
        setLessons([...list].sort((a, b) => a.order - b.order));
        setPhase('ready');
      })
      .catch((error: unknown) => {
        setErrorMessage(
          error instanceof ApiError
            ? error.message
            : 'No se pudieron cargar las lecciones. Revisa tu conexión.',
        );
        setPhase('error');
      });
  };

  useEffect(load, [level]);

  if (phase === 'loading') {
    return (
      <section className="card mx-auto max-w-2xl p-6" aria-label="Lecciones">
        <h1 className="text-2xl font-bold">Lecciones · Nivel {level}</h1>
        <p className="mt-2 text-muted">Cargando las lecciones…</p>
      </section>
    );
  }

  if (phase === 'error') {
    return (
      <section className="card mx-auto max-w-2xl p-6" aria-label="Lecciones">
        <h1 className="text-2xl font-bold">Lecciones · Nivel {level}</h1>
        <p className="mt-2 text-muted">{errorMessage}</p>
        <button
          type="button"
          onClick={load}
          className="mt-4 rounded-xl bg-teal px-6 py-3 font-semibold text-white hover:bg-teal-bright"
        >
          Intentar de nuevo
        </button>
      </section>
    );
  }

  const progress = loadProgress();

  return (
    <section className="mx-auto max-w-2xl" aria-label={`Lecciones del nivel ${level}`}>
      <h1 className="text-2xl font-bold">Lecciones · Nivel {level}</h1>
      <p className="mt-1 text-muted">
        {level === 'A1'
          ? 'Las 5 lecciones fijas del nivel A1, en orden.'
          : 'Tu lección 1 predeterminada de este nivel. Las siguientes se generan según tu avance.'}
      </p>
      <ul className="mt-4 flex flex-col gap-3">
        {lessons.map((item) => {
          const best = bestScore(progress, item.id);
          const done = progress.completed_lessons.includes(item.id);
          const mastered = best !== null && best >= 80;
          return (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onOpenLesson(item.id)}
                className="card flex w-full items-center justify-between gap-3 px-5 py-4 text-left hover:border-teal"
              >
                <span>
                  <span className="font-bold">
                    {item.order}. {item.title}
                  </span>
                  <span className="block text-sm text-muted">
                    {item.topics.join(' · ')}
                  </span>
                </span>
                <span className="shrink-0 text-sm font-semibold text-teal">
                  {mastered
                    ? `Dominada · ${best}%`
                    : done
                      ? `Hecha · mejor ${best ?? 0}%`
                      : 'Sin empezar'}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {level !== 'A1' && (
        <p className="card mt-4 p-5 text-muted">
          Después de la lección 1, la siguiente lección se genera con la IA
          según tus resultados (temas y preguntas falladas). Se abre desde
          el cierre de la lección 1.
        </p>
      )}
    </section>
  );
}
