-- =====================================================================
-- Nexlora Radar v5: arreglos de seguridad.
-- Ejecutar DESPUÉS de schema.sql, v2.sql, v3.sql y v4.sql
-- (Supabase > SQL Editor > New query > pegar todo > Run).
-- Se puede ejecutar varias veces sin romper nada y no borra datos.
--
-- Qué hace: endurece permisos y reglas (RLS) de varias tablas y funciones,
-- mueve los tokens de notificaciones a una tabla privada y pone límites de
-- tamaño. Las versiones viejas de la app siguen funcionando.
-- =====================================================================

-- ---------- 1. Check-in de cámara ------------------------------------
-- Los cambios de estado los hacen solo las funciones answer_camera/end_camera.
drop policy if exists camreq_update_mine on public.camera_requests;

-- ---------- 2. Tokens push en una tabla privada ----------------------
create table if not exists public.push_tokens (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  token       text not null check (char_length(token) <= 255),
  updated_at  timestamptz not null default now()
);
alter table public.push_tokens enable row level security;
drop policy if exists push_tokens_own on public.push_tokens;
create policy push_tokens_own on public.push_tokens for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Pasar los tokens que ya existen.
insert into public.push_tokens (user_id, token)
select id, push_token from public.profiles where push_token is not null
on conflict (user_id) do update set token = excluded.token, updated_at = now();
update public.profiles set push_token = null where push_token is not null;

-- Compatibilidad con versiones viejas de la app: si escriben el token en el
-- perfil, se guarda en push_tokens y en el perfil queda null.
create or replace function public.move_push_token()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.push_token is not null then
    insert into push_tokens (user_id, token) values (new.id, left(new.push_token, 255))
    on conflict (user_id) do update set token = excluded.token, updated_at = now();
    new.push_token := null;
  end if;
  return new;
end $$;
drop trigger if exists profiles_move_push_token on public.profiles;
create trigger profiles_move_push_token before insert or update of push_token on public.profiles
  for each row execute function public.move_push_token();

-- Los envíos leen ahora de push_tokens.
create or replace function public.push_circle(c uuid, excepto uuid, tipo text, titulo text, cuerpo text, canal text default 'default')
returns void language plpgsql security definer set search_path = public as $$
declare msgs jsonb;
begin
  select jsonb_agg(jsonb_build_object(
           'to', t.token, 'title', titulo, 'body', cuerpo, 'sound', 'default',
           'priority', 'high', 'channelId', canal,
           'data', jsonb_build_object('type', tipo, 'circle_id', c, 'user_id', excepto)))
    into msgs
  from circle_members m
  join profiles p on p.id = m.user_id
  join push_tokens t on t.user_id = m.user_id
  where m.circle_id = c and m.user_id is distinct from excepto
    and (tipo in ('sos','crash','no_show') or not coalesce(p.prefs->'mute', '[]'::jsonb) ? tipo);
  if msgs is not null then
    perform net.http_post(url := 'https://exp.host/--/api/v2/push/send', body := msgs,
      headers := '{"Content-Type":"application/json","Accept":"application/json"}'::jsonb);
  end if;
exception when others then null;
end $$;

create or replace function public.push_user(uid uuid, tipo text, titulo text, cuerpo text, canal text default 'default')
returns void language plpgsql security definer set search_path = public as $$
declare tok text;
begin
  select token into tok from push_tokens where user_id = uid;
  if tok is null then return; end if;
  perform net.http_post(
    url := 'https://exp.host/--/api/v2/push/send',
    body := jsonb_build_array(jsonb_build_object(
      'to', tok, 'title', titulo, 'body', cuerpo, 'sound', 'default',
      'priority', 'high', 'channelId', canal,
      'data', jsonb_build_object('type', tipo))),
    headers := '{"Content-Type":"application/json","Accept":"application/json"}'::jsonb);
exception when others then null;
end $$;

-- ---------- 3. Quién puede llamar a cada función ---------------------
-- Internas: solo el servidor (triggers y tareas programadas).
revoke execute on function public.push_circle(uuid, uuid, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.push_user(uuid, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.check_no_shows() from public, anon, authenticated;
revoke execute on function public.expire_camera_requests() from public, anon, authenticated;
revoke execute on function public.new_invite_code() from public, anon, authenticated;
revoke execute on function public.move_push_token() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.notify_event() from public, anon, authenticated;
revoke execute on function public.notify_message() from public, anon, authenticated;
revoke execute on function public.notify_camera() from public, anon, authenticated;
revoke execute on function public.resolve_arrival_checks() from public, anon, authenticated;
revoke execute on function public.trim_history() from public, anon, authenticated;

-- Acciones de la app: solo con sesión iniciada.
do $$ declare f text; begin
  foreach f in array array[
    'public.create_circle(text)', 'public.join_circle(text)', 'public.rotate_invite_code(uuid)',
    'public.remove_member(uuid, uuid)', 'public.delete_my_account()',
    'public.request_camera(uuid, uuid)', 'public.answer_camera(uuid, boolean)', 'public.end_camera(uuid)',
    'public.accept_terms(integer)', 'public.set_reaction(bigint, text)', 'public.nudge_member(uuid, uuid)',
    'public.is_circle_member(uuid)', 'public.shares_circle(uuid)', 'public.is_sharing(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- Las tablas: nada para quien no inició sesión.
do $$ declare t text; begin
  foreach t in array array['profiles','circles','circle_members','locations','location_history','places',
                           'events','trips','messages','arrival_checks','camera_requests','push_tokens'] loop
    execute format('revoke all on table public.%I from anon', t);
  end loop;
end $$;

-- ---------- 4. Chat ---------------------------------------------------
alter table public.messages drop constraint if exists messages_body_len;
alter table public.messages add constraint messages_body_len
  check (body is null or char_length(body) <= 2000) not valid;
alter table public.messages drop constraint if exists messages_not_empty;
alter table public.messages add constraint messages_not_empty
  check (coalesce(char_length(trim(body)), 0) > 0 or image_url is not null) not valid;

drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert with check (
  user_id = auth.uid()
  and is_circle_member(circle_id)
  and reactions = '{}'::jsonb
  and (image_url is null
       or (image_url like 'https://%/storage/v1/object/public/chat/' || auth.uid()::text || '/%'
           and char_length(image_url) <= 500))
);

-- ---------- 5. Límites de tamaño -------------------------------------
alter table public.events drop constraint if exists events_message_len;
alter table public.events add constraint events_message_len
  check (message is null or char_length(message) <= 500) not valid;
alter table public.events drop constraint if exists events_place_name_len;
alter table public.events add constraint events_place_name_len
  check (place_name is null or char_length(place_name) <= 120) not valid;
alter table public.trips drop constraint if exists trips_path_size;
alter table public.trips add constraint trips_path_size
  check (pg_column_size(path) <= 262144) not valid;
alter table public.places drop constraint if exists places_name_len;
alter table public.places add constraint places_name_len
  check (char_length(name) between 1 and 80) not valid;
alter table public.profiles drop constraint if exists profiles_name_len;
alter table public.profiles add constraint profiles_name_len
  check (char_length(name) between 1 and 80) not valid;
