import { names, readJson } from '@nx/devkit';

const PASCAL_CASE = /^[A-Z][a-zA-Z0-9]*$/;
const PACKAGES_DIR = 'packages';

export function getNpmScope(tree) {
  const packageName = readJson(tree, 'package.json').name;
  const scope = packageName?.match(/^(@[^/]+)\//)?.[1];
  if (!scope) {
    throw new Error('Root package.json name must use an npm scope (e.g., "@my-org/root")');
  }
  return scope;
}

function readName(tree, path) {
  return tree.exists(path) ? readJson(tree, path).name : undefined;
}

const sameName = (left, right) =>
  typeof left === 'string' && typeof right === 'string' && left.toLowerCase() === right.toLowerCase();

/**
 * Validate a new package name and return the template substitutions derived from it.
 * Rejects names that are not PascalCase or that would reuse an identity already taken in the
 * workspace: a package directory, an npm package name, or an Nx project name.
 * @param {import('@nx/devkit').Tree} tree
 * @param {string} name - requested package name
 * @param {{ label: string, examples: string }} messages - wording for the PascalCase error
 */
export function resolvePackageNames(tree, name, { label, examples }) {
  if (typeof name !== 'string' || !PASCAL_CASE.test(name)) {
    throw new Error(`${label} must be in PascalCase (e.g., ${examples})`);
  }

  const npmScope = getNpmScope(tree);
  const derived = names(name);
  const npmName = `${npmScope}/${derived.fileName}`;
  const projectName = derived.propertyName;

  const rootNpmName = readName(tree, 'package.json');
  if (sameName(rootNpmName, npmName)) {
    throw new Error(
      `Cannot create ${name}: its npm name ${npmName} is the name of the root workspace package. Choose another name.`,
    );
  }
  const rootProjectName = readName(tree, 'project.json');
  if (sameName(rootProjectName, projectName)) {
    throw new Error(
      `Cannot create ${name}: its project name ${projectName} is the name of the root workspace project. Choose another name.`,
    );
  }

  // Directories are compared case-insensitively because macOS and Windows file systems are.
  for (const dir of tree.children(PACKAGES_DIR)) {
    const existingRoot = `${PACKAGES_DIR}/${dir}`;
    if (tree.isFile(existingRoot)) continue;
    if (sameName(dir, name)) {
      throw new Error(`Cannot create ${name}: ${existingRoot} already exists`);
    }
    if (sameName(readName(tree, `${existingRoot}/package.json`), npmName)) {
      throw new Error(`Cannot create ${name}: npm name ${npmName} already exists in ${existingRoot}`);
    }
    if (sameName(readName(tree, `${existingRoot}/project.json`), projectName)) {
      throw new Error(`Cannot create ${name}: project name ${projectName} already exists in ${existingRoot}`);
    }
  }

  return { ...derived, npmScope };
}
