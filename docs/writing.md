# Writing and input

AnyToX reads Markdown, CSV/TSV, plain text, PDF, HTML, and saved Doc JSON. The importers are deterministic: no model is needed, and the same input produces the same document.

```sh
npx anytox report.md
npx anytox data.csv --deck
npx anytox notes.txt --theme sage
npx anytox paper.pdf --theme mono
npx anytox https://example.com/post
```

## Markdown

Markdown is the main authoring format. AnyToX uses a Markdown subset rather than a full CommonMark renderer.

### Title and sections

The document title comes from, in order:

1. `title` in front matter
2. the first level-1 heading
3. the first line of text
4. the input file name
5. `Untitled`

If the document has level-2 headings, each level-2 heading starts a section. If it has no level-2 headings but more than one level-1 heading, each level-1 heading starts a section instead.

The title heading is removed from the body. A short paragraph directly after the title becomes the subtitle when front matter does not set one. Content before the first section heading becomes a section without a heading.

Headings below the split level become subheadings inside a section. A level-3 heading becomes a level-3 subheading; level-4 and deeper headings become level-4 subheadings.

### Front matter

Front matter must be the first block in the file and is delimited by `---` lines.

```markdown
---
title: Quarterly review
subtitle: Growth, retention, and the next quarter
theme: ink
lang: en
author: Research team
date: 2026-03-31
---
```

| Key | Effect |
| --- | --- |
| `title` | Document title |
| `subtitle` | Subtitle under the title |
| `theme` | `paper`, `ink`, `studio`, `sage`, `mono`, or `dusk` |
| `lang` | Language code, such as `en` or `zh-CN` |
| `author` | Author metadata |
| `date` | Date metadata |

Unknown keys are ignored. `view` is not read from front matter; use `--deck`, the MCP `view` argument, or Doc JSON.

### Paragraphs and inline formatting

Paragraphs support a small inline subset:

- `**bold**`
- `*italic*`
- `` `code` ``
- `[text](https://example.com)`
- `[text](mailto:name@example.com)`
- `[text](#section)` for same-file links

Links with other schemes are left as text. Raw HTML in a paragraph is removed rather than rendered. A `<br>` becomes a line break.

### Lists

```markdown
- First item
- Second item
  - Nested item
```

Lists can be ordered with `1.` syntax. One level of nesting is kept; deeper nesting is flattened into the nested item list.

### Tables and charts

A Markdown table with at least three data rows and at least two columns can produce a chart automatically. The first column is the horizontal axis. Numeric columns after it become chart series.

```markdown
| Month | Revenue | Cost |
| --- | ---: | ---: |
| Jan | 120 | 80 |
| Feb | 138 | 84 |
| Mar | 151 | 91 |
```

The table is always kept. When a chart is added it appears before the table.

Chart selection:

| Condition | Result |
| --- | --- |
| First column looks temporal | Line chart |
| First column is not temporal and there are at most 12 rows | Bar chart |
| First column is not temporal and there are more than 12 rows | No chart |
| First-column values are not distinct | No chart |
| No numeric column after the first | No chart |

Temporal values include years, dates, quarters, months, and number-like values. Up to three comparable numeric series are drawn. A series is comparable when its largest absolute value is between 0.1 and 10 times the largest absolute value of the first numeric series.

A Markdown column becomes numeric only when every cell is non-empty and numeric. One empty cell keeps the whole column as text. Commas and a trailing `%` are accepted. If any cell in a numeric column ends in `%` and the header does not contain `%`, the header gains a ` (%)` suffix. CSV columns allow empty cells.

### Number cards

A list becomes a row of number cards when every item has the form `**Label:** value`.

```markdown
- **Revenue:** 1,240,000
- **Growth:** +12.4%
- **Teams:** 18
```

The value can be a number with an optional leading sign, thousands separators, decimals, a trailing `%`, `万`, `亿`, or up to six Latin letters. A list with any other item stays a normal list.

A value that starts with `=` is computed from a table, and it updates when the table is edited:

```markdown
| Month | Rides (k) |
| --- | ---: |
| Jan | 42 |
| Feb | 38 |
| Mar | 55 |

- **Rides this quarter:** =sum(Rides (k)) k
- **Busiest month:** =max(Rides (k)) k
```

- The functions are the ones listed under [Calculations](format.md#calculations), such as `sum`, `mean`, `max`, `min`, `last`, `change` and `pct_change`.
- The column is matched by its header, ignoring case and spaces.
- The table is the nearest one above the list, or the first one below it in the same section.
- Text after the closing parenthesis, up to eight characters, is shown as the unit.
- If the function or the column is not found, the list stays a normal list.

### Callouts

```markdown
> [!TIP]
> Start with the conclusion.
```

| Marker | Tone |
| --- | --- |
| `[!NOTE]` | Info |
| `[!TIP]` | Tip |
| `[!WARNING]` | Warning |
| `[!IMPORTANT]` | Info |
| `[!CAUTION]` | Warning |

Markers are case-insensitive. A blockquote without a marker becomes a quotation.

### Quotes with a source

If the last line of a quote starts with `—`, `-- `, or `― `, that line becomes the source.

```markdown
> The best interface is the one you do not notice.
> — A reader
```

### Code

Fenced code blocks are kept as code. Include a language name for syntax labelling.

````markdown
```ts
const total = rows.length;
```
````

### Flow diagrams

Use a fenced block named `flow` or `mermaid`. The first line must start with `flow`, `graph`, or `flowchart`.

````markdown
```flow
flow LR
A[Collect] --> B[Parse]
B --> C{Valid?}
C -- yes --> D[Render]
C -- no --> B
```
````

- Direction is `TD` (top-down, default) or `LR` (left-to-right).
- `A` is a rectangle, `A[Label]` is a labelled rectangle, `A(Label)` is rounded, and `A{Label}` is a diamond.
- Edges use `-->` or `-- label -->`.
- Text that cannot be parsed is shown as a code block.

### Images

A paragraph that contains only an image becomes an image block.

```markdown
![Bicycle usage by month](images/usage.png "Monthly active riders")
```

- Local paths are resolved relative to the input file, embedded in the HTML, and replaced with an asset reference.
- Absolute paths and paths that escape the input directory are rejected.
- Supported types are PNG, JPEG, GIF, WebP, and SVG.
- Missing images, unsupported types, and images larger than 5 MB produce a warning and are skipped.
- Remote `https:` images are embedded by default. Use `--no-embed` to keep them as links.
- Remote `http:` images are not valid Doc sources. Use `https:` or download the image first.
- The web app drops image sources that are not `data:`, `https:`, or an existing asset.

### Speaker notes

Put notes in an HTML comment. They are attached to the current section and shown only in deck view. Press `N` on a slide to open the notes panel.

```markdown
<!-- notes: Mention the retention dip before showing the next chart. -->
```

### Other Markdown behaviour

- `---` becomes a divider block.
- Raw HTML tags are removed, but text inside the block is kept. Speaker-note comments are the exception.
- Unknown front matter keys are ignored.
- Link reference definitions are ignored.
- An invalid `theme` value in front matter is ignored.

## CSV and TSV

The first row is the header. The delimiter is chosen from comma, tab, and semicolon by counting separators on the first row. Quoted fields and doubled quotes follow CSV rules. Leading lines that start with `#` are skipped.

```csv
year,revenue,cost
2023,120,80
2024,138,84
2025,151,91
```

The file name becomes the title, with `-` and `_` replaced by spaces and the first letter uppercased. The document has one section, `Overview`.

Numeric columns are converted to numbers. The importer adds:

- Number cards for the latest value, change, percent change, and peak
- A bar chart for up to 30 rows, or a line chart when the first column is temporal or the table is longer
- The full table

Charts use up to three comparable numeric columns. Columns whose headers look like metadata (`year`, `month`, `date`, `time`, `id`, and Chinese equivalents) are not chosen for the headline number cards.

## Plain text

The first non-empty line becomes the title when it is shorter than 60 characters and is not a list item.

Paragraphs are separated by blank lines. Lines starting with `-`, `*`, `•`, or a number and a dot become lists. A single-line paragraph shorter than 60 characters without terminal punctuation can become a section heading when it is not the last paragraph.

Use plain text for notes and extracted documents. Add Markdown headings first when the structure matters.

## PDF

PDF import uses the text layer. Scanned PDFs without a text layer cannot be imported; run OCR first and import the resulting text.

The importer removes page numbers, repeated running headers and footers, and common front-matter lines. It joins hyphenated line breaks, detects section headings and a references section, and uses PDF metadata for the title when available.

```sh
npx anytox paper.pdf --theme mono
```

## HTML and web pages

An HTML file that was produced by AnyToX is read from its embedded Doc. Other HTML goes through Readability, then Markdown, then the Markdown importer.

- `script`, `style`, `nav`, `footer`, `aside`, `form`, `iframe`, `svg`, and `noscript` elements are dropped.
- Headings are normalised so the shallowest heading starts at level 2.
- Tables are converted to Markdown tables.
- `https:` images are kept. Relative images are resolved against the page URL. Images that resolve to `http:` are dropped.
- The article title is used, with a trailing site name removed when Readability provides one.
- The article excerpt becomes the subtitle when the document has none.
- The page URL is stored as `meta.source`.

```sh
npx anytox https://example.com/post
```

HTTP requests time out after 20 seconds. Remote images are embedded unless `--no-embed` is set.

## What the model does with `--ai`

`--ai` asks a model for an outline only. The model receives numbered source blocks and returns section ranges, headings, optional notes, and optional quote or callout promotions. AnyToX applies that outline to the imported text.

The model does not rewrite paragraphs, tables, numbers, images, or code. Existing headings are kept. If the outline is invalid after one repair round, the deterministic import is used and a warning is printed.

CSV input skips AI mode because the table already provides structure.
