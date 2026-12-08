---
name: anytox
description: Use when a user needs to turn a document or data file into a single shareable HTML page or slide deck.
---

# AnyToX

AnyToX converts Markdown, CSV/TSV, plain text, PDF, HTML, or a saved Doc JSON into one self-contained offline HTML file. Use it for reports, memos, dashboards, and slide decks that must open without a network.

## Commands

```sh
npx anytox report.md
npx anytox report.md --deck
npx anytox report.md --theme ink
npx anytox report.md -o report.html --title "Quarterly report"
npx anytox md report.html
npx anytox extract report.html > doc.json
npx anytox doc.json
```

`--theme` accepts `paper`, `ink`, `studio`, `sage`, `mono`, or `dusk`. `--deck` renders slides instead of a reading page. `anytox md` turns an AnyToX HTML file back into Markdown. `anytox extract` prints the embedded Doc JSON.

## Doc JSON

A saved `.json` file that is a valid Doc renders directly with `npx anytox doc.json`. This is the editing workflow: extract the Doc, change the JSON, then render the JSON again.

```ts
type ThemeId = 'paper' | 'ink' | 'studio' | 'sage' | 'mono' | 'dusk';
type Cell = string | number | null;
type CalcName = 'first' | 'last' | 'min' | 'max' | 'sum' | 'mean' | 'median' | 'count'
  | 'change' | 'pct_change' | 'mean_diff';

interface Doc {
  v: 1;
  title: string;
  subtitle?: string;
  lang?: string;              // BCP 47, e.g. 'zh-CN', 'en'
  theme?: ThemeId;            // default 'paper'
  view?: 'page' | 'deck';     // default 'page'
  meta?: { author?: string; date?: string; source?: string };
  sections: Section[];
  assets?: Record<string, string>; // name -> data: URI; referenced as 'asset:name'
}

interface Section {
  id: string;
  heading?: string;
  layout?: 'auto' | 'stack' | 'split' | 'grid' | 'hero';  // default 'auto'
  blocks: Block[];
  notes?: string;             // speaker notes (deck view)
}

type Block =
  | { t: 'p'; text: string }                                   // inline markdown subset
  | { t: 'h'; text: string; level?: 3 | 4 }
  | { t: 'list'; items: string[]; ordered?: boolean }
  | { t: 'quote'; text: string; cite?: string }
  | { t: 'callout'; text: string; tone?: 'info' | 'tip' | 'warn' }
  | { t: 'code'; text: string; lang?: string }
  | { t: 'img'; src: string; alt?: string; caption?: string }  // data: URI, asset:name, or https URL
  | { t: 'table'; id: string; cols: string[]; rows: Cell[][]; caption?: string }
  | { t: 'chart'; type: 'line' | 'area' | 'bar' | 'pie'; from: string; x: string; y: string[]; title?: string }
  | { t: 'stat'; label: string; from?: string; col?: string; calc?: CalcName; value?: string | number; unit?: string; digits?: number; sign?: boolean }
  | { t: 'diagram'; text: string }   // flow subset, see below
  | { t: 'divider' };
```

Every block may also carry `id?: string`. Tables keep raw values. Charts and computed stats reference a table by id and column name, so the data stays in one place.

## Editing

1. Run `npx anytox extract page.html > doc.json`.
2. Edit `doc.json`: change headings, text, tables, section order, `theme`, or `view`.
3. Render it with `npx anytox doc.json`.
4. To update an existing file in place, use the MCP `update_doc` tool or render to the same path with `-o`.

When changing a table, update the table rows and keep any chart or stat references pointing at existing column names. Keep section ids and table ids unique.

## Rules

- Never invent numbers. Copy values from the source data or keep them in tables.
- Keep the author's wording. Improve structure and formatting, not the message.
- Prefer tables plus charts over typed-out numbers; add a `chart` or computed `stat` that references the table.
- Keep charts and stats linked to tables rather than replacing them with prose values.
