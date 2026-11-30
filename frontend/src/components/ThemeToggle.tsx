import { useEffect, useState } from 'react';
import { resolveTheme, toggleTheme, type Theme } from '../theme';

// Interruptor de tema (RF-17, CA-17): visible en el header, guarda la
// preferencia en localStorage y respeta el tema del sistema al inicio
// (ver src/theme.ts). Iconos SVG, sin emoji.
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() => resolveTheme());

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setTheme(resolveTheme());
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  const next = theme === 'dark' ? 'claro' : 'oscuro';

  return (
    <button
      type="button"
      onClick={() => setTheme(toggleTheme())}
      aria-label={`Cambiar al tema ${next}`}
      aria-pressed={theme === 'dark'}
      title={`Cambiar al tema ${next}`}
      className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-line bg-surface text-ink transition-colors hover:bg-surface-2"
    >
      {theme === 'dark' ? (
        // Sol: pasar al tema claro.
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      ) : (
        // Luna: pasar al tema oscuro.
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
        </svg>
      )}
    </button>
  );
}
