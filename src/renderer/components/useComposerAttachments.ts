import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { MediaPreviewResult, MessageAttachment } from '../../shared/types';
import { tStatic, useT } from '../i18n';
import { chatMessages } from '../i18n/messages/chat';

type ExtendedMediaPreviewResult = MediaPreviewResult & { mediaUrl?: string };

function fileToBase64(file: File, readErrorMessage?: string): Promise<string> {
  const errorMsg = readErrorMessage ?? tStatic(chatMessages, 'fileReadFailed');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error(errorMsg));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error(errorMsg));
    reader.readAsDataURL(file);
  });
}

function resolveLocalFilePath(file: File): string | null {
  try {
    const viaBridge = window.ukihashi?.getPathForFile?.(file);
    if (typeof viaBridge === 'string' && viaBridge.trim()) {
      return viaBridge.trim();
    }
  } catch {
    // Ignore webUtils errors on synthetic or clipboard-only File objects
  }
  const legacyPath = (file as File & { path?: unknown }).path;
  if (typeof legacyPath === 'string' && legacyPath.trim()) {
    return legacyPath.trim();
  }
  return null;
}

function revokeIfBlobUrl(url: string | undefined) {
  if (url && url.startsWith('blob:') && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore already-revoked object URLs
    }
  }
}

export function useComposerAttachments(
  roomId: string | undefined,
  key: string,
  setAttachmentsByRoom: Dispatch<SetStateAction<Record<string, MessageAttachment[]>>>,
  setAttachmentPreviews: Dispatch<SetStateAction<Record<string, string>>>,
  onNotifyError?: (message: string) => void
) {
  const { t } = useT(chatMessages);
  const [uploading, setUploading] = useState(false);
  const ownedBlobUrlsRef = useRef<Map<string, string>>(new Map());
  const setPreviewsRef = useRef(setAttachmentPreviews);
  setPreviewsRef.current = setAttachmentPreviews;

  const pruneAttachmentPreviews = useCallback((attIds: string[]) => {
    if (attIds.length === 0) return;
    const idSet = new Set(attIds);
    for (const id of idSet) {
      const owned = ownedBlobUrlsRef.current.get(id);
      if (owned) {
        revokeIfBlobUrl(owned);
        ownedBlobUrlsRef.current.delete(id);
      }
    }
    setPreviewsRef.current((prev) => {
      let changed = false;
      const next: Record<string, string> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (idSet.has(k)) {
          revokeIfBlobUrl(v);
          changed = true;
        } else {
          next[k] = v;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  useEffect(() => {
    const owned = ownedBlobUrlsRef.current;
    return () => {
      if (owned.size === 0) return;
      const ids = Array.from(owned.keys());
      for (const url of owned.values()) {
        revokeIfBlobUrl(url);
      }
      owned.clear();
      setPreviewsRef.current((prev) => {
        let changed = false;
        const next: Record<string, string> = {};
        const idSet = new Set(ids);
        for (const [k, v] of Object.entries(prev)) {
          if (idSet.has(k)) {
            changed = true;
          } else {
            next[k] = v;
          }
        }
        return changed ? next : prev;
      });
    };
  }, []);

  const caption = (rawContent: string, sendAttachments: MessageAttachment[]) => {
    const allImages = sendAttachments.every((a) => a.kind === 'image');
    return rawContent ||
      (sendAttachments.length > 0
        ? t(
            allImages
              ? sendAttachments.length === 1
                ? 'autoCaptionImageSingle'
                : 'autoCaptionImages'
              : sendAttachments.length === 1
                ? 'autoCaptionAttachmentSingle'
                : 'autoCaptionAttachments',
            { count: sendAttachments.length }
          )
        : '');
  };

  const addSavedAttachment = async (att: MessageAttachment) => {
    if (!roomId) return;
    setAttachmentsByRoom((prev) => ({
      ...prev,
      [key]: [...(prev[key] ?? []), att],
    }));
    if (att.kind === 'image') {
      const preview = (await window.ukihashi
        .readMediaPreview?.(roomId, att.path, { preferUrl: true, maxWidth: 320 })
        .catch(() => null)) as ExtendedMediaPreviewResult | null;
      const src = preview?.ok ? preview.mediaUrl || preview.dataUrl : undefined;
      if (src) {
        setAttachmentPreviews((prev) => ({ ...prev, [att.id]: src }));
      }
    }
  };

  const handlePickFiles = async () => {
    if (!roomId || uploading) return;
    setUploading(true);
    try {
      const picked = await window.ukihashi.pickFiles({ roomId });
      for (const filePath of picked) {
        const fileName = filePath.split(/[/\\]/).pop() || 'file';
        const saved = await window.ukihashi.saveAttachment({
          roomId,
          fileName,
          sourcePath: filePath,
        });
        await addSavedAttachment(saved);
      }
    } catch (err) {
      onNotifyError?.((err as Error).message || t('attachmentAddFailed'));
    } finally {
      setUploading(false);
    }
  };

  const handleDropFiles = async (files: File[]) => {
    if (!roomId || files.length === 0 || uploading) return;
    setUploading(true);
    try {
      for (const file of files) {
        const sourcePath = resolveLocalFilePath(file);
        const fallbackExt = file.type.startsWith('image/')
          ? `.${file.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png'}`
          : '';
        const fileName =
          file.name?.trim() ||
          (sourcePath ? sourcePath.split(/[/\\]/).pop() : '') ||
          `clipboard_${Date.now()}${fallbackExt}`;

        let saved: MessageAttachment;
        let fallbackDataUrl: string | undefined;

        if (sourcePath) {
          // Zero-copy upload: pass filesystem path directly to main process without reading bytes in renderer
          saved = await window.ukihashi.saveAttachment({
            roomId,
            fileName,
            sourcePath,
            mimeType: file.type || undefined,
          });
        } else if (typeof file.arrayBuffer === 'function') {
          // Zero-base64 binary IPC upload for clipboard blobs / synthetic files without a local path
          const rawBuffer = await file.arrayBuffer();
          saved = await window.ukihashi.saveAttachment({
            roomId,
            fileName,
            dataBytes: new Uint8Array(rawBuffer),
            mimeType: file.type || undefined,
          });
        } else {
          // Legacy fallback when File.arrayBuffer is unavailable
          fallbackDataUrl = await fileToBase64(file, t('fileReadFailed'));
          saved = await window.ukihashi.saveAttachment({
            roomId,
            fileName,
            dataBase64: fallbackDataUrl,
            mimeType: file.type || undefined,
          });
        }

        setAttachmentsByRoom((prev) => ({
          ...prev,
          [key]: [...(prev[key] ?? []), saved],
        }));

        if (saved.kind === 'image') {
          let previewUrl: string | undefined;
          const preview = (await window.ukihashi
            .readMediaPreview?.(roomId, saved.path, { preferUrl: true, maxWidth: 320 })
            .catch(() => null)) as ExtendedMediaPreviewResult | null;
          if (preview?.ok && preview.mediaUrl) {
            previewUrl = preview.mediaUrl;
          } else if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
            previewUrl = URL.createObjectURL(file);
            const prevBlob = ownedBlobUrlsRef.current.get(saved.id);
            if (prevBlob) revokeIfBlobUrl(prevBlob);
            ownedBlobUrlsRef.current.set(saved.id, previewUrl);
          } else {
            previewUrl = (preview?.ok ? preview.dataUrl : undefined) ?? fallbackDataUrl;
          }
          if (previewUrl) {
            setAttachmentPreviews((prev) => ({ ...prev, [saved.id]: previewUrl! }));
          }
        }
      }
    } catch (err) {
      onNotifyError?.((err as Error).message || t('attachmentAddFailed'));
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveAttachment = (attId: string) => {
    if (!roomId) return;
    setAttachmentsByRoom((prev) => ({
      ...prev,
      [key]: (prev[key] ?? []).filter((a) => a.id !== attId),
    }));
    pruneAttachmentPreviews([attId]);
  };

  return {
    uploading,
    handlePickFiles,
    handleDropFiles,
    handleRemoveAttachment,
    clearAttachmentPreviews: pruneAttachmentPreviews,
    caption,
  };
}
