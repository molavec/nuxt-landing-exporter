import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const IGNORED_DIRS = new Set(['_nuxt', 'node_modules', '.git']);

/**
 * Convert a simple wildcard pattern (supporting * and **) into a RegExp.
 */
function patternToRegExp(pattern) {
  const normalized = String(pattern).replace(/^\/+|\/+$/g, '');
  const escaped = normalized
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '___DOUBLE_STAR___')
    .replace(/\*/g, '[^/]*')
    .replace(/___DOUBLE_STAR___/g, '.*');
  return new RegExp(`^${escaped}$`);
}

function matchesAny(route, patterns) {
  if (!patterns || patterns.length === 0) return false;
  return patterns.some((pattern) => patternToRegExp(pattern).test(route));
}

function normalizeRouteInput(route) {
  const cleaned = String(route || '').trim().replace(/^\/+|\/+$/g, '');
  return cleaned === '' ? 'index' : cleaned;
}

/**
 * Recursively discover all static routes inside Nuxt's `.output/public` directory.
 * A directory is considered a route if and only if it contains an `index.html`.
 */
export function discoverRoutes(inputDir, options = {}) {
  if (!existsSync(inputDir)) {
    throw new Error(
      `Nuxt static output directory not found: ${inputDir}\nRun "nuxt generate" first before exporting.`
    );
  }

  const cliRoutes = Array.isArray(options.cliRoutes)
    ? options.cliRoutes.map(normalizeRouteInput).filter(Boolean)
    : [];

  if (cliRoutes.length > 0) {
    const validated = [];
    for (const route of cliRoutes) {
      const htmlPath = route === 'index'
        ? join(inputDir, 'index.html')
        : join(inputDir, route, 'index.html');
      if (!existsSync(htmlPath)) {
        throw new Error(`Requested route "${route}" not found at ${htmlPath}`);
      }
      if (!validated.includes(route)) {
        validated.push(route);
      }
    }
    return validated;
  }

  const found = [];

  if (existsSync(join(inputDir, 'index.html'))) {
    found.push('index');
  }

  function walk(currentDir, relativePrefix) {
    const entries = readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith('.') || IGNORED_DIRS.has(entry.name)) continue;

      const fullPath = join(currentDir, entry.name);
      const routePath = relativePrefix ? `${relativePrefix}/${entry.name}` : entry.name;

      if (existsSync(join(fullPath, 'index.html'))) {
        found.push(routePath);
      }

      // Recurse to discover nested routes (e.g. es/evento)
      walk(fullPath, routePath);
    }
  }

  walk(inputDir, '');

  const include = options.include || [];
  const exclude = options.exclude || [];

  const filtered = found.filter((route) => {
    if (include.length > 0 && !matchesAny(route, include)) return false;
    if (exclude.length > 0 && matchesAny(route, exclude)) return false;
    return true;
  });

  // Sort deterministically with 'index' always first
  return filtered.sort((a, b) => {
    if (a === 'index') return -1;
    if (b === 'index') return 1;
    return a.localeCompare(b);
  });
}

/**
 * Resolve the source index.html path for a route inside inputDir.
 */
export function getRouteHtmlPath(inputDir, route) {
  return route === 'index'
    ? join(inputDir, 'index.html')
    : join(inputDir, route, 'index.html');
}
