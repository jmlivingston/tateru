import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function findSourceEntry(root, sourceRoot) {
  const candidates = ['index.tsx', 'index.ts', 'index.jsx', 'index.js'].map((file) => join(root, sourceRoot, file));
  return candidates.find((candidate) => existsSync(candidate)) ?? candidates[candidates.length - 1];
}

function readManifest(root, dir, file) {
  try {
    return JSON.parse(readFileSync(join(root, 'packages', dir, file), 'utf-8'));
  } catch (error) {
    throw new Error(`Package "${dir}" has a missing or invalid ${file}: ${error.message}`);
  }
}

function readPackages(root) {
  return (
    readdirSync(join(root, 'packages'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
      // packages/Storybook holds only Storybook configuration: a directory without a manifest is not a package.
      .filter((dir) => existsSync(join(root, 'packages', dir, 'package.json')))
      .sort()
      .map((dir) => {
        const packageJson = readManifest(root, dir, 'package.json');
        const projectJson = readManifest(root, dir, 'project.json');
        return {
          kind: projectJson.projectType,
          record: {
            dir,
            projectName: projectJson.name,
            npmName: packageJson.name,
            sourceEntry: findSourceEntry(root, projectJson.sourceRoot),
            distDir: join(root, 'dist', 'packages', dir),
            packageJson,
          },
        };
      })
  );
}

/**
 * Scan packages/ once and return the component package records, each carrying its parsed
 * package.json. Pass the result as `packages` to the other helpers to avoid rescanning.
 * Deliberately not memoized: generators add packages within a long-lived process.
 */
export function readComponentPackages({ root = REPO_ROOT } = {}) {
  return readPackages(root)
    .filter((pkg) => pkg.kind !== 'application')
    .map((pkg) => pkg.record);
}

export function listComponentPackages({ root = REPO_ROOT, packages = readComponentPackages({ root }) } = {}) {
  // eslint-disable-next-line no-unused-vars
  return packages.map(({ packageJson, ...record }) => record);
}

/**
 * Map the stylesheet specifiers each package publishes to their sources, and nothing else, so a
 * specifier that resolves inside the workspace also resolves against the published package.
 */
export function listComponentStylesheetAliases({ root = REPO_ROOT, packages = readComponentPackages({ root }) } = {}) {
  return Object.fromEntries(
    packages.flatMap(({ dir, npmName, packageJson }) => {
      const sourceDir = join(root, 'packages', dir, 'src');
      const packageExports = packageJson.exports ?? {};
      const rootExport = packageExports['.'];

      if (typeof rootExport === 'string' && rootExport.endsWith('.css')) {
        // CSS package: scripts/copyCssPackage.js publishes every stylesheet in src/ under its own name.
        const stylesheets = existsSync(sourceDir)
          ? readdirSync(sourceDir, { withFileTypes: true })
              .filter((entry) => entry.isFile() && entry.name.endsWith('.css'))
              .map((entry) => entry.name)
          : [];
        return [
          [`${npmName}/style.css`, join(sourceDir, 'styles.css')],
          ...stylesheets.map((name) => [`${npmName}/${name}`, join(sourceDir, name)]),
        ];
      }

      // Component package: the build bundles its CSS into the one file behind the ./style.css export.
      const stylesheet = join(sourceDir, `${dir}.css`);
      const bundled = basename(
        typeof packageExports['./style.css'] === 'string' ? packageExports['./style.css'] : 'index.css',
      );
      return [
        [`${npmName}/style.css`, stylesheet],
        [`${npmName}/${bundled}`, stylesheet],
      ];
    }),
  );
}

/**
 * Loose, case-insensitive lookup by directory, project name or npm name, for user-typed input.
 * Do not use it to identify a package from its own path: use findComponentPackageByDir.
 */
export function findComponentPackage(input, { root = REPO_ROOT, packages = readComponentPackages({ root }) } = {}) {
  const wanted = input.toLowerCase();
  return (
    packages.find(({ dir, projectName, npmName }) =>
      [dir, projectName, npmName, npmName.split('/').pop()].some((name) => name.toLowerCase() === wanted),
    ) ?? null
  );
}

/** Exact, case-sensitive lookup by directory name under packages/. */
export function findComponentPackageByDir(dir, { root = REPO_ROOT, packages = readComponentPackages({ root }) } = {}) {
  return packages.find((pkg) => pkg.dir === dir) ?? null;
}
