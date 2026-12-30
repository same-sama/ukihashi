import React from 'react';

export type FileGlyphKind =
  | 'react'
  | 'ts'
  | 'js'
  | 'css'
  | 'scss'
  | 'md'
  | 'json'
  | 'html'
  | 'txt'
  | 'py'
  | 'rust'
  | 'go'
  | 'shell'
  | 'config'
  | 'sql'
  | 'pdf'
  | 'sheet'
  | 'image'
  | 'video'
  | 'audio'
  | 'archive'
  | 'generic';

export interface ResolvedFileGlyph {
  kind: FileGlyphKind;
  isTest: boolean;
}

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'bmp', 'ico']);
const VIDEO_EXTS = new Set(['mp4', 'mov', 'webm', 'm4v', 'ogv', 'avi', 'mkv']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac']);
const SHEET_EXTS = new Set(['csv', 'tsv', 'xls', 'xlsx', 'numbers']);
const ARCHIVE_EXTS = new Set(['zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar', 'dmg', 'pkg']);
const SHELL_EXTS = new Set(['sh', 'bash', 'zsh', 'fish', 'ps1']);
const CONFIG_EXTS = new Set(['yaml', 'yml', 'toml', 'ini', 'env', 'conf', 'lock', 'plist']);
const HTML_EXTS = new Set(['html', 'htm', 'xml', 'vue', 'svelte']);
const SQL_EXTS = new Set(['sql', 'sqlite', 'sqlite3', 'db']);
const TXT_EXTS = new Set(['txt', 'log', 'rtf', 'doc', 'docx']);

function normalizeFileName(nameOrPath: string): { base: string; ext: string } {
  const cleaned = nameOrPath
    .trim()
    .replace(/^file:\/\//i, '')
    .replace(/#L\d+(?:-L?\d+)?$/i, '')
    .replace(/:\d+(?::\d+)?$/, '')
    .replace(/[?#].*$/, '')
    .replace(/\\/g, '/');
  const slashIdx = cleaned.lastIndexOf('/');
  const base = (slashIdx >= 0 ? cleaned.slice(slashIdx + 1) : cleaned).toLowerCase();
  const dotIdx = base.lastIndexOf('.');
  const ext = dotIdx > 0 && dotIdx < base.length - 1 ? base.slice(dotIdx + 1) : '';
  return { base, ext };
}

const FRAMEWORK_NON_FILES = new Set([
  'node.js',
  'next.js',
  'vue.js',
  'nuxt.js',
  'react.js',
  'sql.js',
  'd3.js',
  'three.js',
  'chart.js',
  'p5.js',
  'alpine.js',
  'solid.js',
  'reveal.js',
  'express.js',
  'electron.js',
  'nest.js',
  'vite.js',
  'bun.js',
  'deno.js',
  'ember.js',
  'backbone.js',
  'angular.js',
]);

const BARE_FILE_REF_RE =
  /(^|[\s(（[【「『《：:，,、；;\u4e00-\u9fff\u3040-\u30ff])((?:\.?\.?\/|~\/)?(?:[a-zA-Z0-9_.@-]+\/)*[a-zA-Z0-9_][a-zA-Z0-9_.-]*\.(?:txt|md|mdx|markdown|ts|tsx|js|jsx|mjs|cjs|css|scss|sass|less|html|json|jsonc|yaml|yml|toml|py|rs|go|swift|java|kt|c|cpp|h|hpp|sh|zsh|bash|sql|log|csv|xml|pdf|png|jpe?g|gif|webp|svg|mp4|mov|webm|m4v|mp3|wav|m4a|zip)(?::\d+(?::\d+)?)?(?:#L\d+(?:-L?\d+)?)?)(?=$|[\s)）\]】」』》.,;:!?，。；：！？、\u4e00-\u9fff\u3040-\u30ff])/gi;

const MARKDOWN_SKIP_SEGMENT_RE =
  /(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]+`|!?\[[^\]]*\]\([^)\n]+\)|https?:\/\/[^\s<>)\]]+)/g;

/**
 * Safely promotes unmistakable bare local file paths/names in Markdown prose
 * (e.g. `notes.txt`, `src/renderer/index.css`, `DESIGN_STANDARD.md`) into
 * clickable Markdown file links while leaving code blocks, inline code,
 * URLs, existing links, and JS framework names untouched.
 */
export function linkifyMarkdownFileRefs(markdown: string, allowRelative: boolean): string {
  if (!markdown) return markdown;
  let result = '';
  let lastIndex = 0;

  const rewriteProse = (segment: string): string =>
    segment.replace(BARE_FILE_REF_RE, (full, lead: string, token: string) => {
      const lower = token.toLowerCase().replace(/#l\d+(?:-l?\d+)?$/i, '').replace(/:\d+(?::\d+)?$/, '');
      if (FRAMEWORK_NON_FILES.has(lower)) return full;
      const isAbsolute = token.startsWith('/') || token.startsWith('~/');
      if (!allowRelative && !isAbsolute) return full;
      // Avoid matching domain-like tokens containing `www.` or `.com/`
      if (/(?:^|\.)(?:com|org|net|io|dev|ai|app|gov|edu)\//i.test(token)) return full;
      const displayLabel = isAbsolute ? token.split('/').pop() || token : token;
      return `${lead}[${displayLabel}](${token})`;
    });

  for (const match of markdown.matchAll(MARKDOWN_SKIP_SEGMENT_RE)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      result += rewriteProse(markdown.slice(lastIndex, idx));
    }
    result += match[0];
    lastIndex = idx + match[0].length;
  }
  if (lastIndex < markdown.length) {
    result += rewriteProse(markdown.slice(lastIndex));
  }
  return result;
}

export function resolveFileGlyph(nameOrPath: string): ResolvedFileGlyph {
  const { base, ext } = normalizeFileName(nameOrPath);
  const isTest = /\.(?:test|spec)\.[a-z0-9]+$/i.test(base);

  if (ext === 'tsx' || ext === 'jsx') return { kind: 'react', isTest };
  if (ext === 'ts' || ext === 'mts' || ext === 'cts') return { kind: 'ts', isTest };
  if (ext === 'js' || ext === 'mjs' || ext === 'cjs') return { kind: 'js', isTest };
  if (ext === 'css') return { kind: 'css', isTest };
  if (ext === 'scss' || ext === 'sass' || ext === 'less') return { kind: 'scss', isTest };
  if (ext === 'md' || ext === 'mdx' || ext === 'markdown') return { kind: 'md', isTest };
  if (ext === 'json' || ext === 'jsonc' || ext === 'jsonl') return { kind: 'json', isTest };
  if (HTML_EXTS.has(ext)) return { kind: 'html', isTest };
  if (TXT_EXTS.has(ext)) return { kind: 'txt', isTest };
  if (ext === 'py' || ext === 'pyi') return { kind: 'py', isTest };
  if (ext === 'rs') return { kind: 'rust', isTest };
  if (ext === 'go') return { kind: 'go', isTest };
  if (SHELL_EXTS.has(ext)) return { kind: 'shell', isTest };
  if (CONFIG_EXTS.has(ext) || base.startsWith('.env') || base === 'dockerfile') {
    return { kind: 'config', isTest };
  }
  if (SQL_EXTS.has(ext)) return { kind: 'sql', isTest };
  if (ext === 'pdf') return { kind: 'pdf', isTest };
  if (SHEET_EXTS.has(ext)) return { kind: 'sheet', isTest };
  if (IMAGE_EXTS.has(ext)) return { kind: 'image', isTest };
  if (VIDEO_EXTS.has(ext)) return { kind: 'video', isTest };
  if (AUDIO_EXTS.has(ext)) return { kind: 'audio', isTest };
  if (ARCHIVE_EXTS.has(ext)) return { kind: 'archive', isTest };
  return { kind: 'generic', isTest };
}

/**
 * Handcrafted editorial file-type SVG glyph suite calibrated to sit naturally
 * inline inside prose (Antigravity-style) as well as in tabs, file trees, and cards.
 * Uses semantic `--ag-ft-*` CSS variables so colors adapt cleanly in Light and Dark themes.
 */
export const LanguageFileIcon: React.FC<{
  nameOrPath: string;
  className?: string;
}> = ({ nameOrPath, className = 'h-3.5 w-3.5 shrink-0' }) => {
  const { kind, isTest } = resolveFileGlyph(nameOrPath);
  const common = {
    viewBox: '0 0 16 16',
    fill: 'none',
    'aria-hidden': true as const,
    className,
  };

  switch (kind) {
    case 'react': {
      const color = isTest ? 'var(--ag-ft-test)' : 'var(--ag-ft-react)';
      return (
        <svg {...common} style={{ color }}>
          <circle cx="8" cy="8" r="1.45" fill="currentColor" />
          <ellipse cx="8" cy="8" rx="6.2" ry="2.45" stroke="currentColor" strokeWidth="1.1" />
          <ellipse
            cx="8"
            cy="8"
            rx="6.2"
            ry="2.45"
            stroke="currentColor"
            strokeWidth="1.1"
            transform="rotate(60 8 8)"
          />
          <ellipse
            cx="8"
            cy="8"
            rx="6.2"
            ry="2.45"
            stroke="currentColor"
            strokeWidth="1.1"
            transform="rotate(120 8 8)"
          />
        </svg>
      );
    }

    case 'ts': {
      const color = isTest ? 'var(--ag-ft-test)' : 'var(--ag-ft-ts)';
      return (
        <svg {...common} style={{ color }}>
          {/* Crisp geometric TS monogram */}
          <path
            d="M2.2 4.6h5.4M4.9 4.6v7.1"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M13.5 6.05c-.35-.95-1.15-1.45-2.2-1.45-1.15 0-1.95.62-1.95 1.52 0 .95.7 1.38 1.85 1.68l.65.18c1.15.3 1.8.78 1.8 1.78 0 1.15-.95 1.94-2.3 1.94-1.25 0-2.1-.55-2.45-1.5"
            stroke="currentColor"
            strokeWidth="1.55"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    }

    case 'js': {
      const color = isTest ? 'var(--ag-ft-test)' : 'var(--ag-ft-js)';
      return (
        <svg {...common} style={{ color }}>
          <path
            d="M6.4 4.5v5.3c0 1.25-.7 1.9-1.75 1.9-.75 0-1.3-.32-1.65-.92"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M13.4 6.05c-.35-.95-1.1-1.45-2.1-1.45-1.12 0-1.88.62-1.88 1.52 0 .95.68 1.38 1.8 1.68l.6.18c1.12.3 1.78.78 1.78 1.78 0 1.15-.92 1.94-2.22 1.94-1.2 0-2.02-.55-2.38-1.5"
            stroke="currentColor"
            strokeWidth="1.55"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    }

    case 'md':
      return (
        <svg {...common} style={{ color: 'var(--ag-ft-md)' }}>
          {/* Iconic M↓ Markdown glyph */}
          <path
            d="M1.9 11.4V4.8l2.55 3.45L7 4.8v6.6"
            stroke="currentColor"
            strokeWidth="1.45"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M11.8 4.8v6.4M9.7 9.1l2.1 2.2 2.1-2.2"
            stroke="currentColor"
            strokeWidth="1.45"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'css':
    case 'scss':
      return (
        <svg {...common} style={{ color: kind === 'scss' ? 'var(--ag-ft-scss)' : 'var(--ag-ft-css)' }}>
          {/* Crisp editorial {} curly braces */}
          <path
            d="M5.9 3.1c-1.1 0-1.65.58-1.65 1.65v1.65c0 .9-.48 1.35-1.25 1.6.77.25 1.25.7 1.25 1.6v1.65c0 1.07.55 1.65 1.65 1.65"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M10.1 3.1c1.1 0 1.65.58 1.65 1.65v1.65c0 .9.48 1.35 1.25 1.6-.77.25-1.25.7-1.25 1.6v1.65c0 1.07-.55 1.65-1.65 1.65"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'json':
      return (
        <svg {...common} style={{ color: 'var(--ag-ft-json)' }}>
          <path
            d="M5.7 3.2c-1 0-1.5.55-1.5 1.55v1.65c0 .85-.45 1.35-1.15 1.6.7.25 1.15.75 1.15 1.6v1.65c0 1 .5 1.55 1.5 1.55"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M10.3 3.2c1 0 1.5.55 1.5 1.55v1.65c0 .85.45 1.35 1.15 1.6-.7.25-1.15.75-1.15 1.6v1.65c0 1-.5 1.55-1.5 1.55"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="8" cy="6.6" r="0.95" fill="currentColor" />
          <circle cx="8" cy="9.6" r="0.95" fill="currentColor" />
        </svg>
      );

    case 'html':
      return (
        <svg {...common} style={{ color: 'var(--ag-ft-html)' }}>
          <path
            d="M5.3 4.8 2.2 8l3.1 3.2M10.7 4.8 13.8 8l-3.1 3.2M9 3.6 7 12.4"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'txt':
      return (
        <svg {...common} style={{ color: 'var(--ag-ft-txt)' }}>
          {/* Clean miniature editorial page with text lines */}
          <path
            d="M3.5 2.4h6l3 3v8.2a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1V3.4a1 1 0 0 1 1-1Z"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <path d="M9.3 2.5v3h3" stroke="currentColor" strokeWidth="1.15" strokeLinejoin="round" />
          <path
            d="M5.4 8h5.2M5.4 10.3h5.2M5.4 12.5h3.2"
            stroke="currentColor"
            strokeWidth="1.15"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'py':
      return (
        <svg {...common}>
          <path
            d="M7.9 2.3c-2.2 0-2.6.9-2.6 2.1v1.4h3v.7H4.2c-1.1 0-2 .8-2 2.4s.8 2.4 2 2.4h1.1V9.8c0-1.1.9-2 2-2h2.8c1 0 1.7-.7 1.7-1.7V4.4c0-1.2-.9-2.1-3.9-2.1Z"
            fill="var(--ag-ft-py)"
          />
          <circle cx="6.6" cy="4.1" r="0.6" fill="var(--ag-canvas)" />
          <path
            d="M8.1 13.7c2.2 0 2.6-.9 2.6-2.1v-1.4h-3v-.7h4.1c1.1 0 2-.8 2-2.4s-.8-2.4-2-2.4h-1.1v1.5c0 1.1-.9 2-2 2H5.9c-1 0-1.7.7-1.7 1.7v1.7c0 1.2.9 2.1 3.9 2.1Z"
            fill="var(--ag-ft-py-alt)"
          />
          <circle cx="9.4" cy="11.9" r="0.6" fill="var(--ag-canvas)" />
        </svg>
      );

    case 'rust':
      return (
        <svg {...common} style={{ color: 'var(--ag-ft-rust)' }}>
          <circle cx="8" cy="8" r="4.1" stroke="currentColor" strokeWidth="1.35" />
          <circle cx="8" cy="8" r="1.45" fill="currentColor" />
          <path
            d="M8 2.1v1.3M8 12.6v1.3M2.1 8h1.3M12.6 8h1.3M3.8 3.8l.95.95M11.25 11.25l.95.95M12.2 3.8l-.95.95M4.75 11.25l-.95.95"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'go':
      return (
        <svg {...common} style={{ color: 'var(--ag-ft-go)' }}>
          <path
            d="M6.9 6.3a2.6 2.6 0 1 0 .2 3.4V8.3H5.2"
            stroke="currentColor"
            strokeWidth="1.45"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="11.6" cy="8.1" r="2.55" stroke="currentColor" strokeWidth="1.45" />
        </svg>
      );

    case 'shell':
      return (
        <svg {...common} style={{ color: 'var(--ag-ft-shell)' }}>
          <path
            d="M3 4.8 6.8 8 3 11.2M8.1 11.2h4.9"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'config':
      return (
        <svg {...common} style={{ color: 'var(--ag-ft-config)' }}>
          <path
            d="M2.5 4.8h11M2.5 8h11M2.5 11.2h11"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="round"
          />
          <circle cx="5.6" cy="4.8" r="1.45" fill="var(--ag-canvas)" stroke="currentColor" strokeWidth="1.25" />
          <circle cx="10.4" cy="8" r="1.45" fill="var(--ag-canvas)" stroke="currentColor" strokeWidth="1.25" />
          <circle cx="6.8" cy="11.2" r="1.45" fill="var(--ag-canvas)" stroke="currentColor" strokeWidth="1.25" />
        </svg>
      );

    case 'sql':
      return (
        <svg {...common} style={{ color: 'var(--ag-ft-sql)' }}>
          <ellipse cx="8" cy="4.2" rx="4.8" ry="1.8" stroke="currentColor" strokeWidth="1.25" />
          <path
            d="M3.2 4.2v7.6c0 1 2.15 1.8 4.8 1.8s4.8-.8 4.8-1.8V4.2"
            stroke="currentColor"
            strokeWidth="1.25"
          />
          <path d="M3.2 8c0 1 2.15 1.8 4.8 1.8s4.8-.8 4.8-1.8" stroke="currentColor" strokeWidth="1.15" />
        </svg>
      );

    case 'pdf':
      return (
        <svg {...common} style={{ color: 'var(--ag-ft-pdf)' }}>
          <path
            d="M3.5 2.4h6l3 3v8.2a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1V3.4a1 1 0 0 1 1-1Z"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <path d="M9.3 2.5v3h3" stroke="currentColor" strokeWidth="1.15" strokeLinejoin="round" />
          <path
            d="M5.5 11.4c1.3-2.4 2.1-4.3 2.3-4.3.3 0 .8 2.2 2.7 3.7-1.9-.2-3.5.1-5 .6Z"
            stroke="currentColor"
            strokeWidth="1.15"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'sheet':
      return (
        <svg {...common} style={{ color: 'var(--ag-ft-sheet)' }}>
          <rect x="2.4" y="2.8" width="11.2" height="10.4" rx="1.6" stroke="currentColor" strokeWidth="1.2" />
          <path
            d="M2.6 6.2h10.8M2.6 9.6h10.8M6.6 3v10"
            stroke="currentColor"
            strokeWidth="1.15"
          />
        </svg>
      );

    case 'image':
      return (
        <svg {...common} style={{ color: 'var(--ag-ft-image)' }}>
          <rect x="2.3" y="2.8" width="11.4" height="10.4" rx="1.8" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="5.7" cy="6" r="1.1" fill="currentColor" />
          <path
            d="M3.2 11.8 6.4 8.6l2.1 2 1.8-1.8 2.6 3"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'video':
      return (
        <svg {...common} style={{ color: 'var(--ag-ft-video)' }}>
          <rect x="2.2" y="3" width="11.6" height="10" rx="2" stroke="currentColor" strokeWidth="1.2" />
          <path d="M6.8 5.9 10.6 8l-3.8 2.1V5.9Z" fill="currentColor" />
        </svg>
      );

    case 'audio':
      return (
        <svg {...common} style={{ color: 'var(--ag-ft-audio)' }}>
          <path
            d="M3 6.8v2.4M5.5 4.8v6.4M8 3v10M10.5 5.2v5.6M13 6.8v2.4"
            stroke="currentColor"
            strokeWidth="1.45"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'archive':
      return (
        <svg {...common} style={{ color: 'var(--ag-ft-archive)' }}>
          <rect x="2.6" y="2.6" width="10.8" height="10.8" rx="1.8" stroke="currentColor" strokeWidth="1.2" />
          <path
            d="M8 2.8v2M8 6.3v1.5M6.7 9.2h2.6v2.1a.6.6 0 0 1-.6.6H7.3a.6.6 0 0 1-.6-.6V9.2Z"
            stroke="currentColor"
            strokeWidth="1.15"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    default:
      return (
        <svg {...common} style={{ color: 'var(--ag-ft-generic)' }}>
          <path
            d="M3.5 2.4h6l3 3v8.2a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1V3.4a1 1 0 0 1 1-1Z"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <path d="M9.3 2.5v3h3" stroke="currentColor" strokeWidth="1.15" strokeLinejoin="round" />
        </svg>
      );
  }
};
