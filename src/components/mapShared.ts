// Tipos y HTML del mapa (Leaflet), compartidos por la versión móvil (WebView) y la web (iframe).
export type MapPerson = {
  id: string;
  name: string;
  initials: string;
  color: string;
  lat: number;
  lng: number;
  accuracy: number | null;
  me: boolean;
  stale: boolean;
  sos: boolean;
  /** Burbuja: radio en metros de la zona aproximada (sin punto exacto). */
  bubble?: number | null;
  driving?: boolean;
  selected?: boolean;
  /** Foto de perfil para la burbuja del mapa (como Life360). */
  photo?: string | null;
};
export type MapPlace = { id: string; name: string; lat: number; lng: number; radius: number };
/** Recorrido dibujado (historial o trayecto en coche). */
export type MapRoute = {
  points: [number, number][];
  color: string;
  key: string;
  /** Paradas numeradas del día (historial tipo Life360). */
  stops?: { lat: number; lng: number; n: number; home?: boolean; saved?: boolean }[];
  /** Reproducción: índice del último punto ya recorrido (el resto se ve tenue). */
  cut?: number;
} | null;
export type RadarMapHandle = { focus: (lat: number, lng: number, zoom?: number) => void; fitAll: () => void };

export const MAP_HTML = `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin=""/>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin=""></script>
<style>
html,body,#map{height:100%;margin:0;background:#EDEDF2;font-family:-apple-system,"Segoe UI",Roboto,sans-serif}
.p{position:relative;width:60px;height:74px;transition:transform .15s ease}
.p .av{position:relative;width:46px;height:46px;margin:0 auto;border-radius:50%;border:3px solid #fff;overflow:hidden;
  box-shadow:0 4px 12px rgba(20,10,60,.28),0 1px 3px rgba(0,0,0,.2);
  display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:16px;letter-spacing:-.3px}
.p .av img{width:100%;height:100%;object-fit:cover;display:block}
.p .t{position:absolute;left:50%;top:46px;transform:translateX(-50%);width:0;height:0;
  border-left:6px solid transparent;border-right:6px solid transparent;border-top:8px solid #fff;filter:drop-shadow(0 2px 1px rgba(20,10,60,.2))}
.p .nm{position:absolute;left:50%;top:56px;transform:translateX(-50%);background:#fff;color:#15162B;
  font-weight:700;font-size:11px;padding:2px 8px;border-radius:999px;white-space:nowrap;
  box-shadow:0 2px 6px rgba(20,10,60,.18);max-width:120px;overflow:hidden;text-overflow:ellipsis}
.p.me .av{border-color:#6C4CF1}
.p.me .nm{background:#6C4CF1;color:#fff}
.p.sel{transform:scale(1.12)}
.p.sel .av{box-shadow:0 0 0 4px rgba(108,76,241,.25),0 6px 16px rgba(20,10,60,.3)}
.p.stale .av{filter:grayscale(.65);opacity:.8}
.p .dr{position:absolute;right:-4px;top:-4px;background:#fff;border-radius:50%;width:22px;height:22px;
  font-size:12px;line-height:22px;text-align:center;box-shadow:0 2px 5px rgba(20,10,60,.3)}
.p.bub .av{opacity:.9}
.p.sos .av{border-color:#F0384B}
.p.sos .pulse{position:absolute;left:50%;top:23px;transform:translate(-50%,-50%);width:46px;height:46px;border-radius:50%;
  background:rgba(240,56,75,.5);animation:pulse 1.4s infinite;z-index:-1}
@keyframes pulse{0%{transform:translate(-50%,-50%) scale(1);opacity:.6}100%{transform:translate(-50%,-50%) scale(2.6);opacity:0}}
.pl{display:flex;align-items:center;gap:4px;font-weight:700;font-size:11.5px;color:#4A3BA8;background:rgba(255,255,255,.96);
  border-radius:999px;padding:4px 9px 4px 6px;box-shadow:0 2px 8px rgba(20,10,60,.16);white-space:nowrap;
  transform:translate(-50%,24px)}
.pl .pin{width:16px;height:16px;border-radius:50%;background:#ECE8FE;display:flex;align-items:center;justify-content:center;font-size:9px}
.stp{width:24px;height:24px;border-radius:50%;background:#fff;border:3px solid var(--c);color:#15162B;font-weight:800;font-size:11px;
  display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(20,10,60,.25);box-sizing:border-box}
.stp.h{background:var(--c);color:#fff}
.leaflet-control-attribution{font-size:8px;opacity:.6}
/* Suaviza el mapa de calles para un look moderno y limpio, tipo Life360 (no recargado). En satélite no se aplica. */
body:not(.sat) .leaflet-tile-pane{filter:saturate(.82) brightness(1.04) contrast(.96)}
/* Selector de tipo de mapa (Mapa / Satélite), como Life360 */
.mtypes{position:absolute;left:10px;top:118px;z-index:1000;display:flex;background:#fff;border-radius:999px;padding:3px;gap:2px;box-shadow:0 2px 10px rgba(20,10,60,.22)}
.mtypes button{border:0;background:transparent;font-family:inherit;font-weight:700;font-size:12px;color:#6b6980;padding:7px 13px;border-radius:999px;cursor:pointer;-webkit-tap-highlight-color:transparent}
.mtypes button.on{background:#6C4CF1;color:#fff;box-shadow:0 2px 6px rgba(108,76,241,.4)}
</style></head><body><div id="map"></div>
<div class="mtypes" id="mtypes"><button data-t="map" class="on">Mapa</button><button data-t="sat">Satélite</button></div>
<script>
var map=L.map('map',{zoomControl:false,attributionControl:true,zoomSnap:.25}).setView([40.4168,-3.7038],5);
// Capas base: calles (Esri World Street Map) y satélite (Esri World Imagery + etiquetas), sin claves ni tokens.
var streets=L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',{maxZoom:18,attribution:'© Esri'}).addTo(map);
var sat=L.layerGroup([
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:19,attribution:'© Esri'}),
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',{maxZoom:19})
]);
(function(){var d=document.getElementById('mtypes');
  L.DomEvent.disableClickPropagation(d);L.DomEvent.disableScrollPropagation(d);
  d.onclick=function(e){var b=e.target.closest('button');if(b)setType(b.getAttribute('data-t'))};
})();
function setType(t){
  if(t==='sat'){map.removeLayer(streets);sat.addTo(map);document.body.classList.add('sat');}
  else{map.removeLayer(sat);streets.addTo(map);document.body.classList.remove('sat');}
  var bs=document.querySelectorAll('.mtypes button');for(var i=0;i<bs.length;i++){bs[i].classList.toggle('on',bs[i].getAttribute('data-t')===t);}
}
var people={},acc={},places={},fitted=false,route=null,routeKey='',routeLine=null,routePlayed=null;
// Encuadre: cuánto espacio dejar libre arriba (cabecera) y abajo (panel).
// top/bottom en px, o fracción de la altura si es <=1. Cada pantalla lo ajusta.
var fitPad={top:60,bottom:60};
function hex(c){return /^#[0-9A-Fa-f]{3,8}$/.test(String(c))?c:'#6C4CF1'}
function esc(s){return String(s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function send(o){var s=JSON.stringify(o);if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(s);else if(window.parent!==window)window.parent.postMessage({radar:s},'*')}
window.addEventListener('message',function(e){var m=e.data;if(!m||!m.radarCmd)return;if(m.radarCmd==='update')window.update(m.arg);else if(m.radarCmd==='fit')window.fitAll();else if(m.radarCmd==='focus')window.focusOn(m.arg[0],m.arg[1],m.arg[2]);});
function icon(p){
  var cls='p'+(p.me?' me':'')+(p.stale?' stale':'')+(p.sos?' sos':'')+(p.bubble?' bub':'')+(p.selected?' sel':'');
  var badge=p.driving?'<div class="dr">🚗</div>':(p.bubble?'<div class="dr">🫧</div>':'');
  var pulse=p.sos?'<div class="pulse"></div>':'';
  var first=esc(p.name.split(' ')[0]);
  var inner=p.photo?'<img src="'+esc(p.photo)+'"/>':esc(p.initials);
  return L.divIcon({className:'',iconSize:[60,74],iconAnchor:[30,54],
    html:'<div class="'+cls+'">'+pulse+'<div class="av" style="background:'+hex(p.color)+'">'+inner+'</div><div class="t"></div>'+badge+'<div class="nm">'+first+'</div></div>'});
}
window.update=function(d){
  if(d.fitPad){fitPad=d.fitPad;
    // Coloca el selector Mapa/Satélite justo bajo la cabecera, encima de los marcadores.
    var mt=document.getElementById('mtypes');
    if(mt){var y=map.getSize().y;var ft=fitPad.top<=1?y*fitPad.top:fitPad.top;mt.style.top=Math.max(8,Math.round(ft-56))+'px';}
  }
  var seen={};
  d.people.forEach(function(p){
    seen[p.id]=1;
    if(people[p.id]){people[p.id].setLatLng([p.lat,p.lng]);people[p.id].setIcon(icon(p));}
    else{people[p.id]=L.marker([p.lat,p.lng],{icon:icon(p),zIndexOffset:p.me?500:1000}).addTo(map)
      .on('click',function(){send({type:'person',id:p.id})});}
    var rad=p.bubble?p.bubble:(p.accuracy&&p.accuracy<1000?p.accuracy:0);
    if(acc[p.id]){map.removeLayer(acc[p.id]);delete acc[p.id]}
    if(rad){acc[p.id]=L.circle([p.lat,p.lng],p.bubble?{radius:rad,color:p.color,weight:2,dashArray:'6 6',fillOpacity:.18,interactive:false}
      :{radius:rad,color:p.color,weight:0,fillOpacity:.12,interactive:false}).addTo(map);}
  });
  Object.keys(people).forEach(function(id){if(!seen[id]){map.removeLayer(people[id]);delete people[id];
    if(acc[id]){map.removeLayer(acc[id]);delete acc[id]}}});
  var seenP={};
  d.places.forEach(function(p){
    seenP[p.id]=1;
    if(places[p.id]){places[p.id].c.remove();places[p.id].l.remove();}
    var c=L.circle([p.lat,p.lng],{radius:p.radius,color:'#6C4CF1',weight:1.5,fillColor:'#6C4CF1',fillOpacity:.08}).addTo(map)
      .on('click',function(){send({type:'place',id:p.id})});
    var l=L.marker([p.lat,p.lng],{interactive:false,icon:L.divIcon({className:'',iconSize:null,
      html:'<div class="pl"><span class="pin">🏠</span>'+esc(p.name)+'</div>'})}).addTo(map);
    places[p.id]={c:c,l:l};
  });
  Object.keys(places).forEach(function(id){if(!seenP[id]){places[id].c.remove();places[id].l.remove();delete places[id]}});
  var rk=d.route?d.route.key:'';
  if(rk!==routeKey){routeKey=rk;
    if(route){route.forEach(function(x){map.removeLayer(x)});route=null;routeLine=null;routePlayed=null}
    if(d.route&&d.route.points.length){
      var pts=d.route.points;
      var line=L.polyline(pts,{color:d.route.color,weight:5,opacity:.85,lineJoin:'round'}).addTo(map);
      routeLine=line;routePlayed=null;route=[line];
      if(d.route.stops&&d.route.stops.length){
        d.route.stops.forEach(function(s){
          route.push(L.marker([s.lat,s.lng],{interactive:false,zIndexOffset:-100,icon:L.divIcon({className:'',iconSize:[24,24],iconAnchor:[12,12],
            html:'<div class="stp'+(s.home||s.saved?' h':'')+'" style="--c:'+hex(d.route.color)+'">'+(s.home?'🏠':s.saved?'★':s.n)+'</div>'})}).addTo(map));
        });
      }else{
        route.push(L.circleMarker(pts[0],{radius:7,color:'#fff',weight:3,fillColor:'#12B886',fillOpacity:1}).addTo(map));
        route.push(L.circleMarker(pts[pts.length-1],{radius:7,color:'#fff',weight:3,fillColor:'#F0384B',fillOpacity:1}).addTo(map));
      }
      if(pts.length>1){var pd=pads();map.fitBounds(line.getBounds(),{paddingTopLeft:[30,pd[0]],paddingBottomRight:[30,pd[1]],maxZoom:16});}else map.setView(pts[0],15);
      fitted=true;
    }
  }
  // Reproducción: tramo recorrido en color fuerte, el resto tenue.
  if(routeLine&&d.route&&typeof d.route.cut==='number'){
    var played=d.route.points.slice(0,d.route.cut+1);
    if(d.people.length){var pp=d.people[0];played.push([pp.lat,pp.lng]);}
    if(!routePlayed){routePlayed=L.polyline(played,{color:d.route.color,weight:6,opacity:1,lineJoin:'round'}).addTo(map);route.push(routePlayed);}
    else routePlayed.setLatLngs(played);
    routeLine.setStyle({opacity:.3});
  }else if(routeLine){routeLine.setStyle({opacity:.85});if(routePlayed){routePlayed.setLatLngs([]);}}
  if(!fitted&&d.people.length){fitted=true;window.fitAll();}
};
// Devuelve [top,bottom] en px, respetando fitPad y sin pasarse del tamaño del mapa.
function pads(){
  var y=map.getSize().y;
  var top=fitPad.top<=1?y*fitPad.top:fitPad.top;
  var bot=fitPad.bottom<=1?y*fitPad.bottom:fitPad.bottom;
  top=Math.min(top,y*0.45);bot=Math.min(bot,y-top-50);if(bot<20)bot=20;
  return[Math.round(top),Math.round(bot)];
}
// Recoloca un punto para que caiga en la franja visible (entre cabecera y panel).
function offsetLatLng(lat,lng,z){
  var p=pads();var pt=map.project([lat,lng],z);pt.y+=(p[1]-p[0])/2;
  var c=map.unproject(pt,z);return[c.lat,c.lng];
}
window.fitAll=function(){
  var pts=Object.keys(people).map(function(id){return people[id].getLatLng()});
  if(!pts.length)return;
  if(pts.length===1){var c=offsetLatLng(pts[0].lat,pts[0].lng,15);map.setView(c,15);}
  else{var p=pads();map.fitBounds(L.latLngBounds(pts),{paddingTopLeft:[38,p[0]],paddingBottomRight:[38,p[1]],maxZoom:16});}
};
window.focusOn=function(lat,lng,z){z=z||16;var c=offsetLatLng(lat,lng,z);map.flyTo([c[0],c[1]],z,{duration:.6})};
send({type:'ready'});
</script></body></html>`;
