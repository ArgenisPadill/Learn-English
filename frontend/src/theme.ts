// Tema oscuro / claro (RF-17, CA-17; ADR §9.5).
// Clave versionada junto al progreso: la preferencia vive en localStorage
// como `learn-english-theme`. Sin preferencia guardada, manda el tema del
// sistema al inicio; el toggle del header guarda la preferencia elegida.

export type Theme = 'light' | 'dark';

const THEME_KEY = 'learn-english-theme';

function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark';
}

/** Preferencia guardada por el usuario, o null si nunca eligió. */
export function getStoredTheme(): Theme | null {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    return isTheme(saved) ? saved : null;
  } catch {
    return null;
  }
}

/** Tema del sistema operativo / navegador en este momento. */
export function getSystemTheme(): Theme {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  } catch {
    return 'light';
  }
}

/** Tema efectivo: la preferencia guardada manda; si no hay, el sistema. */
export function resolveTheme(): Theme {
  return getStoredTheme() ?? getSystemTheme();
}

/** Aplica el tema al documento (el CSS lee `data-theme`). */
export function applyTheme(theme: Theme): void {
  document.documentElement.setAttribute('data-theme', theme);
}

/**
 * Arranca el tema: aplica el efectivo y, solo si el usuario no tiene
 * preferencia guardada, sigue los cambios del tema del sistema.
 * El index.html ya puso el tema antes del primer pintado; esto solo
 * añade el seguimiento en vivo.
 */
export function initTheme(): () => void {
  applyTheme(resolveTheme());
  let media: MediaQueryList | null = null;
  try {
    media = window.matchMedia('(prefers-color-scheme: dark)');
  } catch {
    return () => undefined;
  }
  const onChange = () => {
    if (getStoredTheme() === null) {
      applyTheme(getSystemTheme());
    }
  };
  media.addEventListener('change', onChange);
  return () => media?.removeEventListener('change', onChange);
}

/** Cambia al otro tema, lo guarda y lo aplica. Devuelve el tema nuevo. */
export function toggleTheme(): Theme {
  const next: Theme = resolveTheme() === 'dark' ? 'light' : 'dark';
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // Sin localStorage, el cambio solo dura esta sesión.
  }
  applyTheme(next);
  return next;
}
