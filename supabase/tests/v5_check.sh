#!/usr/bin/env bash
# Prueba local de supabase/v5.sql en un Postgres de pruebas (NO en Supabase).
# Antes: crear la base "radar", cargar tests/stubs_local.sql (imita auth, net y cron
# de Supabase) y luego schema.sql, v2, v3, v4 y v5 sin las líneas "create extension".
P="psql -X -q -t -A -h ${PGHOST:-/tmp/pgtest} -p ${PGPORT:-5499} -U postgres -d radar"
A=11111111-1111-1111-1111-111111111111; B=22222222-2222-2222-2222-222222222222; C=33333333-3333-3333-3333-333333333333
$P -c "insert into auth.users(id,email) values ('$A','ana@x.co'),('$B','beto@x.co'),('$C','caro@x.co') on conflict do nothing"
as() { local u=$1; shift; $P -c "set role authenticated; set request.jwt.claim.sub='$u'; $*" 2>&1 | grep -v '^SET$' | tail -2; }
anon() { $P -c "set role anon; $*" 2>&1 | grep -v '^SET$'| tail -1; }
CID=$(as $A "select id from create_circle('Familia');" | tail -1); CODE=$($P -c "select invite_code from circles where id='$CID'")
as $B "select name from join_circle('$CODE');" >/dev/null
echo "1 circulo $CID"
echo "== tokens push"
as $B "update profiles set push_token='ExponentPushToken[beto]' where id='$B';"
echo "perfil de B tras guardar token (viejo cliente): [$($P -c "select coalesce(push_token,'NULL') from profiles where id='$B'")]"
echo "token en push_tokens: $($P -c "select token from push_tokens where user_id='$B'")"
echo "A intenta leer token de B: [$(as $A "select count(*) from push_tokens where user_id='$B';")] (debe 0)"
echo "B lee su token: [$(as $B "select count(*) from push_tokens;")] (debe 1)"
as $B "insert into push_tokens(user_id, token) values ('$B','ExponentPushToken[beto2]') on conflict (user_id) do update set token=excluded.token;" ; echo "B upsert directo: $($P -c "select token from push_tokens where user_id='$B'")"
echo "A intenta escribir token por B: $(as $A "insert into push_tokens(user_id, token) values ('$B','x');")"
echo "== push al hacer SOS (A manda, B debe recibir)"
$P -c "truncate net.log"
as $A "insert into events(circle_id,user_id,type) values ('$CID','$A','sos');" >/dev/null
echo "push enviados: $($P -c "select body::text from net.log")"
echo "== push_circle desde fuera: $(as $C "select push_circle('$CID', null, 'sos','falso','falso');")"
echo "== check_no_shows desde fuera: $(as $C "select check_no_shows();")"
echo "== camara"
as $B "update profiles set camera_consent=true where id='$B'; select accept_terms(1);" >/dev/null
RID=$(as $A "select id from request_camera('$CID','$B');" | tail -1)
echo "peticion $RID"
echo "A se auto-acepta (debe no cambiar nada): $(as $A "update camera_requests set status='accepted' where id='$RID' returning status;") -> estado $($P -c "select status from camera_requests where id='$RID'")"
as $B "select answer_camera('$RID', true);" >/dev/null; echo "B acepta con la funcion -> $($P -c "select status from camera_requests where id='$RID'")"
as $A "select end_camera('$RID');" >/dev/null; echo "A cuelga -> $($P -c "select status from camera_requests where id='$RID'")"
echo "== anon"
echo "anon lee ubicaciones: $(anon "select count(*) from locations;")"
echo "anon create_circle: $(anon "select create_circle('x');")"
echo "== chat"
echo "texto normal: $(as $A "insert into messages(circle_id,user_id,body) values ('$CID','$A','hola') returning 'ok';")"
echo "texto 2001: $(as $A "insert into messages(circle_id,user_id,body) values ('$CID','$A',repeat('a',2001));")"
echo "vacio: $(as $A "insert into messages(circle_id,user_id,body) values ('$CID','$A','  ');")"
echo "foto propia: $(as $A "insert into messages(circle_id,user_id,image_url) values ('$CID','$A','https://xyz.supabase.co/storage/v1/object/public/chat/$A/f.jpg') returning 'ok';")"
echo "foto externa: $(as $A "insert into messages(circle_id,user_id,image_url) values ('$CID','$A','https://evil.example/pixel.gif');")"
echo "foto de otro: $(as $A "insert into messages(circle_id,user_id,image_url) values ('$CID','$A','https://xyz.supabase.co/storage/v1/object/public/chat/$B/f.jpg');")"
echo "reaccion inventada: $(as $A "insert into messages(circle_id,user_id,body,reactions) values ('$CID','$A','x','{\"$B\":\"x\"}');")"
MID=$($P -c "select id from messages where body='hola'")
as $B "select set_reaction($MID,'❤️');" >/dev/null; echo "reaccion con funcion: $($P -c "select reactions from messages where id=$MID")"
echo "C (fuera) lee chat: $(as $C "select count(*) from messages;")"
echo "== otros"
echo "evento msg 501: $(as $A "insert into events(circle_id,user_id,type,message) values ('$CID','$A','checkin',repeat('a',501));")"
echo "nudge: $(as $A "select nudge_member('$CID','$B');")"
echo "B ve ubicacion de A: $( $P -c "insert into locations(user_id,lat,lng) values ('$A',1,2) on conflict do nothing" ; as $B "select count(*) from locations where user_id='$A';")"
echo "C ve ubicacion de A: $(as $C "select count(*) from locations where user_id='$A';")"
