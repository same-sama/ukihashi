import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const helper = path.join(__dirname, 'ukihashi-dictate').replace('app.asar/', 'app.asar.unpacked/');

export function supportsDictation() {
  return process.platform === 'darwin' && parseInt(process.getSystemVersion(), 10) >= 26 && fs.existsSync(helper);
}

export function transcribe(pcm: ArrayBuffer, locale: string): Promise<string | null> {
  if (!supportsDictation() || !['zh-CN', 'ja-JP', 'en-US'].includes(locale) ||
      !(pcm instanceof ArrayBuffer) || pcm.byteLength % 2 || pcm.byteLength > 32000 * 125) {
    throw new Error('Invalid dictation input');
  }
  return new Promise((resolve, reject) => {
    const child = execFile(helper, [locale], { timeout: 60000, killSignal: 'SIGKILL' }, (error, stdout) => {
      if (error?.code === 3) return resolve(null);
      if (error) return reject(new Error('Local speech recognition failed'));
      resolve(stdout.trim().replace(/([\u3400-\u9fff]) +([，。！？、；：])/gu, '$1$2'));
    });
    // If the helper exits early, execFile reports the error via its callback.
    child.stdin?.on('error', () => {});
    child.stdin?.end(Buffer.from(pcm));
  });
}
