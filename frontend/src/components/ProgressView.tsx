// Pantalla de Progreso (RF-14/CA-14, RF-15/CA-15, RF-08/CA-08;
// ADR §2, §9.5, §10 paso 7).
// El aviso de pérdida de datos es permanente y visible encima del resumen
// de progreso, siempre visible (ADR §2): «Tu progreso vive solo en este
// navegador. Si borras los datos del navegador, se pierde y no se puede
// recuperar.» El % del nivel se deriva de `quiz_scores` (100 × min
// (dominadas, 5) ÷ 5) y el botón «subir nivel» tiene sus 4 estados
// (LevelUpButton). Nada del progreso sale del navegador (RF-14).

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

export function ProgressView({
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
  const [lessonsFailed, setLessonsFailed] = useState(false);

  useEffect(() => {
    fetchLessons(level)
      .then((list) => {
        setLessons([...list].sort((a, b) => a.order - b.order));
        setLessonsFailed(false);
      })
      .catch(() => setLessonsFailed(true));
  }, [level]);

  const titleOf = (id: string): string =>
    lessons.find((item) => item.id === id)?.title ?? id;

  const failedIds = progress.failed_questions;

  return (
    <section className="mx-auto max-w-2xl" aria-label="Progreso">
      <h1 className="text-2xl font-bold">Progreso · Nivel {level}</h1>

      <p
        className="card mt-4 border-orange bg-surface-2 p-5 font-semibold"
        role="note"
      >
        Tu progreso vive solo en este navegador. Si borras los datos del
        navegador, se pierde y no se puede recuperar.
      </p>

      <article className="card mt-4 p-6" aria-label="Avance del nivel">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-lg font-bold">Avance del nivel</h2>
          <span className="text-2xl font-bold">{percent}%</span>
        </div>
        <div
          className="mt-3 h-3 overflow-hidden rounded-full bg-surface-2"
          role="progressbar"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Avance del nivel ${level}: ${percent} por ciento`}
        >
          <div
            className="h-full rounded-full bg-teal"
            style={{ width: `${percent}%` }}
          />
        </div>
        <p className="mt-2 text-muted">
          {mastered.length} de 5 lecciones dominadas (mejor quiz ≥80%).
          {percent === 100
            ? ' Estás listo para presentar el examen de subida de nivel.'
            : ' Domina 5 lecciones para llegar al 100%.'}
        </p>
        <p className="mt-1 text-muted">
          Sesiones en este nivel: {sessions} (una sesión es una lección
          completada; los reintentos no cuentan como sesiones nuevas).
        </p>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
          <LevelUpButton
            progress={progress}
            level={level}
            onStartExam={onStartExam}
          />
          {percent === 100 && (
            <button
              type="button"
              onClick={() => onNavigate('level-complete')}
              className="rounded-xl border border-line px-6 py-3 font-semibold hover:bg-surface-2"
            >
              Ver Nivel completado
            </button>
          )}
        </div>
      </article>

      <article className="card mt-4 p-6" aria-label="Lecciones dominadas">
        <h2 className="text-lg font-bold">Lecciones dominadas</h2>
        {mastered.length === 0 ? (
          <p className="mt-2 text-muted">
            Aún no dominas ninguna lección de este nivel. Completa una
            lección con 80% o más en su quiz para que cuente.
          </p>
        ) : (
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
        )}
        {lessonsFailed && (
          <p className="mt-2 text-sm text-muted">
            No se pudieron cargar los títulos de las lecciones (sin conexión
            con el servidor); se muestran los identificadores.
          </p>
        )}
      </article>

      <article className="card mt-4 p-6" aria-label="Lo que hay que repasar">
        <h2 className="text-lg font-bold">Lo que hay que repasar</h2>
        {failedIds.length === 0 ? (
          <p className="mt-2 text-muted">
            Nada fallado por ahora. Cuando falles una pregunta, aparecerá
            aquí para repasarla.
          </p>
        ) : (
          <>
            <p className="mt-2 text-muted">
              {failedIds.length} pregunta(s) fallada(s). El repaso vuelve
              sobre ellas en la práctica rápida y el Tutor IA las tiene en
              cuenta.
            </p>
            <ul className="mt-3 flex flex-col gap-2">
              {failedIds.slice(0, 10).map((id) => (
                <li
                  key={id}
                  className="rounded-xl border border-line px-4 py-2 text-sm"
                >
                  {id}
                </li>
              ))}
            </ul>
            {failedIds.length > 10 && (
              <p className="mt-2 text-sm text-muted">
                Y {failedIds.length - 10} más.
              </p>
            )}
            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() => onNavigate('practice')}
                className="rounded-xl bg-teal px-6 py-3 font-semibold text-white hover:bg-teal-bright"
              >
                Practicar lo fallado
              </button>
              <button
                type="button"
                onClick={() => onNavigate('tutor')}
                className="rounded-xl border border-line px-6 py-3 font-semibold hover:bg-surface-2"
              >
                Repasar con Sine
              </button>
            </div>
          </>
        )}
      </article>

      <article className="card mt-4 p-6" aria-label="Tu nivel">
        <h2 className="text-lg font-bold">Tu nivel</h2>
        <p className="mt-2 text-muted">
          Nivel de trabajo: <span className="font-semibold">{level}</span>
          {progress.placement_result !== null && (
            <>
              {' · '}Nivel diagnosticado:{' '}
              <span className="font-semibold">{progress.placement_result}</span>
            </>
          )}
        </p>
        <button
          type="button"
          onClick={() => onNavigate('placement')}
          className="mt-3 rounded-xl border border-line px-6 py-3 font-semibold hover:bg-surface-2"
        >
          Repetir la prueba de nivel
        </button>
      </article>
    </section>
  );
}
