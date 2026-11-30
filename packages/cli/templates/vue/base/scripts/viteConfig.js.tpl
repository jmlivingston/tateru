import vue from '@vitejs/plugin-vue';
import { execFileSync } from 'child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
import { basename, dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import { findComponentPackageByDir, listComponentStylesheetAliases, readComponentPackages } from './packageInfo.js';

// Find a package by the exact directory of its own vite.config.mjs, scanning packages/ once.
function loadOwnPackage(packageUrl, label) {
  const packageDir = dirname(fileURLToPath(packageUrl));
  const root = resolve(packageDir, '../..');
  const packages = readComponentPackages({ root });
  const pkg = findComponentPackageByDir(basename(packageDir), { packages });
  if (!pkg) throw new Error(`No ${label} package found at ${packageDir}`);
  return { packageDir, root, packages, pkg };
}

// Only for real builds: closeBundle also fires when a dev server closes, i.e. after every Vitest run.
function copyPackageJsonPlugin(packageDir, distDir) {
  return {
    name: 'copy-package-json',
    apply: 'build',
    closeBundle(error) {
      if (error) return;
      copyFileSync(resolve(packageDir, 'package.json'), resolve(distDir, 'package.json'));
    },
  };
}

// The declaration entry of a workspace package in its sources: index.ts, else the index.d.ts every component has.
function findTypesEntry(sourceEntry) {
  if (sourceEntry.endsWith('.ts')) return sourceEntry;
  const declaration = join(dirname(sourceEntry), 'index.d.ts');
  return existsSync(declaration) ? declaration : null;
}

/**
 * Type-check the workspace with vue-tsc. Sibling workspace packages are mapped to their sources:
 * their package.json "types" point at files that exist only in dist. The mapping depends on the
 * packages present, so it lives in a temporary tsconfig that extends the root one. Nothing is emitted.
 */
function checkTypes({ root, packages, pkg }) {
  const rootTsconfig = resolve(root, 'tsconfig.json');
  const ts = createRequire(import.meta.url)('typescript');
  const { options } = ts.getParsedCommandLineOfConfigFile(
    rootTsconfig,
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
        throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
      },
    },
  );
  // "paths" is replaced, not merged, by an extending config, so the root's own entries are carried over.
  const pathsBase = options.baseUrl ?? options.pathsBasePath ?? root;
  const ownPaths = Object.fromEntries(
    Object.entries(options.paths ?? {}).map(([pattern, targets]) => [
      pattern,
      targets.map((target) => resolve(pathsBase, target)),
    ]),
  );
  const siblingPaths = Object.fromEntries(
    packages.flatMap(({ npmName, sourceEntry }) => {
      const entry = findTypesEntry(sourceEntry);
      return entry ? [[npmName, [entry]]] : [];
    }),
  );

  // Inside node_modules so the root's "types" still resolve and a leftover is never committed.
  const tsconfig = resolve(root, 'node_modules/.cache/tateru', `tsconfig.${pkg.dir}.json`);
  mkdirSync(dirname(tsconfig), { recursive: true });
  writeFileSync(
    tsconfig,
    JSON.stringify({ extends: rootTsconfig, compilerOptions: { paths: { ...siblingPaths, ...ownPaths } } }, null, 2),
  );
  try {
    execFileSync(resolve(root, 'node_modules/.bin/vue-tsc'), ['--noEmit', '--project', tsconfig], {
      cwd: root,
      stdio: 'inherit',
    });
  } finally {
    rmSync(tsconfig, { force: true });
  }
}

export function createComponentViteConfig(packageUrl) {
  const { packageDir, root, packages, pkg } = loadOwnPackage(packageUrl, 'component');
  const peerDeps = Object.keys(pkg.packageJson.peerDependencies ?? {});
  const sourceAliases = Object.fromEntries(packages.map((p) => [p.npmName, p.sourceEntry]));
  const stylesheetAliases = listComponentStylesheetAliases({ root, packages });

  return {
    plugins: [
      vue(),
      copyPackageJsonPlugin(packageDir, pkg.distDir),
      {
        name: 'emit-types',
        apply: 'build',
        closeBundle(error) {
          if (error) return;
          if (pkg.sourceEntry.endsWith('.ts')) checkTypes({ root, packages, pkg });
          copyFileSync(resolve(packageDir, 'src/index.d.ts'), resolve(pkg.distDir, 'index.d.ts'));
        },
      },
    ],
    build: {
      sourcemap: true,
      lib: {
        entry: pkg.sourceEntry,
        cssFileName: basename(packageDir),
        fileName: (format) => `index.${format === 'es' ? 'mjs' : 'js'}`,
        formats: ['es', 'cjs'],
      },
      rolldownOptions: {
        external: (id) => peerDeps.some((dep) => id === dep || id.startsWith(`${dep}/`)),
      },
      outDir: pkg.distDir,
      emptyOutDir: true,
    },
    resolve: {
      alias: {
        ...stylesheetAliases,
        ...(process.env.VITEST ? sourceAliases : {}),
      },
    },
{{#tests}}
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: [fileURLToPath(new URL('./vitestSetup.js', import.meta.url))],
    },
{{/tests}}
  };
}

export function createCssViteConfig(packageUrl) {
  const { packageDir, root, packages, pkg } = loadOwnPackage(packageUrl, 'CSS');
  const stylesheetDir = dirname(pkg.sourceEntry);
  const stylesheetEntries = Object.fromEntries(
    readdirSync(stylesheetDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.css'))
      .sort((left, right) => left.name.localeCompare(right.name))
      .map((entry) => [basename(entry.name, '.css'), resolve(stylesheetDir, entry.name)]),
  );
  if (Object.keys(stylesheetEntries).length === 0) {
    throw new Error(`CSS package ${basename(packageDir)} must contain CSS files in ${stylesheetDir}`);
  }

  return {
    plugins: [copyPackageJsonPlugin(packageDir, pkg.distDir)],
    build: {
      cssCodeSplit: true,
      lib: { entry: stylesheetEntries, formats: ['es'] },
      outDir: pkg.distDir,
      emptyOutDir: true,
    },
    resolve: { alias: listComponentStylesheetAliases({ root, packages }) },
  };
}
