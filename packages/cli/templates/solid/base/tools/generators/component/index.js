import { generateFiles, OverwriteStrategy } from '@nx/devkit';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FEATURES, readFeatures } from '../features.js';
import { resolvePackageNames } from '../packageNames.js';
import { renderTargets } from '../targets.js';

const LANGUAGES = ['javascript', 'typescript'];

export default function componentGenerator(tree, { name, language = 'javascript' }) {
  const packageNames = resolvePackageNames(tree, name, {
    label: 'Component name',
    examples: 'Button, MyComponent',
  });
  if (!LANGUAGES.includes(language)) {
    throw new Error(`Language must be one of: ${LANGUAGES.join(', ')}`);
  }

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
}
