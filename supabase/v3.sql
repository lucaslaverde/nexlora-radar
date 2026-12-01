-- =====================================================================
-- Nexlora Radar v3: check-in de cámara en directo (con consentimiento).
-- Ejecutar DESPUÉS de schema.sql y v2.sql. Se puede repetir sin romper nada.
--
-- Cómo funciona (y por qué es legal):
--  1) La persona acepta los términos al crear la cuenta (terms_accepted_at).
--  2) Activa el permiso de "check-in de cámara" en su perfil (camera_consent).
--  3) Cada petición le llega como una llamada y SOLO se comparte si pulsa
--     "Aceptar" en ese momento. Nunca se enciende la cámara sin ese toque.
--  Límite: 2 peticiones por persona y día, de 10 minutos como máximo.
-- =====================================================================

-- ---------- Consentimiento en el perfil ------------------------------
alter table public.profiles add column if not exists terms_accepted_at timestamptz;
alter table public.profiles add column if not exists terms_version int not null default 0;
-- camera_consent: la persona permite RECIBIR peticiones de check-in de cámara.
alter table public.profiles add column if not exists camera_consent boolean not null default false;

-- ---------- Peticiones de cámara -------------------------------------
create table if not exists public.camera_requests (
  id           uuid primary key default gen_random_uuid(),
  circle_id    uuid not null references public.circles(id) on delete cascade,
  requester    uuid not null references auth.users(id) on delete cascade,  -- quien quiere ver
  target       uuid not null references auth.users(id) on delete cascade,  -- quien comparte su cámara
  status       text not null default 'ringing'
               check (status in ('ringing','accepted','declined','missed','ended','cancelled')),
  created_at   timestamptz not null default now(),
  answered_at  timestamptz,
  ended_at     timestamptz
);
create index if not exists camera_requests_target on public.camera_requests (target, created_at desc);
create index if not exists camera_requests_pair_day on public.camera_requests (requester, target, created_at);

-- ---------- Seguridad (RLS) ------------------------------------------
alter table public.camera_requests enable row level security;
do $$ declare r record; begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='camera_requests'
  loop execute format('drop policy %I on public.camera_requests', r.policyname); end loop;
end $$;

-- Ver solo las peticiones donde participas.
create policy camreq_select on public.camera_requests for select
  using (requester = auth.uid() or target = auth.uid());
-- La actualización (aceptar/rechazar/colgar) la hacen las funciones de abajo.
create policy camreq_update_mine on public.camera_requests for update
  using (requester = auth.uid() or target = auth.uid())
  with check (requester = auth.uid() or target = auth.uid());

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='camera_requests') then
    alter publication supabase_realtime add table public.camera_requests;
  end if;
end $$;

-- ---------- Crear una petición (con todas las comprobaciones) --------
create or replace function public.request_camera(c uuid, who uuid)
returns public.camera_requests language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  tgt profiles;
  usados int;
  activa int;
  req camera_requests;
begin
  if me is null then raise exception 'No autenticado'; end if;
  if me = who then raise exception 'No puedes pedirte un check-in a ti mismo'; end if;
  -- Ambos deben estar en el círculo.
  if not exists (select 1 from circle_members where circle_id = c and user_id = me) then
    raise exception 'No perteneces a este círculo';
  end if;
  if not exists (select 1 from circle_members where circle_id = c and user_id = who) then
    raise exception 'Esa persona no está en este círculo';
  end if;
  select * into tgt from profiles where id = who;
  -- La persona tiene que haber aceptado términos y permitido la cámara.
  if tgt.terms_accepted_at is null or not tgt.camera_consent then
    raise exception 'Esa persona no ha activado los check-in de cámara';
  end if;
  -- Límite: 2 por persona y día (zona del servidor; suficiente para el tope).
  -- Cualquier petición de hoy cuenta (una cancelada antes de contestar también
  -- hizo sonar el móvil), para que no se pueda hacer sonar en bucle.
  select count(*) into usados from camera_requests
    where requester = me and target = who and created_at::date = now()::date;
  if usados >= 2 then
    raise exception 'Ya has pedido 2 check-in a esta persona hoy. Inténtalo mañana.';
  end if;
  -- No dejar dos llamadas sonando a la vez a la misma persona.
  select count(*) into activa from camera_requests
    where target = who and status in ('ringing','accepted') and created_at > now() - interval '15 minutes';
  if activa > 0 then
    raise exception 'Esa persona ya tiene un check-in en curso';
  end if;
  insert into camera_requests (circle_id, requester, target)
  values (c, me, who) returning * into req;
  return req;
end $$;

-- Responder (aceptar / rechazar) — solo la persona objetivo.
create or replace function public.answer_camera(req uuid, accept boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  update camera_requests
     set status = case when accept then 'accepted' else 'declined' end,
         answered_at = now()
   where id = req and target = auth.uid() and status = 'ringing';
end $$;

-- Terminar (colgar) — cualquiera de los dos.
create or replace function public.end_camera(req uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update camera_requests
     set status = case when status = 'ringing' then 'cancelled' else 'ended' end,
         ended_at = now()
   where id = req and (requester = auth.uid() or target = auth.uid())
     and status in ('ringing','accepted');
end $$;

-- ---------- Avisos (push) --------------------------------------------
create or replace function public.notify_camera()
returns trigger language plpgsql security definer set search_path = public as $$
declare quien text;
begin
  if tg_op = 'INSERT' and new.status = 'ringing' then
    select name into quien from profiles where id = new.requester;
    perform push_circle(new.circle_id, new.requester, 'camera',
      '📹 ' || coalesce(quien,'Alguien') || ' quiere ver que estás bien',
      'Check-in de cámara. Abre la app para aceptar o rechazar.', 'sos');
  elsif tg_op = 'UPDATE' and new.status = 'missed' then
    select name into quien from profiles where id = new.target;
    perform push_circle(new.circle_id, new.target, 'camera',
      '📹 ' || coalesce(quien,'Esa persona') || ' no contestó al check-in',
      'No respondió a tu petición de cámara. Mira dónde está o llámale.', 'sos');
  end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists camera_notify_ins on public.camera_requests;
create trigger camera_notify_ins after insert on public.camera_requests
  for each row execute function public.notify_camera();
drop trigger if exists camera_notify_upd on public.camera_requests;
create trigger camera_notify_upd after update of status on public.camera_requests
  for each row execute function public.notify_camera();

-- Las que suenan más de 1 min sin respuesta pasan a "no contestó".
create or replace function public.expire_camera_requests()
returns void language plpgsql security definer set search_path = public as $$
begin
  update camera_requests set status = 'missed', ended_at = now()
   where status = 'ringing' and created_at < now() - interval '60 seconds';
  -- Las aceptadas se cortan solas a los 10 minutos (tope de seguridad).
  update camera_requests set status = 'ended', ended_at = now()
   where status = 'accepted' and answered_at < now() - interval '10 minutes';
end $$;

do $$ begin
  perform cron.unschedule('radar-camera-expire') where exists (select 1 from cron.job where jobname = 'radar-camera-expire');
  perform cron.schedule('radar-camera-expire', '* * * * *', 'select public.expire_camera_requests()');
end $$;

-- Marcar términos aceptados (desde la app).
create or replace function public.accept_terms(version int)
returns void language plpgsql security definer set search_path = public as $$
begin
  update profiles set terms_accepted_at = now(), terms_version = version where id = auth.uid();
end $$;
