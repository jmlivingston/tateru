import { generateFiles, OverwriteStrategy } from '@nx/devkit';
import { fileURLToPath } from 'node:url';
import { readFeatures } from '../features.js';
import { resolvePackageNames } from '../packageNames.js';
import { renderTargets } from '../targets.js';

export default function cssGenerator(tree, { name }) {
  const packageNames = resolvePackageNames(tree, name, {
    label: 'CSS package name',
    examples: 'Reset, DesignTokens',
  });

  const packageRoot = `packages/${name}`;
  const substitutions = { ...packageNames, ...readFeatures(tree), tmpl: '' };
  substitutions.targets = renderTargets({ ...substitutions, tests: false, storybook: false, isCss: true });
  generateFiles(tree, fileURLToPath(new URL('./files', import.meta.url)), packageRoot, substitutions, {
    overwriteStrategy: OverwriteStrategy.ThrowIfExisting,
  });
}
