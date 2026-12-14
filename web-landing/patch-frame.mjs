// Inyecta en el index.html de la app exportada (Expo web) un "marco de teléfono"
// para pantallas de escritorio (>=860px): centra la app a 412px sobre un fondo
// oscuro con glow, para que no se vea estirada en monitores grandes.
// En móvil no cambia nada (la media query no aplica).
//
// Uso:  node web-landing/patch-frame.mjs <ruta-a-app/index.html>
import fs from 'node:fs';

const file = process.argv[2];
if (!file) {
  console.error('Falta la ruta al index.html de la app.');
  process.exit(1);
}

const style = `<style id="desktop-frame">
/* Móvil: usa la altura real visible (dvh) para que la barra inferior no quede
   detrás de la barra del navegador. Sin esto, en el móvil "se corta abajo". */
html,body{height:100vh;height:100dvh}
#root{height:100vh;height:100dvh}
@media (min-width:860px){
  html,body{height:100%;background:#0a0a12}
  body{overflow:hidden}
  body:before{content:"";position:fixed;inset:0;background:radial-gradient(640px 520px at 28% -5%,rgba(124,108,240,.28),transparent 60%),radial-gradient(620px 520px at 82% 105%,rgba(199,125,255,.18),transparent 60%);pointer-events:none;z-index:0}
  #root{position:fixed !important;top:50%;left:50%;transform:translate(-50%,-50%);flex:none !important;width:412px !important;height:min(880px,94vh) !important;border-radius:30px;overflow:hidden;z-index:1;box-shadow:0 40px 120px -25px rgba(124,108,240,.5),0 0 0 1px rgba(255,255,255,.09)}
}
</style>`;

let html = fs.readFileSync(file, 'utf8');
html = html.replace(/<style id="desktop-frame">[\s\S]*?<\/style>\n?/, '');
html = html.replace('</head>', style + '\n</head>');
fs.writeFileSync(file, html);
console.log('Marco de escritorio inyectado en', file);
