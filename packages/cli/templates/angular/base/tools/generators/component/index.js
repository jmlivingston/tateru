import { generateFiles, OverwriteStrategy, updateJson } from '@nx/devkit';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FEATURES, readFeatures } from '../features.js';
import { resolvePackageNames } from '../packageNames.js';
import { renderTargets } from '../targets.js';

// ng-packagr compiles against the built output of sibling workspace packages, as in an Angular CLI
// workspace: the sibling's entry point and declarations exist only in dist. Its build runs first
// (targetDefaults.build.dependsOn in nx.json).
function addTsconfigPath(tree, npmName, packageRoot) {
  if (!tree.exists('tsconfig.json')) return;
  updateJson(tree, 'tsconfig.json', (tsconfig) => {
    tsconfig.compilerOptions = {
      ...tsconfig.compilerOptions,
      paths: { ...tsconfig.compilerOptions?.paths, [npmName]: [`./dist/${packageRoot}`] },
    };
    return tsconfig;
  });
}

export default function componentGenerator(tree, { name, language = 'typescript' }) {
  const packageNames = resolvePackageNames(tree, name, {
    label: 'Component name',
    examples: 'Button, MyComponent',
  });
  if (language !== 'typescript') throw new Error('Angular components only support TypeScript');

  const packageRoot = `packages/${name}`;
  const features = readFeatures(tree);
  const enabled = FEATURES.filter((feature) => features[feature]);
  const substitutions = { ...packageNames, ...features, language, tmpl: '' };
  substitutions.targets = renderTargets(substitutions);
  const folders = [
    'files',
    `languages/${language}`,
    ...enabled.flatMap((feature) => [`features/${feature}/files`, `features/${feature}/languages/${language}`]),
  ];
  const options = { overwriteStrategy: OverwriteStrategy.ThrowIfExisting };

  for (const folder of folders) {
    const source = fileURLToPath(new URL(`./${folder}`, import.meta.url));
    if (existsSync(source)) generateFiles(tree, source, packageRoot, substitutions, options);
  }
  addTsconfigPath(tree, `${packageNames.npmScope}/${packageNames.fileName}`, packageRoot);
}
