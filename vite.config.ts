import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import { readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { execSync } from 'node:child_process';

// Every folder in apps/ with an index.html is one runnable page (a prototype or tool).
// `npm run dev` serves them all; `npm run build` builds each app on its own into dist/<app>/,
// with relative paths, so a build folder can be published as a claude.ai artifact as-is.
const root = fileURLToPath(new URL('.', import.meta.url));
const appsDir = resolve(root, 'apps');
const app = process.env.APP;

// Build stamp shown by every app (docs/REPO.md §2 rule 7), e.g. "41f2954 · 2026-12-05 16:39".
// Lets the user and any conversation confirm they are looking at the same version.
function buildStamp(): string {
  try {
    const hash = execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim();
    const dirty = execSync('git status --porcelain', { cwd: root }).toString().trim() ? '+local changes' : '';
    const when = new Date().toISOString().slice(0, 16).replace('T', ' ');
    return [hash + dirty, when].join(' · ');
  } catch {
    return 'unknown version';
  }
}

export const apps = readdirSync(appsDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(resolve(appsDir, d.name, 'index.html')))
  .map((d) => d.name);

export default defineConfig({
  root: app ? resolve(appsDir, app) : appsDir,
  base: './',
  define: { __BUILD__: JSON.stringify(buildStamp()) },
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
