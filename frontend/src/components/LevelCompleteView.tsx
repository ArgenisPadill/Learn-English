// Pantalla de «Nivel completado» (ADR §10 paso 7; RF-08/CA-08).
// Celebración y repaso cuando el nivel está al 100%: Sine celebrando,
// resumen del progreso, repaso de lo fallado, y el mismo botón «subir
// nivel» que en Progreso (mismo estado). Al aprobar el examen se entra
// de verdad en el siguiente nivel (lección 1 predeterminada + lecciones
// generadas); el aviso de «el Nivel 2 llega en una fase posterior» ya no
// existe. La práctica rápida y el diccionario llegan en los pasos 5 y 4:
// aquí aparecen como próximos pasos, no como botones falsos.

import { useEffect, useState } from 'react';
import { fetchLessons, type LessonSummary } from '../lib/lessons';
import {
  bestScore,
  levelPercent,
  masteredLessonIds,
  sessionsOfLevel,
} from '../lib/levelup';
import type { Level, Progress } from '../lib/progress';
import { LevelUpButton } from './LevelUpButton';
import type { View } from '../App';

export function LevelCompleteView({
  progress,
  onNavigate,
  onStartExam,
  onOpenLesson,
}: {
  progress: Progress;
  onNavigate: (view: View) => void;
  onStartExam: () => void;
  onOpenLesson: (id: string) => void;
}) {
  const level: Level = progress.level;
  const percent = levelPercent(progress, level);
  const mastered = masteredLessonIds(progress, level);
  const sessions = sessionsOfLevel(progress, level);
  const [lessons, setLessons] = useState<LessonSummary[]>([]);

  useEffect(() => {
    fetchLessons(level)
      .then((list) => setLessons(list))
      .catch(() => setLessons([]));
  }, [level]);

  const titleOf = (id: string): string =>
    lessons.find((item) => item.id === id)?.title ?? id;

  return (
    <section className="mx-auto max-w-2xl" aria-label="Nivel completado">
      <div className="card p-6">
        <img
          src="/assets/sine/sine-celebrando.webp"
          alt="Sine celebrando que completaste el nivel"
          className="h-44 w-full rounded-xl object-contain bg-surface-2"
        />
        <h1 className="mt-4 text-2xl font-bold">
          ¡Nivel {level} completado!
        </h1>
        <p className="mt-1 text-muted">
          Dominaste {mastered.length} lecciones con 80% o más y estás al{' '}
          {percent}% del nivel, listo para presentar el examen de subida.
          Hiciste {sessions} {sessions === 1 ? 'sesión' : 'sesiones'} en este
          nivel.
        </p>
        <div className="mt-4">
          <LevelUpButton
            progress={progress}
            level={level}
            onStartExam={onStartExam}
          />
        </div>
      </div>

      <article className="card mt-4 p-6" aria-label="Resumen del nivel">
        <h2 className="text-lg font-bold">Resumen del nivel</h2>
        <ul className="mt-3 flex flex-col gap-2">
          {mastered.map((id) => (
            <li key={id}>
              <button
                type="button"
                onClick={() => onOpenLesson(id)}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-line px-4 py-2 text-left hover:border-teal"
              >
                <span className="font-semibold">{titleOf(id)}</span>
                <span className="text-sm text-muted">
                  Mejor: {bestScore(progress, id) ?? 0}%
                </span>
              </button>
            </li>
          ))}
        </ul>
      </article>

      <article className="card mt-4 p-6" aria-label="Repaso de lo fallado">
        <h2 className="text-lg font-bold">Repaso de lo fallado</h2>
        {progress.failed_questions.length === 0 ? (
          <p className="mt-2 text-muted">
            No fallaste ninguna pregunta en este recorrido. ¡Sigue así!
          </p>
        ) : (
          <>
            <p className="mt-2 text-muted">
              Estas preguntas te costaron; vuelve sobre ellas antes del
              examen:
            </p>
            <ul className="mt-3 flex flex-col gap-2">
              {progress.failed_questions.slice(0, 10).map((id) => (
                <li
                  key={id}
                  className="rounded-xl border border-line px-4 py-2 text-sm"
                >
                  {id}
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => onNavigate('tutor')}
              className="mt-4 rounded-xl border border-line px-6 py-3 font-semibold hover:bg-surface-2"
            >
              Repasar con Sine
            </button>
          </>
        )}
        <p className="mt-4 text-sm text-muted">
          La práctica rápida (paso 5) y el diccionario (paso 4) te darán
          más formas de repasar; por ahora, el Tutor IA y las lecciones
          son tu repaso.
        </p>
      </article>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <button
          type="button"
          onClick={() => onNavigate('placement')}
          className="rounded-xl border border-line px-6 py-3 font-semibold hover:bg-surface-2"
        >
          Repetir la prueba de nivel
        </button>
        <button
          type="button"
          onClick={() => onNavigate('lessons')}
          className="rounded-xl border border-line px-6 py-3 font-semibold hover:bg-surface-2"
        >
          Volver a las lecciones
        </button>
      </div>
    </section>
  );
}
