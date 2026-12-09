import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'dist-electron');

fs.mkdirSync(outDir, { recursive: true });
fs.copyFileSync(path.join(root, 'public/ukihashi.png'), path.join(outDir, 'icon.png'));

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
