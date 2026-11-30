#!/usr/bin/env bash
# check-prereqs.sh — Learn English, Fase 1
# Comprueba las herramientas necesarias para el arranque local (paso 1).
# No instala nada: si falta algo, dice cómo instalarlo y sale con error.
# Uso: ./scripts/check-prereqs.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FAIL=0

say_ok()   { printf '  OK   %s\n' "$1"; }
say_fail() { printf '  FALTA %s — %s\n' "$1" "$2"; FAIL=1; }

# Node.js 18+ (el frontend usa Vite; esta máquina trae Node 24)
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
  if [ "$NODE_MAJOR" -ge 18 ]; then say_ok "node $(node --version)"; else say_fail "node $(node --version)" "se necesita Node 18 o superior"; fi
else
  say_fail "node" "instalar Node.js 18+ (https://nodejs.org)"
fi

if command -v npm >/dev/null 2>&1; then say_ok "npm $(npm --version)"; else say_fail "npm" "viene con Node.js"; fi

# Rust (el backend es Rust + Axum; Render lo compila en la nube, en local hace falta cargo)
if command -v cargo >/dev/null 2>&1; then say_ok "cargo $(cargo --version)"; else say_fail "cargo/rustc" "instalar la toolchain de Rust con rustup: curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh (luego cerrar y reabrir la terminal)"; fi

if command -v git >/dev/null 2>&1; then say_ok "git $(git --version | awk '{print $3}')"; else say_fail "git" "instalar git"; fi

# .env del backend (valores del baúl seguro; nunca se suben al repo)
if [ -f "$ROOT/backend/.env" ]; then say_ok "backend/.env existe"; else say_fail "backend/.env" "copiar backend/.env.example a backend/.env y rellenar MONGODB_URI y GEMINI_API_KEY con los valores del baúl seguro (ver docs/runbook-arranque-local.md)"; fi

# Contenido curado (sin él el seed no tiene nada que sembrar; paso 0.2)
LESSONS="$(find "$ROOT/content/lessons" -name '*.json' 2>/dev/null | wc -l)"
if [ "$LESSONS" -ge 8 ]; then say_ok "content/lessons: $LESSONS archivos JSON"; else say_fail "content/lessons ($LESSONS/8)" "falta contenido por curar (Geek) y revisar (Argenis) antes de sembrar — plan D3, paso 0.2"; fi

if [ "$FAIL" -ne 0 ]; then
  printf '\nPrerrequisitos incompletos. Corregir lo marcado con FALTA y volver a correr.\n'
  exit 1
fi
printf '\nPrerrequisitos completos.\n'
