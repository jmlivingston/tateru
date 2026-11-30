import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { readComponentPackages } from './packageInfo.js';

const workspaceRoot = process.cwd();
const projectRoot = resolve(workspaceRoot, process.argv[2] ?? '');

if (!existsSync(resolve(projectRoot, 'package.json'))) {
  throw new Error(`Package manifest not found in ${projectRoot}`);
}

const outputRoot = resolve(workspaceRoot, 'dist', 'packages', basename(projectRoot));

const run = (command, args) => {
  const result = spawnSync(command, args, { cwd: workspaceRoot, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
};

const CSS_IMPORT = /^import\s+['"][^'"]+\.css['"];\r?\n/gm;

/**
 * Emit the package's declarations with tsc's API. Sibling workspace packages are mapped to their
 * TypeScript sources (their own .d.ts files exist only in dist, and maybe not yet), which puts those
 * sources in the program, so rootDir is widened to the workspace and only the declarations of files
 * under the package's own rootDir are written, to the package's own outDir.
 */
function emitTypes(tsconfig) {
  const ts = createRequire(import.meta.url)('typescript');
  const formatHost = {
    getCanonicalFileName: (fileName) => fileName,
    getCurrentDirectory: () => workspaceRoot,
    getNewLine: () => ts.sys.newLine,
  };
  const fail = (diagnostics) => {
    const format = process.stdout.isTTY ? ts.formatDiagnosticsWithColorAndContext : ts.formatDiagnostics;
    console.error(`Type declarations for ${basename(projectRoot)} failed:\n${format(diagnostics, formatHost)}`);
    process.exit(1);
  };

  const parsed = ts.getParsedCommandLineOfConfigFile(
    tsconfig,
    {},
    { ...ts.sys, onUnRecoverableConfigFileDiagnostic: (diagnostic) => fail([diagnostic]) },
  );
  if (parsed.errors.length > 0) fail(parsed.errors);

  const ownRootDir = parsed.options.rootDir ?? resolve(projectRoot, 'src');
  const ownOutDir = parsed.options.declarationDir ?? parsed.options.outDir ?? outputRoot;
  // Never written to: emitted paths under it are remapped or dropped by writeFile below.
  const virtualOutDir = join(workspaceRoot, 'dist', '.emit-types');
  const ownVirtualOutDir = join(virtualOutDir, relative(workspaceRoot, ownRootDir));
  const siblingPaths = Object.fromEntries(
    readComponentPackages({ root: workspaceRoot })
      .filter((pkg) => /\.tsx?$/.test(pkg.sourceEntry))
      .map((pkg) => [pkg.npmName, [pkg.sourceEntry]]),
  );

  const program = ts.createProgram({
    rootNames: parsed.fileNames,
    projectReferences: parsed.projectReferences,
    options: {
      ...parsed.options,
      noEmit: false,
      declaration: true,
      emitDeclarationOnly: true,
      rootDir: workspaceRoot,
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
    // Stylesheet imports are bundled into the package's CSS file and mean nothing in a declaration.
    writeFileSync(target, fileName.endsWith('.d.ts') ? text.replace(CSS_IMPORT, '') : text);
  });

  const diagnostics = ts.sortAndDeduplicateDiagnostics([
    ...ts.getPreEmitDiagnostics(program),
    ...emitResult.diagnostics,
  ]);
  if (diagnostics.length > 0) fail(diagnostics);
}

run('vite', ['build', '--config', resolve(projectRoot, 'vite.config.mjs')]);
const tsconfig = resolve(projectRoot, 'tsconfig.build.json');
if (existsSync(tsconfig)) emitTypes(tsconfig);
mkdirSync(outputRoot, { recursive: true });
copyFileSync(resolve(projectRoot, 'package.json'), resolve(outputRoot, 'package.json'));
