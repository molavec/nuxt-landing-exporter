import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exportLandings } from '../src/index.mjs';

test('exports multi-route (including nested) Nuxt output into compiled/<route>/ and minified/', async () => {
  const rootDir = mkdtempSync(join(tmpdir(), 'nle-e2e-'));
  try {
    const publicDir = join(rootDir, '.output', 'public');
    const nuxtDir = join(publicDir, '_nuxt');
    mkdirSync(nuxtDir, { recursive: true });
    mkdirSync(join(publicDir, 'es', 'evento'), { recursive: true });
    mkdirSync(join(publicDir, 'images'), { recursive: true }); // non-route asset dir

    writeFileSync(
      join(rootDir, 'landing.config.json'),
      JSON.stringify(
        {
          scopeId: 'evt-2027',
          scopePerRoute: false,
          classPrefix: 'ev-',
          outDir: 'compiled',
          fonts: {
            googleFontsUrl: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap',
            strategy: 'import',
          },
          alpine: {
            mode: 'auto',
            cdnUrl: 'https://cdn.jsdelivr.net/npm/alpinejs@3.x.x/dist/cdn.min.js',
          },
        },
        null,
        2
      )
    );

    // Shared CSS + route-specific CSS files
    writeFileSync(
      join(nuxtDir, 'shared.css'),
      `*,:after,:before{box-sizing:border-box}body{margin:0}#evt-2027 .ev-p-4{padding:1rem}`
    );
    writeFileSync(join(nuxtDir, 'index.css'), `.hero-home{background:#111}`);
    writeFileSync(join(nuxtDir, 'evento.css'), `.hero-evento{background:#222}`);

    // Index page (uses Alpine)
    writeFileSync(
      join(publicDir, 'index.html'),
      `<!DOCTYPE html><html lang="es"><head><title>Home</title><link rel="stylesheet" href="/_nuxt/shared.css"><link rel="stylesheet" href="/_nuxt/index.css"></head><body><div id="__nuxt"><div id="evt-2027"><main x-data="{ open: false }" class="hero-home ev-p-4"><h1>Hola</h1></main></div></div></body></html>`
    );

    // Nested route es/evento (purely static, no Alpine)
    writeFileSync(
      join(publicDir, 'es', 'evento', 'index.html'),
      `<!DOCTYPE html><html lang="es"><head><title>Evento ES</title><link rel="stylesheet" href="/_nuxt/shared.css"><link rel="stylesheet" href="/_nuxt/evento.css"></head><body><div id="__nuxt"><div id="evt-2027"><main class="hero-evento ev-p-4"><h1>Evento</h1></main></div></div></body></html>`
    );

    const result = await exportLandings({ rootDir, silent: true });

    assert.deepEqual(
      result.routes.map((r) => r.route),
      ['index', 'es/evento']
    );

    // Verify all expected files exist for index
    for (const rel of [
      'compiled/index/index.html',
      'compiled/index/main.css',
      'compiled/index/script.js',
      'compiled/index/all.html',
      'compiled/index/preview.html',
      'compiled/index/minified/index.min.html',
      'compiled/index/minified/main.min.css',
      'compiled/index/minified/script.min.js',
      'compiled/index/minified/all.min.html',
      'compiled/es/evento/index.html',
      'compiled/es/evento/minified/all.min.html',
    ]) {
      assert.ok(existsSync(join(rootDir, rel)), `Expected output file to exist: ${rel}`);
    }

    // Verify route CSS isolation (index CSS does NOT contain .hero-evento and vice-versa)
    const indexCss = readFileSync(join(rootDir, 'compiled/index/main.css'), 'utf-8');
    const eventoCss = readFileSync(join(rootDir, 'compiled/es/evento/main.css'), 'utf-8');
    assert.match(indexCss, /#evt-2027 \.hero-home/);
    assert.doesNotMatch(indexCss, /hero-evento/);
    assert.match(eventoCss, /#evt-2027 \.hero-evento/);
    assert.doesNotMatch(eventoCss, /hero-home/);

    // Verify Alpine auto-detection
    const indexHtml = readFileSync(join(rootDir, 'compiled/index/index.html'), 'utf-8');
    const eventoHtml = readFileSync(join(rootDir, 'compiled/es/evento/index.html'), 'utf-8');
    assert.match(indexHtml, /alpinejs/);
    assert.doesNotMatch(eventoHtml, /alpinejs/);

    // Verify preview.html is a standalone HTML5 doc
    const previewHtml = readFileSync(join(rootDir, 'compiled/index/preview.html'), 'utf-8');
    assert.match(previewHtml, /^<!DOCTYPE html>/);
    assert.match(previewHtml, /<title>Home<\/title>/);
  } finally {
    rmSync(rootDir, { recursive: true, force: true });
  }
});
