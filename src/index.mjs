import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { loadConfig, resolveRouteScopeId } from './config.mjs';
import { discoverRoutes, getRouteHtmlPath } from './discover-routes.mjs';
import { buildHtmlFragment, extractRouteHtml, minifyHtml } from './html-processor.mjs';
import { processRouteCss } from './css-processor.mjs';
import { inspectScriptsForAlpine, processRouteJs, resolveRouteScriptFiles } from './js-processor.mjs';
import { buildAllInOneBundles, buildPreviewHtml } from './bundler.mjs';

function formatKB(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

/**
 * Export one or more Nuxt static routes into isolated CMS-ready bundles.
 */
export async function exportLandings(options = {}) {
  const silent = Boolean(options.silent);
  const log = (...args) => {
    if (!silent) console.log(...args);
  };

  const { rootDir, configPath, config } = loadConfig(options.rootDir || process.cwd(), options);
  const inputDir = resolve(rootDir, config.inputDir);
  const outDir = resolve(rootDir, config.outDir);

  const cliRoutes = options.routes || [];
  const routes = discoverRoutes(inputDir, {
    cliRoutes,
    include: config.routes.include,
    exclude: config.routes.exclude,
  });

  if (routes.length === 0) {
    throw new Error(`No routes discovered in ${inputDir}`);
  }

  // Only clean entire outDir when exporting all discovered routes (not when targeting specific CLI routes)
  if (config.clean && cliRoutes.length === 0) {
    rmSync(outDir, { recursive: true, force: true });
  }
  mkdirSync(outDir, { recursive: true });

  log(`\n🚀 nuxt-landing-exporter`);
  if (configPath) {
    log(`   Config: ${relative(rootDir, configPath) || configPath}`);
  }
  log(`   Input:  ${relative(rootDir, inputDir) || inputDir}`);
  log(`   Output: ${relative(rootDir, outDir) || outDir}`);
  log(`   Routes: ${routes.join(', ')}\n`);

  const results = [];

  for (const route of routes) {
    const effectiveScopeId = resolveRouteScopeId(config, route);
    const htmlPath = getRouteHtmlPath(inputDir, route);
    const routeOutDir = join(outDir, route);
    const minifiedOutDir = join(routeOutDir, 'minified');

    mkdirSync(minifiedOutDir, { recursive: true });

    // 1. Extract HTML + route-specific CSS references + asset rewriting + Alpine detection
    const extracted = extractRouteHtml({
      htmlPath,
      config,
      effectiveScopeId,
    });

    // 2. Discover custom scripts for this route & determine Alpine inclusion
    const scriptFiles = resolveRouteScriptFiles(rootDir, config, route);
    const usesAlpineInJs = inspectScriptsForAlpine(scriptFiles);
    const usesAlpine = extracted.usesAlpineInHtml || usesAlpineInJs;

    const includeAlpine =
      config.alpine.mode === 'always' ||
      (config.alpine.mode === 'auto' && usesAlpine);

    // 3. Process HTML fragments (standalone index.html with Alpine/font link, plus core wrapper for all.html)
    const indexHtml = buildHtmlFragment({
      innerHtml: extracted.innerHtml,
      effectiveScopeId,
      wrapperAttrs: extracted.wrapperAttrs,
      config,
      includeAlpine,
      includeFontLink: true,
    });

    const wrapperHtml = buildHtmlFragment({
      innerHtml: extracted.innerHtml,
      effectiveScopeId,
      wrapperAttrs: extracted.wrapperAttrs,
      config,
      includeAlpine: false,
      includeFontLink: false,
    });

    // 4. Process CSS (route-only, AST-scoped, deduplicated, minified) & JS (esbuild) in parallel
    const [cssResult, jsResult, indexMinHtml, wrapperMinHtml] = await Promise.all([
      processRouteCss({
        inputDir,
        stylesheetHrefs: extracted.stylesheetHrefs,
        inlineStyles: extracted.inlineStyles,
        config,
        effectiveScopeId,
      }),
      processRouteJs({
        rootDir,
        config,
        route,
        effectiveScopeId,
        usesAlpine: includeAlpine,
        scriptFiles,
      }),
      minifyHtml(indexHtml),
      minifyHtml(wrapperHtml),
    ]);

    // 5. Build all.html, minified/all.min.html, and preview.html
    const { allHtml, allMinHtml } = buildAllInOneBundles({
      bundleCss: cssResult.bundleCss,
      minifiedBundleCss: cssResult.minifiedBundleCss,
      wrapperHtml,
      minifiedWrapperHtml: wrapperMinHtml,
      js: jsResult.js,
      minifiedJs: jsResult.minifiedJs,
      hasCustomJs: jsResult.hasCustomJs,
      includeAlpine,
      config,
    });

    const previewHtml = buildPreviewHtml({
      pageTitle: extracted.pageTitle,
      htmlLang: extracted.htmlLang,
      bundleCss: cssResult.bundleCss,
      wrapperHtml,
      js: jsResult.js,
      hasCustomJs: jsResult.hasCustomJs,
      includeAlpine,
      config,
    });

    // 6. Write standard files in compiled/<route>/
    writeFileSync(join(routeOutDir, 'index.html'), indexHtml, 'utf-8');
    writeFileSync(join(routeOutDir, 'main.css'), cssResult.css, 'utf-8');
    writeFileSync(join(routeOutDir, 'script.js'), jsResult.js, 'utf-8');
    writeFileSync(join(routeOutDir, 'all.html'), allHtml, 'utf-8');
    writeFileSync(join(routeOutDir, 'preview.html'), previewHtml, 'utf-8');

    // 7. Write minified files in compiled/<route>/minified/
    writeFileSync(join(minifiedOutDir, 'index.min.html'), indexMinHtml, 'utf-8');
    writeFileSync(join(minifiedOutDir, 'main.min.css'), cssResult.minifiedCss, 'utf-8');
    writeFileSync(join(minifiedOutDir, 'script.min.js'), jsResult.minifiedJs, 'utf-8');
    writeFileSync(join(minifiedOutDir, 'all.min.html'), allMinHtml, 'utf-8');

    // 8. Aggregate relative asset warnings
    const warnings = Array.from(new Set([...extracted.assetWarnings, ...cssResult.assetWarnings]));

    const sizes = {
      html: Buffer.byteLength(indexHtml),
      htmlMin: Buffer.byteLength(indexMinHtml),
      css: Buffer.byteLength(cssResult.css),
      cssMin: Buffer.byteLength(cssResult.minifiedCss),
      js: Buffer.byteLength(jsResult.js),
      jsMin: Buffer.byteLength(jsResult.minifiedJs),
      all: Buffer.byteLength(allHtml),
      allMin: Buffer.byteLength(allMinHtml),
    };

    const routeResult = {
      route,
      scopeId: effectiveScopeId,
      outDir: routeOutDir,
      minifiedOutDir,
      includeAlpine,
      hasCustomJs: jsResult.hasCustomJs,
      scriptFiles: jsResult.scriptFiles,
      warnings,
      sizes,
    };
    results.push(routeResult);

    const displayOut = relative(rootDir, routeOutDir) || routeOutDir;
    log(`📦 [${route}] → ${displayOut}/ (scope: #${effectiveScopeId}, alpine: ${includeAlpine ? 'yes' : 'no'})`);
    log(`   HTML: ${formatKB(sizes.html)} → ${formatKB(sizes.htmlMin)} (min)`);
    log(`   CSS:  ${formatKB(sizes.css)} → ${formatKB(sizes.cssMin)} (min)`);
    log(`   JS:   ${formatKB(sizes.js)} → ${formatKB(sizes.jsMin)} (min)${jsResult.hasCustomJs ? '' : ' [empty]'}`);
    log(`   All:  ${formatKB(sizes.all)} → ${formatKB(sizes.allMin)} (min)`);

    if (warnings.length > 0) {
      log(`   ⚠️  Relative asset URL(s) detected without assets.baseUrl:`);
      for (const w of warnings) {
        log(`      - ${w}`);
      }
    }
    log('');
  }

  log(`✨ Exported ${results.length} landing page(s) successfully.\n`);

  return {
    rootDir,
    inputDir,
    outDir,
    config,
    routes: results,
  };
}

export { loadConfig, DEFAULT_CONFIG, resolveRouteScopeId } from './config.mjs';
export { discoverRoutes, getRouteHtmlPath } from './discover-routes.mjs';
export { scopeCss, processRouteCss, minifyCss } from './css-processor.mjs';
export { extractRouteHtml, buildHtmlFragment, minifyHtml, detectAlpineUsage } from './html-processor.mjs';
export { processRouteJs, resolveRouteScriptFiles } from './js-processor.mjs';
export { buildAllInOneBundles, buildPreviewHtml } from './bundler.mjs';
