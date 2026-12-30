import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { transformSync } from 'esbuild';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const LOCALES = ['zh-CN', 'en-US', 'ja-JP'] as const;
type LocaleCode = (typeof LOCALES)[number];

const VIRTUAL_LOCALE_PREFIX = 'virtual:ukihashi-locale/';
const RESOLVED_LOCALE_PREFIX = `\0${VIRTUAL_LOCALE_PREFIX}`;

interface ExtractedI18nCatalogs {
  byLocale: Record<LocaleCode, Record<string, Record<string, string>>>;
  fileMeta: Map<string, { namespace: string; exportName: string }>;
}

function normalizePathKey(filePath: string): string {
  const slashed = filePath.replace(/\\/g, '/');
  return process.platform === 'win32' ? slashed.toLowerCase() : slashed;
}

function loadI18nMessageCatalogs(rootDir: string): ExtractedI18nCatalogs {
  const messagesDir = path.resolve(rootDir, 'src/renderer/i18n/messages');
  const byLocale: Record<LocaleCode, Record<string, Record<string, string>>> = {
    'zh-CN': {},
    'en-US': {},
    'ja-JP': {},
  };
  const fileMeta = new Map<string, { namespace: string; exportName: string }>();

  const files = fs
    .readdirSync(messagesDir)
    .filter((f) => f.endsWith('.ts') && f !== 'index.ts')
    .sort();

  for (const file of files) {
    const absPath = path.join(messagesDir, file);
    const normalizedPath = normalizePathKey(absPath);
    const namespace = file.replace(/\.ts$/, '');
    const source = fs.readFileSync(absPath, 'utf8');
    const compiled = transformSync(source, {
      loader: 'ts',
      format: 'cjs',
      target: 'es2022',
      sourcefile: absPath,
    });

    const moduleObj: { exports: Record<string, unknown> } = { exports: {} };
    const req = (spec: string) => {
      if (spec.endsWith('shared/i18n')) {
        return { defineMessages: <T,>(catalog: T): T => catalog };
      }
      throw new Error(`[ukihashi-i18n-split] Unexpected import "${spec}" in ${file}`);
    };
    const runner = vm.runInNewContext(
      `(function(exports, require, module) {\n${compiled.code}\n})`,
      Object.create(null)
    ) as (
      exports: Record<string, unknown>,
      require: (s: string) => unknown,
      module: { exports: Record<string, unknown> }
    ) => void;
    runner(moduleObj.exports, req, moduleObj);

    const exportedCatalogs = Object.entries(moduleObj.exports).filter(
      ([, val]) => val !== null && typeof val === 'object'
    );
    if (exportedCatalogs.length !== 1) {
      throw new Error(
        `[ukihashi-i18n-split] Expected 1 exported catalog in ${file}, found ${exportedCatalogs.length}`
      );
    }

    const [exportName, rawCatalog] = exportedCatalogs[0] as [
      string,
      Record<string, Record<string, string>>,
    ];
    fileMeta.set(normalizedPath, { namespace, exportName });

    for (const locale of LOCALES) {
      const dict: Record<string, string> = {};
      for (const [key, entry] of Object.entries(rawCatalog)) {
        const text = entry?.[locale] ?? entry?.['zh-CN'];
        if (typeof text === 'string') {
          dict[key] = text;
        }
      }
      byLocale[locale][namespace] = dict;
    }
  }

  return { byLocale, fileMeta };
}

/**
 * Splits trilingual `src/renderer/i18n/messages/*.ts` catalogs into per-locale lazy Rollup
 * chunks (`i18n-zh-CN`, `i18n-en-US`, `i18n-ja-JP`) during production builds while leaving
 * TypeScript source files, dev HMR, and Vitest untouched.
 */
function ukihashiSplitI18nLocales(): Plugin {
  const rootDir = __dirname;
  const i18nIndexPath = normalizePathKey(path.resolve(rootDir, 'src/renderer/i18n/index.tsx'));
  let extracted: ExtractedI18nCatalogs | null = null;

  const ensureExtracted = (): ExtractedI18nCatalogs => {
    if (!extracted) {
      extracted = loadI18nMessageCatalogs(rootDir);
    }
    return extracted;
  };

  return {
    name: 'ukihashi-split-i18n-locales',
    apply: 'build',
    enforce: 'pre',
    buildStart() {
      if (process.env.VITEST) return;
      extracted = loadI18nMessageCatalogs(rootDir);
    },
    resolveId(source) {
      if (process.env.VITEST) return null;
      if (source.startsWith(VIRTUAL_LOCALE_PREFIX)) {
        return `\0${source}`;
      }
      return null;
    },
    load(id) {
      if (process.env.VITEST) return null;
      if (!id.startsWith(RESOLVED_LOCALE_PREFIX)) return null;
      const locale = id.slice(RESOLVED_LOCALE_PREFIX.length) as LocaleCode;
      const data = ensureExtracted().byLocale[locale];
      if (!data) return null;
      return `export default JSON.parse(${JSON.stringify(JSON.stringify(data))});`;
    },
    transform(code, id) {
      if (process.env.VITEST) return null;
      const cleanId = normalizePathKey(id.split('?')[0]);
      const { fileMeta } = ensureExtracted();

      const meta = fileMeta.get(cleanId);
      if (meta) {
        return {
          code: [
            `import { createLazyCatalog } from '../index';`,
            `export const ${meta.exportName} = createLazyCatalog(${JSON.stringify(meta.namespace)});`,
          ].join('\n'),
          map: null,
        };
      }

      if (cleanId === i18nIndexPath) {
        const bootstrapSnippet = [
          '',
          'registerLocaleLoaders({',
          `  'zh-CN': () => import('${VIRTUAL_LOCALE_PREFIX}zh-CN'),`,
          `  'en-US': () => import('${VIRTUAL_LOCALE_PREFIX}en-US'),`,
          `  'ja-JP': () => import('${VIRTUAL_LOCALE_PREFIX}ja-JP'),`,
          '});',
          'await ensureLocaleLoaded(activeRendererLocale).catch(() => undefined);',
          '',
        ].join('\n');
        return {
          code: `${code}\n${bootstrapSnippet}`,
          map: null,
        };
      }

      return null;
    },
  };
}

const MARKDOWN_PACKAGES = new Set([
  'react-markdown',
  'remark-gfm',
  'property-information',
  'decode-named-character-reference',
  'character-entities',
  'vfile',
  'unified',
  'bail',
  'trough',
  'is-plain-obj',
  'devlop',
  'ccount',
  'escape-string-regexp',
  'markdown-table',
  'longest-streak',
  'comma-separated-tokens',
  'space-separated-tokens',
  'html-url-attributes',
  'trim-lines',
  'zwitch',
  'estree-util-is-identifier-name',
]);

const MARKDOWN_PREFIXES = [
  'mdast-',
  'micromark',
  'unist-',
  'hast-',
  'vfile-',
  'remark-',
  'character-entities-',
];

function getNodeModulePkg(id: string): string | null {
  const normalized = id.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/node_modules/');
  if (idx === -1) return null;
  const rest = normalized.slice(idx + '/node_modules/'.length);
  if (rest.startsWith('@')) {
    const parts = rest.split('/');
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : null;
  }
  return rest.split('/')[0] ?? null;
}

export default defineConfig({
  plugins: [ukihashiSplitI18nLocales(), react()],
  base: './',
  root: '.',
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, 'src/shared'),
      '@renderer': path.resolve(__dirname, 'src/renderer'),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.startsWith(RESOLVED_LOCALE_PREFIX)) {
            return `i18n-${id.slice(RESOLVED_LOCALE_PREFIX.length)}`;
          }
          const normalizedId = id.replace(/\\/g, '/');
          if (
            normalizedId.endsWith('/src/renderer/i18n/index.tsx') ||
            normalizedId.includes('/src/renderer/i18n/messages/')
          ) {
            return 'i18n-runtime';
          }
          const pkg = getNodeModulePkg(id);
          if (!pkg) return undefined;
          if (pkg === 'react' || pkg === 'react-dom' || pkg === 'scheduler') {
            return 'vendor-react';
          }
          if (pkg.startsWith('@xterm/')) {
            return 'vendor-xterm';
          }
          if (pkg === 'lucide-react') {
            return 'vendor-icons';
          }
          if (
            MARKDOWN_PACKAGES.has(pkg) ||
            MARKDOWN_PREFIXES.some((prefix) => pkg.startsWith(prefix))
          ) {
            return 'vendor-markdown';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
