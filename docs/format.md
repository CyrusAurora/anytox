# File format

An AnyToX document is one JSON object called a Doc. The HTML file embeds the normalized Doc in a script tag and renders the same data for first paint.

Use the Doc format when you need to edit a document as data, drive AnyToX from an agent, or build on the public API.

## Doc JSON

```json
{
  "v": 1,
  "title": "Quarterly review",
  "subtitle": "Revenue, cost, and the next quarter",
  "lang": "en",
  "theme": "ink",
  "view": "page",
  "meta": {
    "author": "Research team",
    "date": "2026-03-31",
    "source": "https://example.com/report"
  },
  "sections": [
    {
      "id": "s1",
      "heading": "Revenue",
      "layout": "auto",
      "blocks": [
        {
          "t": "table",
          "id": "t1",
          "cols": ["Month", "Revenue", "Cost"],
          "rows": [
            ["Jan", 120, 80],
            ["Feb", 138, 84],
            ["Mar", 151, 91]
          ]
        },
        {
          "t": "chart",
          "type": "line",
          "from": "t1",
          "x": "Month",
          "y": ["Revenue", "Cost"]
        },
        {
          "t": "stat",
          "label": "Latest revenue",
          "from": "t1",
          "col": "Revenue",
          "calc": "last"
        }
      ],
      "notes": "Explain the March increase."
    }
  ]
}
```

```sh
npx anytox doc.json -o report.html
npx anytox extract report.html > doc.json
```

## Top level

```ts
type ThemeId = 'paper' | 'ink' | 'studio' | 'sage' | 'mono' | 'dusk';
type Cell = string | number | null;
type CalcName =
  | 'first'
  | 'last'
  | 'min'
  | 'max'
  | 'sum'
  | 'mean'
  | 'median'
  | 'count'
  | 'change'
  | 'pct_change'
  | 'mean_diff';

interface Doc {
  v: 1;
  title: string;
  subtitle?: string;
  lang?: string;
  theme?: ThemeId;
  view?: 'page' | 'deck';
  meta?: { author?: string; date?: string; source?: string };
  sections: Section[];
  assets?: Record<string, string>;
}
```

| Field | Meaning |
| --- | --- |
| `v` | Format version. Must be `1`. |
| `title` | Non-empty document title |
| `subtitle` | Text under the title |
| `lang` | BCP 47 language code, such as `en` or `zh-CN` |
| `theme` | Theme id. Defaults to `paper`. |
| `view` | Initial view. Defaults to `page`. |
| `meta` | Author, date, and source metadata |
| `sections` | Ordered sections |
| `assets` | Named data URIs, referenced as `asset:name` |

## Sections

```ts
interface Section {
  id: string;
  heading?: string;
  layout?: 'auto' | 'stack' | 'split' | 'grid' | 'hero';
  blocks: Block[];
  notes?: string;
}
```

| Field | Meaning |
| --- | --- |
| `id` | Unique section id. Missing ids are generated as `s1`, `s2`, and so on. |
| `heading` | Section heading |
| `layout` | Layout hint. Defaults to `auto`. |
| `blocks` | Ordered blocks |
| `notes` | Speaker notes, shown in deck view |

Layouts:

- `auto` uses `split` when a section has one chart, image, or diagram, at least one text block, and no table. Otherwise it uses `stack`.
- `split` puts the first visual block beside the text.
- `stack` keeps source order.
- `grid` is available for stat-heavy sections.
- `hero` gives a short section the hero treatment.

## Blocks

Every block has a `t` discriminator and may have an `id`.

```ts
type ListItem = string | { text: string; items: string[] };

type Block =
  | { t: 'p'; text: string; id?: string }
  | { t: 'h'; text: string; level?: 3 | 4; id?: string }
  | { t: 'list'; items: ListItem[]; ordered?: boolean; id?: string }
  | { t: 'quote'; text: string; cite?: string; id?: string }
  | { t: 'callout'; text: string; tone?: 'info' | 'tip' | 'warn'; id?: string }
  | { t: 'code'; text: string; lang?: string; id?: string }
  | { t: 'img'; src: string; alt?: string; caption?: string; id?: string }
  | { t: 'table'; id: string; cols: string[]; rows: Cell[][]; caption?: string }
  | { t: 'chart'; type: 'line' | 'area' | 'bar' | 'pie'; from: string; x: string; y: string[]; title?: string; id?: string }
  | { t: 'stat'; label: string; from?: string; col?: string; calc?: CalcName; value?: string | number; unit?: string; digits?: number; sign?: boolean; id?: string }
  | { t: 'diagram'; text: string; id?: string }
  | { t: 'divider'; id?: string };
```

| Block | Notes |
| --- | --- |
| `p` | Paragraph with the inline subset: bold, italic, code, and safe links |
| `h` | Subheading at level 3 or 4 |
| `list` | Strings or one level of nested items |
| `quote` | Optional source in `cite` |
| `callout` | Tone `info`, `tip`, or `warn` |
| `code` | Optional language label |
| `img` | Source must be `data:`, `asset:name`, or `https:` |
| `table` | Holds the numbers used by charts and stats |
| `chart` | References a table and its columns |
| `stat` | Literal value or a calculation on a table column |
| `diagram` | Flow diagram source |
| `divider` | Horizontal divider |

Unknown block fields are ignored.

## Tables

A table has a unique id, column names, and rows. Every row must have the same length as `cols`.

```json
{
  "t": "table",
  "id": "t1",
  "cols": ["Month", "Revenue"],
  "rows": [
    ["Jan", 120],
    ["Feb", 138]
  ]
}
```

Cells are strings, numbers, or `null`. `normalize` converts numeric-looking strings to numbers and empty strings to `null`. Charts and computed stats read only finite numbers and skip other cells.

## Charts

```json
{
  "t": "chart",
  "type": "line",
  "from": "t1",
  "x": "Month",
  "y": ["Revenue", "Cost"],
  "title": "Revenue and cost"
}
```

| Field | Meaning |
| --- | --- |
| `type` | `line`, `area`, `bar`, or `pie` |
| `from` | Id of an existing table |
| `x` | Column used for the horizontal axis |
| `y` | Columns used as series |
| `title` | Optional chart title |

`x` must be a column in the referenced table, and every `y` entry must also be a column. A pie chart uses the first entry of `y`.

Charts do not store their own numbers. Change the table and the chart follows.

## Number cards

A stat has either a literal `value` or a table reference.

```json
{ "t": "stat", "label": "Headcount", "value": 18, "unit": " people" }
```

```json
{
  "t": "stat",
  "label": "Latest revenue",
  "from": "t1",
  "col": "Revenue",
  "calc": "last",
  "unit": "k",
  "digits": 1,
  "sign": true
}
```

| Field | Meaning |
| --- | --- |
| `label` | Card label |
| `value` | Literal string or number |
| `from` | Id of an existing table |
| `col` | Column in that table |
| `calc` | Calculation name |
| `unit` | Text appended after the value |
| `digits` | Fixed decimal places |
| `sign` | Add `+` to positive numeric values |

A stat needs either `value` or all of `from`, `col`, and `calc`.

## Calculations

Calculations use the finite numeric values in one column. Non-numbers and empty cells are skipped.

| Name | Result |
| --- | --- |
| `first` | First value |
| `last` | Last value |
| `min` | Smallest value |
| `max` | Largest value |
| `sum` | Sum of all values |
| `mean` | Arithmetic mean |
| `median` | Median |
| `count` | Number of finite numeric values |
| `change` | Last value minus first value |
| `pct_change` | `(last - first) / abs(first) * 100` |
| `mean_diff` | Mean of consecutive differences |

An empty column gives `null`. `pct_change` also gives `null` when the first value is `0`. `mean_diff` gives `null` with fewer than two values.

Formatting:

- `digits` is used when set.
- Otherwise a computed value uses `0` digits when every input and the result are integers, and `2` digits otherwise.
- A literal numeric value uses `0` digits when it is an integer and `2` otherwise.
- Grouping follows `doc.lang` through `Intl.NumberFormat`.
- An invalid locale falls back to fixed notation.

## Assets

Store embedded files in `assets` and reference them by name.

```json
{
  "assets": {
    "logo.png": "data:image/png;base64,..."
  },
  "sections": [
    {
      "id": "s1",
      "blocks": [
        { "t": "img", "src": "asset:logo.png", "alt": "Logo" }
      ]
    }
  ]
}
```

An `asset:` source must have a matching key in `assets`. Imported Markdown with local images uses this form after the CLI embeds the files.

## Flow diagrams

A diagram block contains text in the flow subset.

```text
flow LR
A[Collect] --> B[Parse]
B --> C{Valid?}
C -- yes --> D[Render]
C -- no --> B
```

- The first line can be `flow`, `flow TD`, or `flow LR`. Without a header, the direction is `TD`.
- Node ids start with a letter, number, or underscore, and can contain letters, numbers, `_`, `.`, `:`, and `-`.
- `A` is a rectangle, `A[Label]` is labelled, `A(Label)` is rounded, and `A{Label}` is a diamond.
- Edges use `-->` or `-- label -->`.
- A diagram that cannot be parsed is rendered as a code block.

## Validation

Validation returns a list of issues. Each issue has a JSON Pointer path and a message.

```ts
interface Issue {
  path: string;
  message: string;
}
```

The validator checks:

- The document is an object, `v` is `1`, `title` is a non-empty string, and `sections` is an array.
- `theme` is a known theme when present.
- `view` is `page` or `deck` when present.
- Section ids are unique when present.
- Table ids are unique when present.
- Every section is an object with a `blocks` array.
- Every block is an object with a known `t`.
- `img.src` starts with `data:`, `asset:`, or `https:`, and `asset:` names exist.
- `table.cols` and `table.rows` are arrays, and every row has the same length as `cols`.
- `chart.from` references an existing table, `chart.x` is a column, and every `chart.y` entry is a column.
- List items are strings or `{ text, items }`, and nested items are strings.
- A stat has a literal value or `from`, `col`, and a known `calc`.
- A stat `sign` is a boolean.
- A stat table reference and column exist.

Unknown fields are ignored. `normalize` does not validate.

## Normalization

Run `normalize` before rendering generated JSON when ids may be missing.

`normalize`:

- Sets `theme` to `paper` and `view` to `page` when absent.
- Fills empty section ids with `s1`, `s2`, and so on.
- Fills empty table ids with `t1`, `t2`, and so on across the document.
- Converts numeric-looking string cells to numbers.
- Converts empty string cells to `null`.
- Leaves other text unchanged.

The CLI normalizes imported documents before validation. `update_doc` validates the incoming Doc, normalizes it, validates again, and then writes.

## HTML file

The rendered file has this shape:

```html
<!doctype html>
<html lang="en" data-theme="paper" data-view="page">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <title>Title</title>
  <meta name="generator" content="AnyToX 1.0.1">
  <style id="anytox-css">...</style>
</head>
<body>
  <main id="anytox-root">...</main>
  <script type="application/json" id="anytox-doc">...</script>
  <script id="anytox-runtime">...</script>
</body>
</html>
```

- The CSS contains the base styles and every theme.
- The body is pre-rendered in page view, so the document is readable without JavaScript.
- The Doc JSON escapes `<`, `>`, `&`, and the Unicode line separators.
- The runtime is inlined. There are no script or stylesheet links.
- `data-view` on the HTML element starts as `page`. The stored `doc.view` is applied by the runtime.
- A description meta tag is added from the subtitle or the first paragraph, up to 160 characters.

The file opens offline. Only images that were left as remote `https:` links need a network connection.

## Markdown export

`anytox md` and `to_markdown` write:

- Front matter with title, subtitle, language, theme, author, and date
- `##` for each section heading
- Computed number cards as `- **Label:** value` list items
- Tables as Markdown tables
- Flow diagrams as fenced `flow` blocks
- Charts omitted, because their data remains in the table
- Images as `assets/name` paths when the source is `asset:name`
- Speaker notes as `<!-- notes: ... -->`

The Markdown form is for reading and editing text. The HTML remains the delivery format.
