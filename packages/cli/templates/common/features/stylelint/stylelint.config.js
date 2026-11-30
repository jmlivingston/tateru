export default {
  extends: ['stylelint-config-standard'],
  // Build outputs and caches. Resolved relative to this file, so they apply both to the root
  // `lint-style` script and to the per-package `lint-style` targets, which run with a package cwd.
  ignoreFiles: ['dist/**', '**/storybook-static/**', '**/coverage/**', '.nx/**', 'tmp/**'],
};
