# Dockerfile — Learn English, backend Rust + Axum (Fase 1)
#
# Multi-stage: builder Rust -> runtime Debian slim.
# Pensado para Hugging Face Spaces (SDK Docker, app_port 7860, plan B) y
# para Koyeb (instancia gratis; el puerto lo fija la plataforma con la
# variable PORT en runtime). El binario ya lee HOST / PORT /
# ALLOWED_ORIGIN / MONGODB_URI / GEMINI_API_KEY del entorno
# (backend/src/config.rs:86-106); no hace falta tocar el código.
#
# Los secretos NUNCA van en este archivo: se fijan en el panel del host
# (Settings del Space / variables del servicio en Koyeb).
#
# Build local (si hay Docker): docker build -t learn-english-backend .
# Run local: docker run --rm -p 7860:7860 -e MONGODB_URI=... \
#   -e GEMINI_API_KEY=... -e ALLOWED_ORIGIN=http://localhost:5173 \
#   learn-english-backend

# --- Builder ---
FROM rust:1-slim-bookworm AS builder
WORKDIR /build
# Manifiestos primero: la capa de dependencias se reusa si no cambia el lock.
COPY backend/Cargo.toml backend/Cargo.lock ./
COPY backend/src ./src
# Los prompts de Gemini se incrustan en el binario con include_str!
# (backend/src/gemini.rs:173-174); tienen que estar presentes al compilar.
COPY backend/prompts ./prompts
RUN cargo build --release

# --- Runtime ---
FROM debian:bookworm-slim AS runtime
# Hugging Face Spaces ejecuta el contenedor como UID 1000 (no-root).
RUN useradd -m -u 1000 appuser
WORKDIR /app
COPY --from=builder /build/target/release/learn-english-backend ./learn-english-backend
RUN chown appuser:appuser /app/learn-english-backend
USER appuser
# Escuchar en todas las interfaces: el default 127.0.0.1 no es alcanzable
# desde fuera del contenedor (el host enruta al puerto del contenedor).
ENV HOST=0.0.0.0
# Puerto por defecto 7860 (app_port de Hugging Face). Koyeb inyecta su
# propio PORT en runtime y sobrescribe este valor.
ENV PORT=7860
EXPOSE 7860
# Sin HEALTHCHECK de Docker: /api/health responde 503 cuando el backend
# arranca degradado (sin MONGODB_URI) y eso marcaría el contenedor como no
# saludable. La salud se verifica con GET /api/health desde fuera.
CMD ["./learn-english-backend"]
