// Multiple tool approvals may overlap. Charge only active execution time.
export function createTurnClock(
  idleMs: number, totalMs: number, label: string, abort: (reason: string) => void
) {
  let idle: NodeJS.Timeout | undefined;
  let total: NodeJS.Timeout | undefined;
  let started = 0;
  let remaining = totalMs;
  let waiting = 0;
  let disposed = false;
  const controller = new AbortController();

  function activity() {
    clearTimeout(idle);
    if (!disposed && !waiting && idleMs > 0) {
      idle = setTimeout(() => abort(`${label} 超过 ${Math.round(idleMs / 1000)}s 无响应，已超时中止`), idleMs);
      idle.unref();
    }
  }

  function start() {
    if (disposed) return;
    activity();
    started = performance.now();
    if (totalMs > 0) {
      total = setTimeout(() => abort(`${label} 总运行时间超限，已超时中止`), Math.max(0, remaining));
      total.unref();
    }
  }

  function pause() {
    if (waiting++ === 0) {
      clearTimeout(idle);
      clearTimeout(total);
      remaining -= performance.now() - started;
    }
    return () => {
      if (--waiting === 0) start();
    };
  }

  function dispose() {
    disposed = true;
    clearTimeout(idle);
    clearTimeout(total);
    controller.abort();
  }

  start();
  return { activity, pause, dispose, signal: controller.signal };
}
