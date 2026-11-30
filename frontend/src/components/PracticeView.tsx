// Pantalla de práctica rápida (RF-12/CA-12, RF-13/CA-13; ADR §5, §10
// paso 6). 10 preguntas de las lecciones completadas del nivel de
// trabajo (o las que devuelva el endpoint si hay menos), con las
// falladas primero (C9) y retroalimentación inmediata por pregunta. Al
// terminar, resumen con aciertos y errores; lo acertado sale de
// `failed_questions` y lo fallado entra (cierra el bucle de repaso,
// CA-13). La práctica no toca el % del nivel (ADR §9.5).

import { useEffect, useState } from 'react';
import { ApiError } from '../lib/api';
import { trackPracticeCompleted } from '../lib/analytics';
import {
  applyPracticeResult,
  fetchPractice,
  practiceLessons,
  type PracticeQuestion,
} from '../lib/practice';
import { updateProgress } from '../lib/levelup';
import { loadProgress, type Level } from '../lib/progress';
import type { View } from '../App';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

type Phase = 'loading' | 'error' | 'empty' | 'practice' | 'result';

export function PracticeView({
  onNavigate,
  onProgressChange,
}: {
  onNavigate: (view: View) => void;
  onProgressChange: () => void;
}) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [level, setLevel] = useState<Level>('A1');
  const [questions, setQuestions] = useState<PracticeQuestion[]>([]);
  const [failedBefore, setFailedBefore] = useState(0);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [revealed, setRevealed] = useState(false);
  const [resultScore, setResultScore] = useState<number | null>(null);
  const [resultFailed, setResultFailed] = useState<string[]>([]);

  const load = () => {
    setPhase('loading');
    setErrorMessage('');
    const progress = loadProgress();
    setLevel(progress.level);
    const lessons = practiceLessons(progress, progress.level);
    if (lessons.length === 0) {
      setPhase('empty');
      return;
    }
    fetchPractice(lessons, progress.failed_questions)
      .then((list) => {
        if (list.length === 0) {
          setErrorMessage(
            'La práctica llegó sin preguntas. Inténtalo de nuevo.',
          );
          setPhase('error');
          return;
        }
        setQuestions(list);
        setFailedBefore(
          progress.failed_questions.filter((id) =>
            list.some((q) => q.id === id),
          ).length,
        );
        setIndex(0);
        setAnswers({});
        setRevealed(false);
        setResultScore(null);
        setResultFailed([]);
        setPhase('practice');
      })
      .catch((error: unknown) => {
        setErrorMessage(
          error instanceof ApiError
            ? error.message
            : 'No se pudo cargar la práctica. Revisa tu conexión.',
        );
        setPhase('error');
      });
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finish = () => {
    const correctIds = questions
      .filter((q) => answers[q.id] === q.answer)
      .map((q) => q.id);
    const failedIds = questions
      .filter((q) => answers[q.id] !== q.answer)
      .map((q) => q.id);
    const score = Math.round((correctIds.length / questions.length) * 100);
    updateProgress((progress) =>
      applyPracticeResult(progress, correctIds, failedIds),
    );
    onProgressChange();
    trackPracticeCompleted({
      total: questions.length,
      correct: correctIds.length,
    });
    setResultScore(score);
    setResultFailed(failedIds);
    setPhase('result');
  };

  if (phase === 'loading') {
    return (
      <section className="card mx-auto max-w-2xl p-6" aria-label="Práctica rápida">
        <h1 className="text-2xl font-bold">Práctica rápida</h1>
        <p className="mt-2 text-muted">Cargando tus preguntas…</p>
      </section>
    );
  }

  if (phase === 'empty') {
    return (
      <section className="card mx-auto max-w-2xl p-6" aria-label="Práctica rápida">
        <img
          src="/assets/sine/sine-waving.webp"
          alt="Sine saludando en su salón de clases"
          className="block mx-auto h-48 w-auto rounded-xl"
        />
        <h1 className="mt-4 text-2xl font-bold">Aún no hay nada que practicar</h1>
        <p className="mt-2 text-muted">
          La práctica rápida usa las lecciones que ya completaste del nivel{' '}
          {level}. Completa una lección y vuelve aquí para repasar sus
          preguntas.
        </p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={() => onNavigate('lessons')}
            className="rounded-xl bg-teal px-6 py-3 font-semibold text-white hover:bg-teal-bright"
          >
            Ver las lecciones
          </button>
          <button
            type="button"
            onClick={() => onNavigate('progress')}
            className="rounded-xl border border-line px-6 py-3 font-semibold hover:bg-surface-2"
          >
            Ver mi progreso
          </button>
        </div>
      </section>
    );
  }

  if (phase === 'error') {
    return (
      <section className="card mx-auto max-w-2xl p-6" aria-label="Práctica rápida">
        <h1 className="text-2xl font-bold">Práctica rápida</h1>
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
            onClick={() => onNavigate('lessons')}
            className="rounded-xl border border-line px-6 py-3 font-semibold hover:bg-surface-2"
          >
            Volver a las lecciones
          </button>
        </div>
      </section>
    );
  }

  if (phase === 'result') {
    const total = questions.length;
    const correct = resultScore === null ? 0 : Math.round((resultScore / 100) * total);
    const good = (resultScore ?? 0) >= 80;
    return (
      <section className="card mx-auto max-w-2xl p-6" aria-label="Resultado de la práctica">
        <img
          src={
            good
              ? '/assets/sine/sine-celebrando.webp'
              : '/assets/sine/sine-waving.webp'
          }
          alt={
            good
              ? 'Sine celebrando tu resultado en la práctica'
              : 'Sine animándote a seguir practicando'
          }
          className="block mx-auto h-48 w-auto rounded-xl"
        />
        <h1 className="mt-4 text-2xl font-bold">
          {good ? '¡Buen repaso!' : 'Práctica terminada'}
        </h1>
        <p className="mt-1 text-muted">
          Acertaste {correct} de {total} ({resultScore}%).
          {resultFailed.length === 0
            ? ' No fallaste ninguna: ya no queda nada de esto por repasar.'
            : ' Lo fallado vuelve al repaso; lo acertado ya no aparece como fallado.'}
        </p>
        {resultFailed.length > 0 && (
          <>
            <h2 className="mt-6 text-lg font-bold">Lo que fallaste</h2>
            <ul className="mt-2 flex flex-col gap-3">
              {questions
                .filter((q) => resultFailed.includes(q.id))
                .map((q) => (
                  <li
                    key={q.id}
                    className="rounded-xl border border-line px-4 py-3"
                  >
                    <p className="font-semibold">{q.question}</p>
                    <p className="mt-1 text-sm text-muted">
                      Tu respuesta: {q.options[answers[q.id] ?? -1] ?? '—'}
                      {' · '}Correcta: {q.options[q.answer]}
                    </p>
                    {q.explanation && (
                      <p className="mt-1 text-sm">{q.explanation}</p>
                    )}
                  </li>
                ))}
            </ul>
            <button
              type="button"
              onClick={() => onNavigate('tutor')}
              className="mt-4 rounded-xl border border-line px-6 py-3 font-semibold hover:bg-surface-2"
            >
              Preguntar a Sine sobre estos temas
            </button>
          </>
        )}
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={load}
            className="rounded-xl bg-teal px-6 py-3 font-semibold text-white hover:bg-teal-bright"
          >
            Practicar de nuevo
          </button>
          <button
            type="button"
            onClick={() => onNavigate('progress')}
            className="rounded-xl border border-line px-6 py-3 font-semibold hover:bg-surface-2"
          >
            Ver mi progreso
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

  const question = questions[index];
  const total = questions.length;
  const selected = question ? answers[question.id] : undefined;
  const isLast = index === total - 1;
  const correct =
    selected !== undefined && question !== undefined && selected === question.answer;

  return (
    <section className="card mx-auto max-w-2xl p-6" aria-label="Práctica rápida">
      <div className="flex items-baseline justify-between gap-3">
        <h1 className="text-2xl font-bold">Práctica rápida</h1>
        <span className="text-sm text-muted">
          Pregunta {index + 1} de {total}
        </span>
      </div>
      <p className="mt-2 text-sm text-muted">
        {total} preguntas de tus lecciones completadas del nivel {level}
        {failedBefore > 0
          ? `, con ${failedBefore} fallada(s) primero.`
          : '.'}
      </p>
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
      {question && (
        <>
          <p className="mt-4 text-sm font-semibold text-teal">
            Tema: {question.topic}
          </p>
          <fieldset className="mt-2">
            <legend className="text-lg font-bold">{question.question}</legend>
            <div className="mt-4 flex flex-col gap-2" role="radiogroup" aria-label="Opciones">
              {question.options.map((option, optionIndex) => {
                const chosen = selected === optionIndex;
                const isAnswer = optionIndex === question.answer;
                return (
                  <button
                    key={optionIndex}
                    type="button"
                    role="radio"
                    aria-checked={chosen}
                    disabled={revealed}
                    onClick={() => {
                      setAnswers((prev) => ({
                        ...prev,
                        [question.id]: optionIndex,
                      }));
                      setRevealed(true);
                    }}
                    className={
                      revealed && isAnswer
                        ? 'flex items-center gap-3 rounded-xl border-2 border-teal bg-surface-2 px-4 py-3 text-left font-semibold'
                        : revealed && chosen
                          ? 'flex items-center gap-3 rounded-xl border-2 border-danger bg-surface-2 px-4 py-3 text-left font-semibold'
                          : chosen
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
          {revealed && (
            <p className="mt-4 rounded-xl border border-line bg-surface-2 px-4 py-3">
              {correct
                ? '¡Correcto!'
                : `La correcta es «${question.options[question.answer]}».`}{' '}
              {question.explanation ?? ''}
            </p>
          )}
          <div className="mt-6 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                const prev = Math.max(0, index - 1);
                setIndex(prev);
                setRevealed(answers[questions[prev].id] !== undefined);
              }}
              disabled={index === 0}
              className="rounded-xl border border-line px-5 py-3 font-semibold disabled:opacity-40"
            >
              Anterior
            </button>
            <button
              type="button"
              onClick={() => {
                if (isLast) {
                  finish();
                } else {
                  const next = questions[index + 1];
                  setIndex((i) => i + 1);
                  setRevealed(answers[next.id] !== undefined);
                }
              }}
              disabled={selected === undefined}
              className="rounded-xl bg-teal px-6 py-3 font-semibold text-white hover:bg-teal-bright disabled:opacity-40"
            >
              {isLast ? 'Ver mi resultado' : 'Siguiente'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
