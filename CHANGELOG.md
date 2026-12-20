# Cambios

## 2026-12-20 · Seguridad

- Nuevo `supabase/v5.sql`: refuerza permisos y reglas de la base de datos, guarda los tokens de notificaciones en una tabla privada y pone límites de tamaño. Hay que correrlo en el SQL Editor de Supabase después de v4; no se aplica solo. Las versiones viejas de la app siguen funcionando.
- La app guarda el token de notificaciones en la tabla nueva (si aún no existe, como antes) y lo borra al cerrar sesión.
- Se actualiza `cross-spawn` (herramienta de compilación).
- `supabase/tests/` tiene una prueba local de v5.
