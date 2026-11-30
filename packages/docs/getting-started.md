# Getting started

Run tateru from the directory where you want to create a new project:

```sh
npx jmlivingston/tateru
```

Enter the project name first. Tateru creates a normalized child directory, then asks for the framework,
package manager, language and optional tools before naming the first component. Angular uses TypeScript.
Storybook is not offered for Solid.

::: tip
The project directory name is normalized to kebab-case. For example, `My Components` creates
`my-components/`. If that path already exists, Tateru asks before deleting its contents and continuing.
Decline the overwrite to choose a different project name. If the path is already a Tateru workspace, you can
add a component to it instead. Nothing is deleted until every prompt has been answered.
:::

## Add another component

From inside the generated workspace, use its Nx generator:

```sh
npm run create-component -- --name=MyComponent --language=typescript
```

Use `--language=javascript` for JavaScript (not available for Angular).

## Add shared CSS

```sh
npm run create-css -- --name=DesignTokens
```

## Build

```sh
npm run build
```

Packages are built into `dist/packages/`. Optional commands such as `npm test`, `npm run lint` and `npm start` are available only when their tools were selected.

See [functionality and combinations](./functionality.md) for the supported frameworks,
languages and optional tools.
