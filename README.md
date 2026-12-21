# Nexlora Radar

App de seguridad familiar para iPhone y Android, al estilo de Life360. La gente que está en el mismo círculo comparte su ubicación en tiempo real.

## Qué hace (v1)

| Función | Detalle |
|---|---|
| Mapa en tiempo real | Ves a todo tu círculo moverse en directo, con la precisión del GPS y la batería de cada uno. Los datos con más de 30 minutos salen en gris. |
| Círculos | Puedes crear varios (familia, amigos…) e invitar con un código de 6 letras. El administrador puede cambiar el código y expulsar a alguien. |
| Lugares (geofences) | Casa, colegio, trabajo… Avisa cuando alguien **llega** o **sale**. Puedes crearlos donde estás ahora o a partir de una dirección. |
| SOS | Tiene una cuenta atrás de 5 segundos para no enviarlo sin querer. Avisa a **todos** tus círculos con tu ubicación y ofrece llamar al 112. |
| "Estoy bien" | Un toque para tranquilizar a tu círculo. Además cancela un SOS activo. |
| Batería baja | Avisa al círculo cuando bajas del 15 %. |
| Ficha de persona | Muestra el estado, los km y lugares de las últimas 24 h, sus avisos y un botón "Cómo llegar" que abre Apple Maps o Google Maps. |
| Notificaciones push | Las manda el propio servidor, así que llegan aunque la app de quien genera el aviso esté cerrada. |
| Privacidad | Puedes pausar tu ubicación cuando quieras. El historial se borra solo a los 7 días. Puedes salir de un círculo o borrar tu cuenta con todos tus datos. |

**Tecnología:** Expo SDK 58 (React Native), Supabase (Postgres con seguridad RLS, autenticación y tiempo real) y mapas Leaflet con OpenStreetMap. Los mapas no necesitan claves de Google.

## v2: lo de pago de Life360, gratis

| Life360 (de pago) | Nexlora Radar |
|---|---|
| Lugares ilimitados | Ilimitados |
| Historial de 30 días (Gold) | **30 días**, con el recorrido de cada día dibujado en el mapa |
| Informes de conducción individuales (Gold) | Pestaña **Conducción**: trayectos detectados solos (a partir de 25 km/h), velocidad máxima y media, frenazos, acelerones, exceso de velocidad, uso de la app al volante, puntuación de 0 a 100, resumen semanal por persona y mapa de cada trayecto |
| Detección de accidentes | Frenazo hasta pararse a más de 50 km/h (GPS, también con la app cerrada) o golpe de más de 4 g (acelerómetro, con la app abierta) → «¿Estás bien?» con 60 s → aviso a todos tus círculos. Tiene un modo simulacro |
| SOS | Con cuenta atrás o **silencioso**, y **SMS a contactos de emergencia** sin la app. Llama al número local (123 Colombia, 112 Europa, 911…) |
| Bubbles | **Burbujas** de 1 a 25 km, de 1 a 24 h. La posición se redondea en el móvil y el SOS rompe la burbuja |
| No-show alerts | «Avísame si X no llega a Y antes de las HH:MM». Lo vigila el servidor cada minuto (pg_cron) y también avisa si llegó a tiempo |
| Compartir llegada | «Voy hacia Casa, llego en ~12 min» |
| Chat del círculo | Pestaña **Chat**, en tiempo real y con push |
| Avisos inteligentes | Cada persona elige qué avisos recibe; los críticos llegan siempre |

**Lo que una app no puede dar** (son servicios con personas o seguros detrás): central 24 h con agentes, grúa y asistencia en carretera, seguro de móvil robado y protección de identidad. En su lugar: llamada al número de emergencias local y SMS a tus contactos.



## v3: check-in de cámara (con consentimiento)

Una videollamada en directo para ver que un familiar está bien, pensada para seguridad. **La cámara nunca se enciende sola.** Requiere 3 aceptaciones: entrar al círculo, aceptar los términos (se muestran al crear la cuenta) y activar el permiso en Ajustes; y además, aceptar **cada** petición en el momento.

- Pides el check-in desde la ficha de la persona o su tarjeta en el mapa.
- A su móvil le suena como una llamada: **Aceptar** o **Rechazar**.
- Si acepta, comparte cámara + audio hasta **10 minutos**; puede colgar cuando quiera y ve el indicador de cámara encendida.
- Límite: **2 peticiones por persona y día** (lo controla la base de datos).
- Si **no contesta** en 1 minuto, al que lo pidió le llega "no contestó" (útil cuando alguien lleva rato sin responder).
- Solo funciona en la **app instalada** (usa WebRTC nativo). En el navegador no está disponible.
- Tecnología: WebRTC (react-native-webrtc) + señalización por el tiempo real de Supabase. STUN de Google y un TURN público de reserva; si en alguna red el vídeo no conecta, habría que poner un TURN propio.

## v4: lo que a Life360 le piden y no tiene

Lo que los usuarios llevan años pidiéndole a Life360 (y que su propio CEO admitió que falta), ya aquí:

- **Chat con fotos y reacciones.** Su chat es "muy básico, sin fotos"; aquí mandas imágenes y reaccionas (❤️👍😂😮😢🙏), en tiempo real.
- **"¿Estás bien?"** — toca para pedirle a una persona que confirme que está bien; le llega un aviso directo y responde con «Estoy bien».
- **Recordatorios de lugar** — "cuando salga del trabajo, recuérdame comprar pan" (la "lista por ubicación" que piden). Solo en tu móvil.
- **Resumen semanal** de conducción (km, trayectos, mejor conductor).
- **Modo ahorro de batería** (su queja nº1): el GPS se consulta menos cuando estás quieto.
- Y ya les ganamos de base en: **varios círculos**, **amigos** (no solo familia) y **versión web**.

## v5: más privada, sin conexión y con lo que faltaba (diciembre 2026)

- **Pausa por círculo:** deja de compartir con «Amigos» y sigue con «Familia». Ese círculo tampoco recibe tus llegadas (el SOS sí).
- **Enlace temporal:** comparte tu ubicación 1, 4 u 8 horas con alguien sin la app (taxi, cita). Solo ve tu nombre y tu punto; caduca solo y lo puedes cortar.
- **Foto de perfil** en el mapa y en las listas.
- **Sin señal no se pierde nada:** SOS, llegadas, salidas, «Estoy bien» y el recorrido se guardan en el móvil y se envían al volver la cobertura. Si el SOS no sale, la app ofrece SMS con tu ubicación.
- **Avisos críticos de todos tus círculos**, y tocar una notificación te lleva a la persona.
- **Recuperar contraseña** desde el inicio de sesión.
- **Seguridad:** el check-in de cámara avisa solo a la persona (antes a todo el círculo), los trayectos se ocultan en pausa y en burbuja, los códigos de invitación caducan a los 7 días y no se pueden adivinar a la fuerza, y si quien creó el círculo borra su cuenta el círculo ya no desaparece para los demás.

**Base de datos:** ejecuta en el SQL Editor, en orden: `supabase/schema.sql`, `supabase/v2.sql`, `supabase/v3.sql`, `supabase/v4.sql`, `supabase/v5.sql`, `supabase/v6.sql` (privacidad y seguridad) y `supabase/v7.sql` (pausa por círculo, enlace temporal y foto de perfil). Todos se pueden repetir sin romper nada.

**Pruebas:** `npm test` (funciones puras) y, para la base de datos, con un Postgres local (nunca contra Supabase): `PGHOST=/tmp/pgtest bash supabase/tests/load_local.sh` y luego `bash supabase/tests/v5_check.sh`, `v6_check.sh` y `v7_check.sh`.

## Demo web

https://lucaslaverde.github.io/nexlora-radar/ → botón **"Probar demo"** (o directamente `?demo` en la URL). Muestra un círculo "Familia" con personas simuladas moviéndose por Madrid, lugares, batería y avisos. Todo es ficticio y vive en memoria: no usa Supabase ni pide la ubicación. El SOS y "Estoy bien" solo se simulan. El código está en `src/lib/demo.ts`.

Publicar la web: `npx expo export -p web --output-dir dist-web`, copiar `index.html` a `404.html`, crear `.nojekyll` y subir el contenido de `dist-web/` a la rama `gh-pages` (el `baseUrl` `/nexlora-radar` está en `app.json`).

## Puesta en marcha (una sola vez)

### 1. Servidor: Supabase (gratis)

1. Crea un proyecto en https://supabase.com.
2. Ve a **SQL Editor → New query**, pega todo el contenido de `supabase/schema.sql` y pulsa **Run**. Después haz lo mismo con `supabase/v2.sql`.
3. Ve a **Authentication → Sign In / Providers → Email** y desactiva **"Confirm email"**. Así, para las pruebas, la cuenta funciona sin tener que confirmar el correo.
4. Ve a **Settings → API**, copia la **Project URL** y la clave **anon / publishable** y pégalas en `src/config.ts`.

### 2. Probar ya, sin instalar nada raro (Expo Go)

1. Instala **Expo Go** desde la App Store o Google Play.
2. En el PC, ejecuta `npm run tunnel` dentro de esta carpeta. Aparecerá un código QR.
3. Escanea el QR: en iPhone con la cámara y en Android con la propia app Expo Go.

Con Expo Go funcionan el mapa, los círculos, el SOS, "Estoy bien" y los lugares, pero **solo con la app abierta**. El segundo plano y los push necesitan la app instalada (paso 3).

### 3. App instalada de verdad (segundo plano y push)

```
npx eas-cli@latest login            # cuenta gratuita en expo.dev
npx eas-cli@latest init             # vincula el proyecto (crea el projectId)
npx eas-cli@latest build -p android --profile preview
```

- **Android:** EAS genera un **enlace de descarga del APK**. Cualquiera puede instalarlo desde ese enlace (hay que aceptar "instalar apps desconocidas").
- **iPhone:** Apple solo permite instalar fuera de la App Store con una cuenta **Apple Developer** (99 $/año). Con ella: `npx eas-cli@latest build -p ios --profile preview` (pide registrar los iPhones) o TestFlight.

## Cómo probarlo con dos personas

1. Persona A: crea una cuenta y luego un círculo "Familia". Copia el código.
2. Persona B: crea una cuenta y entra en "Unirme con un código".
3. Los dos deberíais veros en el mapa y en la lista de abajo.
4. Persona A: en Lugares, añade "Casa" donde está ahora.
5. Persona B: pulsa **SOS**. A recibe el aviso rojo arriba (y un push si tiene la app instalada).
6. Persona B: pulsa **✅ Estoy bien**. El SOS se cancela.
7. Persona A: en Ajustes, desactiva "Compartir mi ubicación". B deja de verla al instante.

## Estructura

```
supabase/schema.sql      Base de datos, seguridad (RLS), tiempo real, push y limpieza
src/config.ts            URL y clave pública de Supabase
src/lib/tracking.ts      GPS en primer y segundo plano, geofences, batería
src/lib/store.tsx        Sesión, círculo activo y suscripciones en tiempo real
src/lib/notifications.ts Permisos y token push
src/components/RadarMap  Mapa (Leaflet en WebView)
src/app/                 Pantallas: (tabs) mapa, lugares, actividad, círculo y ajustes; login; onboarding; person/[id]
```

## Ideas para las próximas versiones

- Detección de accidentes, con el acelerómetro y una cuenta atrás.
- Informe de conducción: velocidad máxima y frenazos.
- Chat del círculo.
- "Llévame a casa": compartir el trayecto en directo con una hora de llegada estimada.
- Contactos de emergencia por SMS que no tengan la app.
- Historial visual del recorrido sobre el mapa.
- Widget en la pantalla de inicio y Apple Watch.
