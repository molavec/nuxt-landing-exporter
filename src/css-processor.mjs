import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import postcss from 'postcss';
import selectorParser from 'postcss-selector-parser';
import { transform as esbuildTransform } from 'esbuild';

const UNSCOPED_AT_RULES = new Set([
  'keyframes',
  '-webkit-keyframes',
  '-moz-keyframes',
  '-o-keyframes',
  'font-face',
  'page',
  'property',
  'counter-style',
]);

const ROOT_TAGS = new Set(['html', 'body']);
const ROOT_PSEUDOS = new Set([':root', ':host']);
const WRAPPER_DUAL_PSEUDOS = new Set([':before', ':after', '::before', '::after']);

function isInsideUnscopedAtRule(rule) {
  let parent = rule.parent;
  while (parent && parent.type !== 'root') {
    if (parent.type === 'atrule' && UNSCOPED_AT_RULES.has(parent.name.toLowerCase())) {
      return true;
    }
    parent = parent.parent;
  }
  return false;
}

function isRelativeRootPath(value) {
  if (!value || typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed.startsWith('/')) return false;
  if (trimmed.startsWith('//')) return false;
  if (trimmed.startsWith('/_nuxt/')) return false;
  return true;
}

function rewriteCssAssetUrls(css, assetsConfig) {
  const baseUrl = assetsConfig.baseUrl || '';
  const warnRelative = assetsConfig.warnRelative !== false;
  const warnings = new Set();

  const rewritten = css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (match, quote, urlPath) => {
    const trimmed = urlPath.trim();
    if (!isRelativeRootPath(trimmed)) return match;
    if (baseUrl) {
      return `url(${quote}${baseUrl}${trimmed}${quote})`;
    }
    if (warnRelative) {
      warnings.add(trimmed);
    }
    return match;
  });

  return { css: rewritten, warnings: Array.from(warnings) };
}

function stripLeadingSpaces(selector) {
  while (selector.nodes.length > 0 && selector.nodes[0].type === 'combinator' && selector.nodes[0].value.trim() === '') {
    selector.nodes[0].remove();
  }
}

/**
 * Transform a single selector list using postcss-selector-parser so that
 * every rule (including Tailwind Preflight and custom <style> blocks) is
 * strictly scoped inside `#<targetScopeId>`.
 */
function transformSelectorList(rawSelector, sourceScopeId, targetScopeId) {
  const processor = selectorParser((selectors) => {
    const extraSelectors = [];

    selectors.each((selector) => {
      // 1. Strip Vue [data-v-*] attribute selectors so accidental <style scoped> keeps working
      selector.walkAttributes((attr) => {
        if (attr.attribute && attr.attribute.toLowerCase().startsWith('data-v-')) {
          attr.remove();
        }
      });

      stripLeadingSpaces(selector);
      if (selector.nodes.length === 0) return;

      const first = selector.nodes[0];

      // 2. Already scoped with #<sourceScopeId> or #<targetScopeId>
      if (first.type === 'id' && (first.value === sourceScopeId || first.value === targetScopeId)) {
        first.value = targetScopeId;
        return;
      }

      // 3. Root / document selectors (:root, :host, html, body)
      const isRootTag = first.type === 'tag' && ROOT_TAGS.has(first.value.toLowerCase());
      const isRootPseudo = first.type === 'pseudo' && ROOT_PSEUDOS.has(first.value.toLowerCase());
      if (isRootTag || isRootPseudo) {
        first.replaceWith(selectorParser.id({ value: targetScopeId }));
        return;
      }

      // 4. Universal selector (*) alone → apply to BOTH `#scopeId` and `#scopeId *`
      //    so Tailwind CSS variables (--tw-*) and box-sizing apply to the wrapper itself too.
      if (first.type === 'universal' && selector.nodes.length === 1) {
        const wrapperSel = selectorParser.selector({
          nodes: [selectorParser.id({ value: targetScopeId })],
        });
        extraSelectors.push(wrapperSel);

        selector.prepend(selectorParser.combinator({ value: ' ' }));
        selector.prepend(selectorParser.id({ value: targetScopeId }));
        return;
      }

      // 5. Standalone pseudo-element / pseudo-class (:before, ::after, ::backdrop, :-moz-focusring, etc.)
      if (first.type === 'pseudo' && selector.nodes.length === 1) {
        const pseudoVal = first.value.toLowerCase();
        if (WRAPPER_DUAL_PSEUDOS.has(pseudoVal)) {
          // Match both `#scopeId::before` and `#scopeId ::before`
          const wrapperPseudoSel = selectorParser.selector({
            nodes: [
              selectorParser.id({ value: targetScopeId }),
              first.clone(),
            ],
          });
          extraSelectors.push(wrapperPseudoSel);
        }
        selector.prepend(selectorParser.combinator({ value: ' ' }));
        selector.prepend(selectorParser.id({ value: targetScopeId }));
        return;
      }

      // 6. All other selectors (tags h1/a/ul/button/img, classes .hero-bg, attrs [x-cloak], etc.)
      selector.prepend(selectorParser.combinator({ value: ' ' }));
      selector.prepend(selectorParser.id({ value: targetScopeId }));
    });

    for (const extra of extraSelectors) {
      selectors.append(extra);
    }

    // Deduplicate identical selectors produced in a single comma-separated list
    const seen = new Set();
    selectors.each((sel) => {
      const normalized = sel.toString().trim();
      if (seen.has(normalized)) {
        sel.remove();
      } else {
        seen.add(normalized);
      }
    });
  });

  return processor.processSync(rawSelector);
}

/**
 * Scope an entire CSS stylesheet via PostCSS AST:
 * - Hoists @charset and @import to the top (deduplicated)
 * - Preserves @keyframes, @font-face, @property, etc.
 * - Scopes all rules (including Tailwind Preflight and custom <style>) inside `#targetScopeId`
 */
export async function scopeCss(rawCss, { sourceScopeId, targetScopeId }) {
  const effectiveTarget = targetScopeId || sourceScopeId;
  const root = postcss.parse(rawCss);

  const charsetNodes = [];
  const importNodes = [];
  const seenImports = new Set();

  root.walkAtRules((atRule) => {
    const name = atRule.name.toLowerCase();
    if (name === 'charset') {
      if (charsetNodes.length === 0) {
        charsetNodes.push(atRule.clone());
      }
      atRule.remove();
    } else if (name === 'import') {
      const key = atRule.params.trim();
      if (!seenImports.has(key)) {
        seenImports.add(key);
        importNodes.push(atRule.clone());
      }
      atRule.remove();
    }
  });

  const seenRules = new Set();

  root.walkRules((rule) => {
    if (isInsideUnscopedAtRule(rule)) return;
    if (!rule.selector || !rule.selector.trim()) return;

    try {
      rule.selector = transformSelectorList(rule.selector, sourceScopeId, effectiveTarget);
    } catch {
      // Fallback: if an exotic selector fails to parse, leave untouched rather than crashing build
    }

    // Deduplicate identical rules within the same parent scope (e.g. Nuxt duplicating app.vue <style>)
    const parentKey =
      rule.parent && rule.parent.type === 'atrule'
        ? `@${rule.parent.name} ${rule.parent.params}`
        : 'root';
    const declsKey = rule.nodes
      .map((n) => n.toString().replace(/\s+/g, ' ').trim())
      .join(';');
    const ruleSignature = `${parentKey}|${rule.selector.trim()}|${declsKey}`;
    if (seenRules.has(ruleSignature)) {
      rule.remove();
    } else {
      seenRules.add(ruleSignature);
    }
  });

  // Re-insert hoisted @import and @charset at the very top (in reverse order via prepend)
  for (let i = importNodes.length - 1; i >= 0; i -= 1) {
    root.prepend(importNodes[i]);
  }
  for (let i = charsetNodes.length - 1; i >= 0; i -= 1) {
    root.prepend(charsetNodes[i]);
  }

  return root.toString();
}

/**
 * Collect CSS specifically referenced by the given route (no cross-route CSS bleed),
 * deduplicating identical chunks by SHA-256 hash.
 */
export function collectRouteCss({ inputDir, stylesheetHrefs, inlineStyles }) {
  const chunks = [];
  const seenHashes = new Set();

  function addChunk(cssText) {
    const trimmed = String(cssText || '').trim();
    if (!trimmed) return;
    const hash = createHash('sha256').update(trimmed).digest('hex');
    if (seenHashes.has(hash)) return;
    seenHashes.add(hash);
    chunks.push(trimmed);
  }

  // 1. Read route-referenced local stylesheet files
  if (stylesheetHrefs && stylesheetHrefs.length > 0) {
    for (const href of stylesheetHrefs) {
      const cleanHref = href.split('?')[0].replace(/^\/+/, '');
      const filePath = join(inputDir, cleanHref);
      if (existsSync(filePath)) {
        addChunk(readFileSync(filePath, 'utf-8'));
      }
    }
  } else {
    // Fallback: read _nuxt/*.css if HTML had no explicit <link rel="stylesheet">
    const nuxtDir = join(inputDir, '_nuxt');
    if (existsSync(nuxtDir)) {
      const files = readdirSync(nuxtDir)
        .filter((f) => f.endsWith('.css') && !f.includes('error-'))
        .sort();
      for (const file of files) {
        addChunk(readFileSync(join(nuxtDir, file), 'utf-8'));
      }
    }
  }

  // 2. Append inline <style> blocks from this route's HTML
  for (const styleText of inlineStyles || []) {
    addChunk(styleText);
  }

  return chunks.join('\n\n');
}

/**
 * Full CSS processing pipeline for a route: collect, rewrite assets, scope AST, prepend fonts, minify.
 */
export async function processRouteCss({
  inputDir,
  stylesheetHrefs,
  inlineStyles,
  config,
  effectiveScopeId,
}) {
  const rawCss = collectRouteCss({ inputDir, stylesheetHrefs, inlineStyles });
  const { css: assetSafeCss, warnings: cssAssetWarnings } = rewriteCssAssetUrls(rawCss, config.assets);

  const scopedCore = await scopeCss(assetSafeCss, {
    sourceScopeId: config.scopeId,
    targetScopeId: effectiveScopeId,
  });

  const fontsImportLine = config.fonts.googleFontsUrl
    ? `@import url('${config.fonts.googleFontsUrl}');`
    : '';

  // Standalone main.css always includes Google Fonts @import when configured so it works on its own
  const standaloneCss = fontsImportLine
    ? `${fontsImportLine}\n\n${scopedCore}\n`
    : `${scopedCore}\n`;

  // For all.html, omit @import if fonts.strategy === 'link' (since <link> is already injected)
  const bundleCss =
    config.fonts.strategy === 'link' || !fontsImportLine
      ? `${scopedCore}\n`
      : standaloneCss;

  const [standaloneMin, bundleMin] = await Promise.all([
    minifyCss(standaloneCss),
    bundleCss === standaloneCss ? null : minifyCss(bundleCss),
  ]);

  return {
    css: standaloneCss,
    minifiedCss: standaloneMin,
    bundleCss,
    minifiedBundleCss: bundleMin ?? standaloneMin,
    assetWarnings: cssAssetWarnings,
  };
}

/**
 * Safely minify CSS using esbuild (preserves calc(), media queries, escaped Tailwind selectors, URLs).
 */
export async function minifyCss(css) {
  const result = await esbuildTransform(css, {
    loader: 'css',
    minify: true,
    legalComments: 'none',
  });
  return result.code.trim();
}
