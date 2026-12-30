import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  collectMessageAttachments,
  readSafeImagePreview,
  saveUploadedAttachment,
} from '../src/main/attachments';

// Tiny valid 1x1 PNG
const TINY_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('Room Attachments & Safe Local Media Preview', () => {
  it('saves pasted base64 images and disk files into shared room attachments directory', () => {
    const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-att-'));
    try {
      const pasted = saveUploadedAttachment({
        roomId: 'room_demo',
        fileName: 'screenshot.png',
        dataBase64: `data:image/png;base64,${TINY_PNG_B64}`,
        mimeType: 'image/png',
        baseDir: tmpBase,
      });
      expect(pasted.kind).toBe('image');
      expect(pasted.mimeType).toBe('image/png');
      expect(fs.existsSync(pasted.path)).toBe(true);

      const srcTxt = path.join(tmpBase, 'notes.md');
      fs.writeFileSync(srcTxt, '# spec\n', 'utf8');
      const copied = saveUploadedAttachment({
        roomId: 'room_demo',
        fileName: 'notes.md',
        sourcePath: srcTxt,
        baseDir: tmpBase,
      });
      expect(copied.kind).toBe('file');
      expect(fs.readFileSync(copied.path, 'utf8')).toBe('# spec\n');

      const srcDir = path.join(tmpBase, 'design-assets');
      fs.mkdirSync(srcDir, { recursive: true });
      const folderAtt = saveUploadedAttachment({
        roomId: 'room_demo',
        fileName: 'design-assets',
        sourcePath: srcDir,
        baseDir: tmpBase,
      });
      expect(folderAtt.kind).toBe('folder');
      expect(folderAtt.name).toBe('design-assets');
      expect(folderAtt.path).toBe(path.resolve(srcDir));
      expect(folderAtt.sizeBytes).toBe(0);
    } finally {
      fs.rmSync(tmpBase, { recursive: true, force: true });
    }
  });

  it('auto-detects absolute and relative inline image paths and previews safely', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-media-'));
    try {
      const relImg = path.join(tmpRoot, 'vibe_images', 'ukihashi-icon.png');
      const absImg = path.join(tmpRoot, 'generated', 'codex-icon.png');
      const secretFile = path.join(tmpRoot, '.env');
      fs.mkdirSync(path.dirname(relImg), { recursive: true });
      fs.mkdirSync(path.dirname(absImg), { recursive: true });
      fs.writeFileSync(relImg, Buffer.from(TINY_PNG_B64, 'base64'));
      fs.writeFileSync(absImg, Buffer.from(TINY_PNG_B64, 'base64'));
      fs.writeFileSync(secretFile, 'API_KEY=secret', 'utf8');

      const body = `新稿已出：vibe_images/ukihashi-icon.png。\n本机预览：\`${absImg}\``;
      const atts = collectMessageAttachments({
        body,
        searchRoots: [tmpRoot],
      });
      expect(atts).toHaveLength(2);
      expect(atts.map((a) => a.path).sort()).toEqual([absImg, relImg].sort());

      const preview = readSafeImagePreview('vibe_images/ukihashi-icon.png', [tmpRoot]);
      expect(preview.ok).toBe(true);
      expect(preview.dataUrl?.startsWith('data:image/png;base64,')).toBe(true);
      expect(preview.resolvedPath).toBe(relImg);

      // Must reject non-image files
      const blocked = readSafeImagePreview(secretFile, [tmpRoot]);
      expect(blocked.ok).toBe(false);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
