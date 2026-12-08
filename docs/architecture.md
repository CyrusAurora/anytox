# Architecture

AnyToX is a single npm package. It imports a document into a JSON Doc, renders that Doc to one HTML file, and ships a runtime that edits and presents the same Doc in the browser.

The command line, web app, and MCP server use the same import, render, and export modules.

## Design rules

- The Doc is the source of truth. HTML is a view of it.
- Importers are deterministic. A model is optional and only returns structure, never rewritten text.
- Numbers stay in tables. Charts and computed number cards read the table when they render.
- The output is one HTML file with inline CSS and runtime. It has no CDN, web font, or network dependency.
- The first paint is server-rendered page view. JavaScript hydrates the same document rather than replacing it.

## Source layout

```text
src/
  schema.ts           Doc types, validate, normalize
  inline.ts           Inline Markdown subset to HTML, and plain-text reduction
  calc.ts             Column calculations and number formatting
  import/
    index.ts          Format detection and importAny
    markdown.ts       Markdown to Doc
    csv.ts            CSV/TSV parser and Doc builder
    text.ts           Plain text heuristics and Doc builder
    pdf.ts            PDF text extraction and Doc builder
    html.ts           HTML, Readability, Turndown, Markdown import
  llm/
    client.ts         OpenAI-compatible chat client
    structure.ts      Source outline to section ranges
    edit.ts           Instruction to JSON Patch, with one repair round
    patch.ts          RFC 6902 subset: add, remove, replace, move
    prompts.ts        Model prompts
  render/
    index.ts          renderHtml
    template.ts       Document shell and JSON serialization
    blocks.ts         renderBody, shared by Node and the runtime
    chart.ts          SVG line, area, bar, and pie charts
    diagram.ts        Flow parser and SVG layout
    themes.ts         Theme tokens
    styles.ts         Base CSS, page, deck, print, and editor chrome
  runtime/
    main.ts           Boot, store, view switching, save, export
    deck.ts           Slide fit, pagination, navigation, notes
    toolbar.ts        Toolbar, theme menu, mode, actions
    editor.ts         Content editing and Doc commands
    state.ts          Undo and redo store
    save.ts           File System Access API and download fallback
    pointer.ts        JSON Pointer helpers
    i18n.ts           Runtime strings
    icons.ts          Inline icons
  export/
    markdown.ts       Doc to Markdown
  cli-lib.ts          Input reading, output naming, image embedding
  cli.ts              Command line
  mcp.ts              MCP server and tools
  browser.ts          Headless browser PDF and PNG export
  extract.ts          Read the Doc from an AnyToX HTML file
  index.ts            Public API
web/
  index.html          Web app shell and CSP
  app.ts              Browser conversion, preview, downloads, AI panel
  app.css             Web app styles
  ai-settings.ts      Provider settings and storage
  i18n.ts             Web app strings
  samples.ts          Built-in samples
scripts/
  build.mjs           Runtime bundle, package build, declarations
  build-web.mjs       Static site build and bundle budget
```

## Import flow

```text
input bytes/text
  -> detectKind
  -> importer
  -> Doc
  -> normalize
  -> option overrides
  -> embed local images
  -> embed remote images unless disabled
  -> validate
  -> renderHtml or JSON
```

Format detection uses the file extension first. Without a known extension it checks the PDF signature, then HTML, CSV, and Markdown markers, then the response content type, then plain text.

The Markdown importer uses the `marked` lexer and maps tokens to blocks. It owns the title, section, table, chart, number-card, callout, quote, note, image, and flow rules. See [Writing and input](writing.md) for the user-facing rules.

The CSV importer has its own parser, delimiter detection, numeric conversion, number cards, and chart selection. The text importer uses line and punctuation heuristics. The PDF importer uses `unpdf` for the text layer and then the text heuristics. The HTML importer uses Readability and Turndown, then the Markdown importer. An AnyToX HTML file is read directly from its embedded Doc.

`normalize` fills ids and defaults and coerces numeric table cells. `validate` reports issues with JSON Pointer paths. The CLI embeds local images relative to the input, embeds remote images by default, validates, and only then writes output.

## Render flow

`renderHtml` combines:

1. Base CSS and all theme CSS
2. The pre-rendered body from `renderBody`
3. The Doc JSON
4. The built runtime

`renderBody` is used by both Node and the browser runtime. A saved edit therefore produces the same markup as a fresh render.

The template escapes the title, language, theme, and description. Doc JSON escapes `<`, `>`, `&`, U+2028, and U+2029 so it cannot break out of the script tag. Images are limited to `data:`, `asset:`, and `https:` sources by validation.

Charts and diagrams are SVG generated during render. They need no chart library in the output. Tables keep all rows; long tables use the same markup in both views.

Page layout is a reading column. A section uses `auto`, `split`, `stack`, `grid`, or `hero`. The deck runtime uses a 1280 by 720 stage, fits the stage to the viewport, paginates long sections, and scales content to fit with a minimum fit factor.

The print path uses CSS page rules. Page PDFs use A4 by default or letter. Deck PDFs use one 1280 by 720 page per slide and hide application chrome.

## Runtime

The runtime boots from `#anytox-doc` and `#anytox-root`. It creates a store for the Doc and re-renders the affected body when the Doc changes.

The runtime adds:

- Page and deck view switching
- Deck navigation, URL hash, fullscreen, notes, and touch swipe
- Theme selection, shuffle, and light, dark, or automatic mode
- In-place editing of text and table cells
- Section movement, deletion, and layout changes
- Undo and redo
- Save, Markdown export, JSON export, and print
- Preview-to-parent Doc messages when embedded in the web app

Saving rebuilds the full HTML with the current Doc, CSS, and runtime. When the File System Access API is available it writes to the selected handle; otherwise it downloads `<title>.html`. Dirty documents warn before close.

The web app uses the same runtime in a sandboxed iframe. The iframe posts its Doc to the parent after changes, and the parent keeps that Doc for download, open-tab, and Markdown copy.

## AI boundary

AI outline mode receives numbered source blocks and returns an `Outline`:

```ts
interface Outline {
  title: string;
  subtitle?: string;
  sections: Array<{
    heading: string;
    from: number;
    to: number;
    layout?: 'auto' | 'stack' | 'split' | 'hero';
    notes?: string;
  }>;
  highlights?: Array<{ unit: number; as: 'quote' | 'callout' }>;
}
```

The outline assigns contiguous unit ranges. It cannot split, drop, merge, or reorder units. The model gets one repair round if validation fails. If the second outline is still invalid, AnyToX keeps the deterministic document and reports a fallback.

The model never receives the job of rewriting prose or computing numbers. Tables, stats, images, code, and diagrams stay as source units.

The internal edit module follows the same boundary: the model returns an RFC 6902 patch, AnyToX applies it to the Doc, and validation must pass before the result is accepted.

## Browser export

PDF and PNG export use a local Chrome, Edge, or Chromium over the DevTools protocol with a pipe.

```text
findBrowser
  -> launch headless browser with a temporary profile
  -> open the local HTML file
  -> wait for the runtime ready flag
  -> Page.printToPDF or Page.captureScreenshot
  -> close the browser and remove the profile
```

PDF uses background printing and the CSS page size. PNG uses a configurable viewport and can open a specific deck slide. If a Linux browser cannot start its sandbox, AnyToX retries once without the sandbox because the page is a local user file.

`ANYTOX_BROWSER` takes precedence over platform discovery.

## Web app build

`build-web.mjs`:

1. Ensures the runtime bundle exists
2. Hashes the runtime for the CSP
3. Writes `site/index.html` with the hash
4. Copies `site/app.css`
5. Bundles `web/app.ts` with esbuild for the browser, with splitting and minification
6. Rejects a bundle that includes `linkedom`
7. Fails if `site/app.js` exceeds 250 KB

The web app uses browser `DOMParser` for HTML and a bundled PDF path, so the Node-only `linkedom` dependency stays out of the site.

The site is static. The Pages workflow deploys `site/` after building with Node 22.

## Build

```sh
npm ci
npm run build
```

`build.mjs` first bundles `src/runtime/main.ts` as a minified IIFE and writes it to `src/generated/runtime.ts`. It then bundles the public API and CLI as ESM for Node 22, adds the CLI shebang, and emits declarations with `tsc`.

```sh
npm run build:web
npm run typecheck
npm test
npm run e2e
```

`typecheck` and `test` build the runtime first through npm pre-scripts. `test` runs Vitest. `e2e` runs Playwright against the built package and web site.

## Budgets and checks

| Area | Target |
| --- | --- |
| Runtime JavaScript | 110 KB minified; build fails above it |
| Web app `app.js` | 250 KB minified; build fails above it |
| Unit coverage | 85 percent lines, functions, branches, statements |

Coverage excludes the runtime, generated runtime source, and `src/cli.ts`.

## Continuous integration

The CI workflow has these jobs:

- `test`: install, typecheck, build, and coverage
- `cli`: a build, unit test, and CLI smoke test on Ubuntu with Node 22 and 24, and on macOS and Windows with Node 22
- `pack`: verify that the npm package contains only allowed files
- `e2e`: build the package and site, install Chromium, run the browser export test, run Playwright, and upload failure artifacts
- `secrets`: scan git history with gitleaks
- `docs`: run offline lychee link checking on Markdown

The release workflow runs on a `v*.*.*` tag, verifies the tag matches `package.json`, runs typecheck, coverage, both builds, creates the npm tarball and web zip, writes `SHA256SUMS`, and attests build provenance. The GitHub release uses `docs/release-notes/<tag>.md` and uploads those assets.

The publish workflow is manual. It checks out the requested tag, builds with Node 24 for npm trusted publishing, and publishes with provenance.

## Security properties

- No conversion backend and no telemetry in the web app
- Strict CSP on the web app and a sandboxed preview iframe
- Escaped HTML output and escaped embedded JSON
- Image source restrictions and local path confinement
- API keys from environment variables or browser storage, never command-line arguments
- No external resources added by the renderer
- PDF and PNG export use a headless local browser and a temporary profile
