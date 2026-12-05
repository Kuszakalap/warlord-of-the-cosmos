// Builds every app in apps/ (or only the ones named on the command line) into dist/<app>/.
// Usage: npm run build            -> all apps
//        npm run build -- hq-builder unit-chart
import { readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const all = readdirSync('apps', { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(`apps/${d.name}/index.html`))
  .map((d) => d.name);
const wanted = process.argv.slice(2);
const unknown = wanted.filter((a) => !all.includes(a));
if (unknown.length) {
  console.error(`Unknown app(s): ${unknown.join(', ')}. Apps: ${all.join(', ')}`);
  process.exit(1);
}

execFileSync('npx', ['tsc', '--noEmit'], { stdio: 'inherit' });
for (const app of wanted.length ? wanted : all) {
  console.log(`\nBuilding ${app} -> dist/${app}/`);
  execFileSync('npx', ['vite', 'build', '--logLevel', 'warn'], {
    stdio: 'inherit',
    env: { ...process.env, APP: app },
  });
}
