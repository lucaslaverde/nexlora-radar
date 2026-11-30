-- =====================================================================
-- Nexlora Radar v2: lo de los planes "premium" de Life360, gratis.
-- Ejecutar DESPUÉS de schema.sql (Supabase > SQL Editor > New query > Run).
-- Se puede ejecutar varias veces sin romper nada.
-- =====================================================================

create extension if not exists pg_cron;

-- ---------- Perfil: burbujas y preferencias de avisos ----------------
alter table public.profiles add column if not exists bubble_radius_m integer;
alter table public.profiles add column if not exists bubble_until timestamptz;
-- prefs.mute = lista de tipos de aviso que NO quiero recibir por push
alter table public.profiles add column if not exists prefs jsonb not null default '{}'::jsonb;

-- ---------- Ubicación: burbuja y actividad ---------------------------
alter table public.locations add column if not exists bubble_radius_m integer;   -- si no es null, la posición es aproximada
alter table public.locations add column if not exists activity text;            -- 'driving' | null

-- ---------- Nuevos tipos de aviso ------------------------------------
alter table public.events drop constraint if exists events_type_check;
alter table public.events add constraint events_type_check check (type in (
  'arrive','leave','sos','checkin','low_battery','joined',
  'crash','no_show','on_time','speeding','eta','bubble','trip'
));

-- ---------- Trayectos en coche (informes de conducción) --------------
create table if not exists public.trips (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  started_at     timestamptz not null,
  ended_at       timestamptz not null,
  start_lat      double precision, start_lng double precision,
  end_lat        double precision, end_lng double precision,
  start_place    text,
  end_place      text,
  distance_m     double precision not null default 0,
  duration_s     integer not null default 0,
  top_speed      double precision not null default 0,    -- m/s
  avg_speed      double precision not null default 0,    -- m/s
  hard_brakes    integer not null default 0,
  rapid_accels   integer not null default 0,
  speeding_s     integer not null default 0,             -- segundos por encima del límite
  phone_use_s    integer not null default 0,             -- segundos con la app abierta conduciendo
  score          integer not null default 100,
  path           jsonb not null default '[]'::jsonb,     -- [[lat,lng],...] simplificado
  created_at     timestamptz not null default now()
);
create index if not exists trips_user_time on public.trips (user_id, started_at desc);

-- ---------- Chat del círculo -----------------------------------------
create table if not exists public.messages (
  id          bigint generated always as identity primary key,
  circle_id   uuid not null references public.circles(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  body        text not null check (char_length(body) between 1 and 2000),
  created_at  timestamptz not null default now()
);
create index if not exists messages_circle_time on public.messages (circle_id, created_at desc);

-- ---------- Avisos de "no llegó" -------------------------------------
create table if not exists public.arrival_checks (
  id           uuid primary key default gen_random_uuid(),
  circle_id    uuid not null references public.circles(id) on delete cascade,
  target_user  uuid not null references auth.users(id) on delete cascade,
  place_id     uuid not null references public.places(id) on delete cascade,
  place_name   text not null,
  due_at       timestamptz not null,
  due_label    text,                 -- hora ya formateada en la zona horaria de quien lo creó (p. ej. "08:00")
  created_by   uuid not null references auth.users(id) on delete cascade,
  status       text not null default 'pending' check (status in ('pending','arrived','missed','cancelled')),
  created_at   timestamptz not null default now()
);
alter table public.arrival_checks add column if not exists due_label text;
create index if not exists arrival_checks_pending on public.arrival_checks (status, due_at);

-- ---------- Seguridad (RLS) ------------------------------------------
alter table public.trips          enable row level security;
alter table public.messages       enable row level security;
alter table public.arrival_checks enable row level security;

do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public'
    and tablename in ('trips','messages','arrival_checks')
  loop execute format('drop policy %I on public.%I', r.policyname, r.tablename); end loop;
end $$;

create policy trips_select on public.trips for select using (user_id = auth.uid() or shares_circle(user_id));
create policy trips_insert on public.trips for insert with check (user_id = auth.uid());
create policy trips_delete on public.trips for delete using (user_id = auth.uid());

create policy messages_select on public.messages for select using (is_circle_member(circle_id));
create policy messages_insert on public.messages for insert with check (user_id = auth.uid() and is_circle_member(circle_id));
create policy messages_delete on public.messages for delete using (user_id = auth.uid());

create policy checks_select on public.arrival_checks for select using (is_circle_member(circle_id));
create policy checks_insert on public.arrival_checks for insert
  with check (created_by = auth.uid() and is_circle_member(circle_id)
              and exists (select 1 from circle_members m where m.circle_id = arrival_checks.circle_id and m.user_id = arrival_checks.target_user));
create policy checks_update on public.arrival_checks for update
  using (created_by = auth.uid()) with check (created_by = auth.uid());

-- ---------- Tiempo real ----------------------------------------------
do $$ declare t text; begin
  foreach t in array array['trips','messages','arrival_checks'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname='public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ---------- Envío de push (común) ------------------------------------
-- Manda un push a todos los miembros del círculo menos a "excepto",
-- respetando la lista prefs.mute de cada uno (salvo avisos críticos).
create or replace function public.push_circle(c uuid, excepto uuid, tipo text, titulo text, cuerpo text, canal text default 'default')
returns void language plpgsql security definer set search_path = public as $$
declare msgs jsonb;
begin
  select jsonb_agg(jsonb_build_object(
           'to', p.push_token, 'title', titulo, 'body', cuerpo, 'sound', 'default',
           'priority', 'high', 'channelId', canal,
           'data', jsonb_build_object('type', tipo, 'circle_id', c, 'user_id', excepto)))
    into msgs
  from circle_members m join profiles p on p.id = m.user_id
  where m.circle_id = c and m.user_id is distinct from excepto and p.push_token is not null
    and (tipo in ('sos','crash','no_show') or not coalesce(p.prefs->'mute', '[]'::jsonb) ? tipo);
  if msgs is not null then
    perform net.http_post(url := 'https://exp.host/--/api/v2/push/send', body := msgs,
      headers := '{"Content-Type":"application/json","Accept":"application/json"}'::jsonb);
  end if;
exception when others then null;
end $$;

-- Avisos de eventos (reemplaza la versión de schema.sql: más tipos y preferencias)
create or replace function public.notify_event()
returns trigger language plpgsql security definer set search_path = public as $$
declare who text; title text; body text; canal text := 'default';
begin
  select name into who from profiles where id = new.user_id;
  who := coalesce(who, 'Alguien');
  case new.type
    when 'sos' then title := '🚨 SOS de ' || who; canal := 'sos';
      body := coalesce(new.message, who || ' necesita ayuda. Abre la app para ver dónde está.');
    when 'crash' then title := '💥 Posible accidente de ' || who; canal := 'sos';
      body := coalesce(new.message, 'No respondió a la alerta. Abre la app para ver dónde está y llámale.');
    when 'no_show' then title := '⏰ ' || who || ' no ha llegado a ' || coalesce(new.place_name, 'su destino'); canal := 'sos';
      body := coalesce(new.message, 'Toca para ver dónde está ahora.');
    when 'on_time' then title := '✅ ' || who || ' llegó a tiempo a ' || coalesce(new.place_name, 'su destino');
      body := 'Toca para ver el mapa';
    when 'arrive' then title := who || ' llegó a ' || coalesce(new.place_name,'un lugar'); body := 'Toca para ver el mapa';
    when 'leave' then title := who || ' salió de ' || coalesce(new.place_name,'un lugar'); body := 'Toca para ver el mapa';
    when 'checkin' then title := '✅ ' || who || ' está bien'; body := coalesce(new.message, 'Ha enviado un "Estoy bien"');
    when 'low_battery' then title := '🔋 ' || who || ' tiene poca batería';
      body := coalesce(new.message, 'Puede que deje de compartir ubicación pronto');
    when 'joined' then title := who || ' se unió al círculo'; body := 'Ya podéis veros en el mapa';
    when 'speeding' then title := '🚗 ' || who || ' fue a mucha velocidad'; body := coalesce(new.message, 'Mira el informe de conducción');
    when 'eta' then title := '🧭 ' || who || ' va hacia ' || coalesce(new.place_name, 'un lugar');
      body := coalesce(new.message, 'Toca para seguir el trayecto');
    when 'bubble' then title := '🫧 ' || who || ' activó una burbuja'; body := coalesce(new.message, 'Verás su zona aproximada');
    else return new;
  end case;
  perform push_circle(new.circle_id, new.user_id, new.type, title, body, canal);
  return new;
exception when others then return new;
end $$;

-- Chat: push a los demás
create or replace function public.notify_message()
returns trigger language plpgsql security definer set search_path = public as $$
declare who text;
begin
  select name into who from profiles where id = new.user_id;
  perform push_circle(new.circle_id, new.user_id, 'chat', '💬 ' || coalesce(who, 'Alguien'), left(new.body, 180));
  return new;
exception when others then return new;
end $$;
drop trigger if exists messages_notify on public.messages;
create trigger messages_notify after insert on public.messages for each row execute function public.notify_message();

-- Al llegar a un lugar, se cumplen los avisos de "no llegó" pendientes
create or replace function public.resolve_arrival_checks()
returns trigger language plpgsql security definer set search_path = public as $$
declare chk record;
begin
  if new.type <> 'arrive' or new.place_id is null then return new; end if;
  for chk in update arrival_checks set status = 'arrived'
             where status = 'pending' and target_user = new.user_id and place_id = new.place_id
             returning * loop
    insert into events (circle_id, user_id, type, place_id, place_name, lat, lng)
    values (chk.circle_id, chk.target_user, 'on_time', chk.place_id, chk.place_name, new.lat, new.lng);
  end loop;
  return new;
exception when others then return new;
end $$;
drop trigger if exists events_resolve_checks on public.events;
create trigger events_resolve_checks after insert on public.events for each row execute function public.resolve_arrival_checks();

-- Revisión cada minuto: los que no llegaron a tiempo
create or replace function public.check_no_shows()
returns void language plpgsql security definer set search_path = public as $$
declare chk record; l record;
begin
  for chk in update arrival_checks set status = 'missed'
             where status = 'pending' and due_at <= now()
             returning * loop
    select lat, lng into l from locations where user_id = chk.target_user;
    insert into events (circle_id, user_id, type, place_id, place_name, lat, lng, message)
    values (chk.circle_id, chk.target_user, 'no_show', chk.place_id, chk.place_name, l.lat, l.lng,
            'Tenía que llegar antes de las ' || coalesce(chk.due_label, to_char(chk.due_at, 'HH24:MI') || ' UTC') || '. Toca para ver dónde está.');
  end loop;
end $$;

do $$ begin
  perform cron.unschedule('radar-no-show') where exists (select 1 from cron.job where jobname = 'radar-no-show');
  perform cron.schedule('radar-no-show', '* * * * *', 'select public.check_no_shows()');
end $$;

-- Historial: 30 días (antes 7). También limpia trayectos y chat viejos.
create or replace function public.trim_history()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if random() < 0.02 then
    delete from location_history where recorded_at < now() - interval '30 days';
    delete from trips where started_at < now() - interval '90 days';
    delete from messages where created_at < now() - interval '180 days';
    delete from arrival_checks where status <> 'pending' and created_at < now() - interval '30 days';
  end if;
  return null;
end $$;
