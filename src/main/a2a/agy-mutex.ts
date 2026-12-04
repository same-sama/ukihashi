import path from 'node:path';

interface QueueWaiter {
  grant: () => void;
  cancel: () => void;
}

let activeCount = 0;
const waitQueue: QueueWaiter[] = [];

function pumpQueue(): void {
  if (activeCount > 0) return;
  const next = waitQueue.shift();
  if (!next) return;
  activeCount = 1;
  next.grant();
}

export function isAntigravityBinary(command: string): boolean {
  const base = path.basename(command.trim()).toLowerCase().replace(/\.(exe|cmd|bat)$/i, '');
  return base === 'agy' || base === 'antigravity';
}

export function getAntigravityMutexState(): { active: number; queued: number } {
  return { active: activeCount, queued: waitQueue.length };
}

/**
 * Global in-process FIFO mutex for `agy` / `antigravity` CLI & ACP executions.
 * Upstream `agy` CLI 1.5.17+ has a known concurrency bug where spawning multiple
 * `agy` processes simultaneously can hijack each other's conversation state;
 * serializing all `agy` turns safely prevents cross-talk while supporting
 * immediate AbortSignal cancellation while waiting in line.
 */
export async function withAntigravityMutex<T>(
  signal: AbortSignal | undefined,
  task: () => Promise<T>
): Promise<T> {
  if (signal?.aborted) {
    throw new Error('Agent 已手动停止');
  }

  if (activeCount === 0) {
    activeCount = 1;
  } else {
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const onAbort = () => {
        if (settled) return;
        settled = true;
        const idx = waitQueue.indexOf(waiter);
        if (idx !== -1) waitQueue.splice(idx, 1);
        reject(new Error('Agent 已手动停止'));
      };
      const waiter: QueueWaiter = {
        grant: () => {
          if (settled) {
            activeCount = 0;
            pumpQueue();
            return;
          }
          settled = true;
          signal?.removeEventListener('abort', onAbort);
          resolve();
        },
        cancel: onAbort,
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      waitQueue.push(waiter);
    });
  }

  try {
    return await task();
  } finally {
    activeCount = 0;
    pumpQueue();
  }
}
