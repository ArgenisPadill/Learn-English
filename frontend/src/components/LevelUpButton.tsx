// Botón «subir nivel» (ADR §10 paso 7; RF-08/CA-08). El mismo botón, con
// el mismo estado, aparece en la pantalla de «Nivel completado» y en la
// pantalla de Progreso. Estados: por debajo del 100%, visible pero
// deshabilitado mostrando el %; al 100% y sin bloqueo, habilitado; al
// 100% y bloqueado, deshabilitado mostrando el tiempo restante; al 100%
// del nivel B2 no hay botón (B2 es el nivel más alto).

import { formatRemaining, levelUpButtonState } from '../lib/levelup';
import type { Level, Progress } from '../lib/progress';

export function LevelUpButton({
  progress,
  level,
  onStartExam,
}: {
  progress: Progress;
  level: Level;
  onStartExam: () => void;
}) {
  const state = levelUpButtonState(progress, level);

  if (state.state === 'hidden') {
    return null;
  }

  if (state.state === 'disabled') {
    return (
      <button
        type="button"
        disabled
        className="rounded-xl border border-line px-6 py-3 font-semibold disabled:opacity-60"
        aria-disabled="true"
      >
        Subir nivel · {state.percent}% del nivel
      </button>
    );
  }

  if (state.state === 'blocked') {
    const remaining = state.blockedUntil.getTime() - Date.now();
    return (
      <button
        type="button"
        disabled
        className="rounded-xl border border-line px-6 py-3 font-semibold disabled:opacity-60"
        aria-disabled="true"
      >
        Podrás intentarlo en {formatRemaining(remaining)}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onStartExam}
      className="rounded-xl bg-orange px-6 py-3 font-semibold text-white hover:opacity-90"
    >
      Subir nivel
    </button>
  );
}
