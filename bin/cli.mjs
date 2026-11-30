#!/usr/bin/env node

import { parseArgs } from 'node:util';
import { exportLandings } from '../src/index.mjs';

const HELP_TEXT = `
nuxt-landing-export — Export Nuxt static pages into isolated, CMS-ready bundles.

Usage:
  nuxt-landing-export [routes...] [options]

Examples:
  nuxt-landing-export                        Export all discovered routes
  nuxt-landing-export index promo            Export only specific routes
  nuxt-landing-export --out exports          Override output directory
  nuxt-landing-export --scope-id my-event    Override wrapper scope ID

Options:
  -c, --config <path>          Path to landing.config.json (default: ./landing.config.json)
  -i, --input <dir>            Nuxt static public dir (default: .output/public)
  -o, --out <dir>              Output directory (default: compiled)
  -s, --scope-id <id>          Override CSS/HTML wrapper scope ID
      --scope-per-route        Append route slug to scope ID for each sub-route
      --asset-base-url <url>   Base URL to rewrite relative /... asset paths
      --fonts <import|link>    Google Fonts loading strategy
      --alpine <auto|always|never>  Alpine.js injection mode
      --no-clean               Do not clean output directory before exporting
  -q, --quiet                  Suppress console output
  -h, --help                   Show this help message
`;

async function run() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      config: { type: 'string', short: 'c' },
      input: { type: 'string', short: 'i' },
      out: { type: 'string', short: 'o' },
      'scope-id': { type: 'string', short: 's' },
      'scope-per-route': { type: 'boolean' },
      'asset-base-url': { type: 'string' },
      fonts: { type: 'string' },
      alpine: { type: 'string' },
      'no-clean': { type: 'boolean' },
      quiet: { type: 'boolean', short: 'q' },
      help: { type: 'boolean', short: 'h' },
    },
  });

  if (values.help) {
    console.log(HELP_TEXT.trim());
    process.exit(0);
  }

  const options = {
    rootDir: process.cwd(),
    routes: positionals,
    configPath: values.config,
    inputDir: values.input,
    outDir: values.out,
    scopeId: values['scope-id'],
    scopePerRoute: values['scope-per-route'],
    assetBaseUrl: values['asset-base-url'],
    fontsStrategy: values.fonts,
    alpineMode: values.alpine,
    clean: values['no-clean'] ? false : undefined,
    silent: Boolean(values.quiet),
  };

  try {
    await exportLandings(options);
  } catch (error) {
    console.error(`\n❌ Export failed: ${error.message}\n`);
    process.exit(1);
  }
}

run();
