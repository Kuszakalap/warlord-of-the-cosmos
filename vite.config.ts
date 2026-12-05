import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import { readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Every folder in apps/ with an index.html is one runnable page (a prototype or tool).
// `npm run dev` serves them all; `npm run build` builds each app on its own into dist/<app>/,
// with relative paths, so a build folder can be published as a claude.ai artifact as-is.
const root = fileURLToPath(new URL('.', import.meta.url));
const appsDir = resolve(root, 'apps');
const app = process.env.APP;

export const apps = readdirSync(appsDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(resolve(appsDir, d.name, 'index.html')))
  .map((d) => d.name);

export default defineConfig({
  root: app ? resolve(appsDir, app) : appsDir,
  base: './',
  resolve: { alias: { '@': resolve(root, 'src') } },
  build: {
    outDir: resolve(root, 'dist', app ?? '_all'),
    emptyOutDir: true,
    assetsDir: 'assets',
  },
  server: { open: false },
  test: {
    root,
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    environment: 'node',
  },
});
