import { describe, expect, it } from 'vitest';
import { getSupabaseErrorMessage } from './supabaseError';

const starting = 'Iniciando servidor, reintentá en unos instantes.';

describe('Supabase error display', () => {
  it.each([500, 502, 503, 526])('shows a retry message for HTTP %i', (status) => {
    expect(getSupabaseErrorMessage({ status, message: 'Raw server detail' })).toBe(starting);
  });

  it('uses a Functions HTTP error response status without reading its body', () => {
    const context = new Response('Not ready', { status: 503 });
    expect(getSupabaseErrorMessage({ context, message: 'Non-2xx response' })).toBe(starting);
    expect(context.bodyUsed).toBe(false);
  });

  it.each([
    '<html><title>Invalid SSL certificate</title><p>Error code 526</p></html>',
    'The SSL/TLS certificate presented by the origin web server failed validation',
    'Error code 526',
  ])('normalizes known raw Cloudflare 526 text', (message) => {
    expect(getSupabaseErrorMessage(new Error(message))).toBe(starting);
    expect(getSupabaseErrorMessage(message)).toBe(starting);
  });

  it.each([400, 401, 422, 429])('preserves the user-facing HTTP %i message', (status) => {
    const message = 'Invalid login credentials';
    expect(getSupabaseErrorMessage({ status, message })).toBe(message);
  });

  it('does not mask an explicit client error or a non-HTTP numeric code', () => {
    const message = 'Invalid SSL certificate is not an accepted label';
    expect(getSupabaseErrorMessage({ status: 422, message })).toBe(message);
    expect(getSupabaseErrorMessage({ context: { status: 400 }, message })).toBe(message);
    expect(getSupabaseErrorMessage({ status: 600, message: 'Unexpected error' })).toBe('Unexpected error');
  });

  it('preserves ordinary Error messages, strings and caller fallbacks', () => {
    expect(getSupabaseErrorMessage(new Error('Código inválido.'))).toBe('Código inválido.');
    expect(getSupabaseErrorMessage('Raw detail')).toBe('Raw detail');
    expect(getSupabaseErrorMessage(null, 'Intentá de nuevo.')).toBe('Intentá de nuevo.');
  });
});
