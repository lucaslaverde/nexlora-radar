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
};
export type MapPlace = { id: string; name: string; lat: number; lng: number; radius: number };
/** Recorrido dibujado (historial o trayecto en coche). */
export type MapRoute = { points: [number, number][]; color: string; key: string } | null;
export type RadarMapHandle = { focus: (lat: number, lng: number, zoom?: number) => void; fitAll: () => void };

export const MAP_HTML = `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>
html,body,#map{height:100%;margin:0;background:#E8ECF2}
.p{position:relative;width:46px;height:46px}
.p .b{width:42px;height:42px;border-radius:50%;border:3px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,.3);
  display:flex;align-items:center;justify-content:center;color:#fff;font:700 15px -apple-system,Roboto,sans-serif}
.p .t{position:absolute;left:50%;bottom:-7px;transform:translateX(-50%);width:0;height:0;
  border-left:7px solid transparent;border-right:7px solid transparent;border-top:9px solid #fff}
.p.stale .b{filter:grayscale(.7);opacity:.75}
.p .dr{position:absolute;right:-6px;top:-6px;background:#fff;border-radius:50%;width:22px;height:22px;font-size:13px;line-height:22px;text-align:center;box-shadow:0 1px 4px rgba(0,0,0,.25)}
.p.bub .b{opacity:.85}
.p.sos .b{border-color:#E5383B;animation:pulse 1s infinite}
@keyframes pulse{0%{box-shadow:0 0 0 0 rgba(229,56,59,.7)}100%{box-shadow:0 0 0 18px rgba(229,56,59,0)}}
.pl{font:600 12px -apple-system,Roboto,sans-serif;color:#5443D6;background:#fff;border-radius:8px;padding:3px 7px;
  box-shadow:0 1px 4px rgba(0,0,0,.2);white-space:nowrap}
.leaflet-control-attribution{font-size:9px}
</style></head><body><div id="map"></div><script>
var map=L.map('map',{zoomControl:false,attributionControl:true}).setView([40.4168,-3.7038],5);
// CARTO pasó a pedir clave (pinta "API KEY REQUIRED"); OpenStreetMap funciona sin clave.
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
  maxZoom:19,attribution:'© OpenStreetMap'}).addTo(map);
var people={},acc={},places={},fitted=false,route=null,routeKey='';
function esc(s){return String(s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function send(o){var s=JSON.stringify(o);if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(s);else if(window.parent!==window)window.parent.postMessage({radar:s},'*')}
window.addEventListener('message',function(e){var m=e.data;if(!m||!m.radarCmd)return;if(m.radarCmd==='update')window.update(m.arg);else if(m.radarCmd==='fit')window.fitAll();else if(m.radarCmd==='focus')window.focusOn(m.arg[0],m.arg[1],m.arg[2]);});
function icon(p){
  var cls='p'+(p.stale?' stale':'')+(p.sos?' sos':'')+(p.bubble?' bub':'');
  var badge=p.driving?'<div class="dr">🚗</div>':(p.bubble?'<div class="dr">🫧</div>':'');
  return L.divIcon({className:'',iconSize:[46,52],iconAnchor:[23,52],
    html:'<div class="'+cls+'"><div class="b" style="background:'+esc(p.color)+'">'+esc(p.initials)+'</div><div class="t"></div>'+badge+'</div>'});
}
window.update=function(d){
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
    var c=L.circle([p.lat,p.lng],{radius:p.radius,color:'#6C5CE7',weight:2,fillColor:'#6C5CE7',fillOpacity:.1}).addTo(map)
      .on('click',function(){send({type:'place',id:p.id})});
    var l=L.marker([p.lat,p.lng],{interactive:false,icon:L.divIcon({className:'',iconSize:null,
      html:'<div class="pl">🏠 '+esc(p.name)+'</div>'})}).addTo(map);
    places[p.id]={c:c,l:l};
  });
  Object.keys(places).forEach(function(id){if(!seenP[id]){places[id].c.remove();places[id].l.remove();delete places[id]}});
  var rk=d.route?d.route.key:'';
  if(rk!==routeKey){routeKey=rk;
    if(route){route.forEach(function(x){map.removeLayer(x)});route=null}
    if(d.route&&d.route.points.length){
      var pts=d.route.points;
      var line=L.polyline(pts,{color:d.route.color,weight:5,opacity:.85}).addTo(map);
      var a=L.circleMarker(pts[0],{radius:7,color:'#fff',weight:3,fillColor:'#12B886',fillOpacity:1}).addTo(map);
      var b=L.circleMarker(pts[pts.length-1],{radius:7,color:'#fff',weight:3,fillColor:'#E5383B',fillOpacity:1}).addTo(map);
      route=[line,a,b];
      if(pts.length>1)map.fitBounds(line.getBounds(),{padding:[40,40],maxZoom:16});else map.setView(pts[0],15);
      fitted=true;
    }
  }
  if(!fitted&&d.people.length){fitted=true;window.fitAll();}
};
window.fitAll=function(){
  var pts=Object.keys(people).map(function(id){return people[id].getLatLng()});
  if(!pts.length)return;
  if(pts.length===1)map.setView(pts[0],15);else map.fitBounds(L.latLngBounds(pts),{padding:[60,60],maxZoom:16});
};
window.focusOn=function(lat,lng,z){map.flyTo([lat,lng],z||16,{duration:.6})};
send({type:'ready'});
</script></body></html>`;
