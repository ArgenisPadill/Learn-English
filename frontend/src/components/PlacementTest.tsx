// Pantalla de la prueba de nivel (RF-01/CA-01, RF-02/CA-02, RF-03/CA-03;
// ADR §10 paso 1 y paso 2; propuesta de placement aprobada).
// 20 preguntas fijas, 5 por nivel, en orden ascendente, en una sola pasada
// (sin ramificación ni parada temprana). Al terminar, la app muestra el
// nivel asignado con el desglose por nivel y pregunta si se empieza en ese
// nivel o desde el principio (decisión de Argenis, 29 nov 2026 20:33).
// La prueba no pide registro ni datos personales (RF-02): solo se
// contestan las preguntas. Sine aparece en el test (CA-09) con los assets
// de la propuesta aprobada.

import { useEffect, useState } from 'react';
import { ApiError } from '../lib/api';
import { trackPlacementCompleted } from '../lib/analytics';
import {
  assignLevel,
  fetchPlacement,
  scoreByLevel,
  type PlacementDoc,
} from '../lib/placement';
import {
  loadProgress,
  saveProgress,
  type Level,
} from '../lib/progress';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

type Phase = 'loading' | 'error' | 'answering' | 'result';

export function PlacementTest({ onDone }: { onDone: () => void }) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [doc, setDoc] = useState<PlacementDoc | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});

  const load = () => {
    setPhase('loading');
    setErrorMessage('');
    fetchPlacement()
      .then((fetched) => {
        if (fetched.questions.length === 0) {
          setErrorMessage('La prueba llegó vacía. Inténtalo de nuevo.');
          setPhase('error');
          return;
        }
        setDoc(fetched);
        setIndex(0);
        setAnswers({});
        setPhase('answering');
      })
      .catch((error: unknown) => {
        setErrorMessage(
          error instanceof ApiError
            ? error.message
            : 'No se pudo cargar la prueba. Revisa tu conexión.',
        );
        setPhase('error');
      });
  };

  useEffect(load, []);

  if (phase === 'loading' || doc === null) {
    return (
      <section className="card mx-auto max-w-2xl p-6" aria-label="Prueba de nivel">
        <h1 className="text-2xl font-bold">Prueba de nivel</h1>
        <p className="mt-2 text-muted">
          {phase === 'loading'
            ? 'Cargando las 20 preguntas…'
            : 'Cargando la prueba…'}
        </p>
      </section>
    );
  }

  if (phase === 'error') {
    return (
      <section className="card mx-auto max-w-2xl p-6" aria-label="Prueba de nivel">
        <h1 className="text-2xl font-bold">Prueba de nivel</h1>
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

  if (phase === 'result') {
    const scores = scoreByLevel(answers, doc.questions);
    const threshold = doc.scoring.threshold_percent;
    const assigned = assignLevel(scores, threshold);
    const choose = (start: 'level' | 'beginning') => {
      const progress = loadProgress();
      progress.placement_result = assigned;
      progress.level = start === 'level' ? assigned : 'A1';
      saveProgress(progress);
      onDone();
    };
    return (
      <section className="card mx-auto max-w-2xl p-6" aria-label="Resultado de la prueba">
        <img
          src="/assets/sine/sine-celebrando.webp"
          alt="Sine celebrando tu resultado"
          className="block mx-auto h-48 w-auto rounded-xl"
        />
        <h1 className="mt-4 text-2xl font-bold">
          Tu nivel es {assigned}
        </h1>
        <p className="mt-1 text-muted">
          Así te fue por nivel (el 80% marca el dominio de cada nivel):
        </p>
        <ul className="mt-4 flex flex-col gap-2">
          {(['A1', 'A2', 'B1', 'B2'] as Level[]).map((level) => {
            const score = scores[level];
            const percent =
              score.total === 0
                ? 0
                : Math.round((score.correct / score.total) * 100);
            const mastered = percent >= threshold;
            return (
              <li
                key={level}
                className="flex items-center justify-between rounded-xl border border-line px-4 py-2"
              >
                <span className="font-semibold">{level}</span>
                <span className="text-muted">
                  {score.correct}/{score.total} · {percent}%
                </span>
                <span aria-label={mastered ? 'Dominado' : 'Por dominar'}>
                  {mastered ? '✓' : '·'}
                </span>
              </li>
            );
          })}
        </ul>
        <h2 className="mt-6 text-lg font-bold">
          ¿Dónde quieres empezar?
        </h2>
        {assigned === 'A1' ? (
          <p className="mt-1 text-muted">
            Tu nivel es A1, así que ambas opciones empiezan en el nivel A1.
          </p>
        ) : (
          <p className="mt-1 text-muted">
            Si empiezas en tu nivel, el contenido se genera según ese nivel;
            si empiezas desde el principio, arrancas en el nivel A1 desde cero.
          </p>
        )}
        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={() => choose('level')}
            className="rounded-xl bg-teal px-6 py-3 font-semibold text-white hover:bg-teal-bright"
          >
            Empezar en mi nivel: {assigned}
          </button>
          <button
            type="button"
            onClick={() => choose('beginning')}
            className="rounded-xl border border-line px-6 py-3 font-semibold hover:bg-surface-2"
          >
            Empezar desde el principio (nivel A1)
          </button>
        </div>
      </section>
    );
  }

  // Fase de respuestas.
  const question = doc.questions[index];
  const total = doc.questions.length;
  const selected = answers[question.id];
  const isLast = index === total - 1;

  return (
    <section className="card mx-auto max-w-2xl p-6" aria-label="Prueba de nivel">
      <img
        src="/assets/sine/sine-waving.webp"
        alt="Sine saludando en su salón de clases"
        className="block mx-auto h-48 w-auto rounded-xl"
      />
      <div className="mt-4 flex items-baseline justify-between gap-3">
        <h1 className="text-2xl font-bold">Prueba de nivel</h1>
        <span className="text-sm text-muted">
          Pregunta {index + 1} de {total}
        </span>
      </div>
      <div
        className="mt-3 h-2 overflow-hidden rounded-full bg-surface-2"
        role="progressbar"
        aria-valuenow={index + 1}
        aria-valuemin={1}
        aria-valuemax={total}
        aria-label={`Pregunta ${index + 1} de ${total}`}
      >
        <div
          className="h-full rounded-full bg-teal"
          style={{ width: `${((index + 1) / total) * 100}%` }}
        />
      </div>
      <p className="mt-4 text-sm font-semibold text-teal">
        Nivel {question.level}
      </p>
      <fieldset className="mt-2">
        <legend className="text-lg font-bold">{question.question}</legend>
        <div className="mt-4 flex flex-col gap-2" role="radiogroup" aria-label="Opciones">
          {question.options.map((option, optionIndex) => {
            const chosen = selected === optionIndex;
            return (
              <button
                key={optionIndex}
                type="button"
                role="radio"
                aria-checked={chosen}
                onClick={() =>
                  setAnswers((prev) => ({ ...prev, [question.id]: optionIndex }))
                }
                className={
                  chosen
                    ? 'flex items-center gap-3 rounded-xl border-2 border-teal bg-surface-2 px-4 py-3 text-left font-semibold'
                    : 'flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-left hover:border-teal'
                }
              >
                <span
                  aria-hidden="true"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line text-sm font-bold"
                >
                  {OPTION_LETTERS[optionIndex] ?? optionIndex + 1}
                </span>
                <span>{option}</span>
              </button>
            );
          })}
        </div>
      </fieldset>
      <div className="mt-6 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setIndex((i) => Math.max(0, i - 1))}
          disabled={index === 0}
          className="rounded-xl border border-line px-5 py-3 font-semibold disabled:opacity-40"
        >
          Anterior
        </button>
        <button
          type="button"
          onClick={() => {
            if (isLast) {
              // La prueba terminó: el nivel asignado se calcula con las
              // mismas reglas que la pantalla de resultado.
              const scores = scoreByLevel(answers, doc.questions);
              trackPlacementCompleted(
                assignLevel(scores, doc.scoring.threshold_percent),
              );
              setPhase('result');
            } else {
              setIndex((i) => i + 1);
            }
          }}
          disabled={selected === undefined}
          className="rounded-xl bg-teal px-6 py-3 font-semibold text-white hover:bg-teal-bright disabled:opacity-40"
        >
          {isLast ? 'Ver mi resultado' : 'Siguiente'}
        </button>
      </div>
    </section>
  );
}
