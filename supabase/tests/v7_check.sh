#!/usr/bin/env bash
# Prueba local de supabase/v7.sql (Postgres de pruebas, NUNCA Supabase).
# Antes: PGHOST=/tmp/pgtest bash supabase/tests/load_local.sh
P="psql -X -q -t -A -h ${PGHOST:-/tmp/pgtest} -p ${PGPORT:-5499} -U postgres -d radar"
A=aaaaaaaa-1111-1111-1111-111111111111; B=bbbbbbbb-2222-2222-2222-222222222222; C=cccccccc-3333-3333-3333-333333333333
$P -c "insert into auth.users(id,email) values ('$A','ana7@x.co'),('$B','beto7@x.co'),('$C','caro7@x.co') on conflict do nothing"
as() { local u=$1; shift; $P -c "set role authenticated; set request.jwt.claim.sub='$u'; $*" 2>&1 | grep -v -e '^SET$' -e '^CONTEXT' -e '^$' | tail -1; }
anon() { $P -c "set role anon; $*" 2>&1 | grep -v -e '^SET$' -e '^CONTEXT' -e '^$' | tail -1; }
fail=0; ok() { if [ "$2" = "$3" ]; then echo "OK   $1"; else echo "FAIL $1 (esperado [$3], salió [$2])"; fail=1; fi; }
has() { case "$2" in *"$3"*) echo "OK   $1";; *) echo "FAIL $1 (esperado que contenga [$3], salió [$2])"; fail=1;; esac; }
FAM=$(as $A "select id from create_circle('Familia');"); AMI=$(as $A "select id from create_circle('Amigos');")
as $B "select join_circle('$($P -c "select invite_code from circles where id='$FAM'")');" >/dev/null
as $C "select join_circle('$($P -c "select invite_code from circles where id='$AMI'")');" >/dev/null
$P -c "insert into locations(user_id,lat,lng) values ('$A',4.6,-74.1) on conflict (user_id) do update set lat=excluded.lat"
echo "== pausa por círculo"
ok "B (familia) ve a A" "$(as $B "select count(*) from locations where user_id='$A';")" "1"
ok "C (amigos) ve a A" "$(as $C "select count(*) from locations where user_id='$A';")" "1"
as $A "select set_circle_sharing('$AMI', false);" >/dev/null
ok "A pausa Amigos: C ya no lo ve" "$(as $C "select count(*) from locations where user_id='$A';")" "0"
ok "B (familia) lo sigue viendo" "$(as $B "select count(*) from locations where user_id='$A';")" "1"
ok "A se ve a sí mismo" "$(as $A "select count(*) from locations where user_id='$A';")" "1"
has "B no puede pausar por A" "$(as $B "select set_circle_sharing('$AMI', true);")" "No perteneces"
ok "la pausa de A en Amigos sigue" "$($P -c "select sharing from circle_members where circle_id='$AMI' and user_id='$A'")" "f"
as $A "select set_circle_sharing('$AMI', true);" >/dev/null
ok "A reanuda: C lo vuelve a ver" "$(as $C "select count(*) from locations where user_id='$A';")" "1"
echo "== enlace temporal"
has "duración inventada" "$(as $A "select create_share_link(48);")" "Duración no válida"
TOK=$(as $A "select token from create_share_link(1, 'Taxi');")
ok "token largo (36 hex)" "$(echo -n "$TOK" | grep -cE '^[0-9a-f]{36}$')" "1"
R=$(anon "select get_shared_location('$TOK');")
has "sin cuenta se ve el punto" "$R" '"status": "ok"'
has "con su nombre" "$R" '"name": "ana7"'
case "$R" in *battery*|*circle*) echo "FAIL el enlace muestra datos de más: $R"; fail=1;; *) echo "OK   el enlace no muestra batería ni círculo";; esac
ok "token inventado" "$(anon "select get_shared_location('000000000000000000000000000000000000')->>'status';")" "invalid"
has "anon no puede listar enlaces" "$(anon "select count(*) from share_links;")" "permission denied"
ok "B no ve los enlaces de A" "$(as $B "select count(*) from share_links;")" "0"
has "B no puede crear enlaces a mano" "$(as $B "insert into share_links(token,user_id,expires_at) values ('x','$B',now()+interval '1 day');")" "permission denied"
as $B "select revoke_share_link('$TOK');" >/dev/null
ok "B no puede cortar el enlace de A" "$(anon "select get_shared_location('$TOK')->>'status';")" "ok"
as $A "update profiles set sharing=false where id='$A';" >/dev/null
ok "A en pausa: el enlace no da coordenadas" "$(anon "select get_shared_location('$TOK')->>'status';")" "paused"
as $A "update profiles set sharing=true where id='$A';" >/dev/null
as $A "select revoke_share_link('$TOK');" >/dev/null
ok "A corta el enlace" "$(anon "select get_shared_location('$TOK')->>'status';")" "expired"
for i in 1 2 3 4 5; do as $A "select create_share_link(1);" >/dev/null; done
has "máximo 5 enlaces activos" "$(as $A "select create_share_link(1);")" "5 enlaces activos"
$P -c "update share_links set expires_at=now()-interval '1 minute' where user_id='$A'"
T2=$($P -c "select token from share_links where user_id='$A' and not revoked limit 1")
ok "enlace caducado" "$(anon "select get_shared_location('$T2')->>'status';")" "expired"
echo "== foto de perfil"
ok "foto propia válida" "$(as $A "update profiles set avatar_url='https://x.supabase.co/storage/v1/object/public/avatars/$A/f.jpg' where id='$A' returning 'ok';")" "ok"
has "foto de otra web" "$(as $A "update profiles set avatar_url='https://evil.example/p.gif' where id='$A';")" "profiles_avatar_url"
has "foto de la carpeta de otro" "$(as $A "update profiles set avatar_url='https://x.supabase.co/storage/v1/object/public/avatars/$B/f.jpg' where id='$A';")" "profiles_avatar_url"
exit $fail
