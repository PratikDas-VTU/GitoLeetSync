import { build } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rmSync, mkdirSync } from 'node:fs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const distDir = resolve(rootDir, 'dist');
const isWatch = process.argv.includes('--watch');

function createUiConfig(watchMode = false) {
  return {
    configFile: false,
    root: resolve(rootDir, 'src/ui'),
    publicDir: resolve(rootDir, 'public'),
    base: './',
    plugins: [react(), tailwindcss()],
    build: {
      outDir: distDir,
      emptyOutDir: false,
      sourcemap: watchMode ? 'inline' : false,
      watch: watchMode ? {} : null,
      rollupOptions: {
        input: {
          popup: resolve(rootDir, 'src/ui/popup.html'),
          dashboard: resolve(rootDir, 'src/ui/dashboard.html'),
        },
      },
    },
  };
}

function createScriptConfig(name, entryPath, outFileName, watchMode = false) {
  return {
    configFile: false,
    publicDir: false,
    define: {
      'process.env.NODE_ENV': JSON.stringify(watchMode ? 'development' : 'production'),
    },
    build: {
      outDir: distDir,
      emptyOutDir: false,
      sourcemap: watchMode ? 'inline' : false,
      watch: watchMode ? {} : null,
      lib: {
        entry: resolve(rootDir, entryPath),
        name,
        formats: ['iife'],
        fileName: () => outFileName,
      },
      rollupOptions: {
        output: {
          extend: true,
        },
      },
    },
  };
}

async function runBuild() {
  rmSync(distDir, { recursive: true, force: true });
  mkdirSync(distDir, { recursive: true });

  if (isWatch) {
    console.log('[GitoLeetSync] Starting watch build...');
    await build(createUiConfig(true));
    await build(createScriptConfig('GitoLeetSyncBackground', 'src/background/index.ts', 'background.js', true));
    await build(createScriptConfig('GitoLeetSyncMain', 'src/content/main.ts', 'content-main.js', true));
    await build(createScriptConfig('GitoLeetSyncIsolated', 'src/content/isolated.ts', 'content-isolated.js', true));
    return;
  }

  await build(createUiConfig(false));
  await build(createScriptConfig('GitoLeetSyncBackground', 'src/background/index.ts', 'background.js', false));
  await build(createScriptConfig('GitoLeetSyncMain', 'src/content/main.ts', 'content-main.js', false));
  await build(createScriptConfig('GitoLeetSyncIsolated', 'src/content/isolated.ts', 'content-isolated.js', false));
  console.log('[GitoLeetSync] Build completed -> dist/');
}

runBuild().catch((error) => {
  console.error('[GitoLeetSync] Build failed:', error);
  process.exit(1);
});
