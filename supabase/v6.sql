-- =====================================================================
-- Nexlora Radar v6: privacidad y seguridad (ronda de mejoras 2026-12-21).
-- Ejecutar DESPUÉS de schema.sql, v2, v3, v4 y v5
-- (Supabase > SQL Editor > New query > pegar todo > Run).
-- Se puede ejecutar varias veces sin romper nada y no borra datos de nadie.
--
-- Qué arregla:
--  1. El aviso de check-in de cámara llegaba a TODO el círculo; ahora solo a
--     la persona a la que se lo piden (y el "no contestó", solo a quien pidió).
--  2. Los trayectos en coche de alguien con la ubicación en pausa se seguían
--     viendo. Ahora se ocultan igual que el mapa y el historial.
--  3. Códigos de invitación: caducan a los 7 días (como Life360) y hay un
--     límite de intentos fallidos para que no se puedan adivinar.
--  4. Unirse dos veces ya no repite el aviso "se unió".
--  5. Si el último administrador sale, otro miembro pasa a serlo; el admin
--     puede nombrar a otros administradores. Si quien creó el círculo borra
--     su cuenta, el círculo ya no desaparece para los demás.
--  6. La app solo puede crear los tipos de aviso que le tocan (no puede
--     fingir un "no llegó" o un "se unió").
--  7. Validaciones: colores, coordenadas, reacciones.
--  8. Limpieza diaria garantizada de datos viejos (antes era al azar).
--  9. Los avisos guardados sin conexión se aceptan con su hora real (hasta
--     1 día de retraso), pero no con fechas inventadas.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------- 1. Check-in de cámara: aviso solo a quien corresponde -----
create or replace function public.notify_camera()
returns trigger language plpgsql security definer set search_path = public as $$
declare quien text;
begin
  if tg_op = 'INSERT' and new.status = 'ringing' then
    select name into quien from profiles where id = new.requester;
    perform push_user(new.target, 'camera',
      '📹 ' || coalesce(quien,'Alguien') || ' quiere ver que estás bien',
      'Check-in de cámara. Abre la app para aceptar o rechazar.', 'sos');
  elsif tg_op = 'UPDATE' and new.status = 'missed' and old.status = 'ringing' then
    select name into quien from profiles where id = new.target;
    perform push_user(new.requester, 'camera',
      '📹 ' || coalesce(quien,'Esa persona') || ' no contestó al check-in',
      'No respondió a tu petición de cámara. Mira dónde está o llámale.', 'default');
  end if;
  return new;
exception when others then return new;
end $$;
revoke execute on function public.notify_camera() from public, anon, authenticated;

-- ---------- 2. Trayectos: respetar la pausa ---------------------------
drop policy if exists trips_select on public.trips;
create policy trips_select on public.trips for select
  using (user_id = auth.uid() or (shares_circle(user_id) and is_sharing(user_id)));

-- ---------- 3. Códigos de invitación: caducidad e intentos ------------
alter table public.circles add column if not exists invite_expires_at timestamptz;

create table if not exists public.join_attempts (
  id       bigint generated always as identity primary key,
  user_id  uuid not null references auth.users(id) on delete cascade,
  at       timestamptz not null default now()
);
create index if not exists join_attempts_user_time on public.join_attempts (user_id, at desc);
alter table public.join_attempts enable row level security;  -- sin políticas: nadie la lee desde la app
revoke all on table public.join_attempts from anon, authenticated;

create or replace function public.create_circle(circle_name text)
returns public.circles language plpgsql security definer set search_path = public as $$
declare c circles; code text;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  if (select count(*) from circle_members where user_id = auth.uid()) >= 20 then
    raise exception 'Has llegado al máximo de 20 círculos';
  end if;
  loop
    code := new_invite_code();
    exit when length(code) = 6 and not exists (select 1 from circles where invite_code = code);
  end loop;
  insert into circles (name, invite_code, created_by, invite_expires_at)
  values (left(coalesce(nullif(trim(circle_name),''),'Mi círculo'), 60), code, auth.uid(), now() + interval '7 days')
  returning * into c;
  insert into circle_members (circle_id, user_id, role) values (c.id, auth.uid(), 'admin');
  return c;
end $$;

-- Devuelve el círculo, o NULL si el código no existe o caducó (sin decir cuál,
-- para no dar pistas). Más de 10 fallos en una hora bloquea los intentos.
create or replace function public.join_circle(code text)
returns public.circles language plpgsql security definer set search_path = public as $$
declare c circles; me uuid := auth.uid(); n int;
begin
  if me is null then raise exception 'No autenticado'; end if;
  if (select count(*) from join_attempts where user_id = me and at > now() - interval '1 hour') >= 10 then
    raise exception 'Demasiados intentos con códigos incorrectos. Espera una hora y vuelve a probar.';
  end if;
  select * into c from circles where invite_code = upper(trim(code))
    and (invite_expires_at is null or invite_expires_at > now());
  if c.id is null then
    insert into join_attempts (user_id) values (me);
    return null;
  end if;
  insert into circle_members (circle_id, user_id) values (c.id, me) on conflict do nothing;
  get diagnostics n = row_count;
  if n > 0 then
    insert into events (circle_id, user_id, type) values (c.id, me, 'joined');
  end if;
  return c;
end $$;

create or replace function public.rotate_invite_code(c uuid)
returns text language plpgsql security definer set search_path = public as $$
declare code text;
begin
  if not exists (select 1 from circle_members where circle_id = c and user_id = auth.uid() and role = 'admin') then
    raise exception 'Solo un administrador puede cambiar el código';
  end if;
  loop
    code := new_invite_code();
    exit when length(code) = 6 and not exists (select 1 from circles where invite_code = code);
  end loop;
  update circles set invite_code = code, invite_expires_at = now() + interval '7 days' where id = c;
  return code;
end $$;

-- El código se genera con un generador seguro (gen_random_bytes) en vez de random().
create or replace function public.new_invite_code()
returns text language plpgsql volatile set search_path = public, extensions as $$
declare
  chars text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  b bytea := gen_random_bytes(6);
  result text := '';
begin
  for i in 0..5 loop
    result := result || substr(chars, 1 + (get_byte(b, i) % length(chars)), 1);
  end loop;
  return result;
end $$;
revoke execute on function public.new_invite_code() from public, anon, authenticated;

-- ---------- 4/5. Administradores --------------------------------------
-- Antes, si quien CREÓ el círculo borraba su cuenta, se borraba el círculo
-- entero (lugares, chat y avisos) para toda la familia. Ahora el círculo sigue
-- y otro miembro pasa a ser administrador.
alter table public.circles alter column created_by drop not null;
alter table public.circles drop constraint if exists circles_created_by_fkey;
alter table public.circles add constraint circles_created_by_fkey
  foreign key (created_by) references auth.users(id) on delete set null;

-- Si un círculo se queda sin administrador, el miembro más antiguo pasa a serlo.
-- Si se queda vacío, se borra (con sus lugares y avisos).
create or replace function public.fix_circle_admin()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from circle_members where circle_id = old.circle_id) then
    delete from circles where id = old.circle_id;
  elsif not exists (select 1 from circle_members where circle_id = old.circle_id and role = 'admin') then
    update circle_members set role = 'admin'
     where circle_id = old.circle_id
       and user_id = (select user_id from circle_members where circle_id = old.circle_id order by joined_at limit 1);
  end if;
  return null;
end $$;
revoke execute on function public.fix_circle_admin() from public, anon, authenticated;
drop trigger if exists circle_members_fix_admin on public.circle_members;
create trigger circle_members_fix_admin after delete on public.circle_members
  for each row execute function public.fix_circle_admin();

-- Expulsar (solo admin; a uno mismo no: para eso está "Salir").
create or replace function public.remove_member(c uuid, member uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from circle_members where circle_id = c and user_id = auth.uid() and role = 'admin') then
    raise exception 'Solo un administrador puede expulsar';
  end if;
  if member = auth.uid() then raise exception 'Para irte usa "Salir de este círculo"'; end if;
  delete from circle_members where circle_id = c and user_id = member;
end $$;

-- Nombrar o quitar administradores (solo admin; nunca deja el círculo sin admin).
create or replace function public.set_member_role(c uuid, member uuid, new_role text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if new_role not in ('admin','member') then raise exception 'Rol no válido'; end if;
  if not exists (select 1 from circle_members where circle_id = c and user_id = auth.uid() and role = 'admin') then
    raise exception 'Solo un administrador puede cambiar roles';
  end if;
  if new_role = 'member' and (select count(*) from circle_members where circle_id = c and role = 'admin') <= 1
     and exists (select 1 from circle_members where circle_id = c and user_id = member and role = 'admin') then
    raise exception 'El círculo necesita al menos un administrador';
  end if;
  update circle_members set role = new_role where circle_id = c and user_id = member;
end $$;

-- ---------- 6. Tipos de aviso que puede crear la app -----------------
-- 'joined', 'on_time', 'no_show' y 'nudge' solo los crea el servidor.
drop policy if exists events_insert on public.events;
create policy events_insert on public.events for insert with check (
  user_id = auth.uid()
  and is_circle_member(circle_id)
  and type in ('arrive','leave','sos','checkin','low_battery','crash','speeding','eta','bubble','trip')
  -- La app puede mandar con retraso lo que guardó sin conexión (hasta 1 día), pero no fechas inventadas.
  and created_at between now() - interval '1 day' and now() + interval '5 minutes'
);
drop policy if exists history_insert on public.location_history;
create policy history_insert on public.location_history for insert with check (
  user_id = auth.uid()
  and recorded_at between now() - interval '1 day' and now() + interval '5 minutes'
);

-- ---------- 7. Validaciones -------------------------------------------
alter table public.profiles drop constraint if exists profiles_color_hex;
alter table public.profiles add constraint profiles_color_hex check (color ~ '^#[0-9A-Fa-f]{6}$') not valid;
alter table public.locations drop constraint if exists locations_coords;
alter table public.locations add constraint locations_coords
  check (lat between -90 and 90 and lng between -180 and 180) not valid;
alter table public.location_history drop constraint if exists history_coords;
alter table public.location_history add constraint history_coords
  check (lat between -90 and 90 and lng between -180 and 180) not valid;
alter table public.places drop constraint if exists places_coords;
alter table public.places add constraint places_coords
  check (lat between -90 and 90 and lng between -180 and 180) not valid;
alter table public.circles drop constraint if exists circles_name_len;
alter table public.circles add constraint circles_name_len check (char_length(name) between 1 and 60) not valid;

create or replace function public.set_reaction(msg bigint, emoji text)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then return; end if;
  if not exists (select 1 from messages m where m.id = msg and is_circle_member(m.circle_id)) then
    raise exception 'No puedes reaccionar a este mensaje';
  end if;
  if emoji is null or emoji = '' then
    update messages set reactions = reactions - me::text where id = msg;
  elsif char_length(emoji) > 8 then
    raise exception 'Reacción no válida';
  else
    update messages set reactions = jsonb_set(reactions, array[me::text], to_jsonb(emoji), true) where id = msg;
  end if;
end $$;

-- ---------- 8. Limpieza diaria ----------------------------------------
create or replace function public.trim_old_data()
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from location_history where recorded_at < now() - interval '30 days';
  delete from trips where started_at < now() - interval '90 days';
  delete from messages where created_at < now() - interval '180 days';
  delete from arrival_checks where status <> 'pending' and created_at < now() - interval '30 days';
  delete from camera_requests where created_at < now() - interval '30 days';
  delete from join_attempts where at < now() - interval '1 day';
end $$;
revoke execute on function public.trim_old_data() from public, anon, authenticated;

do $$ begin
  perform cron.unschedule('radar-trim') where exists (select 1 from cron.job where jobname = 'radar-trim');
  perform cron.schedule('radar-trim', '17 3 * * *', 'select public.trim_old_data()');
end $$;

-- ---------- Permisos de las funciones nuevas -------------------------
do $$ declare f text; begin
  foreach f in array array['public.set_member_role(uuid, uuid, text)', 'public.create_circle(text)',
                           'public.join_circle(text)', 'public.rotate_invite_code(uuid)',
                           'public.remove_member(uuid, uuid)', 'public.set_reaction(bigint, text)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
