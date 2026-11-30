// Pantalla de Lección (RF-04/CA-04, RF-05/CA-05, RF-06/CA-06, RF-07/CA-07;
// ADR §1, §9.1, §10 pasos 3–6).
// Una lección trae sus 5 partes: vocabulario, frases, gramática con
// ejemplo, audio con voz del navegador y 5 preguntas. Al terminar el quiz
// se guarda el resultado en localStorage (ADR §9.5): la puntuación se
// añade al historial (se toma la mejor, no la última), la primera vez
// que se completa cuenta una sesión en su nivel, y las preguntas falladas
// van a `failed_questions` para el repaso y el tutor.
// La lección puede venir fija (por `lessonId`, se sirve por
// `GET /api/lessons/{id}`) o generada (por `lesson`, documento con
// `"generated": true` e `id` con prefijo `gen-`, ADR §10.1).

import { useEffect, useState } from 'react';
import {
  fetchLesson,
  fetchLessons,
  generateLesson,
  type GenerateContext,
  type Lesson,
} from '../lib/lessons';
import { failedTopics } from '../lib/lessons';
import { ApiError } from '../lib/api';
import { trackLessonCompleted, trackLessonStarted } from '../lib/analytics';
import { bestScore, MASTERY_PERCENT, recordQuizResult, updateProgress } from '../lib/levelup';
import { loadProgress, type Level } from '../lib/progress';
import { speak } from '../lib/speech';
import type { View } from '../App';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

type Source = { kind: 'id'; id: string } | { kind: 'doc'; doc: Lesson };

type Phase = 'loading' | 'error' | 'study' | 'quiz' | 'result' | 'generating';

function AudioButton({ text, label }: { text: string; label: string }) {
  const [noAudio, setNoAudio] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        if (!speak(text, 'en-US')) setNoAudio(true);
      }}
      className="shrink-0 rounded-lg border border-line px-2 py-1 text-sm font-semibold hover:border-teal"
      aria-label={label}
      title={label}
    >
      Escuchar
      {noAudio ? ' (sin voz en este navegador)' : ''}
    </button>
  );
}

export function LessonView({
  lessonId,
  lesson: providedLesson,
  onNavigate,
  onProgressChange,
}: {
  lessonId?: string;
  lesson?: Lesson;
  onNavigate: (view: View) => void;
  onProgressChange: () => void;
}) {
  const [source, setSource] = useState<Source>(() =>
    providedLesson
      ? { kind: 'doc', doc: providedLesson }
      : { kind: 'id', id: lessonId ?? 'l1-alfabeto' },
  );
  const [lesson, setLesson] = useState<Lesson | null>(
    providedLesson ?? null,
  );
  const [phase, setPhase] = useState<Phase>(
    providedLesson ? 'study' : 'loading',
  );
  const [errorMessage, setErrorMessage] = useState('');
  const [nextFixedId, setNextFixedId] = useState<string | null>(null);
  const [quizIndex, setQuizIndex] = useState(0);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [quizRevealed, setQuizRevealed] = useState(false);
  const [resultScore, setResultScore] = useState<number | null>(null);
  const [resultFailed, setResultFailed] = useState<string[]>([]);

  const loadById = (id: string) => {
    setPhase('loading');
    setErrorMessage('');
    setNextFixedId(null);
    fetchLesson(id)
      .then((doc) => {
        setLesson(doc);
        setSource({ kind: 'id', id });
        setPhase('study');
        trackLessonStarted({ level: doc.level, lesson_id: doc.id });
        // Siguiente lección fija del mismo nivel (por orden).
        fetchLessons(doc.level)
          .then((list) => {
            const rest = list
              .filter((item) => item.order > doc.order)
              .sort((a, b) => a.order - b.order);
            setNextFixedId(rest[0]?.id ?? null);
          })
          .catch(() => setNextFixedId(null));
      })
      .catch((error: unknown) => {
        setErrorMessage(
          error instanceof ApiError
            ? error.message
            : 'No se pudo cargar la lección. Revisa tu conexión.',
        );
        setPhase('error');
      });
  };

  useEffect(() => {
    if (source.kind === 'id') loadById(source.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openLesson = (id: string) => {
    setQuizIndex(0);
    setQuizAnswers({});
    setQuizRevealed(false);
    setResultScore(null);
    setResultFailed([]);
    loadById(id);
  };

  const openGenerated = (doc: Lesson) => {
    setLesson(doc);
    setSource({ kind: 'doc', doc });
    setNextFixedId(null);
    setQuizIndex(0);
    setQuizAnswers({});
    setQuizRevealed(false);
    setResultScore(null);
    setResultFailed([]);
    setPhase('study');
    trackLessonStarted({ level: doc.level, lesson_id: doc.id });
  };

  const requestNextGenerated = () => {
    if (!lesson) return;
    setPhase('generating');
    setErrorMessage('');
    const progress = loadProgress();
    // Contexto = resumen del avance (ADR §10.1): temas y preguntas
    // falladas, palabras falladas, puntuaciones del nivel.
    const context: GenerateContext = {
      failed_topics: [],
      failed_questions: progress.failed_questions,
      failed_words: progress.failed_words,
      scores: Object.fromEntries(
        Object.entries(progress.quiz_scores).map(([id, scores]) => [
          id,
          Math.max(...scores),
        ]),
      ),
    };
    // Los temas fallados salen de las preguntas falladas y las lecciones
    // fijas cargadas; si no se pueden resolver, se manda la lista vacía.
    fetchLessons()
      .then((list) =>
        Promise.all(list.map((item) => fetchLesson(item.id))),
      )
      .then((docs) => {
        context.failed_topics = failedTopics(progress.failed_questions, docs);
        return generateLesson({ level: lesson.level, context });
      })
      .then((doc) => openGenerated(doc))
      .catch((error: unknown) => {
        setErrorMessage(
          error instanceof ApiError
            ? error.message
            : 'La generación aún no está disponible. Inténtalo más tarde.',
        );
        setPhase('error');
      });
  };

  const finishQuiz = () => {
    if (!lesson) return;
    const correct = lesson.questions.filter(
      (q) => quizAnswers[q.id] === q.answer,
    ).length;
    const score = Math.round((correct / lesson.questions.length) * 100);
    const failed = lesson.questions
      .filter((q) => quizAnswers[q.id] !== q.answer)
      .map((q) => q.id);
    updateProgress((progress) =>
      recordQuizResult(progress, lesson.id, lesson.level, score, failed),
    );
    onProgressChange();
    // `quiz_passed` = el MEJOR puntaje de la lección es ≥80% (umbral de
    // dominio), no solo el de este intento: se lee tras guardar.
    trackLessonCompleted({
      level: lesson.level,
      lesson_id: lesson.id,
      quiz_score: score,
      quiz_passed:
        (bestScore(loadProgress(), lesson.id) ?? 0) >= MASTERY_PERCENT,
    });
    setResultScore(score);
    setResultFailed(failed);
    setPhase('result');
  };

  if (phase === 'loading' || phase === 'generating' || lesson === null) {
    return (
      <section className="card mx-auto max-w-2xl p-6" aria-label="Lección">
        <h1 className="text-2xl font-bold">Lección</h1>
        <p className="mt-2 text-muted">
          {phase === 'generating'
            ? 'Generando tu siguiente lección según tu avance…'
            : 'Cargando la lección…'}
        </p>
      </section>
    );
  }

  if (phase === 'error') {
    return (
      <section className="card mx-auto max-w-2xl p-6" aria-label="Lección">
        <h1 className="text-2xl font-bold">Lección</h1>
        <p className="mt-2 text-muted">{errorMessage}</p>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={() =>
              source.kind === 'id' ? loadById(source.id) : setPhase('study')
            }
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
    const mastered = (resultScore ?? 0) >= 80;
    const best = bestScore(loadProgress(), lesson.id);
    return (
      <section className="card mx-auto max-w-2xl p-6" aria-label="Resultado de la lección">
        <img
          src={
            mastered
              ? '/assets/sine/sine-celebrando.webp'
              : '/assets/sine/sine-waving.webp'
          }
          alt={
            mastered
              ? 'Sine celebrando que dominaste la lección'
              : 'Sine animándote a repasar la lección'
          }
          className="block mx-auto h-48 w-auto rounded-xl"
        />
        <h1 className="mt-4 text-2xl font-bold">
          {mastered ? '¡Lección dominada!' : 'Lección terminada'}
        </h1>
        <p className="mt-1 text-muted">
          Sacaste {resultScore}% en «{lesson.title}»
          {best !== null ? ` (tu mejor puntuación: ${best}%).` : '.'}
          {mastered
            ? ' Con 80% o más, la lección cuenta para tu porcentaje del nivel.'
            : ' Con 80% o más, la lección cuenta para tu porcentaje del nivel. Repasa lo fallado e inténtalo de nuevo.'}
        </p>
        {resultFailed.length > 0 && (
          <>
            <h2 className="mt-6 text-lg font-bold">Lo que fallaste</h2>
            <ul className="mt-2 flex flex-col gap-3">
              {lesson.questions
                .filter((q) => resultFailed.includes(q.id))
                .map((q) => (
                  <li
                    key={q.id}
                    className="rounded-xl border border-line px-4 py-3"
                  >
                    <p className="font-semibold">{q.question}</p>
                    <p className="mt-1 text-sm text-muted">
                      Tu respuesta: {q.options[quizAnswers[q.id] ?? -1] ?? '—'}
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
          {nextFixedId ? (
            <button
              type="button"
              onClick={() => openLesson(nextFixedId)}
              className="rounded-xl bg-teal px-6 py-3 font-semibold text-white hover:bg-teal-bright"
            >
              Siguiente lección
            </button>
          ) : lesson.level !== 'A1' ? (
            <button
              type="button"
              onClick={requestNextGenerated}
              className="rounded-xl bg-teal px-6 py-3 font-semibold text-white hover:bg-teal-bright"
            >
              Generar siguiente lección
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => onNavigate('progress')}
            className="rounded-xl border border-line px-6 py-3 font-semibold hover:bg-surface-2"
          >
            Ver mi progreso
          </button>
          <button
            type="button"
            onClick={() => {
              setQuizIndex(0);
              setQuizAnswers({});
              setQuizRevealed(false);
              setResultScore(null);
              setResultFailed([]);
              setPhase('quiz');
            }}
            className="rounded-xl border border-line px-6 py-3 font-semibold hover:bg-surface-2"
          >
            Repetir el quiz
          </button>
        </div>
      </section>
    );
  }

  if (phase === 'quiz') {
    const question = lesson.questions[quizIndex];
    const total = lesson.questions.length;
    const selected = quizAnswers[question.id];
    const isLast = quizIndex === total - 1;
    const correct = selected !== undefined && selected === question.answer;
    return (
      <section className="card mx-auto max-w-2xl p-6" aria-label="Quiz de la lección">
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="text-2xl font-bold">Quiz: {lesson.title}</h1>
          <span className="text-sm text-muted">
            Pregunta {quizIndex + 1} de {total}
          </span>
        </div>
        <div
          className="mt-3 h-2 overflow-hidden rounded-full bg-surface-2"
          role="progressbar"
          aria-valuenow={quizIndex + 1}
          aria-valuemin={1}
          aria-valuemax={total}
          aria-label={`Pregunta ${quizIndex + 1} de ${total}`}
        >
          <div
            className="h-full rounded-full bg-teal"
            style={{ width: `${((quizIndex + 1) / total) * 100}%` }}
          />
        </div>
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
                  disabled={quizRevealed}
                  onClick={() => {
                    setQuizAnswers((prev) => ({
                      ...prev,
                      [question.id]: optionIndex,
                    }));
                    setQuizRevealed(true);
                  }}
                  className={
                    quizRevealed && isAnswer
                      ? 'flex items-center gap-3 rounded-xl border-2 border-teal bg-surface-2 px-4 py-3 text-left font-semibold'
                      : quizRevealed && chosen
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
        {quizRevealed && (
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
              setQuizIndex((i) => Math.max(0, i - 1));
              setQuizRevealed(quizAnswers[lesson.questions[Math.max(0, quizIndex - 1)].id] !== undefined);
            }}
            disabled={quizIndex === 0}
            className="rounded-xl border border-line px-5 py-3 font-semibold disabled:opacity-40"
          >
            Anterior
          </button>
          <button
            type="button"
            onClick={() => {
              if (isLast) {
                finishQuiz();
              } else {
                const next = lesson.questions[quizIndex + 1];
                setQuizIndex((i) => i + 1);
                setQuizRevealed(quizAnswers[next.id] !== undefined);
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

  // Fase de estudio: las 5 partes de la lección (RF-05).
  return (
    <section className="mx-auto max-w-2xl" aria-label={`Lección: ${lesson.title}`}>
      <div className="card p-6">
        <p className="text-sm font-semibold text-teal">
          Nivel {lesson.level} · Lección {lesson.order}
          {lesson.generated ? ' · Generada por IA' : ''}
        </p>
        <h1 className="mt-1 text-2xl font-bold">{lesson.title}</h1>
        <p className="mt-1 text-muted">Temas: {lesson.topics.join(' · ')}</p>
        <img
          src="/assets/sine/sine-waving.webp"
          alt="Sine saludando en su salón de clases"
          className="mt-4 block mx-auto h-48 w-auto rounded-xl"
        />
      </div>

      <article className="card mt-4 p-6" aria-label="Vocabulario">
        <h2 className="text-lg font-bold">Vocabulario</h2>
        <ul className="mt-3 flex flex-col gap-2">
          {lesson.vocabulary.map((word) => (
            <li
              key={word.en}
              className="flex items-center justify-between gap-3 rounded-xl border border-line px-4 py-2"
            >
              <span>
                <span className="font-semibold">{word.en}</span>
                {' — '}
                <span className="text-muted">{word.es}</span>
                {word.example ? (
                  <span className="block text-sm text-muted">{word.example}</span>
                ) : null}
              </span>
              <AudioButton text={word.en} label={`Escuchar «${word.en}»`} />
            </li>
          ))}
        </ul>
      </article>

      <article className="card mt-4 p-6" aria-label="Frases">
        <h2 className="text-lg font-bold">Frases</h2>
        <ul className="mt-3 flex flex-col gap-2">
          {lesson.phrases.map((phrase) => (
            <li
              key={phrase.en}
              className="flex items-center justify-between gap-3 rounded-xl border border-line px-4 py-2"
            >
              <span>
                <span className="font-semibold">{phrase.en}</span>
                <span className="block text-sm text-muted">{phrase.es}</span>
              </span>
              <AudioButton text={phrase.en} label={`Escuchar «${phrase.en}»`} />
            </li>
          ))}
        </ul>
      </article>

      <article className="card mt-4 p-6" aria-label="Gramática">
        <h2 className="text-lg font-bold">Gramática</h2>
        <p className="mt-2 font-semibold">{lesson.grammar.rule}</p>
        <p className="mt-1 text-muted">{lesson.grammar.explanation}</p>
        <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 px-4 py-2">
          <span className="italic">«{lesson.grammar.example}»</span>
          <AudioButton
            text={lesson.grammar.example}
            label="Escuchar el ejemplo de gramática"
          />
        </div>
      </article>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <button
          type="button"
          onClick={() => {
            setQuizIndex(0);
            setQuizAnswers({});
            setQuizRevealed(false);
            setPhase('quiz');
          }}
          className="rounded-xl bg-teal px-6 py-3 font-semibold text-white hover:bg-teal-bright"
        >
          Hacer el quiz (5 preguntas)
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
