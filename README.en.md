# AnyToX

Turn Markdown, a spreadsheet, a PDF or a web page into one HTML file. It reads as an article, and you press P to present it as slides.

[中文](README.md) · [Try it online](https://cyrusaurora.github.io/anytox/)

![The same file as an article and as slides](docs/screenshots/hero.en.png)

## What it does

- **One file.** Charts, styles and the editor live inside the `.html`. It opens offline; send it to someone and they double-click it.
- **Tables become charts.** Figures can be formulas over the table. Change a number in the file and the chart and figures follow.
- **Article and slides from the same content.** Press P to switch. Slides paginate themselves and continue onto a new slide when content runs long.
- **Edit in place.** Fix text, reorder sections, change the theme, and save back to the same file.
- **Export to PDF, PNG and Markdown.** A deck exports to PDF one slide per page.
- **Looks right on a phone.** Text, charts and flow diagrams re-flow to the screen width, and slides fill the screen when you hold the phone upright.

## Quick start

Requires Node.js 22.12 or later.

```sh
npx anytox report.md
```

This writes `report.html` next to `report.md`. A few more:

```sh
npx anytox sales.csv --deck            # a table straight to slides
npx anytox paper.pdf --theme mono      # a PDF as a readable page
npx anytox https://example.com/post    # save an article as one file
cat notes.txt | npx anytox - -o notes.html
```

Prefer not to install anything? Use the [web app](https://cyrusaurora.github.io/anytox/): drop a file, pick a theme, download the `.html`. Conversion runs in your browser; your file is not uploaded.

## Markdown that does more

| Write | Get |
| --- | --- |
| A regular table | Numeric columns drawn as a line or bar chart; the table stays |
| `> [!TIP]`, `> [!NOTE]`, `> [!WARNING]` | A callout |
| A quote whose last line starts with `— ` | A quote with its source |
| A ` ```flow ` block | A flow diagram, e.g. `A[Start] --> B{Check}` |
| A `- **Label:** value` list | Number cards |
| `- **Total:** =sum(Sales)` | A number card computed from the table, updated when the table changes |
| `<!-- notes: ... -->` | Speaker notes, shown only in slides |
| Front matter at the top | `title`, `subtitle`, `theme`, `lang`, `author`, `date` |

Details in [docs/writing.md](docs/writing.md).

## Six themes

`paper`, `ink`, `studio`, `sage`, `mono` and `dusk`, each with a light and a dark palette. They follow the system setting, and you can switch inside the file.

![The same slide in the six themes](docs/screenshots/themes.en.png)

## On a phone

![The web app, the article view and the slides on a phone](docs/screenshots/mobile.en.png)

## Export

```sh
npx anytox pdf report.html             # A4, theme background on every page
npx anytox pdf report.html --deck      # one slide per page
npx anytox png report.html --slide 2   # an image of slide 2
npx anytox md report.html              # get Markdown back
```

PDF and PNG use the Chrome, Edge or Chromium already on your computer. If it isn't found, point `ANYTOX_BROWSER` at the browser.

## Let a model arrange it (optional)

For long text without headings, or text pulled out of a PDF, a model can split it into sections and name them:

```sh
ANYTOX_API_KEY=... npx anytox report.md --ai --base-url https://api.example.com/v1 --model model-name
```

The model only decides where sections start and what they are called. Your text is kept as written, numbers never pass through the model, and headings you already wrote stay. Bring your own API key: any OpenAI-compatible service works, chosen with `--base-url` and `--model`, with the key in the `ANYTOX_API_KEY` environment variable. There are no preset providers. The web app has the same option, and your key stays in your browser.

## For coding agents

AnyToX ships an MCP server and a skill, so an agent can create, read and update these files.

```json
{
  "mcpServers": {
    "anytox": { "command": "npx", "args": ["-y", "anytox", "mcp"] }
  }
}
```

The skill is in [`skills/anytox`](skills/anytox/SKILL.md); copy it into your agent's skills folder.

## Docs

- [Writing Markdown](docs/writing.md)
- [Command line](docs/cli.md)
- [Web app and self-hosting](docs/web.md)
- [MCP and skill](docs/agents.md)
- [File format (Doc JSON)](docs/format.md)
- [Architecture](docs/architecture.md)
- [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

## License

[MIT](LICENSE)

Thanks to [HTML Anything](https://github.com/nexu-io/openmotion/tree/legacy) for the inspiration.
