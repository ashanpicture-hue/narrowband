# Narrowband

[![npm version](https://img.shields.io/npm/v/@narrowband/proxy.svg)](https://www.npmjs.com/package/@narrowband/proxy)
[![npm downloads](https://img.shields.io/npm/dw/@narrowband/proxy.svg)](https://www.npmjs.com/package/@narrowband/proxy)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![CI](https://github.com/ashanpicture-hue/narrowband/actions/workflows/ci.yml/badge.svg)](https://github.com/ashanpicture-hue/narrowband/actions/workflows/ci.yml)
[![Node.js](https://img.shields.io/node/v/@narrowband/proxy.svg)](https://nodejs.org/)

<p align="center">
  <img src="[https://raw.githubusercontent.com/ashanpicture-hue/narrowband/main/site/public/narrowband.jiff]" alt="Narrowband" width="120" />
</p>

**Drop-in stdio MCP proxy that slims tool definitions and bounds oversized responses so AI agents spend tokens on the task, not the tooling.**

On the real 25-tool GitHub MCP fixture (`github.tools.json`), Narrowband trims redundant schema bloat while preserving required keys, types, and constraint sentences (`must`, `never`, `requires`).

---

## Audit your MCP config in 10 seconds

See how many tokens your MCP servers burn per turn before changing anything:

```bash
npx @narrowband/proxy audit ~/.claude.json
```

```text
server       tools    before     after   saved
github          25     6,548     2,410     63%
filesystem      11     1,820       740     59%
total           36     8,368     3,150     62%

You are burning ~8,368 approx. tokens/turn on tool definitions.
```

*(Example output; exact numbers depend on your installed MCP servers and tool schemas.)*

---

## What gets changed

Narrowband strips markdown formatting, boilerplate, redundant property descriptions, and `additionalProperties: true`, while keeping constraint sentences intact:

**Before:**
```json
{
  "name": "create_issue",
  "description": "Creates a new issue in a GitHub repository. Note: Use this tool when you want to file a bug report or feature request. You must have write access to the repository.",
  "inputSchema": {
    "type": "object",
    "additionalProperties": true,
    "properties": {
      "owner": { "type": "string", "title": "Owner", "description": "The owner of the repository" },
      "repo": { "type": "string", "title": "Repo", "description": "The repo name" },
      "title": { "type": "string", "description": "The title of the issue" }
    },
    "required": ["owner", "repo", "title"]
  }
}
```

**After:**
```json
{
  "name": "create_issue",
  "description": "Creates a new issue in a GitHub repository. You must have write access to the repository.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "owner": { "type": "string", "description": "The owner of the repository" },
      "repo": { "type": "string" },
      "title": { "type": "string", "description": "The title of the issue" }
    },
    "required": ["owner", "repo", "title"]
  }
}
```

Oversized `tools/call` text and JSON responses are bounded to a configurable token budget, with a `_narrowband` note when keys or lines are truncated.

---

## Quick Start

Wrap any existing `mcp.json` automatically (creates a `0600` `.bak` backup and skips non-stdio `url` servers):

```bash
npx @narrowband/proxy wrap ~/.claude.json
```

Or wrap a single server manually:

```bash
npx -y @narrowband/proxy --name github -- npx -y @modelcontextprotocol/server-github
```

---

## Per-Client Setup

### Claude Desktop
Edit `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows):

```json
{
  "mcpServers": {
    "github": {
      "command": "npx",
      "args": ["-y", "@narrowband/proxy", "--name", "github", "--", "npx", "-y", "@modelcontextprotocol/server-github"]
    }
  }
}
```

### Claude Code
```bash
npx @narrowband/proxy wrap ~/.claude.json
```

### Cursor
Edit `~/.cursor/mcp.json` (or `.cursor/mcp.json` in your project):

```json
{
  "mcpServers": {
    "github": {
      "command": "npx",
      "args": ["-y", "@narrowband/proxy", "--name", "github", "--", "npx", "-y", "@modelcontextprotocol/server-github"]
    }
  }
}
```

### Windsurf
Edit `~/.codeium/windsurf/mcp_config.json`:

```json
{
  "mcpServers": {
    "github": {
      "command": "npx",
      "args": ["-y", "@narrowband/proxy", "--name", "github", "--", "npx", "-y", "@modelcontextprotocol/server-github"]
    }
  }
}
```

### VS Code
Edit `.vscode/mcp.json` or your user `settings.json`:

```json
{
  "servers": {
    "github": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@narrowband/proxy", "--name", "github", "--", "npx", "-y", "@modelcontextprotocol/server-github"]
    }
  }
}
```

### Cline
In Cline's MCP Settings (`cline_mcp_settings.json`), prefix `command` and `args` with `npx -y @narrowband/proxy --name <server> --`.

### n8n
In the n8n **MCP Client Tool** node (stdio transport), set **Command** to `npx` and **Arguments** to `-y @narrowband/proxy --name myserver -- <original-command> <original-args>`.

---

## Safety & Trust

- **No shell execution:** Spawns child MCP servers directly (`shell: false`), never through `/bin/sh` or `cmd.exe`.
- **No network calls & no telemetry:** 100% offline. Nothing phones home.
- **Never truncates errors or media:** `isError: true` responses, `image` items, and `resource` items pass through untouched.
- **Local logs only:** Optional usage logs (`narrowband report`) are written locally and never leave your machine.

## Listed On:
[![Listed on getmcpindex](https://getmcpindex.com/badge/listed/io-github-ashanpicture-hue-narrowband.svg)](https://getmcpindex.com/s/io-github-ashanpicture-hue-narrowband)
[![Listed on AgentSidekick](https://www.agentsidekick.dev/badge.svg)](https://www.agentsidekick.dev/products/ashanpicture-hue-narrowband/)


---

## License

[MIT](LICENSE)
