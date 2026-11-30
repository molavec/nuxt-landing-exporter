import { readFileSync } from 'node:fs';
import { parse } from 'node-html-parser';
import { minify as minifyHtmlTerser } from 'html-minifier-terser';

const ASSET_EXTENSIONS = /\.(png|jpe?g|webp|avif|gif|svg|ico|pdf|mp4|webm|ogg|mp3|wav|woff2?|ttf|eot)(\?.*|#.*)?$/i;
const ALPINE_ATTR_PATTERN = /^x-(data|init|show|bind|on|text|html|model|modelable|for|transition|effect|ignore|ref|cloak|teleport|id)\b/i;

function isRelativeRootPath(value) {
  if (!value || typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed.startsWith('/')) return false;
  if (trimmed.startsWith('//')) return false;
  if (trimmed.startsWith('/_nuxt/')) return false;
  return true;
}

function rewriteRelativeUrl(rawUrl, baseUrl, warnings, warnRelative) {
  const trimmed = rawUrl.trim();
  if (!isRelativeRootPath(trimmed)) return rawUrl;

  if (baseUrl) {
    return `${baseUrl}${trimmed}`;
  }
  if (warnRelative) {
    warnings.add(trimmed);
  }
  return rawUrl;
}

function rewriteSrcset(srcsetValue, baseUrl, warnings, warnRelative) {
  return srcsetValue
    .split(',')
    .map((candidate) => {
      const trimmed = candidate.trim();
      if (!trimmed) return candidate;
      const parts = trimmed.split(/\s+/);
      const rewrittenUrl = rewriteRelativeUrl(parts[0], baseUrl, warnings, warnRelative);
      parts[0] = rewrittenUrl;
      return parts.join(' ');
    })
    .join(', ');
}

function rewriteInlineStyleUrls(styleValue, baseUrl, warnings, warnRelative) {
  return styleValue.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (match, quote, urlPath) => {
    const rewritten = rewriteRelativeUrl(urlPath, baseUrl, warnings, warnRelative);
    if (rewritten === urlPath) return match;
    return `url(${quote}${rewritten}${quote})`;
  });
}

function stripVueHydrationArtifacts(html) {
  return html
    .replace(/<!--\[-->/g, '')
    .replace(/<!--\]-->/g, '')
    .replace(/<!---->/g, '')
    .replace(/\s+data-v-[a-f0-9]+="[^"]*"/gi, '')
    .replace(/\s+data-v-[a-f0-9]+(?=\s|>)/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Check if a parsed HTML subtree uses Alpine.js directives.
 */
export function detectAlpineUsage(rootNode, customJsCode = '') {
  if (/\bAlpine\s*\./.test(customJsCode) || /alpine:init/.test(customJsCode)) {
    return true;
  }

  const elements = rootNode.querySelectorAll('*');
  for (const el of elements) {
    const attrs = el.attributes || {};
    for (const attrName of Object.keys(attrs)) {
      if (ALPINE_ATTR_PATTERN.test(attrName)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Rewrite relative asset paths inside a parsed HTML subtree or collect warnings.
 */
function processHtmlAssets(rootNode, assetsConfig) {
  const baseUrl = assetsConfig.baseUrl || '';
  const warnRelative = assetsConfig.warnRelative !== false;
  const warnings = new Set();

  const elements = rootNode.querySelectorAll('*');
  for (const el of elements) {
    // src, poster, data-src
    for (const attr of ['src', 'poster', 'data-src']) {
      const val = el.getAttribute(attr);
      if (val) {
        const nextVal = rewriteRelativeUrl(val, baseUrl, warnings, warnRelative);
        if (nextVal !== val) el.setAttribute(attr, nextVal);
      }
    }

    // srcset
    const srcset = el.getAttribute('srcset');
    if (srcset) {
      const nextSrcset = rewriteSrcset(srcset, baseUrl, warnings, warnRelative);
      if (nextSrcset !== srcset) el.setAttribute('srcset', nextSrcset);
    }

    // href pointing to static asset files (e.g. /files/brochure.pdf, /images/foo.png)
    const href = el.getAttribute('href');
    if (href && isRelativeRootPath(href) && ASSET_EXTENSIONS.test(href)) {
      const nextHref = rewriteRelativeUrl(href, baseUrl, warnings, warnRelative);
      if (nextHref !== href) el.setAttribute('href', nextHref);
    }

    // inline style url('/...')
    const style = el.getAttribute('style');
    if (style && style.includes('url(')) {
      const nextStyle = rewriteInlineStyleUrls(style, baseUrl, warnings, warnRelative);
      if (nextStyle !== style) el.setAttribute('style', nextStyle);
    }
  }

  return Array.from(warnings);
}

/**
 * Extract HTML content, CSS references, page title, and Alpine detection from a Nuxt-generated HTML page.
 */
export function extractRouteHtml({ htmlPath, config, effectiveScopeId }) {
  const rawDocument = readFileSync(htmlPath, 'utf-8');
  const doc = parse(rawDocument, { comment: true });

  // 1. Page metadata for preview.html
  const titleEl = doc.querySelector('title');
  const pageTitle = titleEl ? titleEl.text.trim() : 'Landing Preview';
  const htmlEl = doc.querySelector('html');
  const htmlLang = htmlEl?.getAttribute('lang') || 'en';

  // 2. Collect CSS references actually used by this specific route
  const stylesheetHrefs = [];
  const headLinks = doc.querySelectorAll('head link[rel="stylesheet"]');
  for (const link of headLinks) {
    const href = link.getAttribute('href');
    if (!href) continue;
    // Skip external stylesheets (e.g. Google Fonts handled separately) and Nuxt error CSS
    if (/^https?:\/\//i.test(href) || href.startsWith('//')) continue;
    if (href.includes('error-')) continue;
    stylesheetHrefs.push(href);
  }

  const inlineStyles = [];
  const styleNodes = doc.querySelectorAll('style');
  for (const styleNode of styleNodes) {
    const cssText = styleNode.text;
    if (cssText && cssText.trim()) {
      inlineStyles.push(cssText);
    }
  }

  // 3. Extract the landing content container
  let wrapperAttrs = {};
  let contentNode = doc.querySelector(`#${config.scopeId}`);

  if (contentNode) {
    wrapperAttrs = { ...(contentNode.attributes || {}) };
    delete wrapperAttrs.id;
  } else {
    contentNode = doc.querySelector('main');
    if (contentNode) {
      // Preserve <main> tag itself inside the wrapper
      contentNode = parse(contentNode.outerHTML, { comment: true });
    } else {
      const nuxtRoot = doc.querySelector('#__nuxt');
      if (nuxtRoot) {
        contentNode = nuxtRoot;
      } else {
        const body = doc.querySelector('body');
        if (!body) {
          throw new Error(`Could not extract HTML content from ${htmlPath}`);
        }
        contentNode = body;
      }
    }
  }

  // 4. Clean Nuxt runtime nodes inside extracted subtree
  for (const scriptEl of contentNode.querySelectorAll('script')) {
    scriptEl.remove();
  }
  for (const teleportEl of contentNode.querySelectorAll('#teleports')) {
    teleportEl.remove();
  }
  for (const announcerEl of contentNode.querySelectorAll('[id="__nuxt_announcer"], .nuxt-route-announcer')) {
    announcerEl.remove();
  }
  // Remove Nuxt 4 empty route announcer (<div role="status"> or <div><span role="status" aria-live="polite"></span></div>)
  for (const statusEl of contentNode.querySelectorAll('[aria-live="polite"][role="status"], span[role="status"]')) {
    if (!statusEl.text.trim() && statusEl.childNodes.length === 0) {
      const parent = statusEl.parentNode;
      statusEl.remove();
      if (
        parent &&
        parent !== contentNode &&
        parent.rawTagName?.toLowerCase() === 'div' &&
        Object.keys(parent.attributes || {}).length === 0 &&
        !parent.text.trim() &&
        parent.childNodes.length === 0
      ) {
        parent.remove();
      }
    }
  }

  // 5. Rewrite relative asset URLs or collect warnings
  const assetWarnings = processHtmlAssets(contentNode, config.assets);

  // 6. Detect Alpine.js usage on both content and wrapper attributes
  let usesAlpineInHtml = detectAlpineUsage(contentNode);
  if (!usesAlpineInHtml) {
    for (const attrName of Object.keys(wrapperAttrs)) {
      if (ALPINE_ATTR_PATTERN.test(attrName)) {
        usesAlpineInHtml = true;
        break;
      }
    }
  }

  const innerHtml = stripVueHydrationArtifacts(contentNode.innerHTML);

  return {
    pageTitle,
    htmlLang,
    stylesheetHrefs,
    inlineStyles,
    wrapperAttrs,
    innerHtml,
    usesAlpineInHtml,
    assetWarnings,
    effectiveScopeId,
  };
}

function serializeAttrs(attrs) {
  const entries = Object.entries(attrs || {}).filter(([k]) => !/^data-v-/i.test(k));
  if (entries.length === 0) return '';
  return (
    ' ' +
    entries
      .map(([key, value]) => {
        if (value === '' || value === true) return key;
        const escaped = String(value).replace(/"/g, '&quot;');
        return `${key}="${escaped}"`;
      })
      .join(' ')
  );
}

/**
 * Build the Alpine.js <script> tags (plugins first, then core).
 */
export function buildAlpineScriptTags(alpineConfig) {
  const tags = [];
  for (const pluginUrl of alpineConfig.plugins || []) {
    tags.push(`<script defer src="${pluginUrl}"></script>`);
  }
  if (alpineConfig.cdnUrl) {
    tags.push(`<script defer src="${alpineConfig.cdnUrl}"></script>`);
  }
  return tags.join('\n');
}

/**
 * Build the Google Fonts <link> tag when fonts.strategy === 'link'.
 */
export function buildFontsLinkTag(fontsConfig) {
  if (!fontsConfig.googleFontsUrl) return '';
  return `<link rel="stylesheet" href="${fontsConfig.googleFontsUrl}">`;
}

/**
 * Assemble the standalone embeddable HTML fragment (index.html).
 */
export function buildHtmlFragment({
  innerHtml,
  effectiveScopeId,
  wrapperAttrs,
  config,
  includeAlpine,
  includeFontLink = true,
}) {
  const parts = [];

  if (includeFontLink && config.fonts.strategy === 'link' && config.fonts.googleFontsUrl) {
    parts.push(buildFontsLinkTag(config.fonts));
  }

  const extraAttrs = serializeAttrs(wrapperAttrs);
  parts.push(`<div id="${effectiveScopeId}"${extraAttrs}>\n${innerHtml}\n</div>`);

  if (includeAlpine) {
    const alpineTags = buildAlpineScriptTags(config.alpine);
    if (alpineTags) {
      parts.push(alpineTags);
    }
  }

  return parts.join('\n\n') + '\n';
}

/**
 * Safely minify HTML without breaking Alpine directives, SVGs, or quotes.
 */
export async function minifyHtml(html) {
  return minifyHtmlTerser(html, {
    collapseWhitespace: true,
    conservativeCollapse: false,
    removeComments: true,
    removeRedundantAttributes: false,
    removeAttributeQuotes: false,
    keepClosingSlash: true,
    caseSensitive: true,
    minifyCSS: false,
    minifyJS: false,
  });
}
