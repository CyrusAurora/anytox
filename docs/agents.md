# MCP and skill

AnyToX ships an MCP server and a skill for coding agents. The server works over standard input and output and exposes the same import, render, and edit paths as the command line.

## Start the server

```sh
npx -y anytox mcp
```

Client configuration:

```json
{
  "mcpServers": {
    "anytox": {
      "command": "npx",
      "args": ["-y", "anytox", "mcp"]
    }
  }
}
```

The server speaks JSON-RPC over stdio. Standard output carries protocol messages; warnings go to standard error. Use a stdio MCP client, not an HTTP client.

Supported protocol versions:

- `2025-06-18`
- `2025-03-26`
- `2024-11-05`

The server reports the requested version when it is supported, otherwise `2025-06-18`. It advertises the `tools` capability.

## Tools

### convert

Convert a file, URL, or raw text into one HTML file.

| Argument | Type | Meaning |
| --- | --- | --- |
| `input` | string | File path or `http(s)` URL |
| `text` | string | Raw content to convert instead of reading a file |
| `format` | string | Format of `text`: `markdown` (default), `csv`, `text`, or `html` |
| `output` | string | Output HTML path |
| `theme` | string | `paper`, `ink`, `studio`, `sage`, `mono`, or `dusk` |
| `view` | string | `page` or `deck` |
| `title` | string | Document title override |

Provide `input`, `text`, or both. Standard input is not available over MCP for `input: "-"`.

When `text` is present, it is the content. A local `input` then supplies the file name and image base directory; a URL supplies the page URL for relative images.

Relative paths resolve from the server process working directory. Without `output`, the file is written next to the input, or in the working directory for raw text and URLs, using the slugified title.

Local images are embedded relative to the input path. Remote `https:` images are always embedded by this tool.

The result is text containing the output path, title, section count, and file size.

```json
{
  "name": "convert",
  "arguments": {
    "input": "report.md",
    "theme": "ink",
    "view": "deck",
    "output": "report.html"
  }
}
```

### to_markdown

Return the Markdown representation of an AnyToX HTML file or a saved Doc JSON file.

| Argument | Type | Meaning |
| --- | --- | --- |
| `file` | string, required | AnyToX `.html` or Doc `.json` file |

Charts are omitted. Tables are kept. Computed number cards are written as list items with their resolved values.

### get_doc

Return the Doc JSON stored in an AnyToX HTML file or a saved Doc JSON file.

| Argument | Type | Meaning |
| --- | --- | --- |
| `file` | string, required | AnyToX `.html` or Doc `.json` file |

The result is pretty-printed JSON.

### update_doc

Validate a complete Doc and rewrite an AnyToX file.

| Argument | Type | Meaning |
| --- | --- | --- |
| `file` | string, required | AnyToX `.html` or Doc `.json` file |
| `doc` | object, required | Complete replacement Doc |

`update_doc` keeps the existing theme and view when the new Doc does not set them. It validates before writing, normalizes ids and defaults, and validates again. A `.json` file stays JSON; an `.html` file is re-rendered as a full AnyToX file.

On invalid input, the tool returns an error result containing the validation issues and does not write the file. The result on success contains the path, title, section count, theme, and view.

## Editing workflow

1. Convert the source with `convert`.
2. Read the current document with `get_doc`, or run `anytox extract page.html -o doc.json`.
3. Change the Doc: headings, text, section order, table rows, layout, theme, or view.
4. Write it back with `update_doc`, or render the JSON with `anytox doc.json -o page.html`.
5. Use `to_markdown` when a text form is needed.

Keep section ids and table ids unique. When you change a table, keep chart and computed stat references pointing at existing column names. Charts and stats read from the table at render time, so the table remains the source of the numbers.

Use the HTML file for delivery. Use JSON for editing and review.

## Skill

The skill is in [`skills/anytox/SKILL.md`](../skills/anytox/SKILL.md). Copy the `skills/anytox` directory into your agent's skills directory.

The skill covers:

- When to use AnyToX
- The command line forms an agent needs
- The Doc JSON shape
- The extract, edit, render workflow
- Rules for keeping the author's wording and leaving numbers in tables

The skill does not start the MCP server. An agent can use either the command line or MCP, depending on what the client supports.

## Agent rules

- Do not invent numbers. Copy values from source data or keep them in tables.
- Keep the author's wording. Improve structure and formatting, not the message.
- Prefer a table plus a chart or computed number card over typed-out numbers.
- Keep charts and stats linked to tables.
- Keep the delivered file self-contained. Check that local images were embedded or replaced intentionally.
- Do not pass an API key in a tool argument. AI mode is a command-line option and reads keys from the environment.
