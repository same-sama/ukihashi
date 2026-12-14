import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const APP_NAME = 'Ukihashi';
const BUNDLE_ID = 'dev.ukihashi.app';

function resolveElectronExecutable() {
  const electronBinary = require('electron');
  if (typeof electronBinary !== 'string' || !fs.existsSync(electronBinary)) {
    throw new Error('Electron binary not found. Please run `npm install`.');
  }
  return electronBinary;
}

function prepareMacDevApp(electronBinary) {
  // electronBinary is .../node_modules/electron/dist/Electron.app/Contents/MacOS/Electron
  const sourceApp = path.resolve(electronBinary, '..', '..', '..');
  if (!sourceApp.endsWith('.app') || !fs.existsSync(sourceApp)) {
    return electronBinary;
  }

  const cacheDir = path.join(root, 'node_modules', '.cache', 'ukihashi-dev');
  const targetApp = path.join(cacheDir, `${APP_NAME}.app`);
  const targetBinary = path.join(targetApp, 'Contents', 'MacOS', 'Electron');
  const stampFile = path.join(cacheDir, '.stamp');

  const pkgVersion =
    JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version || '0.1.0';
  const electronVersion =
    JSON.parse(
      fs.readFileSync(path.join(root, 'node_modules', 'electron', 'package.json'), 'utf8')
    ).version || 'unknown';
  const icnsSrc = path.join(root, 'build', 'icon.icns');
  const icnsMtime = fs.existsSync(icnsSrc) ? String(fs.statSync(icnsSrc).mtimeMs) : 'none';
  const signIdentity = (process.env.UKIHASHI_CODESIGN_IDENTITY || '-').trim() || '-';
  const desiredStamp = `${APP_NAME}|${BUNDLE_ID}|${pkgVersion}|${electronVersion}|${icnsMtime}|mic:1|sign:${signIdentity}`;

  const currentStamp = fs.existsSync(stampFile) ? fs.readFileSync(stampFile, 'utf8').trim() : '';
  if (currentStamp !== desiredStamp || !fs.existsSync(targetBinary)) {
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.rmSync(targetApp, { recursive: true, force: true });

    // Use APFS copy-on-write clone (-c) so creating Ukihashi.app takes ~20ms & 0 extra disk space
    try {
      execFileSync('cp', ['-Rc', sourceApp, targetApp], { stdio: 'ignore' });
    } catch {
      execFileSync('cp', ['-R', sourceApp, targetApp], { stdio: 'inherit' });
    }

    const plistPath = path.join(targetApp, 'Contents', 'Info.plist');
    const setPlist = (key, value) => {
      execFileSync('plutil', ['-replace', key, '-string', value, plistPath]);
    };
    setPlist('NSMicrophoneUsageDescription', 'Ukihashi uses the microphone for on-device dictation when you click the microphone button.');
    setPlist('CFBundleName', APP_NAME);
    setPlist('CFBundleDisplayName', APP_NAME);
    setPlist('CFBundleIdentifier', BUNDLE_ID);
    setPlist('CFBundleShortVersionString', pkgVersion);
    setPlist('CFBundleVersion', pkgVersion);

    if (fs.existsSync(icnsSrc)) {
      const resourcesDir = path.join(targetApp, 'Contents', 'Resources');
      fs.copyFileSync(icnsSrc, path.join(resourcesDir, 'icon.icns'));
      setPlist('CFBundleIconFile', 'icon.icns');
    }

    // Re-sign after mutating Info.plist / icon so macOS Keychain sees a valid code signature
    // and can remember "Always Allow" across launches (use UKIHASHI_CODESIGN_IDENTITY for a stable local cert).
    try {
      execFileSync('codesign', ['--force', '--deep', '--sign', signIdentity, targetApp], {
        stdio: 'ignore',
      });
    } catch {
      // Best-effort: continue even if codesign is unavailable in restricted environments
    }

    fs.writeFileSync(stampFile, desiredStamp, 'utf8');
  }

  return targetBinary;
}

const rawBinary = resolveElectronExecutable();
const launchBinary = process.platform === 'darwin' ? prepareMacDevApp(rawBinary) : rawBinary;

const args = process.argv.slice(2);
if (args.includes('--prepare-only')) {
  console.log(`[run-electron] Ready: ${launchBinary}`);
  process.exit(0);
}

const child = spawn(launchBinary, args.length > 0 ? args : ['.'], {
  cwd: root,
  stdio: 'inherit',
  env: process.env,
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
