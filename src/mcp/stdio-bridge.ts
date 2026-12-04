import readline from 'node:readline';
import { createBridgeRuntime, resolveBridgeTarget } from './bridge-core';

const { targetUrl, token, isRemoteTarget, runtimeFilePath } = resolveBridgeTarget(process.env);
const rawHoldEnv = process.env.UKIHASHI_WAIT_HOLD_SEC;
const envHoldSec = rawHoldEnv !== undefined ? Number.parseInt(rawHoldEnv, 10) : 0;

const runtime = createBridgeRuntime(
  {
    targetUrl,
    token,
    isRemoteTarget,
    runtimeFilePath,
    // 0 = continuous silent hold until woken or cancelled (zero empty turns)
    defaultHoldSec: Number.isFinite(envHoldSec) && envHoldSec > 0 ? envHoldSec : 0,
  },
  (msg) => {
    process.stdout.write(`${JSON.stringify(msg)}\n`);
  },
  (raw) => {
    process.stdout.write(`${raw}\n`);
  }
);

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', (line) => {
  void runtime.handleLine(line);
});

const shutdown = () => {
  runtime.abortAll();
};

rl.on('close', shutdown);
process.stdin.on('end', shutdown);
process.on('SIGINT', () => {
  shutdown();
  process.exit(0);
});
process.on('SIGTERM', () => {
  shutdown();
  process.exit(0);
});
