# Narrowband

![Narrowband](https://raw.githubusercontent.com/ashanpicture-hue/narrowband/main/assets/narrowband.png)

[![npm](https://img.shields.io/npm/v/@narrowband/proxy)](https://www.npmjs.com/package/@narrowband/proxy)
[![downloads](https://img.shields.io/npm/dw/@narrowband/proxy)](https://www.npmjs.com/package/@narrowband/proxy)
[![CI](https://github.com/ashanpicture-hue/narrowband/actions/workflows/ci.yml/badge.svg)](https://github.com/ashanpicture-hue/narrowband/actions/workflows/ci.yml)
[![license](https://img.shields.io/npm/l/@narrowband/proxy)](./LICENSE)

**Only what the model needs.**

A drop-in stdio MCP proxy that trims tool definitions, bounds oversized tool responses, and lets you allow/deny tools per server. No code changes to your servers or your client.

- **No telemetry, no network calls.** The proxy only talks to the server you point it at. Savings are logged to a local file (`~/.narrowband/savings.jsonl`).
- **Nothing risky is touched.** Errors (`isError`), images, resources and file-read tools are never truncated.
- **Measure first.** `narrowband audit` tells you what your servers cost before you change anything.

## Measured results

`tools/list` tokens (cl100k_base, approximate) on default settings, from live servers:

| server | tools | before | after | saved |
|---|---:|---:|---:|---:|
| filesystem | 18 | 4,886 | 2,358 | 52% |
| memory | 9 | 3,360 | 1,382 | 59% |
| sequential-thinking | 1 | 613 | 326 | 47% |
| everything | 16 | 11,928 | 11,145 | 7% |

Savings depend on how verbose a server's descriptions are: servers with long prose descriptions shrink a lot, terse ones barely at all. Run `audit` on your own setup to see your numbers. Reproduce the table above with `pnpm bench` in the repo.

## Quick start

Wrap one server:

```bash
npx @narrowband/proxy -- npx -y @modelcontextprotocol/server-filesystem /path/to/dir
```

Or rewrite a whole client config (a `.bak` backup is kept, and `narrowband unwrap` undoes it):

```bash
npx @narrowband/proxy wrap ~/.cursor/mcp.json
```

Measure your current token tax first:

```bash
npx @narrowband/proxy audit ~/.cursor/mcp.json
```

```
server          tools    before     after   saved
--------------------------------------------------
filesystem         18     4,886     2,358     52%
memory              9     3,360     1,382     59%
--------------------------------------------------
total                     8,246     3,740     55%

You are burning ~8,246 approx. tokens/turn on tool definitions; ~3,740 with narrowband.
```

`audit --suggest` also lists your heaviest tools and prints a draft `narrowband.json`; `audit --share` prints a summary you can post.

## Client setup

Use this shape in any client that launches stdio servers. `--name` labels the server in logs and config.

**Claude Desktop** (`claude_desktop_config.json`), **Cursor** (`~/.cursor/mcp.json`), **Windsurf**, **Cline**, **Claude Code** (`.mcp.json`):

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

**VS Code** (`.vscode/mcp.json`) uses `servers` instead of `mcpServers`:

```json
{
  "servers": {
    "filesystem": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@narrowband/proxy", "--name", "filesystem", "--",
               "npx", "-y", "@modelcontextprotocol/server-filesystem", "/path/to/dir"]
    }
  }
}
```

`narrowband wrap` handles `mcpServers`, `servers` and VS Code's `mcp.servers` for you. Remote (`url`) servers are not wrapped because they are not stdio.

## What it does

1. **Slims `tools/list`.** Removes schema boilerplate (`$schema`, redundant titles, non-constraining formats, output schemas), shortens descriptions to a lead sentence, and keeps any sentence containing a constraint (must, never, only, requires, do not...). Names, types, `required` and property names are never changed.
2. **Bounds `tools/call` results.** Large JSON arrays and objects are cut to fit a token budget and stay valid JSON with a `_narrowband` note; large text keeps its head and tail. Default budget: 2,000 tokens.
3. **Filters tools.** `allow`/`deny` glob lists hide tools from the model and block calls to them.
4. **Prints one line on startup** (stderr) such as `narrowband 0.1.4 [github]: 25/25 tools, definitions 6,548 -> 3,753 approx. tokens (-43%)`. Silence it with `--quiet` or `NARROWBAND_QUIET=1`.

File-reading tools (`read_file`, `read_text_file`, `read_multiple_files`, `read_media_file`, `get_file_contents`) are excluded from bounding by default, because a model that edits a half-cut file can corrupt it. Change this with `boundExclude`.

## Configuration

`narrowband.json` in the working directory, or `~/.narrowband/config.json`, or `--config <path>`:

```json
{
  "defaults": {
    "maxResponseTokens": 2000,
    "descMaxChars": 160,
    "boundExclude": ["read_file", "read_text_file", "get_file_contents"]
  },
  "servers": {
    "github": {
      "allow": ["get_*", "list_*", "search_*"],
      "deny": ["*_gist*"],
      "maxResponseTokens": 1500,
      "tools": { "list_issues": { "maxResponseTokens": 800 } }
    }
  },
  "profiles": {
    "lean": { "github": { "maxResponseTokens": 500 } }
  }
}
```

Set a budget of `0` to turn bounding off for a server or tool.

## Commands

| command | what it does |
|---|---|
| `narrowband [options] -- <cmd> [args]` | run as a stdio proxy |
| `narrowband wrap <mcp.json> [--out f] [--dry-run]` | route every stdio server through narrowband |
| `narrowband unwrap <mcp.json> [--out f] [--dry-run]` | undo `wrap` |
| `narrowband audit <mcp.json> [--timeout s] [--suggest] [--share] [--json]` | measure token cost per server (starts the servers, so run it only on configs you trust) |
| `narrowband report [--since 7d] [--price 3.00] [--turns 50] [--json]` | savings from the local log |

Proxy flags: `--name`, `--config`, `--max-response-tokens`, `--desc-max-chars`, `--no-slim`, `--no-bound`, `--log`, `--profile`, `--dry-run`, `--quiet`.

`--dry-run` measures and logs what would happen without changing any message. Dry-run entries are left out of `report` unless you pass `--include-dry-run`.

## Requirements

Node.js 20.11 or newer. Works on Windows, macOS and Linux.

## Links

- Website: https://narrowband.us.ci/
- Docs: https://narrowband.us.ci/docs/
- Benchmarks: https://narrowband.us.ci/benchmarks/
- Security: https://narrowband.us.ci/security/
- Need your setup tuned? https://narrowband.us.ci/audit

MIT licensed.
