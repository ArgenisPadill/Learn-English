#!/usr/bin/env bash
# seed.sh — Learn English, Fase 1
# Envoltorio del seed manual (ADR §7, contrato C3/C14; plan D3 §2).
# Orden: (1) seed en seco — valida sin escribir; (2) seed real contra Atlas.
# El seed es un paso manual del runbook, NUNCA auto-seed en arranque.
# La implementación del seed (scripts/seed.mjs) la entrega Base de datos
# (agente n.º 12); este envoltorio falla con un mensaje claro si aún no existe.
# MONGODB_URI se lee del entorno o de backend/.env; nunca se imprime ni se
# escribe en ningún archivo. Uso: ./scripts/seed.sh [--dry-run | --apply]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODE="${1:---dry-run}"
SEED="$ROOT/scripts/seed.mjs"

if [ ! -f "$SEED" ]; then
  printf 'El seed aún no está implementado (lo entrega Base de datos, plan D3 paso 1/3).\n'
  printf 'Sin seed no se siembra nada: el contenido se cura y se revisa primero (paso 0.2).\n'
  exit 1
fi

# Cargar backend/.env y exigir MONGODB_URI SOLO en --apply (corrección D-1):
# seed.mjs --dry-run valida los JSON sin conectar, así que el modo en seco
# funciona sin secretos. Antes la comprobación corría antes del case por modo
# y exigía la URI también en seco.
command -v node >/dev/null 2>&1 || { printf 'FALTA node — correr ./scripts/check-prereqs.sh\n'; exit 1; }

case "$MODE" in
  --dry-run)
    printf 'Seed en seco: valida los JSON sin escribir nada (sin MONGODB_URI, D-1).\n'
    node "$SEED" --dry-run
    ;;
  --apply)
    # Cargar backend/.env si existe (solo en local; en despliegue las variables
    # vienen del entorno de Render). No imprimir nunca los valores.
    if [ -f "$ROOT/backend/.env" ]; then set -a; # shellcheck disable=SC1091
      . "$ROOT/backend/.env"; set +a
    fi
    if [ -z "${MONGODB_URI:-}" ]; then
      printf 'FALTA MONGODB_URI — definirla en el entorno o en backend/.env (valor del baúl seguro, custom.mongodb).\n'
      exit 1
    fi
    printf 'Seed real: valida y escribe en Atlas (clúster learn-english).\n'
    printf 'Primero se corre en seco; si la validación falla, no se escribe nada.\n'
    node "$SEED" --dry-run && node "$SEED" --apply
    ;;
  *)
    printf 'Uso: %s [--dry-run | --apply]\n' "$0"
    exit 1
    ;;
esac
