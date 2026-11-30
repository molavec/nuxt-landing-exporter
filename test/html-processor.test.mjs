import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_CONFIG } from '../src/config.mjs';
import { extractRouteHtml, buildHtmlFragment, minifyHtml } from '../src/html-processor.mjs';

test('extracts #scopeId content, strips Vue artifacts, detects Alpine, and rewrites relative assets', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nle-html-'));
  try {
    const htmlPath = join(dir, 'index.html');
    writeFileSync(
      htmlPath,
      `<!DOCTYPE html>
<html lang="es">
<head>
  <title>Evento Demo</title>
  <link rel="stylesheet" href="/_nuxt/entry.abc123.css">
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">
  <style>.hero-bg { background: red; }</style>
</head>
<body>
  <div id="__nuxt">
    <div id="lp-root" data-custom="ok">
      <div role="status" aria-live="polite"></div>
      <!--[--><section data-v-1234abcd class="lp-p-4" x-data="{ open: false }">
        <img src="/images/hero.jpg" srcset="/images/hero.jpg 1x, /images/hero-2x.jpg 2x">
        <a href="/files/programa.pdf">Descargar</a>
        <div style="background-image: url('/images/bg.png')"></div>
        <button x-on:click="open = !open">Toggle</button>
      </section><!--]-->
      <script>window.__NUXT__={}</script>
    </div>
  </div>
  <div id="teleports"></div>
</body>
</html>`,
      'utf-8'
    );

    const config = {
      ...DEFAULT_CONFIG,
      assets: { baseUrl: 'https://cdn.example.com/evento', warnRelative: true },
    };

    const extracted = extractRouteHtml({
      htmlPath,
      config,
      effectiveScopeId: 'lp-root',
    });

    assert.equal(extracted.pageTitle, 'Evento Demo');
    assert.equal(extracted.htmlLang, 'es');
    assert.deepEqual(extracted.stylesheetHrefs, ['/_nuxt/entry.abc123.css']);
    assert.equal(extracted.inlineStyles.length, 1);
    assert.equal(extracted.usesAlpineInHtml, true);
    assert.equal(extracted.assetWarnings.length, 0);
    assert.equal(extracted.wrapperAttrs['data-custom'], 'ok');

    assert.doesNotMatch(extracted.innerHtml, /data-v-1234abcd/);
    assert.doesNotMatch(extracted.innerHtml, /<!--\[-->/);
    assert.doesNotMatch(extracted.innerHtml, /window\.__NUXT__/);
    assert.match(extracted.innerHtml, /https:\/\/cdn\.example\.com\/evento\/images\/hero\.jpg/);
    assert.match(extracted.innerHtml, /https:\/\/cdn\.example\.com\/evento\/images\/hero-2x\.jpg 2x/);
    assert.match(extracted.innerHtml, /https:\/\/cdn\.example\.com\/evento\/files\/programa\.pdf/);
    assert.match(extracted.innerHtml, /https:\/\/cdn\.example\.com\/evento\/images\/bg\.png/);

    const fragment = buildHtmlFragment({
      innerHtml: extracted.innerHtml,
      effectiveScopeId: 'lp-root',
      wrapperAttrs: extracted.wrapperAttrs,
      config,
      includeAlpine: true,
    });
    assert.match(fragment, /<script defer src="https:\/\/cdn\.jsdelivr\.net\/npm\/alpinejs@3\.x\.x\/dist\/cdn\.min\.js"><\/script>/);

    const minified = await minifyHtml(fragment);
    assert.match(minified, /x-data="\{ open: false \}"/);
    assert.match(minified, /x-on:click="open = !open"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('warns on relative asset URLs when assets.baseUrl is empty and detects static page without Alpine', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nle-html-warn-'));
  try {
    const htmlPath = join(dir, 'index.html');
    writeFileSync(
      htmlPath,
      `<!DOCTYPE html>
<html>
<head><title>Static</title></head>
<body>
  <div id="__nuxt">
    <div id="lp-root">
      <main><img src="/images/local.png"><p>Hola</p></main>
    </div>
  </div>
</body>
</html>`,
      'utf-8'
    );

    const extracted = extractRouteHtml({
      htmlPath,
      config: DEFAULT_CONFIG,
      effectiveScopeId: 'lp-root',
    });

    assert.equal(extracted.usesAlpineInHtml, false);
    assert.deepEqual(extracted.assetWarnings, ['/images/local.png']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
