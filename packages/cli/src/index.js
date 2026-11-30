import { existsSync, lstatSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import * as p from '@clack/prompts';
import { content, fill } from './content.js';
import { detectLanguage, detectPackageManager, detectWorkspace } from './detect.js';
import { isValidName, toKebab, toPascal } from './names.js';
import {
  generateArgs,
  generateComponent,
  hasGenerators,
  installCommand,
  installPackages,
  readRootName,
  readWorkspaceFramework,
  scaffoldWorkspace,
  supportedFeatures,
} from './scaffold.js';

const { prompts, validation, messages } = content;

const ask = async (promise) => {
  const answer = await promise;
  if (p.isCancel(answer)) {
    p.cancel(content.cancelled);
    process.exit(0);
  }
  return answer;
};

const options = (entries) => Object.entries(entries).map(([value, { label }]) => ({ value, label }));

export const validateProjectName = (value) => {
  if (!value?.trim()) return validation.required;
  if (!isValidName(value)) return validation.invalidName;
};

const askProjectName = (initialValue) =>
  ask(p.text({ message: prompts.projectName, initialValue, validate: validateProjectName }));

export const getProjectDirectory = (cwd, name) => join(cwd, toKebab(name));

// lstat rather than existsSync, so symlinks (including dangling ones) count as existing.
const pathKind = (path) => {
  try {
    return lstatSync(path).isDirectory() ? 'directory' : 'other';
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
};

const isTateruWorkspace = (cwd) => existsSync(join(cwd, 'tateru.json')) || hasGenerators(cwd);

// Creates the project directory, or with `overwrite` empties an existing one. Only the
// contents are removed, so the directory keeps its mode and ownership. Files and symlinks
// are never replaced.
export const createProjectDirectory = (cwd, name, { overwrite = false } = {}) => {
  const error = validateProjectName(name);
  if (error) throw new Error(error);
  const projectCwd = getProjectDirectory(cwd, name);
  const path = toKebab(name);
  const kind = pathKind(projectCwd);
  if (kind === 'other') throw new Error(fill(validation.notDirectory, { path }));
  if (kind === 'directory') {
    if (!overwrite) throw new Error(fill(validation.exists, { path }));
    for (const entry of readdirSync(projectCwd)) rmSync(join(projectCwd, entry), { recursive: true, force: true });
    return projectCwd;
  }
  try {
    mkdirSync(projectCwd);
  } catch (mkdirError) {
    if (mkdirError.code === 'EEXIST') throw new Error(fill(validation.exists, { path }));
    throw mkdirError;
  }
  return projectCwd;
};

// Decides what to do with the project path without touching it: `create` a new directory,
// `overwrite` or `reuse` an existing one, or null to ask for another name.
export const projectDirectoryChoice = async (cwd, name) => {
  const projectDirectory = getProjectDirectory(cwd, name);
  const path = toKebab(name);
  const kind = pathKind(projectDirectory);
  if (kind === null) return { projectDirectory, mode: 'create' };
  if (kind === 'other') {
    p.log.warn(fill(validation.notDirectory, { path }));
    return { projectDirectory, mode: null };
  }
  if (isTateruWorkspace(projectDirectory)) {
    const choice = await ask(
      p.select({
        message: fill(prompts.existingWorkspace, { path }),
        options: options(content.existingWorkspaceChoices),
      }),
    );
    return { projectDirectory, mode: choice === 'rename' ? null : choice };
  }
  const overwrite = await ask(p.confirm({ message: fill(prompts.overwriteProject, { path }), initialValue: false }));
  return { projectDirectory, mode: overwrite ? 'overwrite' : null };
};

const askName = (cwd, dir, toFolder, fresh) =>
  ask(
    p.text({
      message: prompts.componentName,
      validate: (value) => {
        if (!value?.trim()) return validation.required;
        if (!isValidName(value)) return validation.invalidName;
        const path = join(dir, toFolder(value));
        if (!fresh && existsSync(join(cwd, path))) return fill(validation.exists, { path });
      },
    }),
  );

const install = async (cwd, packageManager) => {
  const spinner = p.spinner();
  spinner.start(fill(messages.installing, { packageManager }));
  const { ok, output } = await installPackages({ cwd, packageManager });
  if (ok) {
    spinner.stop(messages.installed);
    return true;
  }
  spinner.error(fill(messages.installFailed, { command: installCommand(packageManager).join(' ') }));
  p.log.message(output.trim());
  process.exitCode = 1;
  return false;
};

// `fresh` means cwd is new or about to be emptied, so nothing in it is inspected and
// `prepare` creates or empties it only once every prompt has been answered.
const runWorkspace = async (cwd, workspace, framework, { fresh = false, prepare } = {}) => {
  const hasNx = !fresh && existsSync(join(cwd, 'nx.json'));
  if (hasNx && !hasGenerators(cwd)) {
    p.cancel(validation.noGenerators);
    process.exit(1);
  }
  const existingFramework = fresh ? undefined : readWorkspaceFramework(cwd);
  if (existingFramework && existingFramework !== framework) {
    p.cancel(fill(validation.frameworkMismatch, { existing: existingFramework }));
    process.exitCode = 1;
    return;
  }

  const packageManager =
    workspace?.packageManager ??
    (fresh ? null : detectPackageManager(cwd)) ??
    (await ask(p.select({ message: prompts.packageManager, options: options(content.packageManagers) })));
  const dir = content.workspace.packagesDir;

  let language =
    content.frameworks[framework].language ?? (fresh ? null : detectLanguage(cwd, { dir, useProjectConfig: !hasNx }));
  if (language && !content.frameworks[framework].language) {
    p.log.info(fill(messages.languageDetected, { language: content.languages[language].label }));
  } else if (!language) {
    language = await ask(p.select({ message: prompts.language, options: options(content.languages) }));
  }

  const features = Object.fromEntries(Object.keys(content.features).map((feature) => [feature, false]));
  if (!hasNx) {
    for (const feature of supportedFeatures(framework)) {
      features[feature] = await ask(p.confirm({ message: content.features[feature], initialValue: true }));
    }
  }

  const name = await askName(cwd, dir, toPascal, fresh);

  let rootName;
  if (hasNx) {
    rootName = readRootName(cwd);
  } else {
    if (fresh) {
      try {
        prepare();
      } catch (error) {
        p.cancel(fill(messages.directoryFailed, { path: cwd, reason: error.message }));
        process.exitCode = 1;
        return;
      }
    }
    const {
      rootName: scaffoldedName,
      written,
      skipped,
    } = scaffoldWorkspace({ cwd, framework, features, packageManager });
    rootName = scaffoldedName;
    p.log.success(
      fill(messages.workspaceCreated, { count: written.length, framework: content.frameworks[framework].label }),
    );
    if (skipped.length) p.log.warn(fill(messages.workspaceSkipped, { files: skipped.join(', ') }));
  }

  const needsInstall = !hasNx || !existsSync(join(cwd, content.workspace.nxBinary));
  if (needsInstall && !(await install(cwd, packageManager))) return;

  const args = generateArgs({ rootName, name, language });
  const spinner = p.spinner();
  spinner.start(fill(messages.generating, { name: toPascal(name) }));
  const { ok, output } = await generateComponent({ cwd, rootName, name, language });
  if (!ok) {
    spinner.error(fill(messages.generateFailed, { command: `nx ${args.join(' ')}` }));
    p.log.message(output.trim());
    process.exitCode = 1;
    return;
  }
  spinner.stop(fill(messages.generated, { name: toPascal(name) }));

  p.outro(
    fill(messages.workspaceSummary, {
      framework: content.frameworks[framework].label,
      name: toPascal(name),
      path: join(cwd, dir, toPascal(name)),
    }),
  );
};

export const main = async (cwd = process.cwd()) => {
  p.intro(content.intro);

  let projectName;
  let projectCwd;
  let mode;
  do {
    projectName = await askProjectName(projectName);
    ({ projectDirectory: projectCwd, mode } = await projectDirectoryChoice(cwd, projectName));
  } while (!mode);

  const fresh = mode !== 'reuse';
  const workspace = fresh ? null : detectWorkspace(projectCwd);
  const framework = await ask(p.select({ message: prompts.framework, options: options(content.frameworks) }));

  await runWorkspace(projectCwd, workspace, framework, {
    fresh,
    prepare: () => createProjectDirectory(cwd, projectName, { overwrite: mode === 'overwrite' }),
  });
};
