# Nexlora Radar — Web (landing + app)

Esta carpeta contiene la **página web pública** (landing premium oscura + páginas
legales) que es la puerta de entrada del sitio. La **app** (Expo web) se sirve
dentro, bajo `/app/`.

## Estructura publicada (en GitHub Pages, rama `gh-pages`)

```
/nexlora-radar/                 -> index.html (landing)  ← esta carpeta
/nexlora-radar/terminos.html
/nexlora-radar/privacidad.html
/nexlora-radar/cookies.html
/nexlora-radar/assets/...       (styles.css, app.js, shots/*.png)
/nexlora-radar/app/             -> la app Expo exportada (dist)
/nexlora-radar/404.html         -> redirector SPA
/nexlora-radar/.nojekyll
```

- La app se exporta con `experiments.baseUrl = "/nexlora-radar/app"` (en `app.json`).
- Los botones de la landing (`Probar demo`, `Entrar`) enlazan a `app/?demo` y `app/`.

## Cómo reconstruir y desplegar

1. Exportar la app:  `npx expo export -p web`  (genera `dist/`).
2. Montar la carpeta de publicación:
   - Copiar **esta carpeta** (`web-landing/`) a la raíz.
   - Copiar `dist/` dentro, como `app/`.
   - Inyectar el marco de escritorio en la app:
     `node web-landing/patch-frame.mjs <raiz>/app/index.html`
   - Añadir `404.html` (redirector) y `.nojekyll`.
3. Publicar esa carpeta en la rama `gh-pages`.

## Notas

- **Legal:** `terminos.html`, `privacidad.html` y `cookies.html` son plantillas
  profesionales con huecos `[POR COMPLETAR]`. Deben revisarse por un abogado y
  completarse con los datos reales antes de considerarlas definitivas.
- **Capturas** (`assets/shots/`) se generan desde el modo demo de la app.
