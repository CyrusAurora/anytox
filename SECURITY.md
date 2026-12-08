# Security

## Supported versions

Security fixes are provided for the latest 1.x release. Older releases are not supported.

## Report a vulnerability

Report vulnerabilities privately: open the repository's Security tab and choose [Report a vulnerability](https://github.com/CyrusAurora/anytox/security/advisories/new). Please don't open a public issue for it.

Include:

- The affected version or commit
- The input or command that triggers the issue
- The expected and observed result
- The impact you believe it has
- Any suggested fix or mitigation

Do not include real API keys, personal data, or other secrets in a report. Use a minimal reproduction with test data.

You should receive an acknowledgement within 7 days. A fix and disclosure are coordinated after the report is reproduced and assessed.

## Scope

This covers the `anytox` package, including:

- The command line and input handling
- Markdown, CSV, text, PDF, and HTML importers
- Doc validation and rendering
- The inlined browser runtime and editor
- The web app and its content security policy
- The MCP server and tools
- PDF and PNG browser export

## Security model

AnyToX produces one HTML file with an inlined runtime. The runtime is fixed at build time; document text is escaped before it enters HTML or the embedded JSON. A rendered file can be opened offline.

Image sources are restricted to `data:`, `asset:`, and `https:`. Local image embedding rejects absolute paths and paths that escape the input directory. Remote image embedding has size and content-type checks.

The web app runs conversion in the browser. It sets a strict content security policy and renders the preview in a sandboxed iframe. It has no conversion backend and no telemetry.

API keys for optional AI outline mode come from environment variables in the CLI or from browser storage in the web app. They are not accepted as command-line arguments. Model requests go to the provider selected by the user.

PDF and PNG export run a local Chromium-based browser against a local HTML file with a temporary profile.

## Out of scope

- Vulnerabilities in a browser, Node.js, or another dependency that are not reachable through AnyToX
- A user exposing their own API key
- Content fetched from a URL the user chose to import
- Modified HTML files that no longer contain the original AnyToX runtime

If you are unsure whether an issue is in scope, report it privately and describe the path you found.
