// Distingue un fallo de red (reintentar más tarde) de un rechazo del servidor (no sirve reintentar).
// Archivo sin dependencias para poder probarlo con `node --test`.
/** ¿El error es de red (sin señal, servidor inalcanzable) y no un rechazo del servidor? */
export function isNetworkError(err: unknown): boolean {
  if (!err) return false;
  const e = err as { code?: string; message?: string; status?: number };
  // Sesión caducada (se renueva sola al volver la red) o servidor caído: reintentar.
  if (e.code && /^PGRST(00|30)/.test(e.code)) return true;
  if (e.status && (e.status === 401 || e.status >= 500)) return true;
  if (e.code && e.code !== '') return false; // código de Postgres/PostgREST = rechazo real
  const m = String(e.message ?? err).toLowerCase();
  return (
    m.includes('network') ||
    m.includes('failed to fetch') ||
    m.includes('fetch failed') ||
    m.includes('timeout') ||
    m.includes('timed out') ||
    m.includes('load failed') ||
    m.includes('internet') ||
    e.status === 0
  );
}

