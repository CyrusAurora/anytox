# Contributing

AnyToX is a TypeScript ESM package for Node.js 22.12 or later. The command line, web app, and MCP server share the import and render modules.

## Setup

```sh
npm ci
```

## Commands

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | Type-check `src`, `test`, `web`, and the Vitest config |
| `npm test` | Run the Vitest unit tests |
| `npm run test:coverage` | Run unit tests with the 85 percent coverage gate |
| `npm run e2e` | Run Playwright tests against the built package and site |
| `npm run build` | Build the runtime, library, CLI, and declarations |
| `npm run build:web` | Build the static web app into `site/` |

`npm test` and `npm run typecheck` build the runtime first through npm pre-scripts. Run `npm run build` before `npm run e2e` so `dist/` is current. Run `npm run build:web` before the web Playwright tests so `site/` is current.

The first E2E run needs a browser:

```sh
npx playwright install --with-deps chromium
```

## Coverage

Coverage uses Vitest with V8 and checks lines, functions, branches, and statements at 85 percent. The runtime, generated runtime source, and `src/cli.ts` are excluded.

Keep new logic in testable modules. Add tests for import rules, validation, calculations, rendering, CLI behaviour, and MCP tool results.

## Browser export test

`test/browser-export.test.ts` uses a local Chromium browser. It skips when no browser is found. To require it:

```sh
ANYTOX_BROWSER="$(node -e "console.log(require('playwright-core').chromium.executablePath())")" \
ANYTOX_REQUIRE_BROWSER=1 \
npx vitest run test/browser-export.test.ts
```

Use `ANYTOX_BROWSER` to point at a browser when discovery does not find one.

## Build checks

```sh
npm run typecheck
npm test
npm run build
npm run build:web
```

The web build fails when `site/app.js` exceeds 250 KB or when `linkedom` enters the browser bundle. The build fails when the runtime JavaScript exceeds 110 KB minified.

Generated files under `src/generated` and build output under `dist` and `site` are not edited by hand.

## Code expectations

- Keep the TypeScript strict settings and ESM imports.
- Follow the existing module boundaries and naming.
- Do not add a dependency when the standard library or an existing dependency is enough.
- Keep the HTML output self-contained. Do not add CDN, font, or script links.
- Keep importers deterministic by default.
- Do not send source text or numbers through a model for rewriting.
- Escape user text before it enters HTML or embedded JSON.
- Keep image sources limited to `data:`, `asset:`, and `https:`.
- Add or update tests for behaviour changes.
- Update the relevant page in `docs/` when user-facing behaviour changes.

## Pull requests

Describe the problem, the change, and how it was verified. Include the commands you ran. Keep unrelated changes out of the pull request.

For a new input rule or render feature, include a test that shows the input and the expected Doc or HTML fragment.

## Documentation

Documentation pages live in `docs/`. The CI docs job runs offline lychee checks on Markdown, so use relative links that resolve in the repository. Do not add links to files or headings that do not exist.

Release notes live in `docs/release-notes/` and are named after the release tag, such as `v1.0.1.md`. The release workflow requires that file.

## License

Contributions are accepted under the MIT License used by this project.
