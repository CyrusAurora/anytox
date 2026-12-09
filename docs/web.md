# Web app and self-hosting

The web app converts files in the browser and downloads the same single-file HTML that the command line produces.

Open the hosted app or run a local copy. No data is sent to a conversion server.

## Using the app

1. Drop a file on the page, choose a file, or paste text.
2. Pick a theme and a view.
3. Download the `.html`, open it in a new tab, or copy the Markdown.

Supported inputs are Markdown, CSV/TSV, plain text, PDF, and HTML. Input detection follows the same rules as the command line. A PDF must have a text layer.

The preview is the real document. Theme, view, and edits made in the preview are kept in the page until you download or leave. The preview runs in a sandboxed iframe and sends its Doc back to the app when it changes.

The app can:

- Convert with the six themes: `paper`, `ink`, `studio`, `sage`, `mono`, `dusk`
- Switch between page and deck view
- Download the rendered `.html`
- Open the rendered document in a new tab
- Copy the Markdown representation
- Use a sample in Chinese or English
- Switch the interface language

The app cannot export PDF or PNG. Download the HTML and use the command line, or open the HTML and use the browser's print dialog.

### Images in the app

Local relative image paths are dropped because the browser has no access to the file's directory. Images already written as `data:` URIs are kept. Remote `https:` images stay as links in the downloaded file. Use the command line when local images need to be embedded.

## AI settings

The optional “Arrange with AI” panel sends the current document and its source text directly from the browser to the provider you choose.

| Provider | Base URL | Model |
| --- | --- | --- |
| OpenRouter | `https://openrouter.ai/api/v1` | Enter a model |
| Other OpenAI-compatible | Enter a base URL | Enter a model |
| Agnes | `https://apihub.agnes-ai.com/v1` | `agnes-3.0-flash` |

The panel starts with no provider selected. Choose one, then enter a model and your API key.

The API key is sent only to that provider. It is not sent to the app host.

Settings are stored in browser storage under `anytox.web.ai`:

- With “Remember on this device” checked, settings go to `localStorage`.
- Without it, settings go to `sessionStorage` and are cleared when the browser session ends.
- Stored settings are read from `localStorage` first, then `sessionStorage`.

The interface language is stored under `anytox.web.lang`.

The app has no analytics, telemetry, or conversion backend.

## Build the site

```sh
npm ci
npm run build:web
```

`build:web` builds the runtime if needed, then writes the site to `site/`:

```text
site/
  index.html
  app.css
  app.js
  chunks/
```

The generated `app.js` is minified and must stay at or below 250 KB. The build fails when it exceeds that limit. The build also fails if `linkedom` enters the browser bundle.

## Host the site

Serve the contents of `site/` with any static file server. The app has no server-side routes.

```sh
python3 -m http.server 8080 --directory site
```

Then open `http://localhost:8080/`.

The site works from a subdirectory because its own assets use relative paths. Configure the host to serve `index.html` for the directory root.

The Pages workflow in `.github/workflows/pages.yml` runs on each push to `main`, builds the package and site with Node 22, and deploys `site/` to GitHub Pages. The job is skipped for private repositories.

## Content Security Policy

`site/index.html` sets a strict policy:

| Directive | Value |
| --- | --- |
| `default-src` | `'none'` |
| `script-src` | `'self'` and the SHA-256 hash of the built runtime |
| `style-src` | `'self'` and inline styles |
| `img-src` | `'self'`, `data:`, `blob:`, `https:` |
| `connect-src` | `https:` |
| `frame-src` | `'self'`, `blob:`, `about:` |
| `worker-src` | `'self'`, `blob:` |
| `base-uri` | `'none'` |
| `form-action` | `'none'` |

The runtime hash is inserted at build time. If you change the runtime, rebuild the site so the hash and the script match.

The page also sets `referrer` to `no-referrer`. The preview iframe is sandboxed with scripts, downloads, modals, and popups allowed.

If you add a CDN, font host, or analytics service, the policy and the no-network claim no longer apply.

## Update the hosted app

```sh
git pull
npm ci
npm run build:web
```

Deploy the new `site/` directory. Keep the old release if you need to roll back. The site is static, so a rollback is a directory swap.
