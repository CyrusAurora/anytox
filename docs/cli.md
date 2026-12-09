# Command line

AnyToX requires Node.js 22.12 or later.

```sh
npx anytox report.md
```

That writes `report.html` next to `report.md`.

## Usage

```text
anytox <input> [options]
anytox md <file.html> [-o out.md]
anytox extract <file.html> [-o out.json]
anytox pdf <file.html> [-o out.pdf] [--deck] [--paper a4|letter]
anytox png <file.html> [-o out.png] [--width 1280] [--height 720] [--slide N]
anytox mcp
```

`<input>` can be a file path, `-` for standard input, or an `http(s)` URL.

```sh
npx anytox report.md
npx anytox data.csv --deck
npx anytox paper.pdf --theme mono
npx anytox https://example.com/post
cat notes.txt | npx anytox - -o notes.html
```

## Input detection

For a file, AnyToX checks the extension first:

| Extensions | Format |
| --- | --- |
| `.md`, `.markdown`, `.mdx` | Markdown |
| `.csv`, `.tsv` | CSV |
| `.txt` | Plain text |
| `.pdf` | PDF |
| `.html`, `.htm` | HTML |
| `.json` | Doc JSON |

When there is no known extension, it checks for a PDF signature, an HTML document, a CSV shape, and Markdown markers. The response content type is used when available. Anything else is treated as plain text.

A saved Doc JSON file is validated and rendered directly. This is useful for editing a document as JSON and rendering it again.

## Options

| Option | Effect |
| --- | --- |
| `-o, --output <path>` | Write output to `<path>` |
| `--theme <name>` | Use `paper`, `ink`, `studio`, `sage`, `mono`, or `dusk` |
| `--deck` | Store `deck` as the initial view |
| `--title <text>` | Override the document title |
| `--lang <code>` | Set the document language |
| `--json` | Print normalized Doc JSON instead of writing HTML |
| `--ai` | Ask a model for a section outline before rendering |
| `--provider <name>` | Choose the service for `--ai`: `openrouter`, `openai-compatible`, or `agnes` |
| `--model <id>` | Set the model id |
| `--base-url <url>` | Set the OpenAI-compatible base URL |
| `--no-embed` | Keep remote `https:` images as links |
| `--open` | Open the written file |
| `--paper <size>` | PDF paper size: `a4` (default) or `letter` |
| `--width <px>` | PNG viewport width, default `1280` |
| `--height <px>` | PNG viewport height, default `720` |
| `--slide <n>` | Capture one deck slide as PNG |
| `-h, --help` | Print help |
| `-v, --version` | Print the version |

`--json`, `--ai`, `--title`, `--theme`, `--deck`, `--lang`, and `--no-embed` apply to the default convert command.

`--open` applies to convert, `md`, and `extract`. It does not apply to `pdf` or `png`.

`--paper` applies to `pdf`. `--width`, `--height`, and `--slide` apply to `png`.

## Output names

Without `-o`, output is written next to a file input, using the input name without its extension:

```sh
npx anytox report.md        # report.html
npx anytox sales.csv --deck # sales.html
```

If the generated name would overwrite the input, `.anytox` is inserted before the extension:

```sh
npx anytox page.html        # page.anytox.html
```

For standard input or a URL, the file name is the slugified document title in the current directory.

```sh
cat notes.txt | npx anytox - -o notes.html
npx anytox https://example.com/post   # post.html or the title as a slug
```

When `-o` is present, the path is resolved from the current directory. AnyToX refuses to overwrite the input file.

For `pdf` and `png`, the default output name uses the input name with `.pdf` or `.png`.

## Commands

### Convert

This is the default command.

```sh
npx anytox report.md --theme ink --deck --title "Q1 review"
```

It imports the input, optionally applies an AI outline, applies option overrides, embeds images, validates the Doc, and writes one HTML file.

With `--json`, it prints the normalized Doc and does not write HTML:

```sh
npx anytox report.md --json > doc.json
```

With `--open`, it opens the written HTML file.

### md

Convert a supported input to Markdown.

```sh
npx anytox md report.html
npx anytox md report.html -o report.md
```

Without `-o`, Markdown is printed to standard output. The usual use is to recover Markdown from an AnyToX HTML file, but the command accepts the same inputs as convert.

### extract

Extract and validate the Doc JSON embedded in an AnyToX HTML file.

```sh
npx anytox extract report.html
npx anytox extract report.html -o doc.json
```

Without `-o`, JSON is printed to standard output. A file without the AnyToX document script, or with invalid Doc JSON, fails.

### pdf

Export a PDF with a local Chrome, Edge, or Chromium.

```sh
npx anytox pdf report.html
npx anytox pdf report.html --paper letter
npx anytox pdf report.html --deck
```

The input must be a local AnyToX HTML file. With `--deck`, the PDF uses one 1280 by 720 page per slide. Without it, the PDF uses the page view with `A4` by default or `letter` with `--paper`.

### png

Capture a PNG with a local browser.

```sh
npx anytox png report.html
npx anytox png report.html --width 1600 --height 900
npx anytox png report.html --slide 2
```

The input must be a local AnyToX HTML file. The default viewport is 1280 by 720. `--slide N` opens deck view at slide `N`.

### mcp

Start the MCP server over standard input and output.

```sh
npx anytox mcp
```

See [MCP and skill](agents.md) for the tool list and client configuration.

## AI outline

`--ai` uses a model only to arrange sections. The source text is not rewritten. Tables, numbers, images, and code stay as imported.

```sh
ANYTOX_API_KEY=... npx anytox notes.txt --ai --provider openrouter --model <model-id>
```

| Provider | Default base URL | Default model | Key variable |
| --- | --- | --- | --- |
| `openrouter` | `https://openrouter.ai/api/v1` | none, set `--model` | `OPENROUTER_API_KEY` |
| `openai-compatible` | none, set `--base-url` | none, set `--model` | `ANYTOX_API_KEY` |
| `agnes` | `https://apihub.agnes-ai.com/v1` | `agnes-3.0-flash` | `AGNES_API_KEY` |

There is no default provider. `--ai` needs `--provider`, or `--base-url` on its own, which means `openai-compatible`. Without either it stops and tells you what to pass. Always set `--model`, except with `agnes`, which has a preset.

`ANYTOX_API_KEY` takes precedence when set. The provider-specific variable is read only for that provider. Keys are read from the environment, never from a command-line flag.

```sh
ANYTOX_API_KEY=... npx anytox notes.txt --ai \
  --provider openai-compatible \
  --base-url https://api.example.com/v1 \
  --model model-name
```

If the outline cannot be validated after one repair round, the deterministic document is used and a warning is printed. CSV input skips AI mode with a notice.

## Embedded images

Local images referenced by Markdown are read relative to the input file and stored inside the HTML. Absolute paths and paths outside the input directory are rejected. Missing images, unsupported types, and images over 5 MB are skipped with a warning.

Remote `https:` images are downloaded and embedded by default. `--no-embed` leaves remote images as links. MCP conversion embeds local and remote images.

## Environment

| Variable | Effect |
| --- | --- |
| `ANYTOX_API_KEY` | API key for any provider; takes precedence |
| `OPENROUTER_API_KEY` | API key for `--provider openrouter` |
| `AGNES_API_KEY` | API key for `--provider agnes` |
| `ANYTOX_BROWSER` | Path to Chrome, Edge, or Chromium for PDF and PNG |
| `NO_COLOR` | Disable colour in terminal messages |

Colour is used only when standard output is a terminal and `NO_COLOR` is unset.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Success, help, or version |
| `1` | Conversion failed, invalid document, write failure, AI request failure, or browser export failure |
| `2` | Usage error, unknown flag or provider, missing input, missing API key, invalid dimensions, or no browser found |

Errors go to standard error. Warnings start with `anytox: warning:`.

## Browser discovery

PDF and PNG export look for a browser in this order:

1. `ANYTOX_BROWSER`
2. standard Chrome, Chromium, Edge, or Brave locations on macOS
3. Chrome or Edge in the standard Windows install directories
4. `google-chrome`, `google-chrome-stable`, `chromium`, `chromium-browser`, or `microsoft-edge` on `PATH`

If no browser is found, the command exits with code `2` and a message pointing to `ANYTOX_BROWSER`.
