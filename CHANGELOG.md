# Cambios

## 2026-12-21 · Rondas de mejora (rama claude/project-thread-ef8d29)

Hay que correr `supabase/v6.sql` y luego `supabase/v7.sql` en el SQL Editor de Supabase. No se aplican solos.

- Ronda 1, seguridad: aviso de cámara solo a la persona; trayectos ocultos en pausa y con burbuja; códigos que caducan (7 días), con generador seguro y límite de intentos; admins nuevos y relevo automático; la app no puede fingir avisos del servidor; validaciones; limpieza diaria.
- Ronda 2, sin conexión: cola de envíos (SOS, avisos, recorrido) que se manda al volver la señal; SOS con SMS de respaldo; recarga al volver a la app; avisos críticos de todos los círculos.
- Ronda 3, funciones: pausa por círculo, enlace temporal (/app/ver), foto de perfil.
- Ronda 4: tocar una notificación abre el círculo y la persona; borrar la cuenta borra también las fotos.
- Ronda 5, tiendas: textos de permisos de cámara y micrófono en iOS, manifiesto de privacidad, política de privacidad al día.
- Ronda 6: el círculo ya no se borra cuando su creador borra la cuenta; la cola reintenta si la sesión caducó.
- Ronda 7: recuperar contraseña (/app/nueva-clave); contraseñas nuevas de 8 caracteres o más.

## 2026-12-20 · Seguridad

- Nuevo `supabase/v5.sql`: refuerza permisos y reglas de la base de datos, guarda los tokens de notificaciones en una tabla privada y pone límites de tamaño. Hay que correrlo en el SQL Editor de Supabase después de v4; no se aplica solo. Las versiones viejas de la app siguen funcionando.
- La app guarda el token de notificaciones en la tabla nueva (si aún no existe, como antes) y lo borra al cerrar sesión.
- Se actualiza `cross-spawn` (herramienta de compilación).
- `supabase/tests/` tiene una prueba local de v5.
