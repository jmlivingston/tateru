import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { describe, expect, it } from 'vitest';
import componentGenerator from './index.js';

describe('component generator', () => {
  it('creates a complete package with matching names', () => {
    const tree = createTreeWithEmptyWorkspace();
    tree.write('package.json', JSON.stringify({ name: '@example/root' }));
    componentGenerator(tree, { name: 'MyThing' });

    expect(
      tree
        .listChanges()
        .map(({ path }) => path)
        .filter((path) => path.startsWith('packages/MyThing/'))
        .sort(),
    ).toEqual(
      [
        'packages/MyThing/.storybook/main.mjs',
        'packages/MyThing/package.json',
        'packages/MyThing/project.json',
        'packages/MyThing/src/MyThing.jsx',
        'packages/MyThing/src/MyThing.css',
        'packages/MyThing/src/MyThing.stories.jsx',
        'packages/MyThing/src/MyThing.test.jsx',
        'packages/MyThing/src/index.js',
        'packages/MyThing/vite.config.mjs',
      ].sort(),
    );
    const packageJson = JSON.parse(tree.read('packages/MyThing/package.json', 'utf-8'));
    expect(packageJson.name).toBe('@example/my-thing');
    expect(packageJson.exports).toMatchObject({
      './style.css': './MyThing.css',
      './*.css': './*.css',
    });
    expect(packageJson.files).toEqual(['index.js', 'index.mjs', '**/*.d.ts', '**/*.map', '*.css']);
    expect(JSON.parse(tree.read('packages/MyThing/project.json', 'utf-8'))).toMatchObject({
      name: 'myThing',
      sourceRoot: 'packages/MyThing/src',
    });
    expect(tree.read('packages/MyThing/src/MyThing.jsx', 'utf-8')).toContain('className="my-thing"');
  });

  it('creates TypeScript sources and a declaration config', () => {
    const tree = createTreeWithEmptyWorkspace();
    tree.write('package.json', JSON.stringify({ name: '@example/root' }));
    componentGenerator(tree, { name: 'MyThing', language: 'typescript' });

    expect(
      tree
        .listChanges()
        .map(({ path }) => path)
        .filter((path) => path.startsWith('packages/MyThing/'))
        .sort(),
    ).toEqual(
      [
        'packages/MyThing/.storybook/main.mjs',
        'packages/MyThing/package.json',
        'packages/MyThing/project.json',
        'packages/MyThing/tsconfig.json',
        'packages/MyThing/src/MyThing.tsx',
        'packages/MyThing/src/MyThing.css',
        'packages/MyThing/src/MyThing.stories.tsx',
        'packages/MyThing/src/MyThing.test.tsx',
        'packages/MyThing/src/index.ts',
        'packages/MyThing/vite.config.mjs',
      ].sort(),
    );
    const tsconfig = JSON.parse(tree.read('packages/MyThing/tsconfig.json', 'utf-8'));
    expect(tsconfig.compilerOptions.outDir).toContain('dist/packages/MyThing');
    expect(tsconfig.exclude).toEqual([
      'src/**/*.test.ts',
      'src/**/*.test.tsx',
      'src/**/*.stories.ts',
      'src/**/*.stories.tsx',
    ]);
  });

  it('skips files and targets for disabled features', () => {
    const tree = createTreeWithEmptyWorkspace();
    tree.write('package.json', JSON.stringify({ name: '@example/root' }));
    tree.write(
      'tateru.json',
      JSON.stringify({
        features: { prettier: false, eslint: false, stylelint: false, storybook: false, tests: false },
      }),
    );
    componentGenerator(tree, { name: 'MyThing' });

    expect(
      tree
        .listChanges()
        .map(({ path }) => path)
        .filter((path) => path.startsWith('packages/MyThing/'))
        .sort(),
    ).toEqual(
      [
        'packages/MyThing/package.json',
        'packages/MyThing/project.json',
        'packages/MyThing/src/MyThing.css',
        'packages/MyThing/src/MyThing.jsx',
        'packages/MyThing/src/index.js',
        'packages/MyThing/vite.config.mjs',
      ].sort(),
    );
    expect(Object.keys(JSON.parse(tree.read('packages/MyThing/project.json', 'utf-8')).targets)).toEqual([]);
  });

  it('rejects an unknown language', () => {
    const tree = createTreeWithEmptyWorkspace();
    tree.write('package.json', JSON.stringify({ name: '@example/root' }));
    expect(() => componentGenerator(tree, { name: 'MyThing', language: 'cobol' })).toThrow(/Language/);
  });

  it('rejects invalid or existing component names', () => {
    const tree = createTreeWithEmptyWorkspace();
    expect(() => componentGenerator(tree, { name: 'bad-name' })).toThrow(/PascalCase/);
    componentGenerator(tree, { name: 'MyThing' });
    expect(() => componentGenerator(tree, { name: 'MyThing' })).toThrow(/already exists/);
  });

  it('rejects names that collide with an existing workspace identity', () => {
    const tree = createTreeWithEmptyWorkspace();
    tree.write('package.json', JSON.stringify({ name: '@example/root' }));
    tree.write('project.json', JSON.stringify({ name: 'example' }));
    tree.write('packages/Legacy/package.json', JSON.stringify({ name: '@example/my-thing' }));
    tree.write('packages/Docs/project.json', JSON.stringify({ name: 'otherThing' }));
    tree.write('packages/Button/src/Button.css', '');

    expect(() => componentGenerator(tree, { name: 'Root' })).toThrow(/root workspace package/);
    expect(() => componentGenerator(tree, { name: 'Example' })).toThrow(/root workspace project/);
    expect(() => componentGenerator(tree, { name: 'BUTTON' })).toThrow(/packages\/Button already exists/);
    expect(() => componentGenerator(tree, { name: 'MyThing' })).toThrow(/@example\/my-thing already exists/);
    expect(() => componentGenerator(tree, { name: 'OtherThing' })).toThrow(/otherThing already exists/);
    expect(
      tree.listChanges().some(({ path }) => /^packages\/(Root|Example|BUTTON|MyThing|OtherThing)\//.test(path)),
    ).toBe(false);
  });
});
