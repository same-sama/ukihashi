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
        .readMediaPreview(roomId, att.path)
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
        const dataUrl = await fileToBase64(file, t('fileReadFailed'));
        const fallbackExt = file.type.startsWith('image/')
          ? `.${file.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png'}`
          : '';
        const fileName = file.name?.trim() || `clipboard_${Date.now()}${fallbackExt}`;
        const saved = await window.ukihashi.saveAttachment({
          roomId,
          fileName,
          dataBase64: dataUrl,
          mimeType: file.type || undefined,
        });
        setAttachmentsByRoom((prev) => ({
          ...prev,
          [key]: [...(prev[key] ?? []), saved],
        }));
        if (saved.kind === 'image') {
          let previewUrl: string;
          if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
            previewUrl = URL.createObjectURL(file);
            const prevBlob = ownedBlobUrlsRef.current.get(saved.id);
            if (prevBlob) revokeIfBlobUrl(prevBlob);
            ownedBlobUrlsRef.current.set(saved.id, previewUrl);
          } else {
            previewUrl = dataUrl;
          }
          setAttachmentPreviews((prev) => ({ ...prev, [saved.id]: previewUrl }));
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
