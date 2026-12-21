// Datos públicos del proyecto de Supabase (Settings > API).
// La "publishable key" es pública por diseño: la seguridad real
// la ponen las reglas RLS de supabase/schema.sql.
export const SUPABASE_URL = 'https://xrydtrkhpjwkvvlmkifc.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_DWt-k53yKN7tVShegB1b6g_9C3j2D7N';

// Dirección pública de la web de la app (GitHub Pages). Los enlaces temporales
// para compartir la ubicación abren esta página: <SHARE_BASE_URL>?t=<token>
export const WEB_BASE_URL = 'https://lucaslaverde.github.io/nexlora-radar/app';
export const SHARE_BASE_URL = `${WEB_BASE_URL}/ver`;
// Página donde se pone la contraseña nueva tras pedir "¿Olvidaste tu contraseña?".
// Hay que añadirla en Supabase > Authentication > URL Configuration > Redirect URLs.
export const RESET_PASSWORD_URL = `${WEB_BASE_URL}/nueva-clave`;
