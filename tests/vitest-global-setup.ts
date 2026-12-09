import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export default function setup() {
  if (process.env.UKIHASHI_SCRATCH_DIR?.trim()) {
    return;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-vitest-scratch-'));
  process.env.UKIHASHI_SCRATCH_DIR = dir;
  return () => {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup failures
    }
  };
}
