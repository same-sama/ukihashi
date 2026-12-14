import { execFileSync } from 'node:child_process';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'dist-electron');

fs.mkdirSync(outDir, { recursive: true });
fs.copyFileSync(path.join(root, 'public/ukihashi.png'), path.join(outDir, 'icon.png'));

// Both macOS release architectures use the same unpacked helper.
if (process.platform === 'darwin') {
  const source = path.join(root, 'src/native/Dictate.swift');
  const binary = path.join(outDir, 'ukihashi-dictate');
  if (!fs.existsSync(binary) || fs.statSync(binary).mtimeMs < fs.statSync(source).mtimeMs) {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'uki-speech-'));
    try {
      const slices = ['arm64', 'x86_64'].map(arch => {
        const output = path.join(temp, arch);
        execFileSync('swiftc', ['-module-cache-path', path.join(temp, 'cache'), '-target',
          arch + '-apple-macos13.0', '-O', source, '-o', output], { stdio: 'inherit' });
        return output;
      });
      execFileSync('lipo', ['-create', ...slices, '-output', binary]);
    } finally { fs.rmSync(temp, { recursive: true, force: true }); }
  }
}

const common = {
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  sourcemap: true,
  external: ['electron', 'sql.js'],
  alias: {
    '@shared': path.join(root, 'src/shared'),
    '@main': path.join(root, 'src/main'),
  },
};

await esbuild.build({
  ...common,
  entryPoints: [path.join(root, 'src/main/index.ts')],
  outfile: path.join(outDir, 'main.cjs'),
});

await esbuild.build({
  ...common,
  entryPoints: [path.join(root, 'src/main/preload.ts')],
  outfile: path.join(outDir, 'preload.cjs'),
});

await esbuild.build({
  ...common,
  entryPoints: [path.join(root, 'src/mcp/stdio-bridge.ts')],
  outfile: path.join(outDir, 'ukihashi-mcp.cjs'),
  banner: {
    js: '#!/usr/bin/env node',
  },
});

fs.chmodSync(path.join(outDir, 'ukihashi-mcp.cjs'), 0o755);

await esbuild.build({
  ...common,
  entryPoints: [path.join(root, 'src/mcp/hook-probe.ts')],
  outfile: path.join(outDir, 'ukihashi-hook.cjs'),
  banner: {
    js: '#!/usr/bin/env node',
  },
});

fs.chmodSync(path.join(outDir, 'ukihashi-hook.cjs'), 0o755);

await esbuild.build({
  ...common,
  entryPoints: [path.join(root, 'src/mcp/cli-client.ts')],
  outfile: path.join(outDir, 'ukihashi-cli.cjs'),
  banner: {
    js: '#!/usr/bin/env node',
  },
});

fs.chmodSync(path.join(outDir, 'ukihashi-cli.cjs'), 0o755);

const wasmSrc = path.join(root, 'node_modules/sql.js/dist/sql-wasm.wasm');
const wasmDest = path.join(outDir, 'sql-wasm.wasm');
if (fs.existsSync(wasmSrc)) {
  fs.copyFileSync(wasmSrc, wasmDest);
}

console.log('[build-electron] Built main.cjs, preload.cjs, ukihashi-mcp.cjs, ukihashi-hook.cjs, ukihashi-cli.cjs');
