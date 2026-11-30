{
  "$schema": "./node_modules/nx/schemas/nx-schema.json",
{{#storybook}}
  "plugins": [
    {
      "plugin": "@nx/storybook/plugin",
      "options": {
        "serveStorybookTargetName": "storybook",
        "buildStorybookTargetName": "build-storybook",
        "staticStorybookTargetName": "static-storybook",
        "testStorybookTargetName": "test-storybook"
      }
    }
  ],
{{/storybook}}
  "namedInputs": {
    "default": ["{projectRoot}/**/*", "sharedGlobals"],
    "sharedGlobals": [
      "{workspaceRoot}/scripts/buildPackage.js",
      "{workspaceRoot}/scripts/copyCssPackage.js",
      "{workspaceRoot}/scripts/packageInfo.js",
      "{workspaceRoot}/tsconfig.json"
    ],
    "production": [
      "default",
      "!{projectRoot}/**/*.test.{js,jsx,ts,tsx,mjs}",
      "!{projectRoot}/**/*.stories.{js,jsx,ts,tsx,mjs}",
      "!{projectRoot}/.storybook/**/*"
    ]
  },
  "targetDefaults": {
    "build": {
      "cache": true,
      "inputs": ["production", "^production"],
      "outputs": ["{workspaceRoot}/dist/{projectRoot}"]
    }
  },
  "release": {
{{#storybook}}
    "projects": ["*", "!{{name}}", "!storybook"],
{{/storybook}}
{{^storybook}}
    "projects": ["*", "!{{name}}"],
{{/storybook}}
    "version": {
      "preVersionCommand": "npx nx run-many -t build",
      "manifestRootsToUpdate": ["dist/{projectRoot}"],
      "currentVersionResolver": "git-tag",
      "fallbackCurrentVersionResolver": "disk",
      "preserveMatchingDependencyRanges": false
    }
  },
  "analytics": false
}
