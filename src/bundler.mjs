import { buildAlpineScriptTags, buildFontsLinkTag } from './html-processor.mjs';

function escapeHtmlText(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Assemble all.html (readable) and minified/all.min.html (minified)
 * ready to paste into WordPress Custom HTML, Elementor, HubSpot, Webflow, etc.
 */
export function buildAllInOneBundles({
  bundleCss,
  minifiedBundleCss,
  wrapperHtml,
  minifiedWrapperHtml,
  js,
  minifiedJs,
  hasCustomJs,
  includeAlpine,
  config,
}) {
  const fontLink =
    config.fonts.strategy === 'link' && config.fonts.googleFontsUrl
      ? buildFontsLinkTag(config.fonts)
      : '';

  const alpineTags = includeAlpine ? buildAlpineScriptTags(config.alpine) : '';
  const alpineTagsMin = alpineTags ? alpineTags.replace(/\n+/g, '') : '';

  // Readable all.html
  const readableParts = [];
  if (fontLink) readableParts.push(fontLink);
  if (bundleCss.trim()) readableParts.push(`<style>\n${bundleCss.trim()}\n</style>`);
  readableParts.push(wrapperHtml.trim());
  if (hasCustomJs && js.trim()) readableParts.push(`<script>\n${js.trim()}\n</script>`);
  if (alpineTags) readableParts.push(alpineTags);

  const allHtml = readableParts.join('\n\n') + '\n';

  // Minified all.min.html
  const minParts = [];
  if (fontLink) minParts.push(fontLink);
  if (minifiedBundleCss) minParts.push(`<style>${minifiedBundleCss}</style>`);
  minParts.push(minifiedWrapperHtml);
  if (hasCustomJs && minifiedJs) minParts.push(`<script>${minifiedJs}</script>`);
  if (alpineTagsMin) minParts.push(alpineTagsMin);

  const allMinHtml = minParts.join('');

  return { allHtml, allMinHtml };
}

/**
 * Assemble a complete standalone HTML5 preview document so the exported landing
 * can be opened directly in any browser without running a dev server.
 */
export function buildPreviewHtml({
  pageTitle,
  htmlLang,
  bundleCss,
  wrapperHtml,
  js,
  hasCustomJs,
  includeAlpine,
  config,
}) {
  const headParts = [
    '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1">',
    `  <title>${escapeHtmlText(pageTitle)}</title>`,
  ];

  if (config.fonts.googleFontsUrl) {
    headParts.push('  <link rel="preconnect" href="https://fonts.googleapis.com">');
    headParts.push('  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>');
    headParts.push(`  <link rel="stylesheet" href="${config.fonts.googleFontsUrl}">`);
  }

  headParts.push('  <style>body { margin: 0; padding: 0; }</style>');

  // Strip duplicate @import from preview <style> since <link> is already in <head>
  const cssForPreview = config.fonts.googleFontsUrl
    ? bundleCss.replace(/@import\s+url\(['"][^'"]+['"]\);?\s*/i, '').trim()
    : bundleCss.trim();

  if (cssForPreview) {
    headParts.push(`  <style>\n${cssForPreview}\n  </style>`);
  }

  const bodyParts = [wrapperHtml.trim()];

  if (hasCustomJs && js.trim()) {
    bodyParts.push(`<script>\n${js.trim()}\n</script>`);
  }

  if (includeAlpine) {
    const alpineTags = buildAlpineScriptTags(config.alpine);
    if (alpineTags) bodyParts.push(alpineTags);
  }

  return `<!DOCTYPE html>
<html lang="${escapeHtmlText(htmlLang)}">
<head>
${headParts.join('\n')}
</head>
<body>
${bodyParts.join('\n\n')}
</body>
</html>
`;
}
