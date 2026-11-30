import { SineAvatar } from './SineAvatar';
import { ThemeToggle } from './ThemeToggle';
import type { View } from '../App';

// Header (RF-16: Glassmorphism suave solo en header, tarjetas de lección
// y modales). Inicio, Lecciones, Progreso, Tutor IA, Prueba de nivel,
// Diccionario y Práctica ya existen (pasos 2–5); no queda ninguna
// sección pendiente en la Fase 1.
const NAV_AVAILABLE: { label: string; view: View }[] = [
  { label: 'Inicio', view: 'home' },
  { label: 'Lecciones', view: 'lessons' },
  { label: 'Progreso', view: 'progress' },
  { label: 'Tutor IA', view: 'tutor' },
  { label: 'Prueba de nivel', view: 'placement' },
  { label: 'Diccionario', view: 'dictionary' },
  { label: 'Práctica', view: 'practice' },
];

export function Header({
  view,
  onNavigate,
}: {
  view: View;
  onNavigate: (view: View) => void;
}) {
  return (
    <header className="glass sticky top-0 z-40">
      <div className="mx-auto flex h-16 max-w-5xl items-center gap-3 px-4">
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="flex items-center gap-2.5"
          aria-label="Learn English — Inicio"
        >
          <SineAvatar size={40} />
          <span className="display text-xl font-bold text-teal-deep">
            Learn English
          </span>
        </button>
        <nav
          aria-label="Secciones"
          className="ml-4 hidden items-center gap-4 md:flex"
        >
          {NAV_AVAILABLE.map((item) => (
            <button
              key={item.view}
              type="button"
              onClick={() => onNavigate(item.view)}
              aria-current={view === item.view ? 'page' : undefined}
              className={
                view === item.view
                  ? 'text-sm font-semibold text-teal'
                  : 'text-sm text-muted hover:text-teal'
              }
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className="ml-auto">
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
