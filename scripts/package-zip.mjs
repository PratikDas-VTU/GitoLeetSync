import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const distDir = resolve(rootDir, 'dist');
const releaseDir = resolve(rootDir, 'release');

if (!existsSync(distDir)) {
  console.error('[GitoLeetSync] dist/ not found. Run "npm run build" first.');
  process.exit(1);
}

const pkg = JSON.parse(readFileSync(resolve(rootDir, 'package.json'), 'utf8'));

mkdirSync(releaseDir, { recursive: true });
const zipPath = resolve(releaseDir, `${pkg.name}-v${pkg.version}.zip`);
rmSync(zipPath, { force: true });

if (process.platform === 'win32') {
  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      `$ProgressPreference = 'SilentlyContinue'; Compress-Archive -Path '${distDir}\\*' -DestinationPath '${zipPath}' -Force`,
    ],
    { stdio: 'inherit' }
  );
} else {
  execFileSync('zip', ['-r', zipPath, '.'], { cwd: distDir, stdio: 'inherit' });
}

console.log(`[GitoLeetSync] Packaged release archive -> ${zipPath}`);
