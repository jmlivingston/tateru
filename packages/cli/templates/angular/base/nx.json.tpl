{
  "$schema": "./node_modules/nx/schemas/nx-schema.json",
  "namedInputs": {
    "default": ["{projectRoot}/**/*", "sharedGlobals"],
    "sharedGlobals": [
{{#tests}}
      "{workspaceRoot}/scripts/test-setup.js",
{{/tests}}
      "{workspaceRoot}/scripts/copyCssPackage.js",
      "{workspaceRoot}/tsconfig.json"
    ],
    "production": [
      "default",
      "!{projectRoot}/**/*.spec.ts",
      "!{projectRoot}/**/*.stories.ts",
      "!{projectRoot}/tsconfig.spec.json",
      "!{projectRoot}/vite.config.mjs"
    ]
  },
  "targetDefaults": {
{{#tests}}
    "test": {
      "dependsOn": ["^build"]
    },
{{/tests}}
    "build": {
      "cache": true,
      "dependsOn": ["^build"],
      "inputs": ["production", "^production"],
      "outputs": ["{workspaceRoot}/dist/{projectRoot}"]
    }
  },
  "release": {
    "projects": ["*", "!{{name}}"],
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
