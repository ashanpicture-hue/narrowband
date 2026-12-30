# Narrowband

![Narrowband](https://raw.githubusercontent.com/ashanpicture-hue/narrowband/main/narrowband.jfif)

[![npm](https://img.shields.io/npm/v/@narrowband/proxy)](https://www.npmjs.com/package/@narrowband/proxy)
[![downloads](https://img.shields.io/npm/dw/@narrowband/proxy)](https://www.npmjs.com/package/@narrowband/proxy)
[![CI](https://github.com/ashanpicture-hue/narrowband/actions/workflows/ci.yml/badge.svg)](https://github.com/ashanpicture-hue/narrowband/actions/workflows/ci.yml)
[![license](https://img.shields.io/npm/l/@narrowband/proxy)](./LICENSE)

**Cut the tokens your MCP servers burn before you type a word.**

See your number in one command:

```bash
npx @narrowband/proxy audit ~/.cursor/mcp.json
```

Then cut it:

```bash
npx @narrowband/proxy wrap ~/.cursor/mcp.json --lazy
```

A `.bak` backup is kept and `unwrap` undoes it. No changes to your servers or client.

## Measured results

Tokens of each tool's name, description and input schema (cl100k_base, approximate; icons not counted):

| server | tools | before | slimmed (default) | on demand (`--lazy`) |
|---|---:|---:|---:|---:|
| filesystem | 18 | 3,424 | 1,772 (-48%) | 168 (-95%) |
| memory | 9 | 1,785 | 1,093 (-39%) | 135 (-92%) |
| sequential-thinking | 1 | 487 | 295 (-39%) | 109 (-78%) |
| everything | 16 | 1,697 | 1,084 (-36%) | 179 (-89%) |
| github (captured) | 25 | 6,232 | 3,578 (-43%) | 196 (-97%) |

`--lazy` figures are upfront only; each definition the model looks up adds tokens. Reproduce with `pnpm bench`.

## What it does

1. **Slims `tools/list`** (on by default). Removes schema boilerplate, shortens descriptions, keeps constraint sentences (must, never, only, requires...). Names, types and `required` are never changed.
2. **Loads tools on demand** (`--lazy`). The model sees `find_tools` and `call_tool` plus the tool names, and fetches definitions when it needs them.
3. **Caps `tools/call` results** (default 2,000 tokens). JSON stays valid and carries a note on how to get more. Errors, images, resources and file-read tools are never cut.
4. **Filters tools** with `allow` / `deny` globs.
5. **Audits and reports** what your setup costs.

**Before using `--lazy`:** your client sees every call as `call_tool` (marked destructive), so per-tool approval rules stop applying. `deny` still works. It also costs an extra lookup step. If your client already searches tools on demand, you may not need it.

## Setup

**Claude Code**, one server:

```bash
claude mcp add filesystem -- npx -y @narrowband/proxy -- npx -y @modelcontextprotocol/server-filesystem /path/to/dir
```

**Claude Desktop, Cursor, Windsurf, Cline, `.mcp.json`:**

```json
{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@narrowband/proxy", "--name", "filesystem", "--",
               "npx", "-y", "@modelcontextprotocol/server-filesystem", "/path/to/dir"]
    }
  }
}
```

**VS Code** (`.vscode/mcp.json`) uses `servers` instead of `mcpServers`.

### Remote servers

Streamable HTTP servers with header authentication:

```bash
npx @narrowband/proxy --url https://example.com/mcp --header-env "Authorization=MY_TOKEN_HEADER"
```

`narrowband wrap --remote` converts `url` entries in a config and moves header values into `env`. Interactive OAuth logins and the legacy SSE transport are not supported.

## Audit report

```bash
npx @narrowband/proxy audit mcp.json --report report.html --turns 500 --price 3 --prepared-for "Acme"
```

Costs per month, the heaviest tools and what to change. `.md` also works. `--json` for machines, `--share` for a one-paragraph summary. Add `--max-tokens 8000` to make the command exit nonzero when the total pre-slimming tool-definition cost exceeds that non-negative integer budget; an exceeded budget also prints the heaviest tools.

## Configuration

`narrowband.json` in the working directory, or `~/.narrowband/config.json`, or `--config <path>`:

```json
{
  "defaults": { "maxResponseTokens": 2000, "descMaxChars": 160, "lazy": false },
  "servers": {
    "github": {
      "lazy": true,
      "deny": ["*_gist*"],
      "tools": { "list_issues": { "maxResponseTokens": 800 } }
    }
  }
}
```

A budget of `0` turns capping off for a server or tool.

## Commands

| command | what it does |
|---|---|
| `narrowband [options] -- <cmd> [args]` | proxy a local server |
| `narrowband [options] --url <url>` | proxy a remote server |
| `narrowband wrap <mcp.json> [--remote] [--lazy] [--dry-run]` | route a config through narrowband |
| `narrowband unwrap <mcp.json>` | undo `wrap` |
| `narrowband audit <mcp.json> [--max-tokens n] [--report f] [--suggest] [--share] [--json]` | measure cost and optionally fail above a pre-slimming token budget (starts the servers: only use configs you trust) |
| `narrowband report [--since 7d]` | savings from the local log |

Proxy flags: `--name`, `--config`, `--lazy`, `--header`, `--header-env`, `--max-response-tokens`, `--desc-max-chars`, `--no-slim`, `--no-bound`, `--log`, `--profile`, `--dry-run`, `--quiet`.

## Guides

- [How to reduce MCP token usage](https://narrowband.us.ci/guides/reduce-mcp-token-usage/)
- [MCP tool response too large: how to fix it](https://narrowband.us.ci/guides/mcp-tool-response-too-large/)
- [MCP lazy loading vs tool search](https://narrowband.us.ci/guides/mcp-lazy-loading-vs-tool-search/)

## Privacy

No telemetry and no license checks. The proxy only talks to the servers you point it at. Savings are logged locally to `~/.narrowband/savings.jsonl`.

## Want it done for your team?

A written [$99 audit or $299 audit and setup](https://narrowband.us.ci/audit/). [Sample report](https://narrowband.us.ci/sample-report.html).

Node.js 20.11 or newer. Windows, macOS and Linux. MIT.
