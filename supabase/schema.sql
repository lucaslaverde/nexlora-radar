-- =====================================================================
-- Nexlora Radar — esquema completo de Supabase
-- Pegar entero en: Supabase > SQL Editor > New query > Run
-- Se puede ejecutar varias veces sin romper nada.
-- =====================================================================

create extension if not exists pg_net;

-- ---------- Tablas ----------------------------------------------------

create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  name        text not null default 'Sin nombre',
  color       text not null default '#6C5CE7',
  push_token  text,
  sharing     boolean not null default true,   -- false = ubicación en pausa
  updated_at  timestamptz not null default now()
);

create table if not exists public.circles (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  invite_code  text not null unique,
  created_by   uuid not null references auth.users(id) on delete cascade,
  created_at   timestamptz not null default now()
);

create table if not exists public.circle_members (
  circle_id  uuid not null references public.circles(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       text not null default 'member' check (role in ('admin','member')),
  joined_at  timestamptz not null default now(),
  primary key (circle_id, user_id)
);

-- Última ubicación conocida (una fila por persona)
create table if not exists public.locations (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  lat          double precision not null,
  lng          double precision not null,
  accuracy     double precision,
  speed        double precision,
  battery      real,             -- 0..1
  is_charging  boolean,
  updated_at   timestamptz not null default now()
);

-- Historial de recorridos (se borra solo a los 7 días)
create table if not exists public.location_history (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references auth.users(id) on delete cascade,
  lat          double precision not null,
  lng          double precision not null,
  recorded_at  timestamptz not null default now()
);
create index if not exists location_history_user_time on public.location_history (user_id, recorded_at desc);

create table if not exists public.places (
  id          uuid primary key default gen_random_uuid(),
  circle_id   uuid not null references public.circles(id) on delete cascade,
  name        text not null,
  lat         double precision not null,
  lng         double precision not null,
  radius_m    integer not null default 150 check (radius_m between 50 and 2000),
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now()
);

-- Eventos: llegadas, salidas, SOS, "llegué bien", batería baja
create table if not exists public.events (
  id          bigint generated always as identity primary key,
  circle_id   uuid not null references public.circles(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  type        text not null check (type in ('arrive','leave','sos','checkin','low_battery','joined')),
  place_id    uuid references public.places(id) on delete set null,
  place_name  text,
  lat         double precision,
  lng         double precision,
  message     text,
  created_at  timestamptz not null default now()
);
create index if not exists events_circle_time on public.events (circle_id, created_at desc);

-- ---------- Funciones de ayuda (security definer evita recursión RLS) --

create or replace function public.is_circle_member(c uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from circle_members where circle_id = c and user_id = auth.uid());
$$;

create or replace function public.shares_circle(other uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from circle_members a
    join circle_members b on a.circle_id = b.circle_id
    where a.user_id = auth.uid() and b.user_id = other
  );
$$;

create or replace function public.is_sharing(u uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select sharing from profiles where id = u), true);
$$;

-- Perfil automático al registrarse
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  palette text[] := array['#6C5CE7','#00B894','#E17055','#0984E3','#E84393','#FDCB6E','#00CEC9','#D63031'];
begin
  insert into profiles (id, name, color)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data->>'name',''), split_part(new.email,'@',1)),
    palette[1 + floor(random()*array_length(palette,1))::int]
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Código de invitación de 6 caracteres sin letras confusas (0/O, 1/I/L)
create or replace function public.new_invite_code()
returns text language plpgsql volatile as $$
declare
  chars text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  result text := '';
begin
  for i in 1..6 loop
    result := result || substr(chars, 1 + floor(random() * length(chars))::int, 1);
  end loop;
  return result;
end $$;

-- Crear círculo (con código de invitación de 6 caracteres)
create or replace function public.create_circle(circle_name text)
returns public.circles language plpgsql security definer set search_path = public as $$
declare
  c circles;
  code text;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  loop
    code := new_invite_code();
    exit when length(code) = 6 and not exists (select 1 from circles where invite_code = code);
  end loop;
  insert into circles (name, invite_code, created_by)
  values (coalesce(nullif(trim(circle_name),''),'Mi círculo'), code, auth.uid())
  returning * into c;
  insert into circle_members (circle_id, user_id, role) values (c.id, auth.uid(), 'admin');
  return c;
end $$;

-- Unirse con código
create or replace function public.join_circle(code text)
returns public.circles language plpgsql security definer set search_path = public as $$
declare
  c circles;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  select * into c from circles where invite_code = upper(trim(code));
  if c.id is null then raise exception 'Código no válido'; end if;
  insert into circle_members (circle_id, user_id) values (c.id, auth.uid())
  on conflict do nothing;
  insert into events (circle_id, user_id, type) values (c.id, auth.uid(), 'joined');
  return c;
end $$;

-- Generar un código nuevo (solo admin) si el anterior se filtró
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
  update circles set invite_code = code where id = c;
  return code;
end $$;

-- Expulsar a alguien (solo admin)
create or replace function public.remove_member(c uuid, member uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from circle_members where circle_id = c and user_id = auth.uid() and role = 'admin') then
    raise exception 'Solo un administrador puede expulsar';
  end if;
  delete from circle_members where circle_id = c and user_id = member;
end $$;

-- Borrar mi cuenta y todos mis datos
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public, auth as $$
begin
  delete from auth.users where id = auth.uid();
end $$;

-- ---------- Seguridad (RLS) ------------------------------------------

alter table public.profiles          enable row level security;
alter table public.circles           enable row level security;
alter table public.circle_members    enable row level security;
alter table public.locations         enable row level security;
alter table public.location_history  enable row level security;
alter table public.places            enable row level security;
alter table public.events            enable row level security;

do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public'
    and tablename in ('profiles','circles','circle_members','locations','location_history','places','events')
  loop execute format('drop policy %I on public.%I', r.policyname, r.tablename); end loop;
end $$;

-- profiles: me veo yo y quien comparte círculo conmigo; solo yo me edito
create policy profiles_select on public.profiles for select using (id = auth.uid() or shares_circle(id));
create policy profiles_update on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());
create policy profiles_insert on public.profiles for insert with check (id = auth.uid());

-- circles: solo miembros; los crea la función create_circle
create policy circles_select on public.circles for select using (is_circle_member(id));
create policy circles_update on public.circles for update using (
  exists (select 1 from circle_members m where m.circle_id = circles.id and m.user_id = auth.uid() and m.role = 'admin'));

-- circle_members: ver los de mis círculos; salir yo mismo
create policy members_select on public.circle_members for select using (is_circle_member(circle_id));
create policy members_delete_self on public.circle_members for delete using (user_id = auth.uid());

-- locations: solo si compartimos círculo Y la persona no está en pausa
create policy locations_select on public.locations for select
  using (user_id = auth.uid() or (shares_circle(user_id) and is_sharing(user_id)));
create policy locations_insert on public.locations for insert with check (user_id = auth.uid());
create policy locations_update on public.locations for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy locations_delete on public.locations for delete using (user_id = auth.uid());

create policy history_select on public.location_history for select
  using (user_id = auth.uid() or (shares_circle(user_id) and is_sharing(user_id)));
create policy history_insert on public.location_history for insert with check (user_id = auth.uid());
create policy history_delete on public.location_history for delete using (user_id = auth.uid());

create policy places_all on public.places for all
  using (is_circle_member(circle_id)) with check (is_circle_member(circle_id));

create policy events_select on public.events for select using (is_circle_member(circle_id));
create policy events_insert on public.events for insert
  with check (user_id = auth.uid() and is_circle_member(circle_id));

-- ---------- Tiempo real ----------------------------------------------

do $$ declare t text; begin
  foreach t in array array['locations','events','places','circle_members','profiles'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname='public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ---------- Notificaciones push (Expo) al crear un evento -----------
-- Se envían desde la base de datos, así llegan aunque el móvil
-- que generó el evento esté en segundo plano.

create or replace function public.notify_event()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  who text;
  title text;
  body text;
  msgs jsonb;
begin
  select name into who from profiles where id = new.user_id;
  who := coalesce(who, 'Alguien');

  if new.type = 'sos' then
    title := '🚨 SOS de ' || who;
    body  := coalesce(new.message, who || ' necesita ayuda. Abre la app para ver dónde está.');
  elsif new.type = 'arrive' then
    title := who || ' llegó a ' || coalesce(new.place_name,'un lugar');
    body  := 'Toca para ver el mapa';
  elsif new.type = 'leave' then
    title := who || ' salió de ' || coalesce(new.place_name,'un lugar');
    body  := 'Toca para ver el mapa';
  elsif new.type = 'checkin' then
    title := '✅ ' || who || ' está bien';
    body  := coalesce(new.message, 'Ha enviado un "Estoy bien"');
  elsif new.type = 'low_battery' then
    title := '🔋 ' || who || ' tiene poca batería';
    body  := coalesce(new.message, 'Puede que deje de compartir ubicación pronto');
  elsif new.type = 'joined' then
    title := who || ' se unió al círculo';
    body  := 'Ya podéis veros en el mapa';
  else
    return new;
  end if;

  select jsonb_agg(jsonb_build_object(
           'to', p.push_token,
           'title', title,
           'body', body,
           'sound', 'default',
           'priority', 'high',
           'channelId', case when new.type = 'sos' then 'sos' else 'default' end,
           'data', jsonb_build_object('type', new.type, 'circle_id', new.circle_id, 'user_id', new.user_id)))
    into msgs
  from circle_members m
  join profiles p on p.id = m.user_id
  where m.circle_id = new.circle_id
    and m.user_id <> new.user_id
    and p.push_token is not null;

  if msgs is not null then
    perform net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      body := msgs,
      headers := '{"Content-Type":"application/json","Accept":"application/json"}'::jsonb
    );
  end if;
  return new;
exception when others then
  return new;  -- nunca bloquear el evento por un fallo de notificación
end $$;

drop trigger if exists events_notify on public.events;
create trigger events_notify after insert on public.events
  for each row execute function public.notify_event();

-- ---------- Limpieza del historial (más de 7 días) -------------------

create or replace function public.trim_history()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if random() < 0.02 then
    delete from location_history where recorded_at < now() - interval '7 days';
  end if;
  return null;
end $$;

drop trigger if exists history_trim on public.location_history;
create trigger history_trim after insert on public.location_history
  for each statement execute function public.trim_history();
