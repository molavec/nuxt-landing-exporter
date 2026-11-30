import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const DEFAULT_CONFIG = {
  scopeId: 'lp-root',
  scopePerRoute: false,
  classPrefix: 'lp-',
  outDir: 'compiled',
  inputDir: '.output/public',
  clean: true,
  alpine: {
    mode: 'auto', // 'auto' | 'always' | 'never'
    cdnUrl: 'https://cdn.jsdelivr.net/npm/alpinejs@3.x.x/dist/cdn.min.js',
    plugins: [],
    dynamicFallback: false,
  },
  fonts: {
    googleFontsUrl: '',
    strategy: 'import', // 'import' | 'link'
  },
  assets: {
    baseUrl: '',
    warnRelative: true,
  },
  scripts: {
    dir: 'app/landing-scripts',
    cmsSafe: true,
  },
  features: {
    paramForwarder: false,
  },
  routes: {
    include: [],
    exclude: [],
  },
  theme: {
    colors: {},
    fonts: {},
  },
};

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function deepMerge(base, override) {
  const result = { ...base };
  if (!isPlainObject(override)) return result;

  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    if (isPlainObject(value) && isPlainObject(result[key])) {
      result[key] = deepMerge(result[key], value);
    } else {
      result[key] = value;
    }
  }
  return result;
}

/**
 * Normalize legacy template.config.json fields into the modern landing.config.json schema.
 */
function normalizeLegacyConfig(raw) {
  const normalized = { ...raw };

  if (typeof raw.alpineCdnUrl === 'string') {
    normalized.alpine = {
      ...(isPlainObject(raw.alpine) ? raw.alpine : {}),
      cdnUrl: raw.alpine?.cdnUrl || raw.alpineCdnUrl,
    };
  }

  if (typeof raw.googleFontsUrl === 'string') {
    normalized.fonts = {
      ...(isPlainObject(raw.fonts) ? raw.fonts : {}),
      googleFontsUrl: raw.fonts?.googleFontsUrl || raw.googleFontsUrl,
    };
  }

  return normalized;
}

/**
 * Load and validate configuration from landing.config.json (or legacy template.config.json).
 */
export function loadConfig(rootDir, options = {}) {
  const resolvedRoot = resolve(rootDir || process.cwd());
  let configPath = options.configPath ? resolve(resolvedRoot, options.configPath) : null;
  let loadedFrom = null;
  let rawConfig = {};

  if (configPath) {
    if (!existsSync(configPath)) {
      throw new Error(`Configuration file not found: ${configPath}`);
    }
    rawConfig = JSON.parse(readFileSync(configPath, 'utf-8'));
    loadedFrom = configPath;
  } else {
    const primaryPath = join(resolvedRoot, 'landing.config.json');
    const legacyPath = join(resolvedRoot, 'template.config.json');

    if (existsSync(primaryPath)) {
      rawConfig = JSON.parse(readFileSync(primaryPath, 'utf-8'));
      loadedFrom = primaryPath;
    } else if (existsSync(legacyPath)) {
      rawConfig = JSON.parse(readFileSync(legacyPath, 'utf-8'));
      loadedFrom = legacyPath;
    }
  }

  const normalizedRaw = normalizeLegacyConfig(rawConfig);
  const merged = deepMerge(DEFAULT_CONFIG, normalizedRaw);

  // Apply programmatic / CLI overrides
  if (options.outDir) merged.outDir = options.outDir;
  if (options.inputDir) merged.inputDir = options.inputDir;
  if (options.scopeId) merged.scopeId = options.scopeId;
  if (typeof options.clean === 'boolean') merged.clean = options.clean;
  if (typeof options.scopePerRoute === 'boolean') merged.scopePerRoute = options.scopePerRoute;
  if (options.assetBaseUrl !== undefined) merged.assets.baseUrl = options.assetBaseUrl;
  if (options.fontsStrategy) merged.fonts.strategy = options.fontsStrategy;
  if (options.alpineMode) merged.alpine.mode = options.alpineMode;

  // Sanitize normalized values
  merged.scopeId = String(merged.scopeId || 'lp-root').replace(/^#/, '').trim();
  if (!/^[a-zA-Z][\w-]*$/.test(merged.scopeId)) {
    throw new Error(`Invalid scopeId "${merged.scopeId}". Must start with a letter and contain only letters, digits, "_" or "-".`);
  }

  if (!['auto', 'always', 'never'].includes(merged.alpine.mode)) {
    throw new Error(`Invalid alpine.mode "${merged.alpine.mode}". Expected "auto", "always", or "never".`);
  }

  if (!['import', 'link'].includes(merged.fonts.strategy)) {
    throw new Error(`Invalid fonts.strategy "${merged.fonts.strategy}". Expected "import" or "link".`);
  }

  merged.assets.baseUrl = String(merged.assets.baseUrl || '').replace(/\/+$/, '');
  merged.alpine.plugins = Array.isArray(merged.alpine.plugins) ? merged.alpine.plugins.filter(Boolean) : [];
  merged.routes.include = Array.isArray(merged.routes.include) ? merged.routes.include.filter(Boolean) : [];
  merged.routes.exclude = Array.isArray(merged.routes.exclude) ? merged.routes.exclude.filter(Boolean) : [];

  return {
    rootDir: resolvedRoot,
    configPath: loadedFrom,
    config: merged,
  };
}

/**
 * Compute the effective scope ID for a specific route.
 */
export function resolveRouteScopeId(config, route) {
  if (!config.scopePerRoute || route === 'index') {
    return config.scopeId;
  }
  const slug = route
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug ? `${config.scopeId}-${slug}` : config.scopeId;
}
