import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { describe, expect, it } from 'vitest';
import componentGenerator from './index.js';

describe('Solid component generator', () => {
  it('creates a JavaScript package with Solid-aware Vite config', () => {
    const tree = createTreeWithEmptyWorkspace();
    tree.write('package.json', JSON.stringify({ name: '@example/root' }));
    componentGenerator(tree, { name: 'MyThing', language: 'javascript' });

    const paths = tree.listChanges().map(({ path }) => path).filter((path) => path.startsWith('packages/MyThing/'));
    expect(paths).toContain('packages/MyThing/src/MyThing.jsx');
    expect(paths).toContain('packages/MyThing/src/index.jsx');
    expect(paths).toContain('packages/MyThing/src/MyThing.test.jsx');
    expect(paths).not.toContain('packages/MyThing/tsconfig.build.json');
    expect(tree.read('packages/MyThing/vite.config.mjs', 'utf-8')).toContain('vite-plugin-solid');
    const packageJson = JSON.parse(tree.read('packages/MyThing/package.json', 'utf-8'));
    expect(packageJson.name).toBe('@example/my-thing');
    expect(packageJson.peerDependencies).toHaveProperty('solid-js');
    expect(packageJson.exports).toMatchObject({ './style.css': './index.css', './*.css': './*.css' });
    expect(packageJson.files).toEqual(['index.js', 'index.cjs', 'index.css', '**/*.d.ts']);
  });

  it('emits declaration configuration only for TypeScript and omits disabled features', () => {
    const tree = createTreeWithEmptyWorkspace();
    tree.write('package.json', JSON.stringify({ name: '@example/root' }));
    componentGenerator(tree, { name: 'TypedThing', language: 'typescript' });
    expect(tree.listChanges().map(({ path }) => path)).toContain(
      'packages/TypedThing/tsconfig.build.json',
    );
    const tsconfig = JSON.parse(tree.read('packages/TypedThing/tsconfig.build.json', 'utf-8'));
    expect(tsconfig.compilerOptions.emitDeclarationOnly).toBe(true);
    expect(tsconfig.exclude).toEqual([
      'src/**/*.test.ts',
      'src/**/*.test.tsx',
      'src/**/*.stories.ts',
      'src/**/*.stories.tsx',
    ]);

    const minimal = createTreeWithEmptyWorkspace();
    minimal.write('package.json', JSON.stringify({ name: '@example/root' }));
    minimal.write(
      'tateru.json',
      JSON.stringify({ features: { prettier: false, eslint: false, stylelint: false, storybook: false, tests: false } }),
    );
    componentGenerator(minimal, { name: 'PlainThing', language: 'javascript' });
    const paths = minimal.listChanges().map(({ path }) => path);
    expect(paths).not.toContain('packages/PlainThing/src/PlainThing.test.jsx');
    expect(minimal.read('packages/PlainThing/vite.config.mjs', 'utf-8')).not.toContain('vitest/config');
    expect(Object.keys(JSON.parse(minimal.read('packages/PlainThing/project.json', 'utf-8')).targets)).toEqual([
      'build',
    ]);
  });

  it('rejects invalid languages and duplicate names', () => {
    const tree = createTreeWithEmptyWorkspace();
    tree.write('package.json', JSON.stringify({ name: '@example/root' }));
    expect(() => componentGenerator(tree, { name: 'MyThing', language: 'cobol' })).toThrow(/Language/);
    expect(() => componentGenerator(tree, { name: 'bad-name' })).toThrow(/PascalCase/);
    componentGenerator(tree, { name: 'MyThing', language: 'javascript' });
    expect(() => componentGenerator(tree, { name: 'MyThing', language: 'javascript' })).toThrow(/already exists/);
  });

  it('rejects names that collide with an existing workspace identity', () => {
    const tree = createTreeWithEmptyWorkspace();
    tree.write('package.json', JSON.stringify({ name: '@example/root' }));
    tree.write('project.json', JSON.stringify({ name: 'example' }));
    tree.write('packages/Legacy/package.json', JSON.stringify({ name: '@example/my-thing' }));
    tree.write('packages/Docs/project.json', JSON.stringify({ name: 'otherThing' }));
    tree.write('packages/Button/src/Button.css', '');
    tree.write('packages/Storybook/.storybook/main.mjs', '');

    expect(() => componentGenerator(tree, { name: 'Root' })).toThrow(/root workspace package/);
    expect(() => componentGenerator(tree, { name: 'Example' })).toThrow(/root workspace project/);
    expect(() => componentGenerator(tree, { name: 'BUTTON' })).toThrow(/packages\/Button already exists/);
    expect(() => componentGenerator(tree, { name: 'Storybook' })).toThrow(/packages\/Storybook already exists/);
    expect(() => componentGenerator(tree, { name: 'MyThing' })).toThrow(/@example\/my-thing already exists/);
    expect(() => componentGenerator(tree, { name: 'OtherThing' })).toThrow(/otherThing already exists/);
    expect(
      tree.listChanges().some(({ path }) => /^packages\/(Root|Example|BUTTON|MyThing|OtherThing)\//.test(path)),
    ).toBe(false);
  });
});
