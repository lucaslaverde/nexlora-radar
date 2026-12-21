-- =====================================================================
-- Nexlora Radar v7: funciones nuevas que acercan (y pasan) a Life360.
-- Ejecutar DESPUÉS de schema.sql, v2, v3, v4, v5 y v6.
-- Se puede ejecutar varias veces sin romper nada y no borra datos de nadie.
--
--  1. Pausa por círculo: dejar de compartir con un círculo (p. ej. amigos)
--     y seguir compartiendo con otro (p. ej. familia).
--  2. Enlace temporal: compartir tu ubicación 1, 4 u 8 horas con alguien
--     que no tiene la app (un enlace que caduca solo y puedes cortar).
--  3. Foto de perfil en el mapa.
--  4. Al borrar la cuenta, la app puede borrar también tus fotos.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------- 1. Pausa por círculo --------------------------------------
alter table public.circle_members add column if not exists sharing boolean not null default true;

-- ¿Puedo ver la ubicación de "other"? Solo si comparte conmigo al menos un
-- círculo en el que NO la tiene en pausa, y no la tiene en pausa del todo.
create or replace function public.sees_location(other uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select other = auth.uid() or (
    coalesce((select sharing from profiles where id = other), true)
    and exists (
      select 1 from circle_members a
      join circle_members b on a.circle_id = b.circle_id
      where a.user_id = auth.uid() and b.user_id = other and b.sharing
    )
  );
$$;
revoke execute on function public.sees_location(uuid) from public, anon;
grant execute on function public.sees_location(uuid) to authenticated;

drop policy if exists locations_select on public.locations;
create policy locations_select on public.locations for select using (sees_location(user_id));
drop policy if exists history_select on public.location_history;
create policy history_select on public.location_history for select using (sees_location(user_id));
drop policy if exists trips_select on public.trips;
create policy trips_select on public.trips for select using (sees_location(user_id));

create or replace function public.set_circle_sharing(c uuid, on_off boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  update circle_members set sharing = on_off where circle_id = c and user_id = auth.uid();
  if not found then raise exception 'No perteneces a este círculo'; end if;
end $$;
revoke execute on function public.set_circle_sharing(uuid, boolean) from public, anon;
grant execute on function public.set_circle_sharing(uuid, boolean) to authenticated;

-- ---------- 2. Enlace temporal para compartir -------------------------
create table if not exists public.share_links (
  token       text primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  label       text check (label is null or char_length(label) <= 60),
  expires_at  timestamptz not null,
  revoked     boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists share_links_user on public.share_links (user_id, created_at desc);
alter table public.share_links enable row level security;
drop policy if exists share_links_own on public.share_links;
-- Cada uno ve y corta solo sus enlaces; se crean con la función de abajo.
create policy share_links_own on public.share_links for select to authenticated using (user_id = auth.uid());
revoke all on table public.share_links from anon;
revoke insert, update, delete on table public.share_links from authenticated;

create or replace function public.create_share_link(hours int, link_label text default null)
returns public.share_links language plpgsql security definer set search_path = public, extensions as $$
declare me uuid := auth.uid(); l share_links;
begin
  if me is null then raise exception 'No autenticado'; end if;
  if hours not in (1, 4, 8) then raise exception 'Duración no válida'; end if;
  if (select count(*) from share_links where user_id = me and not revoked and expires_at > now()) >= 5 then
    raise exception 'Ya tienes 5 enlaces activos. Corta alguno antes de crear otro.';
  end if;
  insert into share_links (token, user_id, label, expires_at)
  values (encode(gen_random_bytes(18), 'hex'), me, left(nullif(trim(link_label), ''), 60), now() + make_interval(hours => hours))
  returning * into l;
  return l;
end $$;
revoke execute on function public.create_share_link(int, text) from public, anon;
grant execute on function public.create_share_link(int, text) to authenticated;

create or replace function public.revoke_share_link(t text)
returns void language plpgsql security definer set search_path = public as $$
begin
  update share_links set revoked = true where token = t and user_id = auth.uid();
end $$;
revoke execute on function public.revoke_share_link(text) from public, anon;
grant execute on function public.revoke_share_link(text) to authenticated;

-- Lo único que ve quien abre el enlace (sin cuenta): nombre, punto y hora.
-- Nada de batería, historial, lugares ni círculo. Si la persona pausó su
-- ubicación o el enlace caducó/se cortó, no devuelve coordenadas.
create or replace function public.get_shared_location(t text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare l share_links; p profiles; loc locations;
begin
  if t is null or char_length(t) <> 36 then return jsonb_build_object('status', 'invalid'); end if;
  select * into l from share_links where token = t;
  if l.token is null then return jsonb_build_object('status', 'invalid'); end if;
  if l.revoked or l.expires_at <= now() then return jsonb_build_object('status', 'expired'); end if;
  select * into p from profiles where id = l.user_id;
  if not coalesce(p.sharing, true) then
    return jsonb_build_object('status', 'paused', 'name', split_part(p.name, ' ', 1), 'expires_at', l.expires_at);
  end if;
  select * into loc from locations where user_id = l.user_id;
  if loc.user_id is null then
    return jsonb_build_object('status', 'nodata', 'name', split_part(p.name, ' ', 1), 'expires_at', l.expires_at);
  end if;
  return jsonb_build_object(
    'status', 'ok',
    'name', split_part(p.name, ' ', 1),
    'color', p.color,
    'lat', loc.lat, 'lng', loc.lng,
    'accuracy', coalesce(loc.bubble_radius_m, loc.accuracy),
    'approximate', loc.bubble_radius_m is not null,
    'updated_at', loc.updated_at,
    'expires_at', l.expires_at);
end $$;
revoke execute on function public.get_shared_location(text) from public;
grant execute on function public.get_shared_location(text) to anon, authenticated;

-- ---------- 3. Foto de perfil -----------------------------------------
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles drop constraint if exists profiles_avatar_url;
alter table public.profiles add constraint profiles_avatar_url check (
  avatar_url is null
  or (char_length(avatar_url) <= 500
      and avatar_url ~ ('^https://[^/]+/storage/v1/object/public/avatars/' || id::text || '/[A-Za-z0-9._-]+$'))
) not valid;

do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('avatars', 'avatars', true, 2097152, array['image/jpeg','image/png','image/webp'])
    on conflict (id) do update set public = true, file_size_limit = 2097152,
      allowed_mime_types = array['image/jpeg','image/png','image/webp'];
    drop policy if exists avatars_upload on storage.objects;
    create policy avatars_upload on storage.objects for insert to authenticated
      with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
    drop policy if exists avatars_delete on storage.objects;
    create policy avatars_delete on storage.objects for delete to authenticated
      using (bucket_id = 'avatars' and owner = auth.uid());
    -- Ver la lista de MIS archivos (para poder borrarlos todos al borrar la cuenta).
    drop policy if exists photos_list_own on storage.objects;
    create policy photos_list_own on storage.objects for select to authenticated
      using (bucket_id in ('chat', 'avatars') and owner = auth.uid());
  end if;
end $$;

-- Limpieza: enlaces caducados de hace más de 7 días.
create or replace function public.trim_old_data()
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from location_history where recorded_at < now() - interval '30 days';
  delete from trips where started_at < now() - interval '90 days';
  delete from messages where created_at < now() - interval '180 days';
  delete from arrival_checks where status <> 'pending' and created_at < now() - interval '30 days';
  delete from camera_requests where created_at < now() - interval '30 days';
  delete from join_attempts where at < now() - interval '1 day';
  delete from share_links where expires_at < now() - interval '7 days';
end $$;
revoke execute on function public.trim_old_data() from public, anon, authenticated;
