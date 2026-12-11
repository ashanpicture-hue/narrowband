# Narrowband — Proxy Specification

This is the build spec for `packages/proxy`, published as `@narrowband/proxy`.

## Usage

A user changes one line per server in their client's MCP config.

Before:

```json
{
  "mcpServers": {
    "github": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-github"],
      "env": { "GITHUB_PERSONAL_ACCESS_TOKEN": "..." }
    }
  }
}
```

After:

```json
{
  "mcpServers": {
    "github": {
      "command": "npx",
      "args": ["-y", "@narrowband/proxy", "--name", "github", "--",
               "npx", "-y", "@modelcontextprotocol/server-github"],
      "env": { "GITHUB_PERSONAL_ACCESS_TOKEN": "..." }
    }
  }
}
```

Everything after `--` is the original server command. Environment variables pass through to the child unchanged.

## CLI

```
narrowband [options] -- <command> [args...]     run as proxy (stdio)
narrowband wrap <mcp.json> [--out file]          rewrite a client config to route every server through narrowband
narrowband report [--since 7d]                   print savings from the local log
narrowband audit <mcp.json>                      (Pro) spawn each server, measure, write audit.md
```

Proxy options:

| Flag | Default | Meaning |
|---|---|---|
| `--name <id>` | derived from command | Label used in logs and config lookups |
| `--config <path>` | `./narrowband.json`, then `~/.narrowband/config.json` | Config file |
| `--max-response-tokens <n>` | `2000` | Budget for a single `tools/call` result |
| `--desc-max-chars <n>` | `160` | Max length of a tool description after slimming |
| `--no-slim` | off | Disable schema slimming |
| `--no-bound` | off | Disable response bounding |
| `--log <path>` | `~/.narrowband/savings.jsonl` | Savings log location |
| `--dry-run` | off | Measure and log, but forward original messages |

## Architecture

```
client  <--stdio-->  narrowband  <--stdio-->  child MCP server
                        │
                        ├── slim(tools/list result)
                        ├── bound(tools/call result)
                        └── log(before, after)
```

- Spawn the child with `child_process.spawn`, inherit env, pipe stdin/stdout, forward child stderr to our stderr.
- Read newline-delimited JSON-RPC from both sides. Maintain a map of request `id` → method for client-originated requests so responses can be matched to `tools/list` or `tools/call`.
- Transform only responses whose request method is `tools/list` or `tools/call`. Forward every other message untouched.
- Handle `notifications/tools/list_changed` by passing it through; the next `tools/list` gets slimmed as usual.
- On child exit, exit with the same code. On our stdin close, close the child's stdin and wait up to 5s before killing it.
- If any transform throws, log to stderr, forward the original message.

v1 is stdio only. Streamable HTTP/SSE support comes later, through the SDK's transports.

## Schema slimming (`slim.ts`)

Applied to each tool in `result.tools`.

Keep always:
- `name`, `inputSchema.type`, `properties` (all keys), `required`, `enum`, `const`, `items`, `anyOf/oneOf/allOf` structure, `format` when it constrains values (`date-time`, `uri`, `email`), `minimum/maximum` when present, `default`.

Remove:
- `$schema`, `$id`, `$comment`, `examples`, `title` when it repeats the property name, `additionalProperties: true` (it is the default), `annotations` fields that are purely descriptive, `outputSchema` (unless config sets `keepOutputSchema`).

Shorten:
- Tool `description`: first sentence, then hard cap at `descMaxChars`, cut on a word boundary. Strip markdown, code fences, repeated whitespace, and boilerplate phrases like "This tool allows you to", "Use this tool to".
- Property `description`: cap at 80 chars. Drop entirely if it only restates the property name (e.g. `owner: "The owner"`).

Deduplicate:
- When several tools share an identical nested object schema, keep it once per tool but do not inline it into descriptions. (v1: measure only; log how many duplicates exist. Actual `$defs` hoisting is a v2 change because some clients mishandle `$ref`.)

Filter:
- Apply config `allow` / `deny` lists (glob patterns on tool name) before slimming. Denied tools never reach the client. If a client calls a denied tool anyway, return a JSON-RPC error: `Tool "<name>" is disabled by narrowband config for server "<server>".`

## Response bounding (`bound.ts`)

Applied to `result.content` of `tools/call`.

1. Count tokens across all `text` content items. If under budget, forward unchanged.
2. If over budget:
   - If the text parses as JSON:
     - Arrays: keep the first N items that fit; append `{"_narrowband": "kept 25 of 312 items; ask for a narrower query or a specific page"}`.
     - Objects: keep keys in order until budget; replace long string values with a truncated version ending in `…[+n chars]`.
   - Otherwise plain text: keep the head (80% of budget) and tail (20%), joined by a line `… [narrowband: cut 14,203 tokens from the middle] …`.
3. Never touch `image`, `audio`, or `resource` items; count and log them only.
4. Never truncate results where `isError` is true; errors must reach the model whole.
5. Per-tool budgets in config override the global budget. A budget of `0` means "do not bound this tool".

The appended note must tell the model what was cut and how to get the rest, so it can recover instead of guessing.

## Token counting (`tokens.ts`)

- `js-tiktoken`, `cl100k_base`. It is an approximation for Claude and Gemini; label it "approx. tokens" everywhere a user sees a number.
- Count the JSON-serialized message as the client would receive it.
- Cache encoder instance; counting must add under 5ms per typical message.

## Config (`narrowband.json`)

```json
{
  "defaults": {
    "maxResponseTokens": 2000,
    "descMaxChars": 160,
    "slim": true,
    "bound": true
  },
  "servers": {
    "github": {
      "deny": ["*_gist*", "create_or_update_file"],
      "tools": {
        "list_issues": { "maxResponseTokens": 4000 },
        "get_file_contents": { "maxResponseTokens": 0 }
      }
    },
    "postgres": {
      "allow": ["query", "list_tables", "describe_table"]
    }
  },
  "profiles": {
    "review": { "github": { "allow": ["get_pull_request*", "list_*"] } }
  }
}
```

Validate with zod. On invalid config, print the exact path and problem to stderr and exit 1 before spawning the child.

Profiles are Pro: `--profile review` applies the named override set.

## Savings log (`log.ts`)

One JSON object per line in `savings.jsonl`:

```json
{"ts":"2026-12-11T12:00:00Z","server":"github","method":"tools/list","tool":null,"before":18432,"after":3120,"items":91,"kept":91}
{"ts":"2026-12-11T12:00:04Z","server":"github","method":"tools/call","tool":"list_issues","before":21877,"after":1994,"truncated":true}
```

`narrowband report` groups by server and tool, shows total before/after, percent saved, and an estimated dollar figure using a per-million-token price the user can set (`--price 3.00`, default 3.00 USD input).

## License check (`license.ts`)

- Pro features read `NARROWBAND_LICENSE_KEY` env var or `license` in config.
- Validate against the payment provider's license API (Lemon Squeezy has a free one) at most once per 24h; cache the result in `~/.narrowband/license.json`.
- Timeout 3s. On network failure, trust the cached result for 14 days. Never block free features.

## Tests

- Fixtures in `test/fixtures/`: real `tools/list` captures from GitHub, Postgres, Slack, Linear, Playwright MCP servers; large `tools/call` results (5k-row query, 300-issue list, long file).
- For every fixture: slimmed output is valid JSON Schema, keeps every `required` key and every property name, and is smaller.
- Round-trip test: a fake child server echoing known messages; assert non-tool messages are forwarded unchanged.
- Bounding: output token count ≤ budget + note length; JSON outputs still parse.

## Benchmark (`bench/`)

Script spawns the five servers with and without narrowband, captures `tools/list`, replays a fixed set of `tools/call` requests, and prints:

```
server       tools  before    after   saved
github         91   18,432    3,120   83%
postgres        6    1,204      402   67%
...
total               44,980    6,110   86%
```

Write the same table to `bench/results.md` for the site and README.
