import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_CONFIG } from '../src/config.mjs';
import { processRouteJs } from '../src/js-processor.mjs';

test('bundles global + page scripts with esbuild and preserves https:// URLs when minifying', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nle-js-'));
  try {
    const scriptsDir = join(dir, 'app', 'landing-scripts');
    mkdirSync(join(scriptsDir, 'pages'), { recursive: true });

    writeFileSync(
      join(scriptsDir, 'global.js'),
      `// Global Alpine component
document.addEventListener('alpine:init', () => {
  Alpine.data('gallery', () => ({
    images: ['https://cdn.example.com/a.jpg', 'https://cdn.example.com/b.jpg'],
    current: 0,
  }));
});
`,
      'utf-8'
    );

    writeFileSync(
      join(scriptsDir, 'pages', 'promo.js'),
      `console.log('promo-loaded');`,
      'utf-8'
    );

    const config = {
      ...DEFAULT_CONFIG,
      features: { paramForwarder: true },
    };

    const result = await processRouteJs({
      rootDir: dir,
      config,
      route: 'promo',
      effectiveScopeId: 'lp-root',
      usesAlpine: true,
    });

    assert.equal(result.hasCustomJs, true);
    assert.equal(result.scriptFiles.length, 2);
    // URLs MUST survive minification intact (unlike naive regex //.*$ removal)
    assert.match(result.minifiedJs, /https:\/\/cdn\.example\.com\/a\.jpg/);
    assert.match(result.minifiedJs, /https:\/\/cdn\.example\.com\/b\.jpg/);
    assert.match(result.minifiedJs, /promo-loaded/);
    // Built-in paramForwarder included
    assert.match(result.js, /paramForwarder/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('returns empty custom JS marker when no scripts or features exist', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nle-js-empty-'));
  try {
    const result = await processRouteJs({
      rootDir: dir,
      config: DEFAULT_CONFIG,
      route: 'index',
      effectiveScopeId: 'lp-root',
      usesAlpine: false,
    });

    assert.equal(result.hasCustomJs, false);
    assert.equal(result.minifiedJs, '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('cmsSafe minified JS does not introduce && from if statements', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nle-js-cms-'));
  try {
    const scriptsDir = join(dir, 'app', 'landing-scripts');
    mkdirSync(scriptsDir, { recursive: true });
    writeFileSync(
      join(scriptsDir, 'global.js'),
      `(function () {
  function run(link) {
    if (!link) return;
    if (link.tagName === 'A') {
      if (link.href) link.setAttribute('data-ok', '1');
    }
  }
  document.querySelectorAll('a').forEach(run);
})();
`,
      'utf-8'
    );

    const result = await processRouteJs({
      rootDir: dir,
      config: { ...DEFAULT_CONFIG, scripts: { ...DEFAULT_CONFIG.scripts, cmsSafe: true } },
      route: 'index',
      effectiveScopeId: 'lp-root',
      usesAlpine: false,
    });

    assert.equal(result.hasCustomJs, true);
    assert.doesNotMatch(result.minifiedJs, /&&/);
    assert.doesNotMatch(result.minifiedJs, /\n/);
    assert.match(result.minifiedJs, /data-ok/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
