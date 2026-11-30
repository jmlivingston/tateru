import { svelte } from '@sveltejs/vite-plugin-svelte';
import { execFileSync } from 'child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
import { basename, dirname, resolve } from 'path';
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
function libraryMetadataPlugin({ packageDir, distDir, onBuilt }) {
  return {
    name: 'copy-library-metadata',
    apply: 'build',
    closeBundle(error) {
      if (error) return;
      onBuilt?.();
      copyFileSync(resolve(packageDir, 'package.json'), resolve(distDir, 'package.json'));
    },
  };
}

/**
 * Type-check the workspace with svelte-check. Sibling workspace packages are mapped to their sources
 * (their declarations exist only in dist, and maybe not yet) through a generated tsconfig that extends
 * the root one. It is written under dist/ so `types` and `extends` still resolve from the workspace.
 */
function checkTypes({ root, packages, pkg }) {
  const ts = createRequire(import.meta.url)('typescript');
  const rootTsconfig = resolve(root, 'tsconfig.json');
  const { options } = ts.getParsedCommandLineOfConfigFile(
    rootTsconfig,
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic(diagnostic) {
        throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
      },
    },
  );
  // `paths` replaces the inherited value instead of merging, so the root's own entries are carried over.
  const pathsBase = options.baseUrl ?? options.pathsBasePath ?? root;
  const ownPaths = Object.entries(options.paths ?? {}).map(([pattern, targets]) => [
    pattern,
    targets.map((target) => resolve(pathsBase, target)),
  ]);
  const siblingPaths = packages
    .filter(({ sourceEntry }) => existsSync(sourceEntry))
    .map(({ npmName, sourceEntry }) => [npmName, [sourceEntry]]);

  const tsconfig = resolve(root, 'dist/.svelte-check', `${pkg.dir}.tsconfig.json`);
  mkdirSync(dirname(tsconfig), { recursive: true });
  writeFileSync(
    tsconfig,
    JSON.stringify({
      extends: rootTsconfig,
      compilerOptions: { paths: Object.fromEntries([...siblingPaths, ...ownPaths]) },
    }),
  );
  execFileSync(resolve(root, 'node_modules/.bin/svelte-check'), ['--tsconfig', tsconfig], {
    cwd: root,
    stdio: 'inherit',
  });
}

export function createComponentViteConfig(packageUrl) {
  const { packageDir, root, packages, pkg } = loadOwnPackage(packageUrl, 'component');
  const peerDeps = Object.keys(pkg.packageJson.peerDependencies ?? {});
  const sourceAliases = Object.fromEntries(packages.map((p) => [p.npmName, p.sourceEntry]));

  return {
    plugins: [
      svelte({ configFile: resolve(root, 'svelte.config.js') }),
      libraryMetadataPlugin({
        packageDir,
        distDir: pkg.distDir,
        onBuilt() {
          if (pkg.sourceEntry.endsWith('.ts')) checkTypes({ root, packages, pkg });
          copyFileSync(resolve(packageDir, 'src/index.d.ts'), resolve(pkg.distDir, 'index.d.ts'));
        },
      }),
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
      ...(process.env.VITEST ? { conditions: ['browser'] } : {}),
      alias: {
        ...listComponentStylesheetAliases({ root, packages }),
        ...(process.env.VITEST ? sourceAliases : {}),
      },
    },
{{#tests}}
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: [fileURLToPath(new URL('./vitestSetup.js', import.meta.url))],
      server: {
        deps: {
          inline: ['@testing-library/svelte', '@testing-library/svelte-core'],
        },
      },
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
    plugins: [libraryMetadataPlugin({ packageDir, distDir: pkg.distDir })],
    build: {
      cssCodeSplit: true,
      lib: { entry: stylesheetEntries, formats: ['es'] },
      outDir: pkg.distDir,
      emptyOutDir: true,
    },
    resolve: { alias: listComponentStylesheetAliases({ root, packages }) },
  };
}
