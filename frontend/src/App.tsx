import { useEffect, useState } from 'react';
import { Header } from './components/Header';
import { DictionaryView } from './components/DictionaryView';
import { LessonView } from './components/LessonView';
import { LessonsListView } from './components/LessonsListView';
import { LevelCompleteView } from './components/LevelCompleteView';
import { LevelUpExamView } from './components/LevelUpExamView';
import { PlacementTest } from './components/PlacementTest';
import { PracticeView } from './components/PracticeView';
import { ProgressView } from './components/ProgressView';
import { TutorChat } from './components/TutorChat';
import { warmupBackend } from './lib/api';
import { trackScreenView } from './lib/analytics';
import { fetchLessons, type LessonSummary } from './lib/lessons';
import { FIRST_LESSON_BY_LEVEL } from './lib/placement';
import { levelPercent } from './lib/levelup';
import { loadProgress, type Level, type Progress } from './lib/progress';

type BackendState = 'checking' | 'online' | 'offline';

const BACKEND_LABEL: Record<BackendState, string> = {
  checking: 'Conectando con el servidor…',
  online: 'Servidor en línea',
  offline: 'Servidor sin conexión',
};

export type View =
  | 'home'
  | 'placement'
  | 'lessons'
  | 'lesson'
  | 'progress'
  | 'tutor'
  | 'levelup'
  | 'level-complete'
  | 'dictionary'
  | 'practice';

// Inicio + prueba de nivel (paso 2) + nivel A1, Progreso y Tutor IA
// (paso 3) + diccionario (paso 4) + práctica rápida (paso 5). La prueba
// es el punto de entrada (RF-01): si el usuario aún no la hizo, la app
// abre en ella.
export function App() {
  const [backend, setBackend] = useState<BackendState>('checking');
  const [progress, setProgress] = useState<Progress>(() => loadProgress());
  const [view, setView] = useState<View>(() =>
    loadProgress().placement_result === null ? 'placement' : 'home',
  );
  const [lessonId, setLessonId] = useState<string | null>(null);
  const [examLevel, setExamLevel] = useState<Level>('A1');
  const [lessons, setLessons] = useState<LessonSummary[]>([]);

  // Vista de pantalla manual (GA4): la app es una SPA con navegación
  // por estado, sin react-router; la medición mejorada solo registra la
  // carga inicial, así que cada cambio de vista manda su `screen_view`.
  // Se dispara también en el montaje inicial (vista de arranque).
  useEffect(() => {
    trackScreenView(view);
  }, [view]);

  useEffect(() => {
    let alive = true;
    // Calienta la instancia al arrancar (ADR §4, C13).
    warmupBackend().then(({ ok }) => {
      if (alive) setBackend(ok ? 'online' : 'offline');
    });
    return () => {
      alive = false;
    };
  }, []);

  // Lista de lecciones del nivel de trabajo, para la caja de Inicio.
  useEffect(() => {
    let alive = true;
    fetchLessons(progress.level)
      .then((list) => {
        if (alive) {
          setLessons([...list].sort((a, b) => a.order - b.order));
        }
      })
      .catch(() => {
        if (alive) setLessons([]);
      });
    return () => {
      alive = false;
    };
  }, [progress.level, view]);

  const refreshProgress = () => {
    setProgress(loadProgress());
  };

  const navigate = (next: View) => {
    refreshProgress();
    setView(next);
  };

  const goHome = () => {
    refreshProgress();
    setView('home');
  };

  const openLesson = (id: string) => {
    setLessonId(id);
    setView('lesson');
  };

  const startExam = () => {
    setExamLevel(progress.level);
    setView('levelup');
  };

  const percent = levelPercent(progress, progress.level);
  const nextLesson =
    lessons.find((item) => !progress.completed_lessons.includes(item.id)) ??
    null;
  const firstLesson = FIRST_LESSON_BY_LEVEL[progress.level];

  return (
    <div className="flex min-h-dvh flex-col bg-bg text-ink">
      <Header view={view} onNavigate={navigate} />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
        {view === 'placement' ? (
          <PlacementTest onDone={goHome} />
        ) : view === 'lessons' ? (
          <LessonsListView level={progress.level} onOpenLesson={openLesson} />
        ) : view === 'lesson' && lessonId !== null ? (
          <LessonView
            key={lessonId}
            lessonId={lessonId}
            onNavigate={navigate}
            onProgressChange={refreshProgress}
          />
        ) : view === 'progress' ? (
          <ProgressView
            progress={progress}
            onNavigate={navigate}
            onStartExam={startExam}
            onOpenLesson={openLesson}
          />
        ) : view === 'tutor' ? (
          <TutorChat />
        ) : view === 'dictionary' ? (
          <DictionaryView onOpenLesson={openLesson} />
        ) : view === 'practice' ? (
          <PracticeView
            onNavigate={navigate}
            onProgressChange={refreshProgress}
          />
        ) : view === 'levelup' ? (
          <LevelUpExamView
            level={examLevel}
            onProgressChange={refreshProgress}
            onDone={(passed) => {
              refreshProgress();
              setView(passed ? 'lessons' : 'progress');
            }}
          />
        ) : view === 'level-complete' ? (
          <LevelCompleteView
            progress={progress}
            onNavigate={navigate}
            onStartExam={startExam}
            onOpenLesson={openLesson}
          />
        ) : (
          <section className="grid gap-4 md:grid-cols-3" aria-label="Inicio">
            <article className="card flex flex-col items-start gap-3 p-5 md:col-span-2">
              <img
                src="/assets/sine/sine-waving.webp"
                alt="Sine saludando con una aleta en alto en su salón de clases"
                className="block mx-auto h-48 w-auto rounded-xl"
              />
              <h1 className="text-2xl font-bold">Hola, soy Sine, tu tutor</h1>
              <p className="text-muted">
                Aprende inglés con lecciones, diccionario y práctica rápida.
              </p>
              <p className="text-sm">
                Estado del servidor:{' '}
                <span
                  className={
                    backend === 'online'
                      ? 'font-semibold text-teal'
                      : 'font-semibold text-muted'
                  }
                  role="status"
                >
                  {BACKEND_LABEL[backend]}
                </span>
              </p>
              {progress.placement_result === null ? (
                <button
                  type="button"
                  onClick={() => setView('placement')}
                  className="rounded-xl bg-teal px-6 py-3 font-semibold text-white hover:bg-teal-bright"
                >
                  Hacer la prueba de nivel
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setView('placement')}
                  className="rounded-xl border border-line px-6 py-3 font-semibold hover:bg-surface-2"
                >
                  Repetir la prueba de nivel
                </button>
              )}
            </article>

            <article className="card flex flex-col gap-2 p-5" aria-label="Nivel">
              <h2 className="text-lg font-bold">Nivel</h2>
              {progress.placement_result === null ? (
                <p className="text-muted">
                  Aún no sabes tu nivel. Haz la prueba de nivel para
                  diagnosticar tu inglés (A1–B2).
                </p>
              ) : (
                <>
                  <p className="text-2xl font-bold">{progress.level}</p>
                  {progress.placement_result !== progress.level && (
                    <p className="text-muted">
                      Nivel diagnosticado: {progress.placement_result}.
                      Estás estudiando desde el nivel A1.
                    </p>
                  )}
                </>
              )}
            </article>

            <article className="card flex flex-col gap-2 p-5" aria-label="Próxima lección">
              <h2 className="text-lg font-bold">Próxima lección</h2>
              {nextLesson ? (
                <>
                  <p className="text-muted">
                    Tu próxima lección de {progress.level} es «
                    {nextLesson.title}».
                  </p>
                  <button
                    type="button"
                    onClick={() => openLesson(nextLesson.id)}
                    className="mt-2 self-start rounded-xl bg-teal px-5 py-2 font-semibold text-white hover:bg-teal-bright"
                  >
                    Empezar
                  </button>
                </>
              ) : lessons.length > 0 ? (
                <p className="text-muted">
                  Ya completaste las lecciones fijas de este nivel. Revisa
                  tu progreso para subir de nivel.
                </p>
              ) : (
                <p className="text-muted">
                  Tu primera lección de {progress.level} es «
                  {firstLesson.title}».
                </p>
              )}
              <button
                type="button"
                onClick={() => navigate('lessons')}
                className="self-start text-sm font-semibold text-teal hover:underline"
              >
                Ver todas las lecciones
              </button>
            </article>

            <article className="card flex flex-col gap-2 p-5" aria-label="Progreso">
              <h2 className="text-lg font-bold">Progreso</h2>
              <p className="text-2xl font-bold">{percent}% del nivel</p>
              <div
                className="h-2 overflow-hidden rounded-full bg-surface-2"
                role="progressbar"
                aria-valuenow={percent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`Avance del nivel: ${percent} por ciento`}
              >
                <div
                  className="h-full rounded-full bg-teal"
                  style={{ width: `${percent}%` }}
                />
              </div>
              <p className="text-muted">
                Tu progreso vive solo en este navegador. Si borras los datos
                del navegador, se pierde y no se puede recuperar.
              </p>
              <button
                type="button"
                onClick={() => navigate('progress')}
                className="self-start text-sm font-semibold text-teal hover:underline"
              >
                Ver mi progreso
              </button>
            </article>

            <article className="card flex flex-col gap-2 p-5" aria-label="Tutor IA">
              <img
                src="/assets/sine/sine-escuchando.webp"
                alt="Sine escuchando, listo para ayudarte"
                className="block mx-auto h-48 w-auto rounded-xl"
              />
              <h2 className="text-lg font-bold">Tutor IA · Sine</h2>
              <p className="text-muted">
                Pregúntale a Sine sobre tus lecciones y tus temas fallados.
              </p>
              <button
                type="button"
                onClick={() => navigate('tutor')}
                className="self-start rounded-xl bg-teal px-5 py-2 font-semibold text-white hover:bg-teal-bright"
              >
                Hablar con Sine
              </button>
            </article>

            {percent === 100 && (
              <article
                className="card flex flex-col gap-2 border-orange p-5 md:col-span-2"
                aria-label="Nivel completado"
              >
                <h2 className="text-lg font-bold">
                  ¡Nivel {progress.level} completado!
                </h2>
                <p className="text-muted">
                  Estás al 100% del nivel, listo para presentar el examen de
                  subida.
                </p>
                <button
                  type="button"
                  onClick={() => navigate('level-complete')}
                  className="self-start rounded-xl bg-orange px-5 py-2 font-semibold text-white hover:opacity-90"
                >
                  Ver Nivel completado
                </button>
              </article>
            )}
          </section>
        )}
      </main>
      <footer className="border-t border-line py-4 text-center text-sm text-muted">
        Learn English — Fase 1, paso 5 (práctica rápida).{' '}
        {BACKEND_LABEL[backend]}.
      </footer>
    </div>
  );
}
