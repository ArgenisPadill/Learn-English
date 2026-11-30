#!/usr/bin/env bash
# deploy.sh — Learn English, Fase 1
# Despliegue ORDENADO a producción (D4, corrección C21: backend antes que frontend).
# ESTE SCRIPT ES PARA D4. No desplegar en D3: la publicación exige la puerta de
# seguridad pasada (RNF-03) y el sí de Argenis registrado por cada acción (RNF-04).
# Sin --confirm el script no hace nada. Con --confirm pide confirmación
# interactiva salvo --force. Nunca escribe secretos en archivos: las credenciales
# se leen del entorno (RENDER_DEPLOY_HOOK, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID).
#
# Orden: (1) preflight — repo limpio, sin secretos; (2) backend en Render
# (hook de despliegue o pasos de dashboard); (3) esperar a que
# GET <RENDER_BACKEND_URL>/api/health responda ok; (4) frontend en Cloudflare
# Pages con VITE_API_URL=<RENDER_BACKEND_URL>; (5) verificación CA-33/CA-34.
#
# Variables de entorno:
#   RENDER_BACKEND_URL   URL pública del servicio en Render (p. ej. https://learn-english-xxxx.onrender.com)
#   RENDER_DEPLOY_HOOK   URL del hook de despliegue de Render (opcional; si no está, se
#                        despliega desde el dashboard sincronizando render.yaml)
#   CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID  para wrangler pages deploy
# Uso: ./scripts/deploy.sh --confirm [--backend-only | --frontend-only] [--force]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONFIRM=0; FORCE=0; SCOPE="all"
for arg in "$@"; do
  case "$arg" in
    --confirm) CONFIRM=1 ;;
    --force) FORCE=1 ;;
    --backend-only) SCOPE="backend" ;;
    --frontend-only) SCOPE="frontend" ;;
    *) printf 'Uso: %s --confirm [--backend-only | --frontend-only] [--force]\n' "$0"; exit 1 ;;
  esac
done

if [ "$CONFIRM" -ne 1 ]; then
  printf 'D4 — despliegue a producción.\n'
  printf 'Este script NO hace nada sin --confirm.\n'
  printf 'Antes de confirmar: puerta de seguridad pasada (RNF-03) y sí de Argenis\n'
  printf 'registrado (RNF-04). Orden: backend (Render) antes que frontend (Pages), C21.\n'
  printf 'Ver docs/runbook-despliegue.md y volver con: %s --confirm\n' "$0"
  exit 1
fi

if [ "$FORCE" -ne 1 ]; then
  printf 'Vas a desplegar Learn English a producción (%s).\n' "$SCOPE"
  printf 'Confirma que la puerta de seguridad pasó y que Argenis dio su sí.\n'
  printf 'Escribe SI para continuar: '
  read -r ANSWER
  [ "$ANSWER" = "SI" ] || { printf 'Cancelado.\n'; exit 1; }
fi

# --- Preflight: repo limpio y sin secretos ---
printf '\n[1/5] Preflight...\n'
if [ -n "$(git -C "$ROOT" status --porcelain 2>/dev/null)" ]; then
  printf 'El repo tiene cambios sin subir. Subirlos primero (git status).\n'; exit 1
fi
if git -C "$ROOT" grep -I -E 'mongodb\+srv://[^<[:space:]]+:[^<[:space:]]+@|sk-[A-Za-z0-9]|AIza[0-9A-Za-z_-]{10,}' -- ':!scripts/deploy.sh' 2>/dev/null | grep -v '^\s*#' | grep -q .; then
  printf 'Posible secreto en el repo. Revisar antes de desplegar (RNF-02).\n'; exit 1
fi
printf 'Preflight OK: repo limpio, sin secretos detectados.\n'

# --- Backend en Render ---
if [ "$SCOPE" = "all" ] || [ "$SCOPE" = "backend" ]; then
  printf '\n[2/5] Backend en Render (servicio web gratis, render.yaml)...\n'
  if [ -n "${RENDER_DEPLOY_HOOK:-}" ]; then
    printf 'Disparando el hook de despliegue de Render...\n'
    curl -fsS -X POST "$RENDER_DEPLOY_HOOK" >/dev/null
    printf 'Hook disparado. El despliegue tarda unos minutos (compilación de Rust).\n'
  else
    printf 'Sin RENDER_DEPLOY_HOOK: desplegar desde el dashboard de Render\n'
    printf '(sincronizar el Blueprint render.yaml del repo, rama main).\n'
    printf 'Continuar solo cuando el despliegue de Render esté en marcha: '
    read -r _
  fi
fi

# --- Esperar a que el backend responda ---
if [ "$SCOPE" = "all" ] || [ "$SCOPE" = "frontend" ]; then
  [ -n "${RENDER_BACKEND_URL:-}" ] || { printf 'FALTA RENDER_BACKEND_URL (URL pública del servicio en Render).\n'; exit 1; }
  printf '\n[3/5] Esperando a %s/api/health ...\n' "$RENDER_BACKEND_URL"
  printf 'Render tarda ~30–60 s en despertar tras inactividad; el timeout es de 90 s por intento.\n'
  OK=0
  for i in $(seq 1 20); do
    if curl -fsS --max-time 95 "$RENDER_BACKEND_URL/api/health" 2>/dev/null | grep -q '"ok"'; then OK=1; break; fi
    printf '  intento %s/20 sin respuesta, esperando 15 s...\n' "$i"
    sleep 15
  done
  [ "$OK" -eq 1 ] || { printf 'El backend no responde /api/health. No se despliega el frontend.\n'; exit 1; }
  printf 'Backend OK: /api/health responde ok.\n'
fi

# --- Frontend en Cloudflare Pages ---
if [ "$SCOPE" = "all" ] || [ "$SCOPE" = "frontend" ]; then
  printf '\n[4/5] Frontend en Cloudflare Pages...\n'
  command -v npx >/dev/null 2>&1 || { printf 'FALTA npx — correr ./scripts/check-prereqs.sh\n'; exit 1; }
  [ -n "${CLOUDFLARE_API_TOKEN:-}" ] || { printf 'FALTA CLOUDFLARE_API_TOKEN (token de API de Cloudflare, nunca en el repo).\n'; exit 1; }
  printf 'VITE_API_URL=%s\n' "$RENDER_BACKEND_URL"
  # Corrección D-2: construir el frontend ANTES de desplegar, con
  # VITE_API_URL fijada (runbook §4 paso 3). Antes se desplegaba el dist/
  # que hubiera, que podía estar obsoleto.
  printf 'Construyendo el frontend con VITE_API_URL fijada (D-2)...\n'
  (cd "$ROOT/frontend" && VITE_API_URL="$RENDER_BACKEND_URL" npm run build)
  (cd "$ROOT/frontend" && npx wrangler pages deploy dist --project-name learn-english)
  printf 'Frontend desplegado en Cloudflare Pages.\n'
fi

printf '\n[5/5] Verificación (CA-33/CA-34): abrir el sitio de Pages y comprobar que\n'
printf 'la app carga, la prueba de nivel responde y /api/health sigue en ok.\n'
printf 'Recordar: el repo pasa de privado a público solo cuando la app esté publicada\n'
printf 'en su servidor y funcionando (decisión de Argenis, 29 nov 2026 00:29).\n'
printf 'Despliegue completado.\n'
