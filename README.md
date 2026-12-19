# Narrowband

![Narrowband](https://raw.githubusercontent.com/ashanpicture-hue/narrowband/main/assets/narrowband.png)

**Only what the model needs.**

A drop-in stdio MCP proxy (`@narrowband/proxy`) that slims `tools/list` schemas and bounds oversized `tools/call` responses so AI agents spend tokens on the task, not the tooling. No code changes, no telemetry.

## Quick Start

```bash
npx @narrowband/proxy -- <your server command>
```

Wrap an existing `mcp.json` (backup kept; `unwrap` undoes it):

```bash
npx @narrowband/proxy wrap ~/.cursor/mcp.json
```

Measure your current upfront token tax per server:

```bash
npx @narrowband/proxy audit ~/.cursor/mcp.json
```

Full usage, configuration and client snippets: [packages/proxy/README.md](./packages/proxy/README.md).

## Development

```bash
pnpm install
pnpm -F @narrowband/proxy build
pnpm -F @narrowband/proxy test
pnpm bench
pnpm -F site build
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

- Website: https://narrowband.us.ci/
- Docs: https://narrowband.us.ci/docs/
- Benchmarks: https://narrowband.us.ci/benchmarks/
- Security: https://narrowband.us.ci/security/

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
