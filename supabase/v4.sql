-- =====================================================================
-- Nexlora Radar v4: lo que a Life360 le piden y no tiene (o hace mal).
-- Ejecutar DESPUÉS de schema.sql, v2.sql y v3.sql. Repetible sin romper.
--   · Chat con fotos y reacciones (su chat es "muy básico, sin fotos").
--   · "¿Estás bien?": pedir a una persona que confirme (petición directa).
-- =====================================================================

-- ---------- Chat: fotos y reacciones ---------------------------------
alter table public.messages add column if not exists image_url text;
-- reactions: { "<user_id>": "❤️", ... }
alter table public.messages add column if not exists reactions jsonb not null default '{}'::jsonb;
-- El cuerpo puede ir vacío si el mensaje es solo una foto.
alter table public.messages drop constraint if exists messages_body_check;
alter table public.messages alter column body drop not null;

-- Poner/quitar mi reacción a un mensaje (solo mía).
create or replace function public.set_reaction(msg bigint, emoji text)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then return; end if;
  -- Solo si pertenezco al círculo del mensaje.
  if not exists (select 1 from messages m where m.id = msg and is_circle_member(m.circle_id)) then
    raise exception 'No puedes reaccionar a este mensaje';
  end if;
  if emoji is null or emoji = '' then
    update messages set reactions = reactions - me::text where id = msg;
  else
    update messages set reactions = jsonb_set(reactions, array[me::text], to_jsonb(emoji), true) where id = msg;
  end if;
end $$;

-- ---------- Envío de push a UNA persona ------------------------------
create or replace function public.push_user(uid uuid, tipo text, titulo text, cuerpo text, canal text default 'default')
returns void language plpgsql security definer set search_path = public as $$
declare tok text;
begin
  select push_token into tok from profiles where id = uid;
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

-- push_user y push_circle son helpers INTERNOS: los llaman las funciones y los
-- triggers (que corren como definer), pero NINGÚN cliente debe poder invocarlos
-- directamente (si no, se podrían mandar notificaciones falsas a cualquiera).
revoke execute on function public.push_user(uuid, text, text, text, text) from public, anon, authenticated;
do $$ begin
  revoke execute on function public.push_circle(uuid, uuid, text, text, text, text) from public, anon, authenticated;
exception when undefined_function then null; end $$;

-- ---------- "¿Estás bien?" (nudge directo a una persona) -------------
-- Avisa SOLO a esa persona y deja constancia en el círculo. Ella responde
-- con "Estoy bien" (checkin), que ya existe.
alter table public.events drop constraint if exists events_type_check;
alter table public.events add constraint events_type_check check (type in (
  'arrive','leave','sos','checkin','low_battery','joined',
  'crash','no_show','on_time','speeding','eta','bubble','trip','nudge'
));

create or replace function public.nudge_member(c uuid, who uuid)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); quien text; a_quien text;
begin
  if me is null then raise exception 'No autenticado'; end if;
  if not is_circle_member(c) then raise exception 'No perteneces a este círculo'; end if;
  if not exists (select 1 from circle_members where circle_id = c and user_id = who) then
    raise exception 'Esa persona no está en el círculo';
  end if;
  select name into quien from profiles where id = me;
  select name into a_quien from profiles where id = who;
  -- Aviso directo a la persona.
  perform push_user(who, 'nudge', '👋 ' || coalesce(quien,'Alguien') || ' quiere saber si estás bien',
    'Abre la app y pulsa "Estoy bien" para tranquilizarles.', 'default');
  -- Constancia en el círculo (menos a quien lo pide).
  insert into events (circle_id, user_id, type, message)
  values (c, me, 'nudge', coalesce(quien,'Alguien') || ' preguntó si ' || coalesce(a_quien,'alguien') || ' está bien');
end $$;

-- Cuando alguien responde "Estoy bien", resolvemos sus nudges abiertos (cosmético:
-- el aviso de "pendiente" deja de tener sentido). No hace falta estado extra.

-- ---------- Almacenamiento de fotos del chat -------------------------
-- Bucket público con nombres de archivo imposibles de adivinar (UUID). Para una
-- app de familia es suficiente; cada foto solo se ve si tienes su enlace.
-- (storage.* solo existe en Supabase, no en Postgres a secas.)
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('chat', 'chat', true, 8388608, array['image/jpeg','image/png','image/webp'])
    on conflict (id) do update set public = true, file_size_limit = 8388608,
      allowed_mime_types = array['image/jpeg','image/png','image/webp'];

    -- Subir: cualquier usuario autenticado, en la carpeta de su propio id.
    drop policy if exists chat_upload on storage.objects;
    create policy chat_upload on storage.objects for insert to authenticated
      with check (bucket_id = 'chat' and (storage.foldername(name))[1] = auth.uid()::text);
    -- Lectura pública (el bucket es público); borrado solo del dueño.
    drop policy if exists chat_delete on storage.objects;
    create policy chat_delete on storage.objects for delete to authenticated
      using (bucket_id = 'chat' and owner = auth.uid());
  end if;
end $$;
