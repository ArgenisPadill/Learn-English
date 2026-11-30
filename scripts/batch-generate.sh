#!/usr/bin/env bash
# batch-generate.sh — Learn English, Fase 1
# Envoltorio de la generación local por lotes (ADR §7/§10.1, RF-28, C11/C17).
# Script LOCAL del desarrollador: nunca un endpoint público. Genera
# lecciones con Gemini y las escribe como borradores en `drafts`; la
# publicación solo tras la revisión de Argenis (`approve` + `publish`).
# GEMINI_API_KEY y MONGODB_URI se leen del entorno o de backend/.env;
# nunca se imprimen ni se escriben en ningún archivo.
# Uso: ./scripts/batch-generate.sh generate --level A2 --count 1 [--dry-run]
#      ./scripts/batch-generate.sh list | approve | reject | publish …
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SCRIPT="$ROOT/scripts/batch-generate.mjs"

if [ ! -f "$SCRIPT" ]; then
  printf 'El script de lotes aún no está implementado.\n'
  exit 1
fi

# Cargar backend/.env si existe (solo en local; en despliegue las variables
# vienen del entorno). No imprimir nunca los valores.
if [ -f "$ROOT/backend/.env" ]; then set -a; # shellcheck disable=SC1091
  . "$ROOT/backend/.env"; set +a
fi
command -v node >/dev/null 2>&1 || { printf 'FALTA node — correr ./scripts/check-prereqs.sh\n'; exit 1; }

node "$SCRIPT" "$@"
