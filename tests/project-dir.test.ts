import { describe, expect, it } from 'vitest';
import {
  extractParentDirs,
  formatHomeShortPath,
  getFolderBaseName,
  getProjectDisplayName,
  isSafeProjectDirToTrash,
  isValidSingleFolderSegment,
  joinDisplayPath,
  normalizeProjectPath,
  sanitizeProjectFolderName,
} from '../src/shared/project-dir';

describe('project-dir helpers', () => {
  it('normalizes trailing slashes while preserving root paths', () => {
    expect(normalizeProjectPath('/Users/k/gemini/coagents///')).toBe('/Users/k/gemini/coagents');
    expect(normalizeProjectPath('  /  ')).toBe('/');
    expect(normalizeProjectPath('')).toBe('');
    expect(getFolderBaseName('/Users/k/gemini/coagents/')).toBe('coagents');
  });

  it('prefers custom project display alias and falls back to folder basename', () => {
    const aliases = { '/Users/k/gemini/coagents': '浮橋 Ukihashi' };
    expect(getProjectDisplayName('/Users/k/gemini/coagents/', aliases)).toBe('浮橋 Ukihashi');
    expect(getProjectDisplayName('/Users/k/gemini/other-app', aliases)).toBe('other-app');
    expect(getProjectDisplayName('/Users/k/gemini/coagents', { '/Users/k/gemini/coagents': '   ' })).toBe(
      'coagents'
    );
  });

  it('sanitizes project names into safe single-segment folder names including Unicode', () => {
    expect(sanitizeProjectFolderName('My SaaS App')).toBe('My-SaaS-App');
    expect(sanitizeProjectFolderName('浮橋 桌面端 / v2')).toBe('浮橋-桌面端-v2');
    expect(sanitizeProjectFolderName('  ..//..  ')).toBe('');
    expect(sanitizeProjectFolderName('foo:bar*baz?')).toBe('foo-bar-baz');
  });

  it('validates single folder segments strictly against traversal and forbidden chars', () => {
    expect(isValidSingleFolderSegment('coagents')).toBe(true);
    expect(isValidSingleFolderSegment('浮橋桌面端')).toBe(true);
    expect(isValidSingleFolderSegment('..')).toBe(false);
    expect(isValidSingleFolderSegment('.')).toBe(false);
    expect(isValidSingleFolderSegment('a/b')).toBe(false);
    expect(isValidSingleFolderSegment('a\\b')).toBe(false);
    expect(isValidSingleFolderSegment('   ')).toBe(false);
    expect(isValidSingleFolderSegment('bad:name')).toBe(false);
  });

  it('extracts deduplicated parent directories in order and formats display paths', () => {
    expect(
      extractParentDirs([
        '/Users/k/gemini/coagents/',
        '/Users/k/gemini/notes',
        '/Users/k/work/api',
        '/',
      ])
    ).toEqual(['/Users/k/gemini', '/Users/k/work']);
    expect(joinDisplayPath('/Users/k/gemini/', 'new-app')).toBe('/Users/k/gemini/new-app');
    expect(formatHomeShortPath('/Users/k/gemini/new-app')).toBe('~/gemini/new-app');
  });

  it('guards against trashing system, home, standard user, relative, or protected ancestor directories', () => {
    const opts = {
      homeDir: '/Users/k',
      protectedPaths: ['/Users/k/Library/Application Support/ukihashi', '/Users/k/gemini/coagents'],
    };

    expect(isSafeProjectDirToTrash('', opts)).toEqual({ safe: false, reason: 'empty' });
    expect(isSafeProjectDirToTrash('relative/dir', opts)).toEqual({ safe: false, reason: 'relative' });
    expect(isSafeProjectDirToTrash('/', opts)).toEqual({ safe: false, reason: 'system' });
    expect(isSafeProjectDirToTrash('C:\\', opts)).toEqual({ safe: false, reason: 'system' });
    expect(isSafeProjectDirToTrash('/Users', opts)).toEqual({ safe: false, reason: 'system' });
    expect(isSafeProjectDirToTrash('/Applications', opts)).toEqual({ safe: false, reason: 'system' });
    expect(isSafeProjectDirToTrash('/Volumes/Macintosh HD', opts)).toEqual({
      safe: false,
      reason: 'system',
    });
    expect(isSafeProjectDirToTrash('/Users/k', opts)).toEqual({ safe: false, reason: 'home' });
    expect(isSafeProjectDirToTrash('/Users/k/Desktop', opts)).toEqual({
      safe: false,
      reason: 'standard_user_dir',
    });
    expect(isSafeProjectDirToTrash('/Users/k/Documents/', opts)).toEqual({
      safe: false,
      reason: 'standard_user_dir',
    });
    // Ancestor or equal to protected app/cwd paths
    expect(isSafeProjectDirToTrash('/Users/k/gemini', opts)).toEqual({
      safe: false,
      reason: 'protected_ancestor',
    });
    expect(isSafeProjectDirToTrash('/Users/k/gemini/coagents', opts)).toEqual({
      safe: false,
      reason: 'protected_ancestor',
    });

    // Normal sibling/nested project folders are allowed
    expect(isSafeProjectDirToTrash('/Users/k/gemini/testnovel', opts)).toEqual({ safe: true });
    expect(isSafeProjectDirToTrash('/Users/k/Desktop/my-demo', opts)).toEqual({ safe: true });
  });
});
