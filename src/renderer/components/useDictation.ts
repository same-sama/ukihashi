import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useT } from '../i18n';
import { chatMessages } from '../i18n/messages/chat';
import { insertDictation } from '../utils/composer';

const useCommitEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

type Phase = 'idle' | 'starting' | 'recording' | 'transcribing';
let cancelPrevious: (() => void) | undefined;

async function decodeRecording(chunks: Blob[]) {
  const raw = await new Blob(chunks).arrayBuffer();
  const buffer = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(raw);
  const samples = buffer.getChannelData(0);
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    pcm[i] = Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767);
  }
  return pcm.buffer;
}

export function useDictation(inputRef: RefObject<HTMLTextAreaElement>, disabled: boolean, onDraftChange: (text: string) => void) {
  const { t, locale } = useT(chatMessages);
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState('');
  const [seconds, setSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const session = useRef<{ cancel: () => void; finish: () => void }>();
  const write = useRef(onDraftChange);
  useCommitEffect(() => { write.current = onDraftChange; });
  useCommitEffect(() => {
    if (disabled) session.current?.cancel();
    return () => session.current?.cancel();
  }, [disabled]);
  const listening = phase !== 'idle';
  useEffect(() => {
    const input = inputRef.current;
    if (!listening || !input) return;
    // In a split view, switching tabs can hide the composer without unmounting it.
    const visibility = new ResizeObserver(() => {
      if (!input.getClientRects().length) session.current?.cancel();
    });
    visibility.observe(input);
    return () => visibility.disconnect();
  }, [listening, inputRef]);
  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => setError(''), 7000);
    return () => window.clearTimeout(timer);
  }, [error]);

  async function start() {
    const dictate = window.ukihashi?.dictate;
    const input = inputRef.current;
    if (!dictate || !input || disabled || session.current) return;
    cancelPrevious?.();
    input.focus({ preventScroll: true });
    let stream: MediaStream | undefined;
    let recorder: MediaRecorder | undefined;
    let context: AudioContext | undefined;
    let tick: number | undefined;
    let limit: number | undefined;
    const chunks: Blob[] = [];
    const active = () => session.current?.cancel === cancel;
    const release = () => {
      window.clearInterval(tick);
      window.clearTimeout(limit);
      if (recorder?.state === 'recording') recorder.stop();
      stream?.getTracks().forEach(track => track.stop());
      if (context) void context.close();
      context = undefined;
    };
    function cancel() {
      if (!active()) return;
      session.current = undefined;
      if (cancelPrevious === cancel) cancelPrevious = undefined;
      release();
      setPhase('idle');
    }
    function fail(message: string) {
      if (!active()) return;
      cancel();
      setError(message);
    }
    function finish() {
      if (!active() || recorder?.state !== 'recording') return;
      setPhase('transcribing');
      release();
    }
    session.current = { cancel, finish };
    cancelPrevious = cancel;
    setError('');
    setSeconds(0);
    setLevels(Array(20).fill(2));
    setPhase('starting');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 }, video: false });
      if (!active()) { release(); return; }
      context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      recorder = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus' });
      recorder.ondataavailable = e => { if (active()) chunks.push(e.data); };
      recorder.onerror = () => fail(t('voiceFailed'));
      recorder.onstop = async () => {
        if (!active()) return;
        release();
        setPhase('transcribing');
        try {
          if (!chunks.some(chunk => chunk.size)) return fail(t('voiceSilent'));
          const pcm = await decodeRecording(chunks);
          if (!active()) return;
          const text = await dictate(pcm, locale);
          if (!active()) return;
          if (!text?.trim()) return fail(t(text === null ? 'voiceMissing' : 'voiceSilent'));
          if (!input.getClientRects().length || inputRef.current !== input) return cancel();
          const next = insertDictation(input.value, input.selectionStart, input.selectionEnd, text);
          write.current(next.text);
          cancel();
          requestAnimationFrame(() => {
            if (inputRef.current !== input) return;
            input.focus({ preventScroll: true });
            input.setSelectionRange(next.caret, next.caret);
          });
        } catch { fail(t('voiceFailed')); }
      };
      recorder.start();
      setPhase('recording');
      const started = performance.now();
      tick = window.setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        const rms = Math.sqrt(samples.reduce((sum, n) => sum + n * n, 0) / samples.length);
        setLevels(history => [...history.slice(1), Math.min(18, 2 + rms * 125)]);
        setSeconds(Math.floor((performance.now() - started) / 1000));
      }, 80);
      limit = window.setTimeout(finish, 120000);
    } catch (e) {
      fail(t(e instanceof DOMException && e.name === 'NotAllowedError' ? 'voiceDenied' : 'voiceFailed'));
    }
  }

  return { phase, error, seconds, levels, start, cancel: () => session.current?.cancel(), finish: () => session.current?.finish() };
}
