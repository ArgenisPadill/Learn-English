// Chat del Tutor IA (RF-09/CA-09, RF-31/CA-32; ADR §5, §11, §10 paso 6;
// decisión A1 de Argenis: limitar los datos personales en el chat).
// Sine aparece en el chat con los assets de la propuesta aprobada. El
// aviso visible —«no escribas datos personales»— está siempre arriba del
// chat. Se manda `{ level, failed_topics, message }`: el `level` es el
// nivel de trabajo y `failed_topics` sale de las preguntas falladas. El
// historial vive solo en esta sesión (no se guarda: el backend no
// registra ni persiste cuerpos de petición, y el progreso no guarda
// mensajes de chat).

import { useEffect, useRef, useState } from 'react';
import { fetchLesson, fetchLessons, failedTopics } from '../lib/lessons';
import { ApiError } from '../lib/api';
import { trackAiUnavailable, trackChatMessage } from '../lib/analytics';
import { sendTutorMessage, tutorErrorMessage } from '../lib/tutor';
import { loadProgress } from '../lib/progress';

interface ChatMessage {
  role: 'user' | 'tutor';
  text: string;
}

export function TutorChat() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [failedTopicsList, setFailedTopicsList] = useState<string[]>([]);
  const listRef = useRef<HTMLDivElement>(null);

  // Temas fallados para el contexto del tutor (ADR §10 paso 6).
  useEffect(() => {
    const progress = loadProgress();
    if (progress.failed_questions.length === 0) return;
    fetchLessons()
      .then((list) => Promise.all(list.map((item) => fetchLesson(item.id))))
      .then((docs) =>
        setFailedTopicsList(failedTopics(progress.failed_questions, docs)),
      )
      .catch(() => setFailedTopicsList([]));
  }, []);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages, sending]);

  const send = () => {
    const text = input.trim();
    if (!text || sending) return;
    const progress = loadProgress();
    setInput('');
    setMessages((prev) => [...prev, { role: 'user', text }]);
    setSending(true);
    // Solo conteo: el texto del mensaje nunca se envía a GA4.
    trackChatMessage();
    sendTutorMessage({
      level: progress.level,
      failed_topics: failedTopicsList,
      message: text,
    })
      .then((reply) => {
        setMessages((prev) => [...prev, { role: 'tutor', text: reply }]);
      })
      .catch((error: unknown) => {
        // La IA no respondió: el frontend etiqueta estos fallos como
        // `ai_unavailable` (código o 503; ver lib/tutor.ts y lib/api.ts,
        // que también mapean ahí el timeout y el fallo de conexión).
        if (
          error instanceof ApiError &&
          (error.code === 'ai_unavailable' || error.status === 503)
        ) {
          trackAiUnavailable({ source: 'chat' });
        }
        setMessages((prev) => [
          ...prev,
          { role: 'tutor', text: tutorErrorMessage(error) },
        ]);
      })
      .finally(() => setSending(false));
  };

  return (
    <section className="mx-auto max-w-2xl" aria-label="Tutor IA">
      <div className="card p-6">
        <div className="flex items-center gap-4">
          <img
            src="/assets/sine/sine-escuchando.webp"
            alt="Sine escuchando, listo para ayudarte"
            className="h-20 w-20 rounded-full object-cover"
          />
          <div>
            <h1 className="text-2xl font-bold">Tutor IA · Sine</h1>
            <p className="text-muted">
              Pregúntale a Sine sobre lo que estás aprendiendo.
            </p>
          </div>
        </div>
        <p
          className="mt-4 rounded-xl border border-orange bg-surface-2 px-4 py-3 font-semibold"
          role="note"
        >
          No escribas datos personales en el chat: ni tu nombre, ni tu
          correo, ni contraseñas, ni datos de nadie.
        </p>
        {failedTopicsList.length > 0 && (
          <p className="mt-2 text-sm text-muted">
            Sine sabe que te cuestan estos temas:{' '}
            {failedTopicsList.join(', ')}.
          </p>
        )}
      </div>

      <div
        ref={listRef}
        className="card mt-4 max-h-[28rem] overflow-y-auto p-6"
        aria-live="polite"
        aria-label="Conversación con Sine"
      >
        {messages.length === 0 && !sending ? (
          <p className="text-muted">
            Hola, soy Sine. Pregúntame por una palabra, una frase o un tema
            de tus lecciones. Por ejemplo: «¿Cómo se dice gracias en
            inglés?».
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {messages.map((message, i) => (
              <li
                key={i}
                className={
                  message.role === 'user'
                    ? 'ml-8 rounded-xl bg-teal px-4 py-3 text-white'
                    : 'mr-8 rounded-xl border border-line bg-surface-2 px-4 py-3'
                }
              >
                {message.role === 'tutor' && (
                  <span className="block text-xs font-semibold text-teal">
                    Sine
                  </span>
                )}
                {message.text}
              </li>
            ))}
            {sending && (
              <li className="mr-8 rounded-xl border border-line bg-surface-2 px-4 py-3 text-muted">
                Sine está pensando…
              </li>
            )}
          </ul>
        )}
      </div>

      <div className="mt-4 flex gap-2">
        <label htmlFor="tutor-message" className="sr-only">
          Escribe tu mensaje para Sine
        </label>
        <input
          id="tutor-message"
          type="text"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') send();
          }}
          placeholder="Escribe tu pregunta…"
          disabled={sending}
          className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-4 py-3 disabled:opacity-60"
        />
        <button
          type="button"
          onClick={send}
          disabled={sending || input.trim() === ''}
          className="rounded-xl bg-teal px-6 py-3 font-semibold text-white hover:bg-teal-bright disabled:opacity-40"
        >
          Enviar
        </button>
      </div>
      <p className="mt-2 text-sm text-muted">
        Tus mensajes van al Tutor IA; no se guardan en esta app ni se
        registran en el servidor.
      </p>
    </section>
  );
}
