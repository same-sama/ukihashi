import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getAgentComplianceNotice } from '../src/shared/agent-catalog';
import {
  SUPPORTED_LOCALES,
  formatMessage,
  normalizeLanguagePreference,
  resolveLocale,
} from '../src/shared/i18n';
import {
  formatEffortLabel,
  formatSelectionLabel,
  formatStoredModelLabel,
  modelRequestLabel,
} from '../src/shared/model-selection';
import {
  localizeRoomLockError,
  validateAgentDeleteLock,
  validateAgentProviderUpdateLock,
  validateRoomUpdateLock,
} from '../src/shared/room-locks';
import { ALL_MESSAGE_CATALOGS } from '../src/renderer/i18n/messages';

const CJK_RE = /[\u4e00-\u9fff]/;
const OBSOLETE_ROOM_TERM_RE =
  /协作工作区|无工作区|临时工作区|新工作区|源工作区|原工作区|工作区主控|工作区|临时区/;

function extractPlaceholders(template: string): string[] {
  const matches = [...template.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]);
  return [...new Set(matches)].sort();
}

function hasStrayBraces(template: string): boolean {
  const stripped = template.replace(/\{[a-zA-Z0-9_]+\}/g, '');
  return stripped.includes('{') || stripped.includes('}');
}

function walkTsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkTsFiles(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe('shared i18n helpers', () => {
  it('resolves explicit and system locale preferences', () => {
    expect(resolveLocale('zh-CN', 'en-US')).toBe('zh-CN');
    expect(resolveLocale('en-US', 'zh-CN')).toBe('en-US');
    expect(resolveLocale('ja-JP', 'zh-CN')).toBe('ja-JP');

    expect(resolveLocale('system', 'zh-Hans-CN')).toBe('zh-CN');
    expect(resolveLocale('system', 'zh_TW')).toBe('zh-CN');
    expect(resolveLocale('system', 'ja')).toBe('ja-JP');
    expect(resolveLocale('system', 'ja-JP')).toBe('ja-JP');
    expect(resolveLocale('system', 'en-GB')).toBe('en-US');
    expect(resolveLocale('system', 'fr-FR')).toBe('en-US');
    expect(resolveLocale(undefined, null)).toBe('en-US');

    expect(normalizeLanguagePreference('ja-JP')).toBe('ja-JP');
    expect(normalizeLanguagePreference('invalid')).toBe('system');
  });

  it('formats simple interpolation placeholders safely', () => {
    expect(formatMessage('Hello {name}, {count} items', { name: 'Ukihashi', count: 0 })).toBe(
      'Hello Ukihashi, 0 items'
    );
    expect(formatMessage('Missing {keep} and {empty}', { empty: null })).toBe(
      'Missing {keep} and '
    );
  });

  it('localizes room-lock errors with Scheme B Room terminology while preserving error codes', () => {
    const coord = { mode: 'coordinator' as const, leadAgentId: 'lead-1' };
    const lead = { id: 'lead-1', role: 'lead' as const, provider: 'codex_cli' as const };

    for (const locale of SUPPORTED_LOCALES) {
      let msg = '';
      try {
        validateRoomUpdateLock(coord, { mode: 'peer' }, 1, locale);
      } catch (err) {
        msg = (err as Error).message;
      }
      expect(msg).toContain('ROOM_MODE_LOCKED');
      expect(msg).not.toMatch(/工作区/);

      expect(() =>
        validateAgentProviderUpdateLock(coord, lead, 'claude_cli', locale)
      ).toThrow(/ROOM_LEAD_PROVIDER_LOCKED/);
      expect(() => validateAgentDeleteLock(coord, lead, locale)).toThrow(/ROOM_LEAD_LOCKED/);
    }

    expect(localizeRoomLockError('ROOM_MODE_LOCKED: raw', 'en-US')).toContain('room');
    expect(localizeRoomLockError('ROOM_LEAD_LOCKED: raw', 'ja-JP')).toContain('ルーム');
    expect(localizeRoomLockError('ROOM_LEAD_PROVIDER_LOCKED: raw', 'zh-CN')).toContain('新房间');
    expect(localizeRoomLockError('UNRELATED', 'en-US')).toBeNull();
  });

  it('localizes model effort & catalog compliance notices across all 3 locales', () => {
    expect(formatEffortLabel('high', 'zh-CN')).toBe('高');
    expect(formatEffortLabel('high', 'en-US')).toBe('High');
    expect(formatEffortLabel('xhigh', 'ja-JP')).toBe('最高');
    expect(formatSelectionLabel({ model: 'gpt-5', effort: 'medium' }, 'en-US')).toBe(
      'gpt-5 · Medium'
    );
    expect(formatStoredModelLabel('gpt-5 · low', 'ja-JP')).toBe('gpt-5 · 低');
    expect(
      modelRequestLabel(
        { provider: 'codex_cli', args: [], model: '', effort: '' },
        null,
        'en-US'
      )
    ).toBe('CLI default');

    expect(getAgentComplianceNotice('antigravity', 'zh-CN')).toContain('互斥锁');
    expect(getAgentComplianceNotice('antigravity', 'en-US')).toContain('mutex');
    expect(getAgentComplianceNotice('antigravity', 'ja-JP')).toContain('排他ロック');
  });
});

describe('renderer trilingual message catalogs', () => {
  it('provides non-empty zh-CN / en-US / ja-JP entries with matching placeholders and zero obsolete workspace terms', () => {
    const namespaces = Object.keys(ALL_MESSAGE_CATALOGS);
    expect(namespaces.length).toBeGreaterThanOrEqual(9);

    const issues: string[] = [];
    let totalKeys = 0;

    // Intentional empty word-order affixes around inline <code>/<strong> nodes (e.g. Japanese SOV)
    const intentionalEmptyAffixes = new Set([
      'app.removeWorktreeDeleteBranchAfter:zh-CN',
      'app.removeWorktreeDeleteBranchAfter:en-US',
      'creation.wizard.autoBoxP1:en-US',
    ]);

    for (const [ns, catalog] of Object.entries(ALL_MESSAGE_CATALOGS)) {
      const keys = Object.keys(catalog);
      expect(keys.length).toBeGreaterThan(0);
      totalKeys += keys.length;

      for (const key of keys) {
        const entry = catalog[key];
        const basePlaceholders = extractPlaceholders(entry['zh-CN'] ?? '');

        for (const locale of SUPPORTED_LOCALES) {
          const text = entry[locale];
          if (typeof text !== 'string') {
            issues.push(`${ns}.${key} [${locale}] is not a string`);
            continue;
          }
          if (text.trim().length === 0) {
            if (!intentionalEmptyAffixes.has(`${ns}.${key}:${locale}`)) {
              issues.push(`${ns}.${key} [${locale}] is empty`);
            }
            continue;
          }
          if (hasStrayBraces(text)) {
            issues.push(`${ns}.${key} [${locale}] has stray/non-identifier braces: ${text}`);
          }
          const ph = extractPlaceholders(text);
          if (ph.join(',') !== basePlaceholders.join(',')) {
            issues.push(
              `${ns}.${key} [${locale}] placeholder mismatch: expected [${basePlaceholders.join(', ')}], got [${ph.join(', ')}]`
            );
          }
        }

        if (CJK_RE.test(entry['en-US'])) {
          issues.push(`${ns}.${key} [en-US] contains stray CJK: ${entry['en-US']}`);
        }
        if (OBSOLETE_ROOM_TERM_RE.test(entry['zh-CN'])) {
          issues.push(`${ns}.${key} [zh-CN] contains obsolete workspace term: ${entry['zh-CN']}`);
        }
      }
    }

    expect(totalKeys).toBeGreaterThan(1000);
    expect(issues).toEqual([]);
  });

  it('has no hardcoded zh-CN toLocale calls or unexpected CJK UI strings in src/renderer', () => {
    const rendererRoot = path.resolve(process.cwd(), 'src/renderer');
    const files = walkTsFiles(rendererRoot);
    const hardcodedLocaleHits: string[] = [];
    const unexpectedCjkHits: string[] = [];

    // Explicit allowlist for backend-message/caption parsing regexes (not UI display strings)
    const allowedCjkPatterns = [
      /src\/renderer\/components\/ChatPane\.tsx:.*body\.match\(/,
      /src\/renderer\/components\/MessageMedia\.tsx:.*发送了\\s\+\\d\+/,
      /src\/renderer\/utils\/timeline\.ts:.*msg\.body\.includes\(['"](?:尚未挂起|未挂起监听)['"]\)/,
      /src\/renderer\/i18n\/index\.tsx:.*Ukihashi · 浮橋/,
    ];

    for (const file of files) {
      const rel = path.relative(process.cwd(), file).replace(/\\/g, '/');
      if (rel.startsWith('src/renderer/i18n/messages/')) continue;

      const lines = fs.readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (
          trimmed.startsWith('//') ||
          trimmed.startsWith('*') ||
          trimmed.startsWith('/*') ||
          trimmed.startsWith('{/*')
        ) {
          return;
        }
        if (/toLocale\w*\(\s*['"]zh-CN/.test(line)) {
          hardcodedLocaleHits.push(`${rel}:${idx + 1}: ${trimmed}`);
        }
        if (CJK_RE.test(line)) {
          const ref = `${rel}:${idx + 1}: ${trimmed}`;
          if (!allowedCjkPatterns.some((re) => re.test(ref))) {
            unexpectedCjkHits.push(ref);
          }
        }
      });
    }

    expect(hardcodedLocaleHits).toEqual([]);
    expect(unexpectedCjkHits).toEqual([]);
  });
});
