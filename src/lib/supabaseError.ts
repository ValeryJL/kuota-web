import { es } from '../i18n/es';

const cloudflare526 = /\binvalid ssl certificate\b|\bcertificate presented by the origin web server failed validation\b|\berror code\s+526\b/i;

export function getSupabaseErrorMessage(error: unknown, fallback = String(error)): string {
  const details = error !== null && typeof error === 'object'
    ? error as { message?: unknown; status?: unknown; context?: { status?: unknown } }
    : undefined;
  const message = typeof error === 'string' ? error : details?.message;
  const candidate = details?.status ?? details?.context?.status;
  const status = typeof candidate === 'number' ? candidate : undefined;

  if (status !== undefined && status >= 400 && status < 500) {
    return typeof message === 'string' ? message : fallback;
  }
  if (
    (status !== undefined && status >= 500 && status < 600)
    || (typeof message === 'string' && cloudflare526.test(message))
  ) {
    return es.app.serverStarting;
  }

  return typeof message === 'string' ? message : fallback;
}
