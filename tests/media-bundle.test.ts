// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Message, MessageAttachment } from '../src/shared/types';
import {
  ChatMarkdownImage,
  clearMediaPreviewCache,
  ImageLightbox,
  MediaPreviewLruCache,
  MessageAttachmentsStrip,
  toFullResMediaUrl,
} from '../src/renderer/components/MessageMedia';
import { FilePreviewPane } from '../src/renderer/components/FilePreviewPane';
import { useComposerAttachments } from '../src/renderer/components/useComposerAttachments';
import {
  createLazyCatalog,
  ensureLocaleLoaded,
  I18nProvider,
  isLocaleLoaded,
  registerLocaleLoaders,
  resetLocaleLoadersForTesting,
  useT,
} from '../src/renderer/i18n';
import { WorkspaceActions as WorkspaceActionsFromContext } from '../src/renderer/components/WorkspaceContext';
import { WorkspaceActions as WorkspaceActionsFromBarrel } from '../src/renderer/components/Workspace';
import {
  DeferredCreateProjectModal,
  DeferredCreateRoomModal,
  DeferredCustomProviderModal,
  DeferredDiffReviewPane,
  DeferredProviderModeHoverTrigger,
  DeferredTaskReview,
} from '../src/renderer/components/DeferredPanes';
import { CreateProjectModal, CreateRoomModal } from '../src/renderer/components/Modals';

const h = React.createElement;
let root: Root | null = null;

async function render(node: React.ReactElement) {
  if (!root) {
    document.body.innerHTML = '<div id="root"></div>';
    root = createRoot(document.getElementById('root')!);
  }
  await act(async () => {
    root!.render(node);
  });
}

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  clearMediaPreviewCache();
  resetLocaleLoadersForTesting();
});

afterEach(async () => {
  if (root) {
    await act(async () => root!.unmount());
    root = null;
  }
  document.body.innerHTML = '';
  clearMediaPreviewCache();
  resetLocaleLoadersForTesting();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Zero-base64 ukihashi-media:// wiring (MessageMedia)', () => {
  it('strips w query param for full-res Lightbox URLs while preserving other schemes', () => {
    expect(
      toFullResMediaUrl('ukihashi-media://file?roomId=r1&path=%2Ftmp%2Fpic.png&w=920')
    ).toBe('ukihashi-media://file?roomId=r1&path=%2Ftmp%2Fpic.png');
    expect(
      toFullResMediaUrl('ukihashi-media://file?w=1600&path=%2Ftmp%2Fpic.png')
    ).toBe('ukihashi-media://file?path=%2Ftmp%2Fpic.png');
    expect(toFullResMediaUrl('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
    expect(toFullResMediaUrl('https://example.com/a.png?w=920')).toBe(
      'https://example.com/a.png?w=920'
    );
  });

  it('drops base64 dataUrl from MediaPreviewLruCache when lightweight mediaUrl is present', () => {
    const cache = new MediaPreviewLruCache(10, 4096);
    cache.set('k1', {
      ok: true,
      mediaUrl: 'ukihashi-media://file?roomId=r1&path=%2Ftmp%2Fa.png&w=920',
      dataUrl: 'data:image/png;base64,' + 'A'.repeat(20_000),
      resolvedPath: '/tmp/a.png',
    });
    const hit = cache.get('k1');
    expect(hit?.mediaUrl).toBe('ukihashi-media://file?roomId=r1&path=%2Ftmp%2Fa.png&w=920');
    expect(hit?.dataUrl).toBeUndefined();
    expect(cache.bytes).toBeLessThan(1024);
  });

  it('requests { preferUrl: true, maxWidth: 920 } in LocalImageCard and passes full-res URL to ImageLightbox', async () => {
    const readMediaPreview = vi.fn(async () => ({
      ok: true,
      mediaUrl: 'ukihashi-media://file?roomId=r1&path=%2Ftmp%2Fshot.png&w=920',
      name: 'shot.png',
      resolvedPath: '/tmp/shot.png',
      sizeBytes: 4096,
    }));
    vi.stubGlobal('ukihashi', { readMediaPreview, revealPath: vi.fn() });

    const onZoomImage = vi.fn();
    const message = {
      id: 1,
      roomId: 'r1',
      author: 'me',
      authorType: 'user',
      replyTo: null,
      mentions: [],
      createdAt: '2026-01-01T00:00:00Z',
      body: '',
      metadata: { attachments: [{ id: 'a1', kind: 'image', path: '/tmp/shot.png', name: 'shot.png' }] },
    } as unknown as Message;

    await render(h(MessageAttachmentsStrip, { roomId: 'r1', message, onZoomImage }));

    expect(readMediaPreview).toHaveBeenCalledWith('r1', '/tmp/shot.png', {
      preferUrl: true,
      maxWidth: 920,
    });
    const img = document.querySelector('img')!;
    expect(img.getAttribute('src')).toBe(
      'ukihashi-media://file?roomId=r1&path=%2Ftmp%2Fshot.png&w=920'
    );

    const zoomBtn = img.closest('button')!;
    await act(async () => zoomBtn.click());
    expect(onZoomImage).toHaveBeenCalledWith(
      expect.objectContaining({
        dataUrl: 'ukihashi-media://file?roomId=r1&path=%2Ftmp%2Fshot.png',
        path: '/tmp/shot.png',
        name: 'shot.png',
      })
    );

    // ImageLightbox also strips any &w=... param defensively
    await render(
      h(ImageLightbox, {
        image: {
          dataUrl: 'ukihashi-media://file?roomId=r1&path=%2Ftmp%2Fshot.png&w=320',
          name: 'shot.png',
          path: '/tmp/shot.png',
        },
        onClose: vi.fn(),
      })
    );
    expect(document.querySelector('[role="dialog"] img')?.getAttribute('src')).toBe(
      'ukihashi-media://file?roomId=r1&path=%2Ftmp%2Fshot.png'
    );
  });

  it('supports ukihashi-media:// and optional local roomId resolution in ChatMarkdownImage', async () => {
    const readMediaPreview = vi.fn(async () => ({
      ok: true,
      mediaUrl: 'ukihashi-media://file?roomId=r1&path=%2Ftmp%2Fchart.png&w=920',
      name: 'chart.png',
      resolvedPath: '/tmp/chart.png',
    }));
    vi.stubGlobal('ukihashi', { readMediaPreview });

    const onZoom = vi.fn();
    // Without roomId, bare local path defers to MessageAttachmentsStrip
    await render(h(ChatMarkdownImage, { src: '/tmp/chart.png', alt: 'Chart', onZoom }));
    expect(document.querySelector('img')).toBeNull();

    // With roomId, resolves local path using { preferUrl: true, maxWidth: 920 }
    await render(h(ChatMarkdownImage, { src: '/tmp/chart.png', alt: 'Chart', roomId: 'r1', onZoom }));
    expect(readMediaPreview).toHaveBeenCalledWith('r1', '/tmp/chart.png', {
      preferUrl: true,
      maxWidth: 920,
    });
    const img = document.querySelector('img')!;
    expect(img.getAttribute('src')).toBe(
      'ukihashi-media://file?roomId=r1&path=%2Ftmp%2Fchart.png&w=920'
    );
    await act(async () => img.closest('button')!.click());
    expect(onZoom).toHaveBeenCalledWith(
      expect.objectContaining({
        dataUrl: 'ukihashi-media://file?roomId=r1&path=%2Ftmp%2Fchart.png',
      })
    );
  });
});

describe('Zero-base64 media in FilePreviewPane', () => {
  it('passes { preferUrl: true, maxWidth: 1600 } to readWorkspaceFile and strips w on 100% actual view', async () => {
    const readWorkspaceFile = vi.fn(async () => ({
      ok: true,
      kind: 'image' as const,
      relativePath: 'assets/hero.png',
      name: 'hero.png',
      mediaUrl: 'ukihashi-media://file?roomId=r1&path=%2Frepo%2Fassets%2Fhero.png&w=1600',
    }));
    vi.stubGlobal('ukihashi', { readWorkspaceFile });

    await render(h(FilePreviewPane, { roomId: 'r1', filePath: 'assets/hero.png' }));
    expect(readWorkspaceFile).toHaveBeenCalledWith('r1', 'assets/hero.png', null, {
      preferUrl: true,
      maxWidth: 1600,
    });

    const img = () => document.querySelector('img')!;
    expect(img().getAttribute('src')).toBe(
      'ukihashi-media://file?roomId=r1&path=%2Frepo%2Fassets%2Fhero.png&w=1600'
    );

    // Toggle 100% actual size -> full-res URL without &w=1600
    const actualBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('100%')
    )!;
    await act(async () => actualBtn.click());
    expect(img().getAttribute('src')).toBe(
      'ukihashi-media://file?roomId=r1&path=%2Frepo%2Fassets%2Fhero.png'
    );
  });

  it('passes { preferUrl: true, maxWidth: 1200 } for DocImage in rendered markdown', async () => {
    const readWorkspaceFile = vi.fn(async () => ({
      ok: true,
      kind: 'markdown' as const,
      relativePath: 'docs/guide.md',
      name: 'guide.md',
      content: '# Guide\n\n![Diagram](./diagram.png)\n',
    }));
    const readMediaPreview = vi.fn(async () => ({
      ok: true,
      mediaUrl: 'ukihashi-media://file?roomId=r1&path=%2Frepo%2Fdocs%2Fdiagram.png&w=1200',
    }));
    vi.stubGlobal('ukihashi', { readWorkspaceFile, readMediaPreview });

    await render(h(FilePreviewPane, { roomId: 'r1', filePath: 'docs/guide.md' }));
    expect(readMediaPreview).toHaveBeenCalledWith('r1', 'docs/diagram.png', {
      preferUrl: true,
      maxWidth: 1200,
    });
    expect(document.querySelector('article img')?.getAttribute('src')).toBe(
      'ukihashi-media://file?roomId=r1&path=%2Frepo%2Fdocs%2Fdiagram.png&w=1200'
    );
  });
});

describe('Zero-base64 file drop & clipboard paste (useComposerAttachments)', () => {
  function createHarness() {
    let api!: ReturnType<typeof useComposerAttachments>;
    let attachments: Record<string, MessageAttachment[]> = {};
    let previews: Record<string, string> = {};

    const Comp: React.FC = () => {
      const [attState, setAttState] = React.useState<Record<string, MessageAttachment[]>>({});
      const [prevState, setPrevState] = React.useState<Record<string, string>>({});
      attachments = attState;
      previews = prevState;
      api = useComposerAttachments('r1', 'r1', setAttState, setPrevState);
      return null;
    };

    return {
      Comp,
      getApi: () => api,
      getAttachments: () => attachments,
      getPreviews: () => previews,
    };
  }

  it('uses getPathForFile -> sourcePath with zero renderer FileReader/arrayBuffer copy', async () => {
    const saveAttachment = vi.fn(async (input: Record<string, unknown>) => ({
      id: 'att-1',
      name: String(input.fileName),
      path: '/attachments/photo.png',
      mimeType: 'image/png',
      sizeBytes: 1234,
      kind: 'image' as const,
    }));
    const readMediaPreview = vi.fn(async () => ({
      ok: true,
      mediaUrl: 'ukihashi-media://file?roomId=r1&path=%2Fattachments%2Fphoto.png&w=320',
    }));
    const getPathForFile = vi.fn(() => '/Users/demo/Desktop/photo.png');
    vi.stubGlobal('ukihashi', { getPathForFile, saveAttachment, readMediaPreview });

    const harness = createHarness();
    await render(h(harness.Comp));

    const file = new File([new Uint8Array([1, 2, 3])], 'photo.png', { type: 'image/png' });
    const abSpy = vi.fn(async () => new Uint8Array([1, 2, 3]).buffer);
    Object.defineProperty(file, 'arrayBuffer', { value: abSpy });

    await act(async () => {
      await harness.getApi().handleDropFiles([file]);
    });

    expect(getPathForFile).toHaveBeenCalledWith(file);
    expect(abSpy).not.toHaveBeenCalled();
    expect(saveAttachment).toHaveBeenCalledWith({
      roomId: 'r1',
      fileName: 'photo.png',
      sourcePath: '/Users/demo/Desktop/photo.png',
      mimeType: 'image/png',
    });
    expect(readMediaPreview).toHaveBeenCalledWith('r1', '/attachments/photo.png', {
      preferUrl: true,
      maxWidth: 320,
    });
    expect(harness.getPreviews()['att-1']).toBe(
      'ukihashi-media://file?roomId=r1&path=%2Fattachments%2Fphoto.png&w=320'
    );
  });

  it('falls back to legacy file.path when getPathForFile returns null', async () => {
    const saveAttachment = vi.fn(async (input: Record<string, unknown>) => ({
      id: 'att-legacy',
      name: String(input.fileName),
      path: '/attachments/doc.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 512,
      kind: 'file' as const,
    }));
    vi.stubGlobal('ukihashi', {
      getPathForFile: () => null,
      saveAttachment,
    });

    const harness = createHarness();
    await render(h(harness.Comp));

    const file = new File([new Uint8Array([1, 2])], 'doc.pdf', { type: 'application/pdf' });
    Object.defineProperty(file, 'path', { value: '/Users/demo/doc.pdf' });

    await act(async () => {
      await harness.getApi().handleDropFiles([file]);
    });

    expect(saveAttachment).toHaveBeenCalledWith({
      roomId: 'r1',
      fileName: 'doc.pdf',
      sourcePath: '/Users/demo/doc.pdf',
      mimeType: 'application/pdf',
    });
  });

  it('uses dataBytes (Uint8Array) for clipboard blobs without filesystem path (zero base64)', async () => {
    const saveAttachment = vi.fn(async (input: Record<string, unknown>) => ({
      id: 'att-clip',
      name: String(input.fileName),
      path: '/attachments/clip.png',
      mimeType: 'image/png',
      sizeBytes: 4,
      kind: 'image' as const,
    }));
    const readMediaPreview = vi.fn(async () => ({
      ok: true,
      mediaUrl: 'ukihashi-media://file?roomId=r1&path=%2Fattachments%2Fclip.png&w=320',
    }));
    vi.stubGlobal('ukihashi', {
      getPathForFile: () => null,
      saveAttachment,
      readMediaPreview,
    });

    const harness = createHarness();
    await render(h(harness.Comp));

    const bytes = new Uint8Array([137, 80, 78, 71]);
    const file = new File([bytes], '', { type: 'image/png' });
    // Ensure jsdom File has arrayBuffer
    Object.defineProperty(file, 'arrayBuffer', {
      value: async () => bytes.buffer,
    });

    await act(async () => {
      await harness.getApi().handleDropFiles([file]);
    });

    const payload = saveAttachment.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.sourcePath).toBeUndefined();
    expect(payload.dataBase64).toBeUndefined();
    expect(payload.dataBytes).toBeInstanceOf(Uint8Array);
    expect(Array.from(payload.dataBytes as Uint8Array)).toEqual([137, 80, 78, 71]);
  });
});

describe('Dynamic per-locale i18n loader runtime', () => {
  it('loads locale chunks on demand, hydrates lazy catalogs, and switches without raw-key flash', async () => {
    let resolveJa!: (pack: Record<string, Record<string, string>>) => void;
    const enLoader = vi.fn(async () => ({ demo: { greeting: 'Hello {name}' } }));
    const jaLoader = vi.fn(
      () =>
        new Promise<Record<string, Record<string, string>>>((resolve) => {
          resolveJa = resolve;
        })
    );

    registerLocaleLoaders({
      'en-US': enLoader,
      'ja-JP': jaLoader,
    });

    const demoCatalog = createLazyCatalog<{ greeting: { 'zh-CN': string; 'en-US': string; 'ja-JP': string } }>('demo');
    expect(isLocaleLoaded('en-US')).toBe(false);
    await ensureLocaleLoaded('en-US');
    expect(isLocaleLoaded('en-US')).toBe(true);
    expect(enLoader).toHaveBeenCalledTimes(1);

    // Late-registered catalog (e.g. from a lazy component chunk) is hydrated immediately from cache
    const lateCatalog = createLazyCatalog<{ greeting: { 'zh-CN': string; 'en-US': string; 'ja-JP': string } }>('demo');
    expect(lateCatalog['greeting']?.['en-US']).toBe('Hello {name}');

    let switchLocale!: (pref: 'en-US' | 'ja-JP') => void;
    const Probe: React.FC = () => {
      const { t, setPreference } = useT(demoCatalog);
      switchLocale = setPreference;
      return h('span', { id: 'probe' }, t('greeting', { name: 'Ukihashi' }));
    };

    await render(h(I18nProvider, { initialPreference: 'en-US', children: h(Probe) }));
    expect(document.getElementById('probe')?.textContent).toBe('Hello Ukihashi');

    // Trigger locale switch -> retains en-US until ja-JP resolves (no raw-key flash!)
    await act(async () => {
      switchLocale('ja-JP');
    });
    expect(jaLoader).toHaveBeenCalledTimes(1);
    expect(document.getElementById('probe')?.textContent).toBe('Hello Ukihashi');

    // Resolve ja-JP chunk -> updates smoothly to Japanese
    await act(async () => {
      resolveJa({ demo: { greeting: 'こんにちは {name}' } });
    });
    expect(document.getElementById('probe')?.textContent).toBe('こんにちは Ukihashi');
  });
});

describe('Lazy chunk separation & backward-compatible exports', () => {
  it('preserves shared WorkspaceActions identity and lazy DeferredPanes / Modals wrappers', () => {
    expect(WorkspaceActionsFromContext).toBe(WorkspaceActionsFromBarrel);
    expect(CreateProjectModal).toBe(DeferredCreateProjectModal);
    expect(CreateRoomModal).toBe(DeferredCreateRoomModal);
    expect(typeof DeferredTaskReview).toBe('function');
    expect(typeof DeferredDiffReviewPane).toBe('function');
    expect(typeof DeferredProviderModeHoverTrigger).toBe('function');
    expect(typeof DeferredCustomProviderModal).toBe('function');
  });
});
