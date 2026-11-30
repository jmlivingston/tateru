import react from '@vitejs/plugin-react';
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'path';
import { fileURLToPath } from 'url';
import { findComponentPackageByDir, listComponentStylesheetAliases, readComponentPackages } from './packageInfo.js';

// Find a package by the exact directory of its own vite.config.mjs, scanning packages/ once.
function loadOwnPackage(packageUrl, label) {
  const packageDir = dirname(fileURLToPath(packageUrl));
  const root = resolve(packageDir, '../..');
  const packages = readComponentPackages({ root });
  const pkg = findComponentPackageByDir(basename(packageDir), { packages });
  if (!pkg) {
    throw new Error(`No ${label} package found at ${packageDir}`);
  }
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

/**
 * Emit the package's declarations with tsc's API. Sibling workspace packages are mapped to their
 * TypeScript sources (their own .d.ts files exist only in dist, and maybe not yet), which puts those
 * sources in the program, so rootDir is widened to the workspace and only the declarations of files
 * under the package's own rootDir are written, to the package's own outDir.
 */
function emitTypes({ tsconfig, root, packages, pkg }) {
  const ts = createRequire(import.meta.url)('typescript');
  const formatHost = {
    getCanonicalFileName: (fileName) => fileName,
    getCurrentDirectory: () => root,
    getNewLine: () => ts.sys.newLine,
  };
  const fail = (diagnostics) => {
    const format = process.stdout.isTTY ? ts.formatDiagnosticsWithColorAndContext : ts.formatDiagnostics;
    throw new Error(`Type declarations for ${pkg.npmName} failed:\n${format(diagnostics, formatHost)}`);
  };

  const parsed = ts.getParsedCommandLineOfConfigFile(
    tsconfig,
    {},
    { ...ts.sys, onUnRecoverableConfigFileDiagnostic: (diagnostic) => fail([diagnostic]) },
  );
  if (parsed.errors.length > 0) fail(parsed.errors);

  const ownRootDir = parsed.options.rootDir ?? dirname(pkg.sourceEntry);
  const ownOutDir = parsed.options.declarationDir ?? parsed.options.outDir ?? pkg.distDir;
  // Never written to: emitted paths under it are remapped or dropped by writeFile below.
  const virtualOutDir = join(root, 'dist', '.emit-types');
  const ownVirtualOutDir = join(virtualOutDir, relative(root, ownRootDir));
  const siblingPaths = Object.fromEntries(
    packages.filter((p) => /\.tsx?$/.test(p.sourceEntry)).map((p) => [p.npmName, [p.sourceEntry]]),
  );

  const program = ts.createProgram({
    rootNames: parsed.fileNames,
    projectReferences: parsed.projectReferences,
    options: {
      ...parsed.options,
      noEmit: false,
      declaration: true,
      emitDeclarationOnly: true,
      rootDir: root,
      outDir: virtualOutDir,
      declarationDir: undefined,
      paths: { ...siblingPaths, ...parsed.options.paths },
    },
  });
  const emitResult = program.emit(undefined, (fileName, text) => {
    const ownPath = relative(ownVirtualOutDir, fileName);
    if (ownPath.startsWith('..') || isAbsolute(ownPath)) return;
    const target = join(ownOutDir, ownPath);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text);
  });

  const diagnostics = ts.sortAndDeduplicateDiagnostics([
    ...ts.getPreEmitDiagnostics(program),
    ...emitResult.diagnostics,
  ]);
  if (diagnostics.length > 0) fail(diagnostics);
}

/**
 * Create the Vite config for a component package
 * @param {string} packageUrl - import.meta.url of the calling vite.config.mjs
 */
export function createComponentViteConfig(packageUrl) {
  const { packageDir, root, packages, pkg } = loadOwnPackage(packageUrl, 'component');
  const peerDeps = Object.keys(pkg.packageJson.peerDependencies ?? {});
  const sourceAliases = Object.fromEntries(packages.map((p) => [p.npmName, p.sourceEntry]));
  const stylesheetAliases = listComponentStylesheetAliases({ root, packages });

  return {
    plugins: [
      react(),
      copyPackageJsonPlugin(packageDir, pkg.distDir),
      {
        name: 'emit-types',
        apply: 'build',
        closeBundle(error) {
          if (error) return;
          const tsconfig = resolve(packageDir, 'tsconfig.json');
          if (!existsSync(tsconfig)) return;
          emitTypes({ tsconfig, root, packages, pkg });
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
        // Subpaths such as react/jsx-runtime must stay external too, or React gets bundled.
        external: (id) => peerDeps.some((dep) => id === dep || id.startsWith(`${dep}/`)),
      },
      outDir: pkg.distDir,
      emptyOutDir: true,
    },
    // Resolve package styles locally; alias JS package entries only for tests.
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
      lib: {
        entry: stylesheetEntries,
        formats: ['es'],
      },
      outDir: pkg.distDir,
      emptyOutDir: true,
    },
    resolve: {
      alias: listComponentStylesheetAliases({ root, packages }),
    },
  };
}
