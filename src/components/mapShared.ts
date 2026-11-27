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
};
export type MapPlace = { id: string; name: string; lat: number; lng: number; radius: number };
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
var people={},acc={},places={},fitted=false;
function esc(s){return String(s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function send(o){var s=JSON.stringify(o);if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(s);else if(window.parent!==window)window.parent.postMessage({radar:s},'*')}
window.addEventListener('message',function(e){var m=e.data;if(!m||!m.radarCmd)return;if(m.radarCmd==='update')window.update(m.arg);else if(m.radarCmd==='fit')window.fitAll();else if(m.radarCmd==='focus')window.focusOn(m.arg[0],m.arg[1],m.arg[2]);});
function icon(p){
  var cls='p'+(p.stale?' stale':'')+(p.sos?' sos':'');
  return L.divIcon({className:'',iconSize:[46,52],iconAnchor:[23,52],
    html:'<div class="'+cls+'"><div class="b" style="background:'+esc(p.color)+'">'+esc(p.initials)+'</div><div class="t"></div></div>'});
}
window.update=function(d){
  var seen={};
  d.people.forEach(function(p){
    seen[p.id]=1;
    if(people[p.id]){people[p.id].setLatLng([p.lat,p.lng]);people[p.id].setIcon(icon(p));}
    else{people[p.id]=L.marker([p.lat,p.lng],{icon:icon(p),zIndexOffset:p.me?500:1000}).addTo(map)
      .on('click',function(){send({type:'person',id:p.id})});}
    if(p.accuracy&&p.accuracy<1000){
      if(acc[p.id]){acc[p.id].setLatLng([p.lat,p.lng]).setRadius(p.accuracy)}
      else acc[p.id]=L.circle([p.lat,p.lng],{radius:p.accuracy,color:p.color,weight:0,fillOpacity:.12,interactive:false}).addTo(map);
    }else if(acc[p.id]){map.removeLayer(acc[p.id]);delete acc[p.id]}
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
