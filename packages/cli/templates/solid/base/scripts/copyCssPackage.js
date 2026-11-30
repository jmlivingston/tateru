import { copyFileSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';

const projectRoot = resolve(process.argv[2] ?? '');
const workspaceRoot = process.cwd();
const sourceRoot = resolve(projectRoot, 'src');
const outputRoot = resolve(workspaceRoot, 'dist', relative(workspaceRoot, projectRoot));
const packageJson = JSON.parse(readFileSync(resolve(projectRoot, 'package.json'), 'utf8'));
// Every stylesheet in src/ is published under its own name, matching the package's "./*.css" export.
const stylesheets = readdirSync(sourceRoot, { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith('.css'))
  .map((entry) => entry.name);
if (!stylesheets.includes('styles.css')) {
  throw new Error(`CSS package ${packageJson.name} must contain ${relative(workspaceRoot, sourceRoot)}/styles.css`);
}
mkdirSync(outputRoot, { recursive: true });
for (const stylesheet of stylesheets) copyFileSync(resolve(sourceRoot, stylesheet), resolve(outputRoot, stylesheet));
copyFileSync(resolve(projectRoot, 'package.json'), resolve(outputRoot, 'package.json'));
console.log(`Built ${packageJson.name} to ${outputRoot}`);
