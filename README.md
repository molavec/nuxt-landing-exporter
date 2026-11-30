# nuxt-landing-exporter

Exporta páginas estáticas generadas con **Nuxt + Tailwind CSS + Alpine.js** en paquetes HTML, CSS y JS completamente aislados y listos para incrustar en **WordPress, Elementor, HubSpot, Webflow o cualquier plataforma que acepte HTML**.

## Características principales

- **Aislamiento CSS real por AST (PostCSS)**: encapsula tanto las utilidades Tailwind como **Tailwind Preflight** (`body`, `html`, `*`, `h1-h6`, `a`, `ul`, `button`, `img`) y tus bloques `<style>` dentro de `#<scopeId>`, sin renombrar clases dinámicas de Alpine.js (`x-bind:class`).
- **CSS limpio por ruta**: lee solo las hojas de estilo y `<style>` referenciados por cada página (sin contaminación entre páginas ni reglas duplicadas) y limpia selectores `[data-v-*]` huérfanos.
- **Minificación segura sin regex frágiles**: usa `esbuild` para JS y CSS y `html-minifier-terser` para HTML (preserva URLs `https://...`, SVGs y directivas Alpine).
- **Soporte multi-landing recursivo**: descubre automáticamente todas las rutas en `.output/public` (incluidas rutas anidadas como `es/evento`) con filtros `include`/`exclude` y selección por CLI.
- **JS por convención**: compila `app/landing-scripts/global.js` y `app/landing-scripts/pages/<ruta>.js` en `script.js` y `all.html`, además de incluir utilidades opcionales como `paramForwarder` (reenvío de UTMs compatible con WordPress `wptexturize`).
- **Alpine.js inteligente**: detección automática (`mode: "auto"`), soporte de plugins CDN y fallback dinámico opcional.
- **Estructura uniforme**: `compiled/<ruta>/` (archivos legibles + `all.html` + `preview.html`) y `compiled/<ruta>/minified/` (archivos minificados).

## Instalación

Desde GitHub (no requiere paso de compilación):

```bash
pnpm add -D github:molavec/nuxt-landing-exporter
```

O durante desarrollo local (repositorio hermano):

```bash
pnpm add -D file:../nuxt-landing-exporter
```

## Uso en `package.json`

```json
{
  "scripts": {
    "generate": "nuxt generate && nuxt-landing-export",
    "export": "nuxt-landing-export"
  }
}
```

### Comandos CLI

```bash
# Exportar todas las rutas generadas por Nuxt
pnpm run generate

# Re-exportar sin regenerar Nuxt
pnpm run export

# Exportar solo rutas específicas
pnpm run export index promo

# Sobrescribir opciones por CLI
npx nuxt-landing-export --out exports --scope-id mi-evento --fonts link
```

## Configuración (`landing.config.json`)

```json
{
  "scopeId": "mi-landing",
  "scopePerRoute": false,
  "classPrefix": "lp-",
  "outDir": "compiled",
  "inputDir": ".output/public",
  "clean": true,
  "alpine": {
    "mode": "auto",
    "cdnUrl": "https://cdn.jsdelivr.net/npm/alpinejs@3.x.x/dist/cdn.min.js",
    "plugins": [],
    "dynamicFallback": false
  },
  "fonts": {
    "googleFontsUrl": "https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap",
    "strategy": "import"
  },
  "assets": {
    "baseUrl": "",
    "warnRelative": true
  },
  "scripts": {
    "dir": "app/landing-scripts",
    "cmsSafe": true
  },
  "features": {
    "paramForwarder": false
  },
  "routes": {
    "include": [],
    "exclude": []
  }
}
```

## Estructura de salida (`compiled/`)

```text
compiled/
├── index/
│   ├── index.html          # Fragmento HTML embebible
│   ├── main.css            # CSS aislado por AST + Google Fonts
│   ├── script.js           # JS compilado (global + página + features)
│   ├── all.html            # Todo-en-uno (<style> + HTML + <script>)
│   ├── preview.html        # Documento HTML5 completo para probar en navegador
│   └── minified/
│       ├── index.min.html
│       ├── main.min.css
│       ├── script.min.js
│       └── all.min.html
└── promo/
    ├── ...
    └── minified/
        └── ...
```

## Desarrollo y tests

```bash
pnpm install
pnpm test
```
