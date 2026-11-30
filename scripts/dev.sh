#!/usr/bin/env bash
# dev.sh — Learn English, Fase 1
# Arranque local del backend + frontend para desarrollo (paso 1).
# Backend en http://localhost:3000 (PORT, Axum), frontend en http://localhost:5173
# (Vite, origen CORS fijado en ADR §11, C19). VITE_API_URL apunta al backend local.
# Uso: ./scripts/dev.sh [--backend-only | --frontend-only]
# Parar: Ctrl+C (mata los dos procesos).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODE="${1:-all}"
BACKEND_PORT="${PORT:-3000}"
export VITE_API_URL="${VITE_API_URL:-http://localhost:${BACKEND_PORT}}"

need() { command -v "$1" >/dev/null 2>&1 || { printf 'FALTA %s — correr ./scripts/check-prereqs.sh\n' "$1"; exit 1; }; }
[ -f "$ROOT/backend/.env" ] || { printf 'FALTA backend/.env — copiar backend/.env.example y rellenar con los valores del baúl seguro.\n'; exit 1; }

PIDS=""
cleanup() { [ -n "$PIDS" ] && kill $PIDS 2>/dev/null || true; }
trap cleanup EXIT INT TERM

if [ "$MODE" = "all" ] || [ "$MODE" = "--backend-only" ]; then
  need cargo
  printf 'Backend: cargo run en %s (puerto %s)\n' "$ROOT/backend" "$BACKEND_PORT"
  (cd "$ROOT/backend" && PORT="$BACKEND_PORT" cargo run) & PIDS="$PIDS $!"
fi

if [ "$MODE" = "all" ] || [ "$MODE" = "--frontend-only" ]; then
  need npm
  printf 'Frontend: npm run dev en %s (VITE_API_URL=%s)\n' "$ROOT/frontend" "$VITE_API_URL"
  (cd "$ROOT/frontend" && npm run dev) & PIDS="$PIDS $!"
fi

printf 'Arranque local en marcha. Backend http://localhost:%s — salud: curl http://localhost:%s/api/health\n' "$BACKEND_PORT" "$BACKEND_PORT"
printf 'Frontend http://localhost:5173 — parar con Ctrl+C.\n'
wait
