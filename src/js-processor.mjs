import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build as esbuildBuild } from 'esbuild';
import {
  createAlpineDynamicFallbackSource,
  createParamForwarderSource,
} from './features/param-forwarder.mjs';

const SCRIPT_EXTENSIONS = ['.js', '.mjs', '.ts'];

/**
 * Sequences that WordPress (wptexturize / wpautop) rewrites inside inline
 * <script> blocks, breaking the JS: `&&` becomes `&#038;&#038;`, `--` becomes
 * an en dash, `...` an ellipsis.
 */
const CMS_UNSAFE_SEQUENCES = ['&&', '--', '...'];

/**
 * Return the CMS-unsafe sequences found in a JS string.
 */
export function findCmsUnsafeSequences(js) {
  return CMS_UNSAFE_SEQUENCES.filter((seq) => js.includes(seq));
}

function findFirstExistingFile(basePathWithoutExt) {
  for (const ext of SCRIPT_EXTENSIONS) {
    const candidate = `${basePathWithoutExt}${ext}`;
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * Resolve convention-based JS files for a route:
 * - <scriptsDir>/global.(js|mjs|ts)
 * - <scriptsDir>/pages/<route>.(js|mjs|ts)
 * - fallback: <scriptsDir>/<route>.(js|mjs|ts) (only if route !== 'global')
 */
export function resolveRouteScriptFiles(rootDir, config, route) {
  const scriptsDir = resolve(rootDir, config.scripts.dir || 'app/landing-scripts');
  const files = [];

  if (!existsSync(scriptsDir)) {
    return files;
  }

  const globalFile = findFirstExistingFile(join(scriptsDir, 'global'));
  if (globalFile) files.push(globalFile);

  const pageFile = findFirstExistingFile(join(scriptsDir, 'pages', route));
  if (pageFile) {
    files.push(pageFile);
  } else if (route !== 'global') {
    const directRouteFile = findFirstExistingFile(join(scriptsDir, route));
    if (directRouteFile) files.push(directRouteFile);
  }

  return files;
}

/**
 * Inspect resolved JS files (before bundling) to detect Alpine.js references.
 */
export function inspectScriptsForAlpine(scriptFiles) {
  for (const file of scriptFiles) {
    const content = readFileSync(file, 'utf-8');
    if (/\bAlpine\s*\./.test(content) || /alpine:init/.test(content)) {
      return true;
    }
  }
  return false;
}

/**
 * Bundle and minify custom scripts + enabled built-in features using esbuild.
 */
export async function processRouteJs({
  rootDir,
  config,
  route,
  effectiveScopeId,
  usesAlpine,
  scriptFiles,
}) {
  const resolvedFiles = scriptFiles || resolveRouteScriptFiles(rootDir, config, route);
  const inlineParts = [];

  for (const filePath of resolvedFiles) {
    inlineParts.push(`import ${JSON.stringify(filePath)};`);
  }

  if (config.features.paramForwarder) {
    inlineParts.push(createParamForwarderSource(effectiveScopeId));
  }

  if (usesAlpine && config.alpine.dynamicFallback) {
    const fallbackSrc = createAlpineDynamicFallbackSource(config.alpine);
    if (fallbackSrc) inlineParts.push(fallbackSrc);
  }

  if (inlineParts.length === 0) {
    return {
      hasCustomJs: false,
      js: '// No custom JavaScript required for this landing page.\n',
      minifiedJs: '',
      scriptFiles: [],
    };
  }

  const entrySource = inlineParts.join('\n\n');

  const commonOptions = {
    stdin: {
      contents: entrySource,
      resolveDir: rootDir,
      sourcefile: `landing-entry-${route.replace(/[^a-zA-Z0-9_-]/g, '_')}.js`,
      loader: 'js',
    },
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['es2019'],
    write: false,
    legalComments: 'none',
  };

  const [readableResult, minifiedResult] = await Promise.all([
    esbuildBuild({ ...commonOptions, minify: false }),
    // minifySyntax rewrites `if (a) b()` into `a&&b()`, which WordPress
    // mangles. In cmsSafe mode only strip whitespace and shorten identifiers,
    // so the output keeps the operators the author wrote.
    esbuildBuild(
      config.scripts.cmsSafe
        ? { ...commonOptions, minifyWhitespace: true, minifyIdentifiers: true, minifySyntax: false }
        : { ...commonOptions, minify: true }
    ),
  ]);

  const js = readableResult.outputFiles[0].text;
  const minifiedJs = minifiedResult.outputFiles[0].text.trim();

  if (config.scripts.cmsSafe) {
    const unsafe = findCmsUnsafeSequences(minifiedJs);
    if (unsafe.length > 0) {
      console.warn(
        `[nuxt-landing-exporter] Route "${route}": the JS contains ${unsafe
          .map((seq) => `"${seq}"`)
          .join(', ')}, which WordPress rewrites and breaks. ` +
          'Avoid these sequences in your landing scripts (e.g. use nested ifs instead of &&).'
      );
    }
  }

  return {
    hasCustomJs: true,
    js,
    minifiedJs,
    scriptFiles: resolvedFiles,
  };
}
