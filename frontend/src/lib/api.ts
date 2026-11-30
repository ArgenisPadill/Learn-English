// Cliente de la API (ADR §5).
// La URL del backend llega por la variable de entorno de build
// `VITE_API_URL`, configurada en Cloudflare Pages al desplegar (C12).
// En local, `VITE_API_URL=http://localhost:3000` en `.env` (ver
// `.env.example`): el puerto local del backend es 3000 (PORT en
// `backend/.env.example`, runbook de arranque local). Si cambia, se
// actualiza `.env` y `.env.example`, no este archivo.

export const API_BASE: string =
  import.meta.env.VITE_API_URL ?? 'http://localhost:3000';

// Primera llamada tras inactividad: Render tarda ~30–60 s en despertar
// (ADR §4). El timeout de la primera llamada es ≥90 s.
const FIRST_CALL_TIMEOUT_MS = 90_000;

/** Códigos de error del catálogo mínimo (ADR §5, C10). */
export type ApiErrorCode =
  | 'rate_limit_daily'
  | 'rate_limit_minute'
  | 'ai_unavailable'
  | 'bad_request'
  | 'not_found'
  | 'internal';

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly retryAfterSeconds: number | null;

  constructor(
    code: ApiErrorCode,
    status: number,
    message: string,
    retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

type ApiErrorBody = {
  error?: { code?: string; message?: string };
};

function isApiErrorCode(code: string): code is ApiErrorCode {
  return (
    code === 'rate_limit_daily' ||
    code === 'rate_limit_minute' ||
    code === 'ai_unavailable' ||
    code === 'bad_request' ||
    code === 'not_found' ||
    code === 'internal'
  );
}

/**
 * Llamada a la API. Las respuestas de éxito son el recurso directo y las
 * listas un array directo (ADR §5, C10). Los errores llegan como
 * `{ "error": { "code", "message" } }` con su HTTP.
 */
export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(
    () => controller.abort(),
    FIRST_CALL_TIMEOUT_MS,
  );
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new ApiError(
        'ai_unavailable',
        0,
        'El servidor tardó demasiado en responder. Inténtalo de nuevo.',
      );
    }
    throw new ApiError(
      'ai_unavailable',
      0,
      'No se pudo conectar con el servidor. Revisa tu conexión.',
    );
  } finally {
    window.clearTimeout(timer);
  }

  if (!response.ok) {
    let code: ApiErrorCode = 'bad_request';
    let message = `Error ${response.status}`;
    try {
      const body = (await response.json()) as ApiErrorBody;
      if (body.error?.code && isApiErrorCode(body.error.code)) {
        code = body.error.code;
      }
      if (body.error?.message) {
        message = body.error.message;
      }
    } catch {
      // Sin cuerpo JSON: se queda el mensaje genérico.
    }
    const retryAfter = response.headers.get('Retry-After');
    const retryAfterSeconds = retryAfter
      ? Number.parseInt(retryAfter, 10)
      : null;
    throw new ApiError(
      code,
      response.status,
      message,
      Number.isNaN(retryAfterSeconds) ? null : retryAfterSeconds,
    );
  }

  return (await response.json()) as T;
}

export type HealthStatus = { status: string };

/**
 * Salud del backend (ADR §4, C13). No lanza: devuelve si respondió y
 * con qué estado. El `503` significa que Atlas cayó.
 */
export async function checkHealth(): Promise<{
  ok: boolean;
  status: string | null;
}> {
  try {
    const body = await apiFetch<HealthStatus>('/api/health');
    return { ok: body.status === 'ok', status: body.status };
  } catch {
    return { ok: false, status: null };
  }
}

/**
 * Calienta la instancia al arrancar (ADR §4, C13): un ping a
 * `/api/health` para despertar Render antes de la primera llamada real.
 * No bloquea la app; el resultado solo se registra para el estado.
 */
export function warmupBackend(): Promise<{ ok: boolean; status: string | null }> {
  return checkHealth();
}
