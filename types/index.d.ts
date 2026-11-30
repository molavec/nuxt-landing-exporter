export interface AlpineConfig {
  mode: 'auto' | 'always' | 'never';
  cdnUrl: string;
  plugins: string[];
  dynamicFallback: boolean;
}

export interface FontsConfig {
  googleFontsUrl: string;
  strategy: 'import' | 'link';
}

export interface AssetsConfig {
  baseUrl: string;
  warnRelative: boolean;
}

export interface ScriptsConfig {
  dir: string;
  cmsSafe: boolean;
}

export interface FeaturesConfig {
  paramForwarder: boolean;
}

export interface RoutesFilterConfig {
  include: string[];
  exclude: string[];
}

export interface LandingConfig {
  scopeId: string;
  scopePerRoute: boolean;
  classPrefix: string;
  outDir: string;
  inputDir: string;
  clean: boolean;
  alpine: AlpineConfig;
  fonts: FontsConfig;
  assets: AssetsConfig;
  scripts: ScriptsConfig;
  features: FeaturesConfig;
  routes: RoutesFilterConfig;
  theme?: {
    colors?: Record<string, string>;
    fonts?: Record<string, string[]>;
  };
}

export interface ExportOptions {
  rootDir?: string;
  configPath?: string;
  inputDir?: string;
  outDir?: string;
  scopeId?: string;
  scopePerRoute?: boolean;
  assetBaseUrl?: string;
  fontsStrategy?: 'import' | 'link';
  alpineMode?: 'auto' | 'always' | 'never';
  clean?: boolean;
  routes?: string[];
  silent?: boolean;
}

export interface RouteExportResult {
  route: string;
  scopeId: string;
  outDir: string;
  minifiedOutDir: string;
  includeAlpine: boolean;
  hasCustomJs: boolean;
  scriptFiles: string[];
  warnings: string[];
  sizes: {
    html: number;
    htmlMin: number;
    css: number;
    cssMin: number;
    js: number;
    jsMin: number;
    all: number;
    allMin: number;
  };
}

export interface ExportResult {
  rootDir: string;
  inputDir: string;
  outDir: string;
  config: LandingConfig;
  routes: RouteExportResult[];
}

export declare const DEFAULT_CONFIG: LandingConfig;
export declare function loadConfig(
  rootDir?: string,
  options?: ExportOptions
): { rootDir: string; configPath: string | null; config: LandingConfig };
export declare function resolveRouteScopeId(config: LandingConfig, route: string): string;
export declare function exportLandings(options?: ExportOptions): Promise<ExportResult>;
export declare function scopeCss(
  rawCss: string,
  options: { sourceScopeId: string; targetScopeId?: string }
): Promise<string>;
export declare function minifyCss(css: string): Promise<string>;
export declare function minifyHtml(html: string): Promise<string>;
