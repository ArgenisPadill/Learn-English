// Examen de subida de nivel (ADR §5, §9.3, §10 paso 7; RF-08/CA-08).
// 5 preguntas fijas y curadas del nivel actual, servidas por
// `GET /api/level-up-exam?level=…`, sin límite de tiempo. El frontend lo
// puntúa (≥80%, 4/5, aprueba) y actualiza localStorage; no hay endpoint
// de envío y no consume cuota de Gemini. Al aprobar, el nivel de trabajo
// pasa al siguiente; al reprobar, bloqueo de 24 h corridas desde el
// intento fallado (el reloj se reinicia con cada reprobado). Las
// preguntas son distintas de las de la prueba de nivel y lo fallado en el
// examen no alimenta el repaso.

import { useEffect, useState } from 'react';
import { fetchLevelUpExam, type LevelUpExamQuestion } from '../lib/lessons';
import { ApiError } from '../lib/api';
import { trackLevelUpExam } from '../lib/analytics';
import { failLevelUp, passLevelUp, updateProgress } from '../lib/levelup';
import type { Level } from '../lib/progress';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

type Phase = 'loading' | 'error' | 'answering' | 'result';

export function LevelUpExamView({
  level,
  onProgressChange,
  onDone,
}: {
  level: Level;
  /** La app recarga el progreso guardado (sin navegar). */
  onProgressChange: () => void;
  /** Al cerrar el resultado: aprobado → lecciones del nuevo nivel; reprobado → Progreso. */
  onDone: (passed: boolean) => void;
}) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [questions, setQuestions] = useState<LevelUpExamQuestion[]>([]);
  const [errorMessage, setErrorMessage] = useState('');
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [passed, setPassed] = useState(false);
  const [score, setScore] = useState(0);

  const load = () => {
    setPhase('loading');
    setErrorMessage('');
    fetchLevelUpExam(level)
      .then((fetched) => {
        if (fetched.length === 0) {
          setErrorMessage('El examen llegó vacío. Inténtalo de nuevo.');
          setPhase('error');
          return;
        }
        setQuestions(fetched);
        setIndex(0);
        setAnswers({});
        setPhase('answering');
      })
      .catch((error: unknown) => {
        setErrorMessage(
          error instanceof ApiError
            ? error.message
            : 'No se pudo cargar el examen. Revisa tu conexión.',
        );
        setPhase('error');
      });
  };

  useEffect(load, [level]);

  const submit = () => {
    const correct = questions.filter(
      (q) => answers[q.id] === q.answer,
    ).length;
    const percent = Math.round((correct / questions.length) * 100);
    setScore(percent);
    if (percent >= 80) {
      updateProgress((progress) => passLevelUp(progress, level));
      setPassed(true);
      trackLevelUpExam({ level, result: 'passed' });
    } else {
      updateProgress((progress) => failLevelUp(progress));
      setPassed(false);
      trackLevelUpExam({ level, result: 'failed' });
    }
    onProgressChange();
    setPhase('result');
  };

  if (phase === 'loading') {
    return (
      <section className="card mx-auto max-w-2xl p-6" aria-label="Examen de subida de nivel">
        <h1 className="text-2xl font-bold">
          Examen de subida · Nivel {level}
        </h1>
        <p className="mt-2 text-muted">Cargando las 5 preguntas…</p>
      </section>
    );
  }

  if (phase === 'error') {
    return (
      <section className="card mx-auto max-w-2xl p-6" aria-label="Examen de subida de nivel">
        <h1 className="text-2xl font-bold">
          Examen de subida · Nivel {level}
        </h1>
        <p className="mt-2 text-muted">{errorMessage}</p>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={load}
            className="rounded-xl bg-teal px-6 py-3 font-semibold text-white hover:bg-teal-bright"
          >
            Intentar de nuevo
          </button>
          <button
            type="button"
            onClick={() => onDone(false)}
            className="rounded-xl border border-line px-6 py-3 font-semibold hover:bg-surface-2"
          >
            Volver
          </button>
        </div>
      </section>
    );
  }

  if (phase === 'result') {
    const correctCount = questions.filter(
      (q) => answers[q.id] === q.answer,
    ).length;
    return (
      <section className="card mx-auto max-w-2xl p-6" aria-label="Resultado del examen">
        <img
          src={
            passed
              ? '/assets/sine/sine-celebrando.webp'
              : '/assets/sine/sine-waving.webp'
          }
          alt={
            passed
              ? 'Sine celebrando que subiste de nivel'
              : 'Sine animándote a intentarlo de nuevo'
          }
          className="block mx-auto h-48 w-auto rounded-xl"
        />
        <h1 className="mt-4 text-2xl font-bold">
          {passed ? '¡Subiste de nivel!' : 'No pasó esta vez'}
        </h1>
        <p className="mt-1 text-muted">
          Acertaste {correctCount} de {questions.length} ({score}%). Para
          aprobar necesitas 80% o más (4 de 5).
        </p>
        {passed ? (
          <p className="mt-2 text-muted">
            Tu nivel de trabajo ahora es el siguiente nivel. Empieza por su
            lección 1 predeterminada.
          </p>
        ) : (
          <p className="mt-2 text-muted">
            Te quedas en el nivel {level} al 100%. Puedes intentarlo de nuevo
            en 24 horas; mientras tanto, todo lo demás sigue funcionando:
            repaso, práctica, diccionario y el chat con Sine.
          </p>
        )}
        <ul className="mt-4 flex flex-col gap-2">
          {questions.map((q) => {
            const chosen = answers[q.id];
            const ok = chosen === q.answer;
            return (
              <li
                key={q.id}
                className="rounded-xl border border-line px-4 py-3"
              >
                <p className="font-semibold">{q.question}</p>
                <p className="mt-1 text-sm text-muted">
                  {ok
                    ? `Correcta: ${q.options[q.answer]}`
                    : `Tu respuesta: ${q.options[chosen ?? -1] ?? '—'} · Correcta: ${q.options[q.answer]}`}
                </p>
              </li>
            );
          })}
        </ul>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          {passed ? (
            <button
              type="button"
              onClick={() => onDone(true)}
              className="rounded-xl bg-teal px-6 py-3 font-semibold text-white hover:bg-teal-bright"
            >
              Empezar mi nuevo nivel
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onDone(false)}
              className="rounded-xl bg-teal px-6 py-3 font-semibold text-white hover:bg-teal-bright"
            >
              Volver a mi progreso
            </button>
          )}
        </div>
      </section>
    );
  }

  // Fase de respuestas (sin límite de tiempo, ADR §9.3).
  const question = questions[index];
  const total = questions.length;
  const selected = answers[question.id];
  const isLast = index === total - 1;

  return (
    <section className="card mx-auto max-w-2xl p-6" aria-label="Examen de subida de nivel">
      <div className="flex items-baseline justify-between gap-3">
        <h1 className="text-2xl font-bold">
          Examen de subida · Nivel {level}
        </h1>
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
      <p className="mt-4 text-sm text-muted">
        5 preguntas del nivel {level}. Necesitas 4 aciertos (80%) para subir
        de nivel. Sin límite de tiempo.
      </p>
      <fieldset className="mt-4">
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
              submit();
            } else {
              setIndex((i) => i + 1);
            }
          }}
          disabled={selected === undefined}
          className="rounded-xl bg-teal px-6 py-3 font-semibold text-white hover:bg-teal-bright disabled:opacity-40"
        >
          {isLast ? 'Terminar el examen' : 'Siguiente'}
        </button>
      </div>
    </section>
  );
}
