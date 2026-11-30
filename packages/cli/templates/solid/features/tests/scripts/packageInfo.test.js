import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  findComponentPackage,
  findComponentPackageByDir,
  listComponentPackages,
  listComponentStylesheetAliases,
  readComponentPackages,
} from './packageInfo.js';

// Fixture repos are generated at runtime so Nx never discovers their project.json files.
const roots = [];

function createRepo(packages) {
  const root = mkdtempSync(join(tmpdir(), 'packages-test-'));
  roots.push(root);
  mkdirSync(join(root, 'packages'));
  for (const [dir, files] of Object.entries(packages)) {
    for (const [file, contents] of Object.entries(files)) {
      const filePath = join(root, 'packages', dir, file);
      mkdirSync(dirname(filePath), { recursive: true });
      writeFileSync(filePath, typeof contents === 'string' ? contents : JSON.stringify(contents));
    }
  }
  return root;
}

function componentPackage(dir, projectName, npmName, files = {}) {
  return {
    'package.json': { name: npmName, exports: { './style.css': './index.css', './*.css': './*.css' } },
    'project.json': { name: projectName, projectType: 'library', sourceRoot: `packages/${dir}/src` },
    ...files,
  };
}

afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

describe('readComponentPackages', () => {
  it('lists packages with their identities and skips the Storybook configuration directory', () => {
    const root = createRepo({
      Button: componentPackage('Button', 'button', '@example/button', { 'src/index.tsx': '' }),
      MyThing: componentPackage('MyThing', 'myThing', '@example/my-thing', { 'src/index.jsx': '' }),
      Storybook: { '.storybook/main.mjs': '' },
    });

    expect(listComponentPackages({ root })).toEqual([
      {
        dir: 'Button',
        projectName: 'button',
        npmName: '@example/button',
        sourceEntry: join(root, 'packages/Button/src/index.tsx'),
        distDir: join(root, 'dist/packages/Button'),
      },
      {
        dir: 'MyThing',
        projectName: 'myThing',
        npmName: '@example/my-thing',
        sourceEntry: join(root, 'packages/MyThing/src/index.jsx'),
        distDir: join(root, 'dist/packages/MyThing'),
      },
    ]);
    expect(readComponentPackages({ root })[0].packageJson.name).toBe('@example/button');
  });

  it('fails naming the package when project.json is invalid', () => {
    const root = createRepo({ Button: componentPackage('Button', 'button', 'x', { 'project.json': '{ not json' }) });
    expect(() => readComponentPackages({ root })).toThrow(/Button.*project\.json/);
  });
});

describe('findComponentPackage', () => {
  const packages = { MyThing: componentPackage('MyThing', 'myThing', '@example/my-thing') };

  it.each(['MyThing', 'mything', 'myThing', 'my-thing', '@example/my-thing'])('finds the package by %s', (input) => {
    expect(findComponentPackage(input, { root: createRepo(packages) })?.dir).toBe('MyThing');
  });

  it('returns null for an unknown name', () => {
    expect(findComponentPackage('XyzAbc', { root: createRepo(packages) })).toBeNull();
  });
});

describe('findComponentPackageByDir', () => {
  it('matches the directory name exactly', () => {
    const scanned = [{ dir: 'MyThing' }, { dir: 'Mything' }];
    expect(findComponentPackageByDir('Mything', { packages: scanned })).toBe(scanned[1]);
    expect(findComponentPackageByDir('mything', { packages: scanned })).toBeNull();
  });
});

describe('listComponentStylesheetAliases', () => {
  it('maps exactly the stylesheet specifiers each package publishes to their sources', () => {
    const root = createRepo({
      Button: componentPackage('Button', 'button', '@example/button', {
        'src/Button.css': '',
        'src/extra.css': '',
      }),
      Css: {
        'package.json': { name: '@example/css', exports: { '.': './styles.css', './*.css': './*.css' } },
        'project.json': { name: 'css', projectType: 'library', sourceRoot: 'packages/Css/src' },
        'src/styles.css': ':root {}',
        'src/foo.css': '.foo {}',
      },
    });

    expect(listComponentStylesheetAliases({ root })).toEqual({
      '@example/button/style.css': join(root, 'packages/Button/src/Button.css'),
      '@example/button/index.css': join(root, 'packages/Button/src/Button.css'),
      '@example/css/style.css': join(root, 'packages/Css/src/styles.css'),
      '@example/css/styles.css': join(root, 'packages/Css/src/styles.css'),
      '@example/css/foo.css': join(root, 'packages/Css/src/foo.css'),
    });
  });
});
