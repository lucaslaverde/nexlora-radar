#!/usr/bin/env bash
# Prueba local de supabase/v6.sql (Postgres de pruebas, NUNCA Supabase).
# Antes: PGHOST=/tmp/pgtest bash supabase/tests/load_local.sh
P="psql -X -q -t -A -h ${PGHOST:-/tmp/pgtest} -p ${PGPORT:-5499} -U postgres -d radar"
A=11111111-1111-1111-1111-111111111111; B=22222222-2222-2222-2222-222222222222; C=33333333-3333-3333-3333-333333333333; D=44444444-4444-4444-4444-444444444444
$P -c "insert into auth.users(id,email) values ('$A','ana@x.co'),('$B','beto@x.co'),('$C','caro@x.co'),('$D','dani@x.co') on conflict do nothing"
as() { local u=$1; shift; $P -c "set role authenticated; set request.jwt.claim.sub='$u'; $*" 2>&1 | grep -v -e '^SET$' -e '^CONTEXT' -e '^$' | tail -1; }
fail=0; ok() { if [ "$2" = "$3" ]; then echo "OK   $1"; else echo "FAIL $1 (esperado [$3], salió [$2])"; fail=1; fi; }
has() { case "$2" in *"$3"*) echo "OK   $1";; *) echo "FAIL $1 (esperado que contenga [$3], salió [$2])"; fail=1;; esac; }
CID=$(as $A "select id from create_circle('Familia');"); CODE=$($P -c "select invite_code from circles where id='$CID'")
ok "código de 6 caracteres seguros" "$(echo -n "$CODE" | grep -cE '^[A-HJ-NP-Z2-9]{6}$')" "1"
ok "código caduca en 7 días" "$($P -c "select (invite_expires_at between now()+interval '6 days 23 hours' and now()+interval '7 days 1 hour') from circles where id='$CID'")" "t"
as $B "select id from join_circle('$CODE');" >/dev/null
as $B "select id from join_circle('$CODE');" >/dev/null
ok "unirse dos veces = un solo aviso 'se unió'" "$($P -c "select count(*) from events where circle_id='$CID' and type='joined'")" "1"
ok "código incorrecto devuelve vacío" "$(as $C "select coalesce(id::text,'NULL') from join_circle('ZZZZZZ');")" "NULL"
for i in $(seq 1 9); do as $C "select join_circle('ZZZZZZ');" >/dev/null; done
has "11º intento fallido bloqueado" "$(as $C "select join_circle('$CODE');")" "Demasiados intentos"
ok "C sigue fuera tras el bloqueo" "$($P -c "select count(*) from circle_members where user_id='$C'")" "0"
$P -c "update circles set invite_expires_at = now() - interval '1 minute' where id='$CID'"
ok "código caducado no deja entrar" "$(as $D "select coalesce(id::text,'NULL') from join_circle('$CODE');")" "NULL"
NEW=$(as $A "select rotate_invite_code('$CID');")
ok "código nuevo vuelve a funcionar" "$(as $D "select (id is not null) from join_circle('$NEW');")" "t"
echo "== cámara: push solo a la persona"
as $B "update profiles set camera_consent=true where id='$B'; select accept_terms(1);" >/dev/null
for u in $A $B $D; do $P -c "insert into push_tokens(user_id,token) values ('$u','tok-$u') on conflict (user_id) do update set token=excluded.token"; done
$P -c "truncate net.log"
RID=$(as $A "select id from request_camera('$CID','$B');")
ok "push de 'quiere verte' solo a B" "$($P -c "select string_agg(e->>'to', ',') from net.log, jsonb_array_elements(body) e")" "tok-$B"
$P -c "truncate net.log"; $P -c "update camera_requests set created_at = now() - interval '2 minutes' where id='$RID'"; $P -c "select expire_camera_requests()"
ok "push de 'no contestó' solo a A" "$($P -c "select string_agg(e->>'to', ',') from net.log, jsonb_array_elements(body) e")" "tok-$A"
echo "== trayectos en pausa"
$P -c "insert into trips(user_id, started_at, ended_at) values ('$B', now()-interval '1 hour', now())"
ok "A ve el trayecto de B" "$(as $A "select count(*) from trips where user_id='$B';")" "1"
as $B "update profiles set sharing=false where id='$B';" >/dev/null
ok "B en pausa: A ya no ve su trayecto" "$(as $A "select count(*) from trips where user_id='$B';")" "0"
ok "B sí ve el suyo" "$(as $B "select count(*) from trips where user_id='$B';")" "1"
echo "== avisos falsos"
has "B no puede fingir 'no llegó'" "$(as $B "insert into events(circle_id,user_id,type) values ('$CID','$B','no_show');")" "row-level security"
has "B no puede fingir 'se unió'" "$(as $B "insert into events(circle_id,user_id,type) values ('$CID','$B','joined');")" "row-level security"
ok "B sí puede mandar SOS" "$(as $B "insert into events(circle_id,user_id,type) values ('$CID','$B','sos') returning 'ok';")" "ok"
ok "nudge (servidor) sigue funcionando" "$(as $A "select nudge_member('$CID','$B'); select 'ok';")" "ok"
echo "== administradores"
has "B (miembro) no puede hacerse admin" "$(as $B "select set_member_role('$CID','$B','admin');")" "Solo un administrador"
has "A no puede quitarse el último admin" "$(as $A "select set_member_role('$CID','$A','member');")" "al menos un administrador"
has "A no se expulsa a sí mismo" "$(as $A "select remove_member('$CID','$A');")" "Salir"
as $A "delete from circle_members where circle_id='$CID' and user_id='$A';" >/dev/null
ok "al salir el único admin, B (más antiguo) pasa a admin" "$($P -c "select role from circle_members where circle_id='$CID' and user_id='$B'")" "admin"
as $B "select remove_member('$CID','$D');" >/dev/null; as $B "delete from circle_members where circle_id='$CID' and user_id='$B';" >/dev/null
ok "círculo vacío se borra" "$($P -c "select count(*) from circles where id='$CID'")" "0"
echo "== borrar la cuenta de quien creó el círculo"
CID3=$(as $A "select id from create_circle('Casa');"); as $B "select id from join_circle('$($P -c "select invite_code from circles where id='$CID3'")');" >/dev/null
$P -c "delete from auth.users where id='$A'"
ok "el círculo sigue para los demás" "$($P -c "select count(*) from circles where id='$CID3'")" "1"
ok "y B pasa a administrador" "$($P -c "select role from circle_members where circle_id='$CID3' and user_id='$B'")" "admin"
$P -c "insert into auth.users(id,email) values ('$A','ana@x.co') on conflict do nothing"
echo "== validaciones"
has "color con CSS inyectado" "$(as $A "update profiles set color='red;background:url(x)' where id='$A';")" "profiles_color_hex"
has "coordenadas imposibles" "$(as $A "insert into locations(user_id,lat,lng) values ('$A',999,0);")" "locations_coords"
echo "== limpieza"
$P -c "insert into location_history(user_id,lat,lng,recorded_at) values ('$A',1,1,now()-interval '40 days'),('$A',1,1,now())"
$P -c "select trim_old_data()"
ok "limpieza diaria borra historial de >30 días" "$($P -c "select count(*) from location_history where user_id='$A'")" "1"
has "la app no puede llamar a trim_old_data" "$(as $A "select trim_old_data();")" "permission denied"
ok "tarea diaria programada" "$($P -c "select count(*) from cron.job where jobname='radar-trim'")" "1"
echo "== envíos con retraso (sin conexión)"
CID2=$(as $A "select id from create_circle('Prueba');")
ok "aviso guardado sin red hace 2 h se acepta" "$(as $A "insert into events(circle_id,user_id,type,created_at) values ('$CID2','$A','arrive',now()-interval '2 hours') returning 'ok';")" "ok"
has "aviso con fecha de hace 3 días se rechaza" "$(as $A "insert into events(circle_id,user_id,type,created_at) values ('$CID2','$A','arrive',now()-interval '3 days');")" "row-level security"
has "aviso con fecha futura se rechaza" "$(as $A "insert into events(circle_id,user_id,type,created_at) values ('$CID2','$A','sos',now()+interval '1 day');")" "row-level security"
ok "punto de historial de hace 1 h se acepta" "$(as $A "insert into location_history(user_id,lat,lng,recorded_at) values ('$A',1,1,now()-interval '1 hour') returning 'ok';")" "ok"
exit $fail
