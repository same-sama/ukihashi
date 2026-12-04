import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  copyFileToWorkspace,
  listWorkspaceDir,
  readWorkspaceFile,
  searchWorkspaceFiles,
} from '../src/main/workspace-files';

describe('workspace-files', () => {
  let tmpBase: string;
  let repoDir: string;
  let outsideFile: string;

  beforeEach(() => {
    tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-ws-files-'));
    repoDir = path.join(tmpBase, 'project');
    fs.mkdirSync(path.join(repoDir, 'docs'), { recursive: true });
    fs.mkdirSync(path.join(repoDir, 'src'), { recursive: true });
    fs.mkdirSync(path.join(repoDir, 'node_modules', 'pkg'), { recursive: true });
    fs.mkdirSync(path.join(repoDir, '.git'), { recursive: true });

    fs.writeFileSync(path.join(repoDir, 'README.md'), '# Hello Ukihashi\n\n2~3 items, 5~6 rooms.\n');
    fs.writeFileSync(path.join(repoDir, 'docs', 'DESIGN.md'), '## Design\n\n- clean\n');
    fs.writeFileSync(path.join(repoDir, 'src', 'index.ts'), 'export const x = 1;\nexport const y = 2;\n');
    fs.writeFileSync(path.join(repoDir, 'node_modules', 'pkg', 'index.js'), 'module.exports = 1;');
    fs.writeFileSync(path.join(repoDir, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    fs.writeFileSync(path.join(repoDir, 'blob.bin'), Buffer.from([0x00, 0x01, 0x02, 0xff]));

    outsideFile = path.join(tmpBase, 'secret.txt');
    fs.writeFileSync(outsideFile, 'top-secret');
  });

  afterEach(() => {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  });

  it('lists directories before files, skips ignored folders, and blocks traversal', () => {
    const root = listWorkspaceDir(repoDir, '');
    expect(root.ok).toBe(true);
    expect(root.entries.map((e) => `${e.kind}:${e.name}`)).toEqual([
      'dir:docs',
      'dir:src',
      'file:blob.bin',
      'file:README.md',
    ]);

    const traversal = listWorkspaceDir(repoDir, '..');
    expect(traversal.ok).toBe(false);
    expect(traversal.entries).toEqual([]);
  });

  it('searches nested workspace files while skipping node_modules and .git', () => {
    const hits = searchWorkspaceFiles(repoDir, 'index');
    expect(hits.map((h) => h.relativePath)).toEqual(['src/index.ts']);

    const mdHits = searchWorkspaceFiles(repoDir, '.md');
    expect(mdHits.map((h) => h.relativePath).sort()).toEqual(['README.md', 'docs/DESIGN.md']);
  });

  it('reads markdown, code (stripping line suffixes), and detects binary files', () => {
    const md = readWorkspaceFile('README.md', [repoDir], repoDir);
    expect(md.ok).toBe(true);
    expect(md.kind).toBe('markdown');
    expect(md.relativePath).toBe('README.md');
    expect(md.content).toContain('# Hello Ukihashi');

    const code = readWorkspaceFile('src/index.ts:2:10', [repoDir], repoDir);
    expect(code.ok).toBe(true);
    expect(code.kind).toBe('code');
    expect(code.relativePath).toBe('src/index.ts');
    expect(code.lineCount).toBe(3);

    const bin = readWorkspaceFile('blob.bin', [repoDir], repoDir);
    expect(bin.ok).toBe(true);
    expect(bin.kind).toBe('binary');
    expect(bin.content).toBeUndefined();
  });

  it('refuses reading files outside allowed room roots', () => {
    const escapedRel = readWorkspaceFile('../secret.txt', [repoDir], repoDir, []);
    expect(escapedRel.ok).toBe(false);

    const escapedAbs = readWorkspaceFile(outsideFile, [repoDir], repoDir, []);
    expect(escapedAbs.ok).toBe(false);
  });

  it('previews known agent artifact files as outsideWorkspace and copies them cleanly into workspace', () => {
    const artifactRoot = path.join(tmpBase, 'codex-artifacts');
    fs.mkdirSync(artifactRoot, { recursive: true });
    const artifactMd = path.join(artifactRoot, 'design-notes.md');
    fs.writeFileSync(artifactMd, '# Codex Design Notes\n');

    const preview = readWorkspaceFile(artifactMd, [repoDir], repoDir, [artifactRoot]);
    expect(preview.ok).toBe(true);
    expect(preview.kind).toBe('markdown');
    expect(preview.outsideWorkspace).toBe(true);
    expect(preview.content).toContain('# Codex Design Notes');

    const saved = copyFileToWorkspace(artifactMd, [repoDir], repoDir, [artifactRoot]);
    expect(saved.ok).toBe(true);
    expect(saved.relativePath).toBe('design-notes.md');
    expect(fs.readFileSync(path.join(repoDir, 'design-notes.md'), 'utf8')).toBe('# Codex Design Notes\n');

    // Re-saving a different file with the same basename avoids silently overwriting
    fs.writeFileSync(artifactMd, '# Codex Design Notes v2\n');
    const saved2 = copyFileToWorkspace(artifactMd, [repoDir], repoDir, [artifactRoot]);
    expect(saved2.ok).toBe(true);
    expect(saved2.relativePath).toBe('design-notes-2.md');
  });
});
